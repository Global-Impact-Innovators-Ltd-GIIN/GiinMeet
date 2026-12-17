// Phase 6 (D8), plain meeting minutes from the transcript.
//
// GET ?meetingId=...
//   Host or admitted participant only. Returns the stored minutes
//   (null when none were generated yet).
// POST { meetingId, accessToken }
//   Host only. Builds the minutes from the saved transcript with the
//   shared plain builder (src/utils/plainMinutes): quotes only, no AI,
//   no rewriting, and no decision is ever invented. A meeting with no
//   saved transcript gets an honest NO_TRANSCRIPT answer, not empty
//   minutes. Regenerating overwrites the stored copy, so minutes can
//   be rebuilt after a late transcript save.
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
} from '../../_lib/security';
import { isHost, isHostOrAdmitted } from '../../_lib/meetingAccess';
import { buildPlainMinutes } from '../../../../src/utils/plainMinutes';
import { bearerToken } from '../../_lib/bearer';

const TABLE_MISSING =
  'Minutes need the Phase 6 database setup first (run giinmeet_phase6_d1_d8.sql).';

function toMinutes(row: any) {
  if (!row) return null;
  return {
    minutesText: row.minutes_text || '',
    sections: row.sections || [],
    decisions: row.decisions || [],
    keyLines: row.key_lines || [],
    sourceLineCount: row.source_line_count || 0,
    sourceUpdatedAt: row.source_updated_at || null,
    generatedAt: row.generated_at || null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-minutes', 60, 60 * 1000);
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
      .from('meeting_minutes')
      .select('minutes_text, sections, decisions, key_lines, source_line_count, source_updated_at, generated_at')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (error) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, minutes: null });
    }
    return jsonWithSecurity({ ok: true, minutes: toMinutes(data) });
  } catch (err) {
    return internalError('Meeting Minutes API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-minutes', 30, 60 * 1000);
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
      return errorWithSecurity('UNAUTHORIZED', 'Only the meeting host can generate the minutes.', 401);
    }
    if (!(await isHost(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'Only the meeting host can generate the minutes.', 403);
    }
    const { data: transcript, error: transcriptError } = await admin
      .from('meeting_transcripts')
      .select('lines, line_count, updated_at')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (transcriptError || !transcript || !Array.isArray((transcript as any).lines) || (transcript as any).lines.length === 0) {
      return jsonWithSecurity({
        ok: false,
        reason: 'NO_TRANSCRIPT',
        message: 'There is no saved transcript for this meeting yet, so there are no minutes to write. Minutes appear once captions were on and the transcript was saved.',
      });
    }
    const minutes = buildPlainMinutes((transcript as any).lines);
    const { data, error } = await admin
      .from('meeting_minutes')
      .upsert(
        {
          meeting_id: meetingId,
          minutes_text: minutes.minutesText,
          sections: minutes.sections,
          decisions: minutes.decisions,
          key_lines: minutes.keyLines,
          source_line_count: minutes.sourceLineCount,
          source_updated_at: (transcript as any).updated_at || null,
          generated_by: user.id,
          generated_at: minutes.generatedAt,
          updated_at: minutes.generatedAt,
        },
        { onConflict: 'meeting_id' },
      )
      .select('minutes_text, sections, decisions, key_lines, source_line_count, source_updated_at, generated_at')
      .maybeSingle();
    if (error || !data) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    return jsonWithSecurity({ ok: true, minutes: toMinutes(data) });
  } catch (err) {
    return internalError('Meeting Minutes API', err);
  }
}
