// Phase 7 (E10), per-meeting certificate switch.
//
// POST { meetingId, enabled, accessToken }, host only. Turns
// attendance certificates on or off for one meeting. When the
// Phase 7 SQL has not run yet the column does not exist and the route
// answers NOT_CONFIGURED honestly instead of pretending the change
// was saved.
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
} from '../../../_lib/security';
import { isHost } from '../../../_lib/meetingAccess';

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-certificates-settings', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = typeof body?.meetingId === 'string' ? body.meetingId : '';
    const accessToken = typeof body?.accessToken === 'string' ? body.accessToken : undefined;
    const enabled = body?.enabled === true;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, accessToken);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to change certificate settings.', 401);
    }
    if (!(await isHost(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'Only the host can change certificate settings for a meeting.', 403);
    }
    const { error } = await admin
      .from('meetings')
      .update({ certificates_enabled: enabled })
      .eq('id', meetingId);
    if (error) {
      const msg = String((error as any)?.message || '');
      if (msg.includes('certificates_enabled')) {
        return jsonWithSecurity({
          ok: false,
          reason: 'NOT_CONFIGURED',
          message: 'Certificates need the Phase 7 database setup first (run giinmeet_phase7_e10_certificates.sql).',
        });
      }
      return errorWithSecurity('BAD_REQUEST', 'That change could not be saved.', 400);
    }
    return jsonWithSecurity({ ok: true, certificatesEnabled: enabled });
  } catch (err) {
    return internalError('Meeting Certificate Settings API', err);
  }
}
