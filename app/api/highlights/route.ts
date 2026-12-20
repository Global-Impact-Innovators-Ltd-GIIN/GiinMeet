// Parity Wave G, Highlights (New 9) plus share a moment (New 40).
// GET  (Authorization: Bearer) lists the caller's own highlights.
// POST { accessToken, action: 'create' | 'delete' | 'share', ... }
// creates a highlight, deletes one the caller marked, or records a
// share (WhatsApp, TikTok caption copy, or copied link).
// Server only (service-role key). Needs giinmeet_parity_highlights.sql:
// without the meeting_highlights table the route answers NOT_CONFIGURED
// instead of pretending the highlight was saved. A highlight is a
// marked moment (meeting, time into the meeting, note), not a video
// clip: no clip file is created here, cloud recording is blocked.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, cleanText, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const TAG = 'Highlights';
const NOT_CONFIGURED = 'Highlights need the database setup first (run giinmeet_parity_highlights.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

const toHighlight = (row: any): any => ({
  id: row.id,
  meetingId: row.meeting_id || '',
  meetingTitle: row.meeting_title || '',
  note: row.note || '',
  markedBy: row.created_by || '',
  markedByName: row.marked_by_name || '',
  timestampSeconds: row.timestamp_seconds || 0,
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
    const limited = checkRateLimit(req, 'highlights-list', 60, 60 * 1000);
    if (limited) return limited;
    const { admin, user, misconfigured } = await requireCaller(req, {});
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to open your highlights.', 401);
    const { data, error } = await admin.from('meeting_highlights').select('*').eq('created_by', user.id).order('created_at', { ascending: false }).limit(200);
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, highlights: (data || []).map(toHighlight) });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'highlights-write', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const { admin, user, misconfigured } = await requireCaller(req, body);
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to save a highlight.', 401);
    const action = String(body.action || 'create');

    if (action === 'delete') {
      const highlightId = typeof body.highlightId === 'string' ? body.highlightId : '';
      if (!highlightId) return errorWithSecurity('BAD_REQUEST', 'A highlight id is needed to delete it.', 400);
      const { error } = await admin.from('meeting_highlights').delete().eq('id', highlightId).eq('created_by', user.id);
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, deleted: true });
    }

    if (action === 'share') {
      const highlightId = typeof body.highlightId === 'string' ? body.highlightId : '';
      const destination = String(body.destination || '');
      if (!highlightId) return errorWithSecurity('BAD_REQUEST', 'A highlight id is needed to record a share.', 400);
      if (!['whatsapp', 'tiktok', 'copy-link'].includes(destination)) return errorWithSecurity('BAD_REQUEST', 'That share destination is not known.', 400);
      const { data: owned } = await admin.from('meeting_highlights').select('id').eq('id', highlightId).eq('created_by', user.id).maybeSingle();
      if (!owned) return errorWithSecurity('NOT_FOUND', 'That highlight was not found.', 404);
      const { error } = await admin.from('highlight_shares').insert([{ highlight_id: highlightId, shared_by: user.id, destination }]);
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, shared: true });
    }

    if (action !== 'create') return errorWithSecurity('BAD_REQUEST', 'That highlight action is not known.', 400);
    const highlight = body.highlight as Record<string, unknown> | undefined;
    const meetingId = cleanText(highlight?.meetingId, 200);
    if (!meetingId) return errorWithSecurity('BAD_REQUEST', 'A highlight needs a meeting.', 400);
    const row: Record<string, unknown> = {
      created_by: user.id,
      meeting_id: meetingId,
      meeting_title: cleanText(highlight?.meetingTitle, 200),
      note: cleanText(highlight?.note, 500),
      marked_by_name: cleanText(highlight?.markedByName, 200),
      timestamp_seconds: Math.max(0, Math.min(86400, parseInt(String(highlight?.timestampSeconds || 0), 10) || 0)),
    };
    if (typeof highlight?.id === 'string' && /^[0-9a-f-]{36}$/i.test(highlight.id)) row.id = highlight.id;
    const { data, error } = await admin.from('meeting_highlights').insert([row]).select('*').maybeSingle();
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, highlight: toHighlight(data) }, 201);
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
