// Parity Wave D, New 33: hand in an assignment.
// POST { accessToken, submission } stores one submission for any
// signed-in user. The assignment must exist. Needs
// giinmeet_parity_learning.sql.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, cleanText, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody,
} from '../../_lib/security';

const TAG = 'AssignmentSubmit';
const NOT_CONFIGURED = 'Assignments need the database setup first (run giinmeet_parity_learning.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'assignment-submit', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to hand in an assignment.', 401);
    const s = body.submission as Record<string, unknown> | undefined;
    const assignmentId = s?.assignmentId as string | undefined;
    if (!assignmentId || typeof assignmentId !== 'string') return errorWithSecurity('BAD_REQUEST', 'assignmentId is required.', 400);
    const { data: assignment, error: assignmentError } = await admin.from('assignments').select('id,due_at,allow_late').eq('id', assignmentId).maybeSingle();
    if (assignmentError) {
      if (isMissingTable(assignmentError)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, assignmentError);
    }
    if (!assignment) return errorWithSecurity('BAD_REQUEST', 'That assignment does not exist.', 400);
    const due = (assignment as any).due_at ? new Date((assignment as any).due_at).getTime() : NaN;
    const late = Number.isFinite(due) && Date.now() > due;
    const row: Record<string, unknown> = {
      assignment_id: assignmentId,
      student_name: cleanText(s?.studentName, 200) || user.email || 'Student',
      submitted_at: new Date().toISOString(),
      format: cleanText(s?.format, 50) || 'Files',
      pages: cleanText(s?.pages, 50),
      text: cleanText(s?.text, 5000),
      file_name: cleanText(s?.fileName, 200),
      late,
      score: null,
      feedback: '',
    };
    if (typeof s?.id === 'string' && /^[0-9a-f-]{36}$/i.test(s.id)) row.id = s.id;
    const { data, error } = await admin.from('assignment_submissions').insert([row]).select('*').maybeSingle();
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, submission: data }, 201);
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
