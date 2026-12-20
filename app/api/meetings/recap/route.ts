// Phase 6 (D1), meeting recap.
//
// GET ?meetingId=...
//   Host or admitted participant only. Pulls together the pieces that
//   already exist for the meeting, nothing is rebuilt and nothing new
//   is stored: the recording link (a local recording registered with
//   the meeting, GiinMeet has no cloud recording), the transcript,
//   attendance, the questions that were asked, the saved chat, the
//   polls, and the plain minutes. Every section carries its own
//   availability flag, so a missing table or an empty record shows as
//   an honest gap instead of a blank recap.
// POST { meetingId, accessToken, extraEmails?: string[] }
//   Host only. Emails the recap text to everyone who was in the
//   meeting (host + signed-in participants, resolved to profile
//   emails server-side) plus any extra addresses the host adds. Sent
//   directly with the mailer, like the follow-up: with no Resend key
//   configured it answers NO_RESEND_CONFIG and nothing is sent.
//   Rate limited (5 sends per meeting per hour). The only link in the
//   email is the GiinMeet dashboard.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isEmail,
  isUuid,
  jsonWithSecurity,
  rateLimit,
  readJsonBody,
} from '../../_lib/security';
import { isHost, isHostOrAdmitted } from '../../_lib/meetingAccess';
import { sendMail } from '../../../../src/utils/mailer';
import { buildRecapText } from '../../../../src/utils/meetingRecap';
import type { RecapData } from '../../../../src/utils/meetingRecap';
import { bearerToken } from '../../_lib/bearer';

const APP_ORIGIN = 'https://giinmeet.nimdaukus.com';

