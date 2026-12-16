// GiinMeet Live Interview Mode, interview documents.
//
// Interview questions and scoring rubric files (PDF, Word, Excel,
// PowerPoint) uploaded by the host in InterviewSetup, stored in the
// PRIVATE Supabase Storage bucket "interview-documents". There is no
// public URL for these files, ever: the only way in is this route,
// which checks the caller's role server-side and mints a signed URL
// that lives 10 minutes.
//
// Who may do what, enforced here, not just in the UI:
//   upload  signed-in host (lead) only.
//   list    host, or an interviewer (signed-in participant row, or a
//           verified interviewer invite token).
//   open    same as list. Returns a 10 minute signed URL.
//   delete  signed-in host only.
//   The candidate, signed in or by invite token, always gets 403 and
//   never receives a file name, a path, or a URL. The candidate UI
//   also never mounts the documents section (InterviewPanel is
//   interviewer only), so this is defence in depth.
//
// Bucket: created private by giinmeet_interview_documents.sql, and
// also created on first upload through the service-role storage API
// if the SQL has not run yet, so the feature works live without a
// manual step. Storage RLS: no public policy is created for this
// bucket, so the anon and authenticated keys cannot read it directly;
// only this service-role route can.
//
// POST multipart { action: 'upload', interviewId, accessToken, kind, file }
// POST JSON      { action: 'list' | 'open' | 'delete', interviewId,
//                  accessToken?, token?, path? }
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';

const TAG = 'interview-documents';
const BUCKET = 'interview-documents';
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_FILES_PER_INTERVIEW = 20;

