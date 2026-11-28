// Phase 7 (E14), the versioned public API: /api/v1/meetings.
//
// Same key auth as /api/public-api/meetings (the x-api-key header,
// verified against the stored SHA-256 hash, never logged, never
// returned), same rate limits (60 reads a minute, 30 creates a
// minute, per calling IP), plus the paid gate enforced on EVERY
// call: the key owner's tier must be Pro or Enterprise
// (canCallerUseDeveloperApi, the same gate as creating keys in the
// Developer panel). A Free key answers 403 UPGRADE_REQUIRED instead
// of a meeting. Keys are created and revoked in the dashboard, in
// the Developer section; revoking takes effect immediately.
//
// GET  /api/v1/meetings
//   -> the key owner's meetings, newest first (50 max), each with
//      a join_url.
// POST /api/v1/meetings { title, time, duration?, require_waiting_room?, passcode?, organisation_id? }
//   -> 201 { meeting } with the join link. Fires the meeting.created
//      webhook for the key owner, and a Slack notice when the meeting
//      carries an organisation with a Slack integration.
//      organisation_id is optional and must be an organisation the
//      caller owns or administers; anyone else's id is refused.
// Full documentation: docs/API.md.
import { NextRequest } from 'next/server';
import {
  authenticateApiKey,
  callerOwnsOrAdminsOrg,
  checkRateLimit,
  createMeetingForOwner,
  errorWithSecurity,
  getAdminClient,
  internalError,
  isUuid,
  jsonWithSecurity,
  listMeetingsForOwner,
  readJsonBody,
} from '../../_lib/publicMeetings';
import { canCallerUseDeveloperApi } from '../../_lib/security';

const UPGRADE_MESSAGE = 'The API is a Pro feature. Upgrade your plan to use the API.';

/** The v1 paid gate: Pro or Enterprise only, checked server-side on
 *  the key owner's profile, so hiding the Developer panel is never
 *  the only defence. Fail closed: any lookup problem denies. */
async function enforcePaidTier(admin: any, ownerId: string) {
  const allowed = await canCallerUseDeveloperApi(admin, ownerId);
  if (!allowed) {
    return errorWithSecurity('UPGRADE_REQUIRED', UPGRADE_MESSAGE, 403);
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'v1-meetings', 60, 60 * 1000);
    if (limited) return limited;
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const auth = await authenticateApiKey(req, admin);
    if ('error' in auth) return auth.error;
    const gate = await enforcePaidTier(admin, auth.ownerId);
    if (gate) return gate;
    const listed = await listMeetingsForOwner(admin, auth.ownerId, req.nextUrl.origin);
    if ('error' in listed) return listed.error;
    return jsonWithSecurity({ ok: true, meetings: listed.meetings });
  } catch (err) {
    return internalError('Public API v1 Meetings', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'v1-meetings', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const auth = await authenticateApiKey(req, admin);
    if ('error' in auth) return auth.error;
    const gate = await enforcePaidTier(admin, auth.ownerId);
    if (gate) return gate;
    const organisationId =
      typeof body.organisation_id === 'string' && body.organisation_id.trim()
        ? body.organisation_id.trim()
        : null;
    if (organisationId) {
      if (!isUuid(organisationId)) {
        return errorWithSecurity('BAD_REQUEST', 'organisation_id must be a valid organisation id.', 400);
      }
      if (!(await callerOwnsOrAdminsOrg(admin, auth.ownerId, organisationId))) {
        return errorWithSecurity('FORBIDDEN', 'That organisation is not yours. Only its owner or an admin can create meetings for it through the API.', 403);
      }
    }
    const created = await createMeetingForOwner(admin, auth.ownerId, body, req.nextUrl.origin, organisationId);
    if ('error' in created) return created.error;
    const response: Record<string, unknown> = { ok: true, meeting: created.meeting };
    if (organisationId && !created.organisationStored) {
      // Honest warning, not a failure: the meeting exists, but the
      // organisation link (and with it any Slack notice) needs the
      // meetings.organisation_id column set up first.
      response.warning =
        'The meeting was created, but the organisation was not stored: the meetings.organisation_id column is not set up yet, so no Slack notice will go out for it.';
    }
    return jsonWithSecurity(response, 201);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError('Public API v1 Meetings', err);
  }
}
