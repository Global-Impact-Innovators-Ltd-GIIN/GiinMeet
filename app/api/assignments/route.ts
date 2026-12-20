// Parity Wave D, New 33: assignments API.
// GET  (Authorization: Bearer) lists the caller's own assignments.
// POST { accessToken, assignment } creates one and publishes it to
// the class chat. Server only (service-role key). Needs
// giinmeet_parity_learning.sql: without the assignments table the
// route answers NOT_CONFIGURED instead of pretending it was saved.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, cleanText, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const TAG = 'Assignments';
const NOT_CONFIGURED = 'Assignments need the database setup first (run giinmeet_parity_learning.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

const toAssignment = (row: any): any => ({
  id: row.id,
  title: row.title || '',
  instructions: row.instructions || '',
  className: row.class_name || '',
  lessonId: row.lesson_id || '',
  dueAt: row.due_at || '',
  rubric: Array.isArray(row.rubric) ? row.rubric : [],
  handInFormat: row.hand_in_format || 'any',
  attempts: row.attempts || 'once',
  markRelease: row.mark_release || 'as-marked',
  allowLate: !!row.allow_late,
  latePenalty: row.late_penalty || 'none',
  similarityCheck: !!row.similarity_check,
  anonymousMarking: !!row.anonymous_marking,
  groupWork: !!row.group_work,
  reminders: row.reminders !== false,
  maxFileMb: row.max_file_mb || 25,
  createdAt: row.created_at || '',
  serverSaved: true,
});

async function requireCaller(req: NextRequest, body: Record<string, unknown>) {
  const admin = getAdminClient();
  if (!admin) return { admin: null, user: null, misconfigured: true };
  const token = (body.accessToken as string) || bearerToken(req) || undefined;
  const user = await getCaller(admin, token);
  return { admin, user, misconfigured: false };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'assignments-list', 60, 60 * 1000);
    if (limited) return limited;
    const { admin, user, misconfigured } = await requireCaller(req, {});
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to open assignments.', 401);
    const { data, error } = await admin.from('assignments').select('*').eq('owner_id', user.id).order('created_at', { ascending: false }).limit(200);
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, assignments: (data || []).map(toAssignment) });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'assignments-create', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const { admin, user, misconfigured } = await requireCaller(req, body);
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to set an assignment.', 401);
    const a = body.assignment as Record<string, unknown> | undefined;
    const title = cleanText(a?.title, 200);
    if (!title) return errorWithSecurity('BAD_REQUEST', 'An assignment needs a title.', 400);
    const rubric = Array.isArray(a?.rubric)
      ? (a.rubric as any[]).slice(0, 30).map((c: any) => ({
          id: String(c?.id || '').slice(0, 80),
          label: cleanText(c?.label, 200),
          marks: Math.max(0, Math.min(100, parseInt(String(c?.marks || 0), 10) || 0)),
        })).filter((c) => c.label)
      : [];
    const row: Record<string, unknown> = {
      owner_id: user.id,
      title,
      instructions: cleanText(a?.instructions, 5000),
      class_name: cleanText(a?.className, 200),
      lesson_id: typeof a?.lessonId === 'string' && /^[0-9a-f-]{36}$/i.test(a.lessonId) ? a.lessonId : null,
      due_at: typeof a?.dueAt === 'string' && a.dueAt ? a.dueAt : null,
      rubric,
      hand_in_format: ['any', 'files', 'photos', 'text'].includes(String(a?.handInFormat)) ? String(a?.handInFormat) : 'any',
      attempts: ['once', 'twice', 'unlimited'].includes(String(a?.attempts)) ? String(a?.attempts) : 'once',
      mark_release: ['as-marked', 'after-all', 'manual'].includes(String(a?.markRelease)) ? String(a?.markRelease) : 'as-marked',
      allow_late: !!a?.allowLate,
      late_penalty: ['none', '10-day', '25-day', 'half-cap'].includes(String(a?.latePenalty)) ? String(a?.latePenalty) : 'none',
      similarity_check: !!a?.similarityCheck,
      anonymous_marking: !!a?.anonymousMarking,
      group_work: !!a?.groupWork,
      reminders: a?.reminders !== false,
      max_file_mb: [10, 25, 50, 100].includes(parseInt(String(a?.maxFileMb || 25), 10)) ? parseInt(String(a?.maxFileMb), 10) : 25,
    };
    if (typeof a?.id === 'string' && /^[0-9a-f-]{36}$/i.test(a.id)) row.id = a.id;
    const { data, error } = await admin.from('assignments').insert([row]).select('*').maybeSingle();
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, assignment: toAssignment(data) }, 201);
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
