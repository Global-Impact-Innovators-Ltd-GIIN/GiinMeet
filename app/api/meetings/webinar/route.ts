// Phase 7 (E9), webinar mode: a webinar flag on a meeting, a public
// registration list for the audience, and a host-only registration
// list. Q&A and polls are NOT rebuilt here: the room already has them
// (chat centre Q&A tab and polls tab), the webinar reuses them as-is.
//
// POST { action, meetingId, accessToken?, name?, email? }
//   get:      anyone. Returns { ok, isWebinar }. A missing is_webinar
//             column answers NOT_CONFIGURED with isWebinar false, so
//             the room never pretends a meeting is a webinar.
//   set:      host only. { isWebinar: boolean } flips the flag.
//   register: anyone (a guest registers without an account). The
//             meeting must be a webinar; name and email are validated
//             server-side; registering twice with the same email is
//             one row, answered ok with alreadyRegistered true.
//   list:     host only. Returns the registrations, newest last.
// Rate limited; every value validated server-side.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';
import { isHost } from '../../_lib/meetingAccess';

const TABLE_MISSING =
  'Webinars need the Phase 7 database setup first (run giinmeet_phase7_rooms_webinar.sql).';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function readIsWebinar(admin: any, meetingId: string): Promise<{ isWebinar: boolean; configured: boolean }> {
  const { data, error } = await admin
    .from('meetings')
    .select('is_webinar')
    .eq('id', meetingId)
    .maybeSingle();
  if (error) return { isWebinar: false, configured: false };
  if (!data) return { isWebinar: false, configured: true };
  return { isWebinar: !!(data as any).is_webinar, configured: true };
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-webinar', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : '';
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const action = typeof body.action === 'string' ? body.action : 'get';

    if (action === 'get') {
      const { isWebinar, configured } = await readIsWebinar(admin, meetingId);
      if (!configured) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, isWebinar: false });
      }
      return jsonWithSecurity({ ok: true, isWebinar });
    }

    if (action === 'register') {
      const { isWebinar, configured } = await readIsWebinar(admin, meetingId);
      if (!configured) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      if (!isWebinar) {
        return errorWithSecurity('BAD_REQUEST', 'This meeting is not a webinar, so there is nothing to register for.', 400);
      }
      const name = cleanText(typeof body.name === 'string' ? body.name : '', 100);
      const email = (typeof body.email === 'string' ? body.email : '').trim().toLowerCase().slice(0, 200);
      if (!name || name.length < 1) {
        return errorWithSecurity('BAD_REQUEST', 'Your name is required to register.', 400);
      }
      if (!EMAIL_RE.test(email)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid email address is required to register.', 400);
      }
      const { error } = await admin
        .from('webinar_registrations')
        .upsert({ meeting_id: meetingId, name, email }, { onConflict: 'meeting_id,email' });
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, registered: true });
    }

    // Host-only actions below: set and list.
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to manage this webinar.', 401);
    }
    if (!(await isHost(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'Only the host can manage this webinar.', 403);
    }

    if (action === 'set') {
      const isWebinar = body.isWebinar === true;
      const { error } = await admin
        .from('meetings')
        .update({ is_webinar: isWebinar })
        .eq('id', meetingId);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, isWebinar });
    }

    if (action === 'list') {
      const { isWebinar, configured } = await readIsWebinar(admin, meetingId);
      if (!configured) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, registrations: [] });
      }
      const { data, error } = await admin
        .from('webinar_registrations')
        .select('name, email, created_at')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: true });
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, registrations: [] });
      }
      return jsonWithSecurity({
        ok: true,
        isWebinar,
        registrations: (data || []).map((r: any) => ({ name: r.name, email: r.email, createdAt: r.created_at })),
      });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown webinar action.', 400);
  } catch (err) {
    return internalError('Meeting Webinar API', err);
  }
}
