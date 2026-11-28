// Phase 7 (E14), one meeting over the versioned public API.
//
// GET    /api/v1/meetings/{id}
//   -> the key owner's meeting, with its join_url. A meeting that
//      belongs to someone else answers the same as one that does not
//      exist (404), so keys cannot probe other accounts.
// DELETE /api/v1/meetings/{id}
//   -> cancels a SCHEDULED meeting (status becomes 'Cancelled').
//      A meeting already In Progress or Completed cannot be
//      cancelled this way and answers 409. Cancelling sends no
//      webhook: there is no meeting.cancelled event, and inventing
//      one (or reusing meeting.ended for a meeting that never ran)
//      would lie to receivers.
// Same key auth, rate limits and Pro-or-Enterprise paid gate as
// /api/v1/meetings. Full documentation: docs/API.md.
import { NextRequest } from 'next/server';
import {
  authenticateApiKey,
  checkRateLimit,
  errorWithSecurity,
  getAdminClient,
  getMeetingForOwner,
  internalError,
  isUuid,
  jsonWithSecurity,
  publicMeetingJson,
} from '../../../_lib/publicMeetings';
import { canCallerUseDeveloperApi } from '../../../_lib/security';

const UPGRADE_MESSAGE = 'The API is a Pro feature. Upgrade your plan to use the API.';

async function enforcePaidTier(admin: any, ownerId: string) {
  const allowed = await canCallerUseDeveloperApi(admin, ownerId);
  if (!allowed) {
    return errorWithSecurity('UPGRADE_REQUIRED', UPGRADE_MESSAGE, 403);
  }
  return null;
}

async function loadOwnedMeeting(req: NextRequest, id: string) {
  const admin = getAdminClient();
  if (!admin) {
    return { error: errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500) };
  }
  const auth = await authenticateApiKey(req, admin);
  if ('error' in auth) return { error: auth.error };
  const gate = await enforcePaidTier(admin, auth.ownerId);
  if (gate) return { error: gate };
  if (!isUuid(id)) {
    return { error: errorWithSecurity('BAD_REQUEST', 'That meeting id is not valid.', 400) };
  }
  const meeting = await getMeetingForOwner(admin, auth.ownerId, id);
  if (!meeting) {
    return { error: errorWithSecurity('NOT_FOUND', 'That meeting could not be found.', 404) };
  }
  return { admin, meeting };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const limited = checkRateLimit(req, 'v1-meetings-get', 60, 60 * 1000);
    if (limited) return limited;
    const { id } = await params;
    const loaded = await loadOwnedMeeting(req, id);
    if ('error' in loaded) return loaded.error;
    return jsonWithSecurity({ ok: true, meeting: publicMeetingJson(loaded.meeting, req.nextUrl.origin) });
  } catch (err) {
    return internalError('Public API v1 Meeting', err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const limited = checkRateLimit(req, 'v1-meetings-delete', 30, 60 * 1000);
    if (limited) return limited;
    const { id } = await params;
    const loaded = await loadOwnedMeeting(req, id);
    if ('error' in loaded) return loaded.error;
    const { admin, meeting } = loaded;
    if ((meeting as any).status !== 'Scheduled') {
      return errorWithSecurity(
        'CONFLICT',
        `Only a scheduled meeting can be cancelled. This meeting is ${(meeting as any).status}.`,
        409,
      );
    }
    const { error } = await admin
      .from('meetings')
      .update({ status: 'Cancelled' })
      .eq('id', id);
    if (error) {
      return errorWithSecurity('DB_ERROR', 'Could not cancel the meeting.', 500);
    }
    return jsonWithSecurity({
      ok: true,
      meeting: publicMeetingJson({ ...(meeting as any), status: 'Cancelled' }, req.nextUrl.origin),
    });
  } catch (err) {
    return internalError('Public API v1 Meeting', err);
  }
}
