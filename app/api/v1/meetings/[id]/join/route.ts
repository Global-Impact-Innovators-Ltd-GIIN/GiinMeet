// Phase 7 (E14), the join link for one meeting over the versioned
// public API.
//
// GET /api/v1/meetings/{id}/join
//   -> { ok, join_url, meeting: { id, title, time, status } } for
//      the key owner's meeting. A meeting that belongs to someone
//      else answers the same as one that does not exist (404), so
//      keys cannot probe other accounts. The link itself is the
//      normal GiinMeet join link; it does not bypass the waiting
//      room or the passcode, it only hands the caller the URL.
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
} from '../../../../_lib/publicMeetings';
import { canCallerUseDeveloperApi } from '../../../../_lib/security';

const UPGRADE_MESSAGE = 'The API is a Pro feature. Upgrade your plan to use the API.';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const limited = checkRateLimit(req, 'v1-meetings-join', 60, 60 * 1000);
    if (limited) return limited;
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const auth = await authenticateApiKey(req, admin);
    if ('error' in auth) return auth.error;
    const allowed = await canCallerUseDeveloperApi(admin, auth.ownerId);
    if (!allowed) {
      return errorWithSecurity('UPGRADE_REQUIRED', UPGRADE_MESSAGE, 403);
    }
    const { id } = await params;
    if (!isUuid(id)) {
      return errorWithSecurity('BAD_REQUEST', 'That meeting id is not valid.', 400);
    }
    const meeting = await getMeetingForOwner(admin, auth.ownerId, id);
    if (!meeting) {
      return errorWithSecurity('NOT_FOUND', 'That meeting could not be found.', 404);
    }
    return jsonWithSecurity({
      ok: true,
      join_url: `${req.nextUrl.origin}/#/join?id=${(meeting as any).id}`,
      meeting: {
        id: (meeting as any).id,
        title: (meeting as any).title,
        time: (meeting as any).time,
        status: (meeting as any).status,
      },
    });
  } catch (err) {
    return internalError('Public API v1 Meeting Join', err);
  }
}
