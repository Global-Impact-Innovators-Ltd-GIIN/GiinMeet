// Parity Wave D, New 33: mark a submission.
// POST { accessToken, submissionId, assignmentId, scores, feedback,
// total } saves one score per rubric row plus the total and the
// feedback. Only the assignment owner can mark. Needs
// giinmeet_parity_learning.sql.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, cleanText, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody,
} from '../../_lib/security';

const TAG = 'AssignmentMark';
const NOT_CONFIGURED = 'Assignments need the database setup first (run giinmeet_parity_learning.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'assignment-mark', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to mark a submission.', 401);
    const submissionId = body.submissionId as string | undefined;
    const assignmentId = body.assignmentId as string | undefined;
    if (!submissionId || !assignmentId) return errorWithSecurity('BAD_REQUEST', 'submissionId and assignmentId are required.', 400);
    const { data: assignment, error: assignmentError } = await admin.from('assignments').select('id,owner_id,rubric').eq('id', assignmentId).maybeSingle();
    if (assignmentError) {
      if (isMissingTable(assignmentError)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, assignmentError);
    }
    if (!assignment || (assignment as any).owner_id !== user.id) {
      return errorWithSecurity('FORBIDDEN', 'Only the teacher who set the assignment can mark it.', 403);
    }
    const rubric = Array.isArray((assignment as any).rubric) ? (assignment as any).rubric : [];
    const maxById = new Map<string, number>(rubric.map((c: any) => [String(c?.id), Math.max(0, parseInt(String(c?.marks || 0), 10) || 0)]));
    const scores = Array.isArray(body.scores) ? body.scores : [];
    const cleanScores = scores
      .map((s: any) => ({
        criterionId: String(s?.criterionId || ''),
        marks: Math.max(0, Math.min(maxById.get(String(s?.criterionId || '')) ?? 0, parseInt(String(s?.marks || 0), 10) || 0)),
      }))
      .filter((s) => s.criterionId);
    const total = cleanScores.reduce((sum, s) => sum + s.marks, 0);
    const feedback = cleanText(body.feedback, 2000);
    const { error: scoreError } = await admin.from('submission_scores').upsert(
      cleanScores.map((s) => ({ submission_id: submissionId, criterion_id: s.criterionId, marks: s.marks })),
      { onConflict: 'submission_id,criterion_id' },
    );
    if (scoreError) {
      if (isMissingTable(scoreError)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, scoreError);
    }
    const { error: updateError } = await admin.from('assignment_submissions')
      .update({ score: total, feedback })
      .eq('id', submissionId)
      .eq('assignment_id', assignmentId);
    if (updateError) {
      if (isMissingTable(updateError)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, updateError);
    }
    return jsonWithSecurity({ ok: true, total });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
