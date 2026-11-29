// Parity Wave D, New 32: mark a lesson complete.
// POST { accessToken, lessonId } records one lesson_progress row for
// the caller (upsert on lesson_id + user_id, so a second tap never
// duplicates). Needs giinmeet_parity_learning.sql.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody,
} from '../../_lib/security';

const TAG = 'LessonComplete';
const NOT_CONFIGURED = 'Lessons need the database setup first (run giinmeet_parity_learning.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'lesson-complete', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to mark a lesson complete.', 401);
    const lessonId = body.lessonId as string | undefined;
    if (!lessonId || typeof lessonId !== 'string') return errorWithSecurity('BAD_REQUEST', 'lessonId is required.', 400);
    const { error } = await admin.from('lesson_progress').upsert(
      [{ lesson_id: lessonId, user_id: user.id, completed_at: new Date().toISOString() }],
      { onConflict: 'lesson_id,user_id' },
    );
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
