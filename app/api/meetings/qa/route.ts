// Phase 6 (D1), questions asked in a meeting, saved with the record.
//
// Q and A used to live only in the meeting room (broadcast, never
// stored), so after the meeting there was nothing to show in a recap.
// The host's browser saves the room's question list when the meeting
// ends (fire-and-forget, a missing table never blocks the end); this
// route is the durable copy.
//
// POST { meetingId, accessToken, questions: [{ id, text, author,
//   upvotes, answered, createdAt }] }
//   Host only. Replaces the stored list for the meeting, so a second
//   end never duplicates a question.
// GET ?meetingId=...
//   Host or admitted participant only. Returns the stored questions
//   in the order they were asked.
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
import { isHost, isHostOrAdmitted } from '../../_lib/meetingAccess';
import { bearerToken } from '../../_lib/bearer';

const TABLE_MISSING =
  'Questions need the Phase 6 database setup first (run giinmeet_phase6_d1_d8.sql).';

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-qa', 60, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    const accessToken = bearerToken(req) || undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, accessToken);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to read this meeting record.', 401);
    }
    if (!(await isHostOrAdmitted(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'You cannot read this meeting record.', 403);
    }
    const { data, error } = await admin
      .from('meeting_qa_questions')
      .select('question_id, text, author, upvotes, answered, asked_at')
      .eq('meeting_id', meetingId)
      .order('asked_at', { ascending: true });
    if (error) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, questions: [] });
    }
    return jsonWithSecurity({
      ok: true,
      questions: (data || []).map((q: any) => ({
        id: q.question_id,
        text: q.text,
        author: q.author,
        upvotes: q.upvotes || 0,
        answered: !!q.answered,
        askedAt: q.asked_at,
      })),
    });
  } catch (err) {
    return internalError('Meeting Q&A API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-qa', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Only the meeting host can save the questions.', 401);
    }
    if (!(await isHost(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'Only the meeting host can save the questions.', 403);
    }
    const raw = Array.isArray(body.questions) ? body.questions : [];
    const clean = raw
      .filter((q: any) => q && typeof q.text === 'string' && q.text.trim().length > 0)
      .slice(0, 200)
      .map((q: any) => ({
        meeting_id: meetingId,
        question_id: typeof q.id === 'string' && q.id ? q.id.slice(0, 64) : `q-${Math.random().toString(36).slice(2, 10)}`,
        text: cleanText(q.text, 2000),
        author: typeof q.author === 'string' && q.author.trim() ? q.author.slice(0, 120) : 'Guest',
        upvotes: typeof q.upvotes === 'number' && Number.isFinite(q.upvotes) ? Math.max(0, Math.floor(q.upvotes)) : 0,
        answered: !!q.answered,
        asked_at: typeof q.createdAt === 'number' ? new Date(q.createdAt).toISOString() : null,
      }));
    const { error: deleteError } = await admin
      .from('meeting_qa_questions')
      .delete()
      .eq('meeting_id', meetingId);
    if (deleteError) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    if (clean.length > 0) {
      const { error } = await admin.from('meeting_qa_questions').insert(clean);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    return jsonWithSecurity({ ok: true, saved: clean.length });
  } catch (err) {
    return internalError('Meeting Q&A API', err);
  }
}
