// Phase D (42), the public API: other apps create GiinMeet meetings.
//
// Auth: the `x-api-key` header, verified server-side against the
// stored SHA-256 hash (see app/api/_lib/phaseD.ts). The key is never
// in client code: it lives in the calling app's server, and this
// route never returns one. Rate limit: 30 requests per minute per
// calling IP, plus the key itself is the account, so a leaked key can
// be revoked and stops working at once.
//
// POST /api/public-api/meetings { title, time, duration?, require_waiting_room?, passcode? }
//   -> 201 { meeting } with the join link. Fires the meeting.created
//      webhook for the key owner.
// GET /api/public-api/meetings
//   -> the key owner's meetings, newest first (50 max).
// Full documentation: docs/API.md.
//
// Phase 7 (E14): the meeting logic itself lives in
// app/api/_lib/publicMeetings.ts now, shared with the versioned
// /api/v1/meetings routes. This route's behaviour is unchanged: no
// per-call paid gate here (key creation is gated instead), same
// rate limits, same fields.
import { NextRequest } from 'next/server';
import {
  authenticateApiKey,
  checkRateLimit,
  createMeetingForOwner,
  errorWithSecurity,
  getAdminClient,
  internalError,
  jsonWithSecurity,
  listMeetingsForOwner,
  readJsonBody,
} from '../../_lib/publicMeetings';

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'public-api-meetings', 60, 60 * 1000);
    if (limited) return limited;
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const auth = await authenticateApiKey(req, admin);
    if ('error' in auth) return auth.error;
    const listed = await listMeetingsForOwner(admin, auth.ownerId, req.nextUrl.origin);
    if ('error' in listed) return listed.error;
    return jsonWithSecurity({ ok: true, meetings: listed.meetings });
  } catch (err) {
    return internalError('Public API Meetings', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'public-api-meetings', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const auth = await authenticateApiKey(req, admin);
    if ('error' in auth) return auth.error;
    const created = await createMeetingForOwner(admin, auth.ownerId, body, req.nextUrl.origin);
    if ('error' in created) return created.error;
    return jsonWithSecurity({ ok: true, meeting: created.meeting }, 201);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError('Public API Meetings', err);
  }
}