const ALLOWED: Record<string, string[]> = {
  pdf: ['application/pdf'],
  doc: ['application/msword'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xls: ['application/vnd.ms-excel'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ppt: ['application/vnd.ms-powerpoint'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
};

type Role = 'lead' | 'interviewer' | 'candidate' | '';

async function callerRole(
  admin: any,
  interview: any,
  accessToken: string | undefined,
  token: string | undefined,
): Promise<{ role: Role; userId: string | null }> {
  if (accessToken) {
    const caller = await getCaller(admin, accessToken);
    if (caller) {
      if (interview.host_id === caller.id) return { role: 'lead', userId: caller.id };
      const { data: row } = await admin
        .from('interview_participants')
        .select('role')
        .eq('interview_id', interview.id)
        .eq('user_id', caller.id)
        .maybeSingle();
      if (row) return { role: row.role as Role, userId: caller.id };
    }
  }
  if (token && isUuid(token)) {
    const { data: row } = await admin
      .from('interview_participants')
      .select('role, user_id')
      .eq('interview_id', interview.id)
      .eq('token', token)
      .maybeSingle();
    if (row) return { role: row.role as Role, userId: row.user_id || null };
  }
  return { role: '', userId: null };
}

function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() || 'document';
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
  return cleaned || 'document';
}

async function ensureBucket(admin: any): Promise<boolean> {
  const { data } = await admin.storage.getBucket(BUCKET);
  if (data) return true;
  const { error } = await admin.storage.createBucket(BUCKET, {
    public: false,
    fileSizeLimit: MAX_BYTES,
  });
  // A parallel first upload may have created it first.
  if (error && !/already exists/i.test(error.message || '')) return false;
  return true;
}

async function listDocuments(admin: any, interviewId: string) {
  const documents: any[] = [];
  for (const kind of ['questions', 'rubric']) {
    const { data } = await admin.storage
      .from(BUCKET)
      .list(`${interviewId}/${kind}`, { limit: 100, sortBy: { column: 'created_at', order: 'asc' } });
    for (const entry of data || []) {
      if (!entry.name || entry.name === '.emptyFolderPlaceholder') continue;
      documents.push({
        kind,
        // Stored as <timestamp>-<original name>, show the original.
        name: entry.name.replace(/^\d{10,}-/, ''),
        path: `${interviewId}/${kind}/${entry.name}`,
        size: entry.metadata?.size ?? null,
        contentType: entry.metadata?.mimetype ?? null,
        uploadedAt: entry.created_at || null,
      });
    }
  }
  return documents;
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'interview-documents', 30, 60 * 1000);
    if (limited) return limited;
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }

    const contentType = req.headers.get('content-type') || '';
    let action = '';
    let interviewId = '';
    let accessToken: string | undefined;
    let token: string | undefined;
    let kind = '';
    let path = '';
    let file: Blob | null = null;
    let fileName = '';

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      action = String(form.get('action') || '');
      interviewId = String(form.get('interviewId') || '');
      accessToken = String(form.get('accessToken') || '') || undefined;
      token = String(form.get('token') || '') || undefined;
      kind = String(form.get('kind') || '');
      const sent = form.get('file');
      if (sent && typeof sent !== 'string') {
        file = sent as unknown as Blob;
        fileName = (sent as unknown as File).name || 'document';
      }
    } else {
      const body = await readJsonBody(req, 64 * 1024);
      action = typeof body.action === 'string' ? body.action : '';
      interviewId = typeof body.interviewId === 'string' ? body.interviewId : '';
      accessToken = typeof body.accessToken === 'string' ? body.accessToken : undefined;
      token = typeof body.token === 'string' ? body.token : undefined;
      kind = typeof body.kind === 'string' ? body.kind : '';
      path = typeof body.path === 'string' ? body.path : '';
    }

    if (!isUuid(interviewId)) {
      return errorWithSecurity('BAD_REQUEST', 'That interview id is not valid.', 400);
    }
    const { data: interview } = await admin
      .from('interviews')
      .select('id, host_id')
      .eq('id', interviewId)
      .maybeSingle();
    if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview does not exist.', 404);

    const { role } = await callerRole(admin, interview, accessToken, token);
    // The candidate never sees these files, in any form.
    if (role === 'candidate') {
      return errorWithSecurity('FORBIDDEN', 'Interview documents are for interviewers only.', 403);
    }
    if (role !== 'lead' && role !== 'interviewer') {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in as the host or an interviewer to see interview documents.', 401);
    }

    if (action === 'list') {
      if (!(await ensureBucket(admin))) return jsonWithSecurity({ ok: true, documents: [] });
      return jsonWithSecurity({ ok: true, documents: await listDocuments(admin, interviewId) });
    }

    if (action === 'open') {
      // The path must belong to this interview, no path walking into
      // another interview's files.
      if (!path.startsWith(`${interviewId}/`) || path.includes('..')) {
        return errorWithSecurity('BAD_REQUEST', 'That document does not belong to this interview.', 400);
      }
      const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(path, 600);
      if (error || !data?.signedUrl) {
        return errorWithSecurity('NOT_FOUND', 'That document could not be opened.', 404);
      }
      return jsonWithSecurity({ ok: true, url: data.signedUrl, expiresInSeconds: 600 });
    }

    if (action === 'delete') {
      if (role !== 'lead') {
        return errorWithSecurity('FORBIDDEN', 'Only the lead interviewer can remove interview documents.', 403);
      }
      if (!path.startsWith(`${interviewId}/`) || path.includes('..')) {
        return errorWithSecurity('BAD_REQUEST', 'That document does not belong to this interview.', 400);
      }
      const { error } = await admin.storage.from(BUCKET).remove([path]);
      if (error) return internalError(TAG, error);
      return jsonWithSecurity({ ok: true, documents: await listDocuments(admin, interviewId) });
    }

    if (action === 'upload') {
      if (role !== 'lead') {
        return errorWithSecurity('FORBIDDEN', 'Only the lead interviewer can upload interview documents.', 403);
      }
      if (kind !== 'questions' && kind !== 'rubric') {
        return errorWithSecurity('BAD_REQUEST', 'Choose whether this file is the questions or the rubric.', 400);
      }
      if (!file || file.size === 0) {
        return errorWithSecurity('BAD_REQUEST', 'Choose a PDF, Word, Excel or PowerPoint file first.', 400);
      }
      if (file.size > MAX_BYTES) {
        return errorWithSecurity('FILE_TOO_LARGE', 'That file is over 25 MB. Upload a smaller copy.', 413);
      }
      const safe = safeFileName(fileName);
      const ext = (safe.split('.').pop() || '').toLowerCase();
      const mime = (file.type || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED[ext]) {
        return errorWithSecurity('BAD_REQUEST', 'Only PDF, Word, Excel and PowerPoint files are accepted here.', 422);
      }
      // Some browsers send an empty or generic type for Office files,
      // the extension plus the private, interviewer-only storage is
      // the gate; a clearly wrong type is still refused.
      if (mime && mime !== 'application/octet-stream' && !ALLOWED[ext].includes(mime)) {
        return errorWithSecurity('BAD_REQUEST', 'That file type does not match its name. Upload the original PDF, Word, Excel or PowerPoint file.', 422);
      }
      if (!(await ensureBucket(admin))) {
        return errorWithSecurity('SERVER_MISCONFIGURED', 'Document storage is not ready yet. Try again in a minute.', 500);
      }
      const existing = await listDocuments(admin, interviewId);
      if (existing.length >= MAX_FILES_PER_INTERVIEW) {
        return errorWithSecurity('BAD_REQUEST', `This interview already has ${MAX_FILES_PER_INTERVIEW} documents. Remove one before adding another.`, 422);
      }
      const storagePath = `${interviewId}/${kind}/${Date.now()}-${safe}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { error } = await admin.storage.from(BUCKET).upload(storagePath, bytes, {
        contentType: ALLOWED[ext][0],
        upsert: false,
      });
      if (error) return internalError(TAG, error);
      return jsonWithSecurity({
        ok: true,
        document: { kind, name: safe, path: storagePath, size: file.size },
        documents: await listDocuments(admin, interviewId),
      }, 201);
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (e: any) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError(TAG, e);
  }
}