async function loadRecap(admin: any, meetingId: string): Promise<RecapData | null> {
  const { data: meeting } = await admin
    .from('meetings')
    .select('id, title, time, status, agenda_items')
    .eq('id', meetingId)
    .maybeSingle();
  if (!meeting) return null;

  let transcriptLineCount = 0;
  let transcriptAvailable = false;
  try {
    const { data, error } = await admin
      .from('meeting_transcripts')
      .select('line_count')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (!error && data) {
      transcriptAvailable = true;
      transcriptLineCount = (data as any).line_count || 0;
    }
  } catch (e) { /* table missing: the recap says so */ }

  let attendance: RecapData['attendance'] = [];
  let attendanceAvailable = false;
  try {
    const { data, error } = await admin
      .from('meeting_attendance')
      .select('name, joined_at, left_at, is_late')
      .eq('meeting_id', meetingId)
      .order('joined_at', { ascending: true });
    if (!error && data) {
      attendanceAvailable = true;
      attendance = (data as any[]).map((r) => ({
        name: String(r.name || 'Guest'),
        joinedAt: r.joined_at || null,
        leftAt: r.left_at || null,
        isLate: !!r.is_late,
      }));
    }
  } catch (e) { /* table missing: the recap says so */ }

  let questions: RecapData['questions'] = [];
  let questionsAvailable = false;
  try {
    const { data, error } = await admin
      .from('meeting_qa_questions')
      .select('text, author, upvotes, answered, asked_at')
      .eq('meeting_id', meetingId)
      .order('asked_at', { ascending: true });
    if (!error && data) {
      questionsAvailable = true;
      questions = (data as any[]).map((q) => ({
        text: String(q.text || ''),
        author: String(q.author || 'Guest'),
        upvotes: q.upvotes || 0,
        answered: !!q.answered,
        askedAt: q.asked_at || null,
      }));
    }
  } catch (e) { /* table missing: the recap says so */ }

  let savedChatMessageCount = 0;
  let savedChatAvailable = false;
  try {
    const { data: saved, error: savedError } = await admin
      .from('meeting_saved_chats')
      .select('message_count')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (!savedError && saved) {
      savedChatAvailable = true;
      savedChatMessageCount = (saved as any).message_count || 0;
    } else {
      const { data: messages, error: messagesError } = await admin
        .from('messages')
        .select('id')
        .eq('thread_id', meetingId);
      if (!messagesError && messages) {
        savedChatAvailable = messages.length > 0;
        savedChatMessageCount = messages.length;
      }
    }
  } catch (e) { /* chat unavailable: the recap says so */ }

  let recordings: RecapData['recordings'] = [];
  try {
    const { data, error } = await admin
      .from('meeting_files')
      .select('name, url, note')
      .eq('meeting_id', meetingId)
      .eq('kind', 'local-recording');
    if (!error && data) {
      recordings = (data as any[]).map((f) => ({
        name: String(f.name || ''),
        url: f.url || null,
        note: f.note || null,
      }));
    }
  } catch (e) { /* files unavailable */ }

  let polls: RecapData['polls'] = [];
  let pollsAvailable = false;
  try {
    const { data, error } = await admin
      .from('meeting_polls')
      .select('question, options, is_closed')
      .eq('meeting_id', meetingId)
      .order('created_at', { ascending: true });
    if (!error && data) {
      pollsAvailable = true;
      polls = (data as any[]).map((p) => ({
        question: String(p.question || ''),
        options: Array.isArray(p.options) ? p.options.map((o: any) => String(o)) : [],
        isClosed: !!p.is_closed,
      }));
    }
  } catch (e) { /* polls unavailable */ }

  let minutesAvailable = false;
  let minutesGeneratedAt: string | null = null;
  let minutesSourceLines = 0;
  try {
    const { data, error } = await admin
      .from('meeting_minutes')
      .select('generated_at, source_line_count')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (!error && data) {
      minutesAvailable = true;
      minutesGeneratedAt = (data as any).generated_at || null;
      minutesSourceLines = (data as any).source_line_count || 0;
    }
  } catch (e) { /* minutes unavailable */ }

  let summaryAvailable = false;
  try {
    const { data, error } = await admin
      .from('meeting_summaries')
      .select('id')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (!error && data) summaryAvailable = true;
  } catch (e) { /* summary unavailable */ }

  return {
    meeting: {
      id: (meeting as any).id,
      title: (meeting as any).title || 'Meeting',
      time: (meeting as any).time || null,
      status: (meeting as any).status || null,
    },
    recordings,
    transcriptLineCount,
    transcriptAvailable,
    attendance,
    attendanceAvailable,
    questions,
    questionsAvailable,
    savedChatMessageCount,
    savedChatAvailable,
    polls,
    pollsAvailable,
    minutesAvailable,
    minutesGeneratedAt,
    minutesSourceLines,
    summaryAvailable,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-recap', 60, 60 * 1000);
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
    const recap = await loadRecap(admin, meetingId);
    if (!recap) {
      return errorWithSecurity('NOT_FOUND', 'The meeting could not be found.', 404);
    }
    return jsonWithSecurity({ ok: true, recap });
  } catch (err) {
    return internalError('Meeting Recap API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-recap', 30, 60 * 1000);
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
      return errorWithSecurity('UNAUTHORIZED', 'Only the meeting host can send the recap.', 401);
    }
    const { data: meeting } = await admin
      .from('meetings')
      .select('id, admin_id, user_id, title, time')
      .eq('id', meetingId)
      .maybeSingle();
    if (!meeting) {
      return errorWithSecurity('NOT_FOUND', 'The meeting could not be found.', 404);
    }
    const hostId = (meeting as any).admin_id || (meeting as any).user_id;
    if (hostId !== user.id) {
      return errorWithSecurity('FORBIDDEN', 'Only the meeting host can send the recap.', 403);
    }
    const sendLimit = rateLimit(`recap:${meetingId}`, 5, 60 * 60 * 1000);
    if (!sendLimit.allowed) {
      return errorWithSecurity(
        'RATE_LIMITED',
        'The recap for this meeting was already sent recently. Please wait a while before sending it again.',
        429,
      );
    }
    const recap = await loadRecap(admin, meetingId);
    if (!recap) {
      return errorWithSecurity('NOT_FOUND', 'The meeting could not be found.', 404);
    }
    const recipients = new Set<string>();
    const { data: hostProfile } = await admin
      .from('profiles')
      .select('email')
      .eq('id', hostId)
      .maybeSingle();
    if ((hostProfile as any)?.email && isEmail((hostProfile as any).email)) {
      recipients.add(String((hostProfile as any).email).toLowerCase());
    }
    const { data: participants } = await admin
      .from('meeting_participants')
      .select('user_id')
      .eq('meeting_id', meetingId)
      .not('user_id', 'is', null);
    const participantIds = [...new Set(((participants || []) as any[]).map((p) => p.user_id))];
    if (participantIds.length > 0) {
      const { data: profiles } = await admin
        .from('profiles')
        .select('email')
        .in('id', participantIds);
      for (const p of profiles || []) {
        if ((p as any).email && isEmail((p as any).email)) {
          recipients.add(String((p as any).email).toLowerCase());
        }
      }
    }
    const extraEmails = Array.isArray(body.extraEmails) ? body.extraEmails : [];
    for (const e of extraEmails.slice(0, 20)) {
      if (isEmail(e)) recipients.add(String(e).trim().toLowerCase());
    }
    if (recipients.size === 0) {
      return jsonWithSecurity({
        ok: false,
        reason: 'NO_RECIPIENTS',
        message: 'Nobody to send to: no attendee email is on file. Add an email address and try again.',
      });
    }
    const title = String((meeting as any).title || 'GiinMeet meeting');
    const when = (meeting as any).time
      ? new Date((meeting as any).time).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    const subject = `Your GiinMeet recap: ${title}`;
    const text = `${buildRecapText(recap)}\n\nYou are receiving this because you attended this meeting. GiinMeet never sends links to any other website.`;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html = [
      `<p>Thanks for joining <strong>${esc(title)}</strong>${when ? ` on ${esc(when)}` : ''}.</p>`,
      `<p>${esc(buildRecapText(recap)).replace(/\n/g, '<br>')}</p>`,
      `<p><a href="${APP_ORIGIN}/#/dashboard">See the full meeting record in GiinMeet</a></p>`,
      `<p style="color:#64748B;font-size:12px">You are receiving this because you attended this meeting. GiinMeet never sends links to any other website.</p>`,
    ].join('');
    let sent = 0;
    let failed = 0;
    for (const to of recipients) {
      const result = await sendMail(to, subject, text, html);
      if (result.ok) sent += 1;
      else {
        failed += 1;
        if ((result as any).reason === 'NO_RESEND_CONFIG') {
          return jsonWithSecurity({
            ok: false,
            reason: 'NO_RESEND_CONFIG',
            message: 'Recap emails need the email service configured (RESEND_API_KEY in Vercel). Nothing was sent.',
          });
        }
      }
    }
    if (sent === 0) {
      return jsonWithSecurity({
        ok: false,
        reason: 'SEND_FAILED',
        message: 'The recap could not be sent. Please try again later.',
      });
    }
    return jsonWithSecurity({ ok: true, sent, failed, recipients: [...recipients] });
  } catch (err) {
    return internalError('Meeting Recap API', err);
  }
}
