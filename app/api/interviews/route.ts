// GiinMeet Live Interview Mode — server API.
//
// POST { action, ... } — one route, action dispatch, same pattern as
// POST /api/meetings/waiting-room.
//
// Actions:
//   create           { accessToken, title, roleTitle, description,
//                      durationMinutes, scheduledAt, candidate,
//                      interviewers, questions, criteria, roleRubrics,
//                      roundNumber, roundGroupId, previousInterviewId }
//     Signed-in host only. Creates a normal meeting (no passcode,
//     waiting room required) plus the interview rows, then emails the
//     invite links. An email only counts as sent when Resend accepts
//     it; the reply says plainly which emails went out and which did
//     not, so the host can copy the link instead.
//     Phase 5 (C6, C7): round_number, round_group_id and
//     previous_interview_id link rounds of one candidate journey, and
//     role_rubrics holds the scoring criteria per role. The new
//     columns are written best-effort after the insert, so creating
//     still works before giinmeet_phase5_c6_c7_c12.sql has been run.
//   next-round       { accessToken, interviewId, scheduledAt? }
//     Host only. Phase 5 (C12): one click creates the next round for
//     the same candidate, role and panel, copies the questions and
//     rubrics, and sends the invite links. The reply is the same shape
//     as create, so the host sees the new links and which emails went
//     out.
//   rubrics-save     { accessToken, interviewId, roleRubrics }
//     Host only. Phase 5 (C7): replaces the per-role scoring rubrics
//     on an interview. Needs giinmeet_phase5_c6_c7_c12.sql run first;
//     the reply says so plainly when the column is missing.
//   list             { accessToken } — the host's interviews.
//   get              { accessToken, interviewId } — host or interviewer.
//   verify-token     { interviewId, token } — no sign-in needed, the
//     token IS the credential. Returns the interview title, role,
//     length and meeting id, never other participants' emails.
//   status           { interviewId, token } — the candidate's view of
//     the interview status (scheduled / live / paused / ended).
//   end              { accessToken, interviewId } — host only. Marks
//     the interview ended and the meeting Completed.
//   pause            { accessToken, interviewId, paused } — lead only.
//   resend-link      { accessToken, interviewId, participantId }
//   otp-request      { interviewId, token } — emails a 6-digit code.
//     Returns sent:false with reason NO_EMAIL when Resend is not
//     configured, so the setup screen can say so plainly.
//   otp-verify       { interviewId, token, code }
//   id-shown         { interviewId, token } — candidate held ID to camera.
//   confirm-identity { accessToken, interviewId, participantId }
//   ask-question     { accessToken, interviewId, questionId } — lead
//     only. Writes a question-asked event into the timeline.
//   notes-save       { accessToken | token, interviewId, questionId,
//                      text } — interviewer only, private.
//   scores-save      { accessToken | token, interviewId, criterion,
//                      score } — interviewer only, 1 to 5.
//   questions-save   { accessToken, interviewId, questions } — host only.
//   feedback-submit  { interviewId, token, rating, comment }
//   templates-list   { accessToken } / templates-save { accessToken,
//                      name, roleTitle, questions, criteria,
//                      defaultTimeLimitSeconds }
//   recording-link   { accessToken, interviewId } — signed URL, 1 hour.
//
// Every interview table has RLS enabled with NO public policy: only
// this service-role client reads or writes them. Client-supplied roles
// are never trusted; the role comes from the verified token or the
// signed-in caller's interview_participants row.
import { NextRequest } from 'next/server';
import { createHash } from 'crypto';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isEmail,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
  secretsEqual,
} from '../_lib/security';
import { sendMail, mailerConfigured } from '../../../src/utils/mailer';
import { APP_ORIGIN, brandedEmailHtml, emailButton, emailLinkFallback, escapeHtml } from '../../../src/utils/emailTemplate';
import { classifyInvite, compareActiveInvites } from '../../../src/utils/interviewInviteWindow';

const TAG = 'interviews';

type ParticipantRow = {
  id: string;
  interview_id: string;
  role: string;
  name: string;
  email: string;
  phone: string;
  token: string;
  user_id: string | null;
  identity_confirmed: boolean;
};

async function loadInterview(admin: any, interviewId: string) {
  const { data, error } = await admin
    .from('interviews')
    .select('*')
    .eq('id', interviewId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

async function loadParticipantByToken(admin: any, interviewId: string, token: string) {
  if (!isUuid(token)) return null;
  const { data, error } = await admin
    .from('interview_participants')
    .select('*')
    .eq('interview_id', interviewId)
    .eq('token', token)
    .maybeSingle();
  if (error || !data) return null;
  return data as ParticipantRow;
}

// The caller's interview role: signed-in user first (host, or an
// interviewer row with their user_id), then a verified invite token.
// Returns null when the caller is not part of this interview.
async function callerInterviewRole(
  admin: any,
  interview: any,
  accessToken: string | undefined,
  token: string | undefined,
): Promise<{ role: string; participant: ParticipantRow | null; userId: string | null }> {
  if (accessToken) {
    const caller = await getCaller(admin, accessToken);
    if (caller) {
      if (interview.host_id === caller.id) return { role: 'lead', participant: null, userId: caller.id };
      const { data: row } = await admin
        .from('interview_participants')
        .select('*')
        .eq('interview_id', interview.id)
        .eq('user_id', caller.id)
        .maybeSingle();
      if (row) return { role: row.role, participant: row, userId: caller.id };
    }
  }
  if (token) {
    const row = await loadParticipantByToken(admin, interview.id, token);
    if (row) return { role: row.role, participant: row, userId: row.user_id };
  }
  return { role: '', participant: null, userId: null };
}

// Invite links always point at the production domain (APP_ORIGIN in
// src/utils/emailTemplate.ts): a relative link is unclickable in mail
// clients and scores badly with spam filters.

function joinLink(interviewId: string, token: string): string {
  return `${APP_ORIGIN}/#/join?interview=${interviewId}&token=${token}`;
}

function practiceLink(interviewId: string, token: string): string {
  return `${APP_ORIGIN}/#/interview-practice?interview=${interviewId}&token=${token}`;
}

function inviteEmailBody(
  name: string,
  title: string,
  roleTitle: string,
  link: string,
  when: string,
  isCandidate: boolean,
  roundNumber?: number,
  practice?: string,
  organiserName?: string,
  companyName?: string,
  slotOptions?: { label: string; url: string }[],
): { subject: string; text: string; html: string } {
  const roundLabel = roundNumber && roundNumber > 1 ? ` (round ${roundNumber})` : '';
  const role = roleTitle || title;
  const subject = isCandidate
    ? `Your live interview for ${role}${roundLabel} on GIIN Meet`
    : `You are on the interview panel for ${role}${roundLabel} on GIIN Meet`;
  const company = (companyName || '').trim();
  const organiser = organiserName
    ? `${organiserName}${company ? ` from ${company}` : ''} has invited you`
    : company ? `${company} has invited you` : 'You are invited';
  const intro = isCandidate
    ? `${organiser} to a live video interview for ${role}.`
    : `${organiser} to join the interview panel for ${role}.`;
  const practiceText = isCandidate && practice
    ? `\n\nBefore the interview, open the practice room to test your camera, microphone and full screen. It does not join the real interview:\n${practice}`
    : '';
  const notes = isCandidate
    ? 'Join from your phone or computer, no account needed. The link opens the interview pre-room first, where you check your camera and microphone, then you wait for the panel to admit you. The interview runs in full screen and is recorded. Switching tabs or leaving full screen is flagged to the panel.'
    : 'Open the link to enter the interview pre-room, check your camera and microphone, then join the room. Your questions, rubric and private notes are inside, visible to interviewers only.';
  const text = [
    `Hi ${name},`,
    '',
    intro,
    '',
    `When: ${when}`,
    `Interview: ${title}`,
    '',
    isCandidate ? 'Open your interview pre-room:' : 'Open the interview room:',
    link,
    ...(isCandidate && slotOptions && slotOptions.length > 0
      ? ['', 'Choose your interview time (opens the pre-room with that time ready to confirm):',
         ...slotOptions.map((o, i) => `${i + 1}. ${o.label}\n   ${o.url}`)]
      : []),
    practiceText,
    '',
    notes,
    '',
    'This link is personal to you. Please do not forward it.',
    'If the button in the HTML version does not open, copy the link above into your browser.',
    '',
    company ? `${company}, via GIIN Meet` : 'GIIN Meet, Global Impact Innovators Ltd',
    APP_ORIGIN,
    'You received this email because an interview was set up for this address on GIIN Meet. It is a one-to-one invitation, not a mailing list.',
  ].join('\n');
  const slotButtons = isCandidate && slotOptions && slotOptions.length > 0
    ? `<p style="margin:18px 0 10px;font-size:16px;font-weight:bold;line-height:1.5;">Choose your interview time</p>
<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#475569;">Tap a time and confirm it in the pre-room. The panel is notified as soon as you confirm, and the interview moves to that time.</p>
${slotOptions.map((o) => emailButton(o.label, o.url, false)).join('\n')}`
    : '';
  const bodyHtml = `
<p style="margin:0 0 14px;font-size:16px;line-height:1.6;">Hi ${escapeHtml(name)},</p>
<p style="margin:0 0 18px;font-size:16px;line-height:1.6;">${escapeHtml(intro)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;margin-bottom:22px;">
<tr><td style="padding:16px 18px;font-size:15px;line-height:1.7;">
<strong>When:</strong> ${escapeHtml(when)}<br>
<strong>Interview:</strong> ${escapeHtml(title)}<br>
${company ? `<strong>Company:</strong> ${escapeHtml(company)}<br>` : ''}
<strong>Where:</strong> Online, on GIIN Meet
</td></tr></table>
${emailButton(isCandidate ? 'Open interview pre-room' : 'Open interview room', link)}
${slotButtons}
${isCandidate && practice ? `${emailButton('Practice first: test camera and mic', practice, false)}
<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#475569;text-align:center;">The practice room does not join the real interview. Use it any time before your slot.</p>` : ''}
<p style="margin:0 0 14px;font-size:15px;line-height:1.65;">${escapeHtml(notes)}</p>
${emailLinkFallback(link)}
<p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">This link is personal to you. Please do not forward it. Reply to this email if you need help or a new time.</p>`;
  const html = brandedEmailHtml({
    subject,
    preheader: `${intro} When: ${when}.`,
    heading: isCandidate ? 'Your live interview' : 'Interview panel invitation',
    subheading: `${role}${roundLabel}`,
    companyName: company,
    bodyHtml,
  });
  return { subject, text, html };
}

// Phase 5 (C7): the per-role scoring rubrics, as a plain object keyed
// by role name. At most 10 roles, at most 10 criteria each, each
// criterion at most 120 characters. Anything else is dropped, never
// trusted as-is.
function cleanRoleRubrics(input: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [role, list] of Object.entries(input as Record<string, unknown>)) {
    const cleanRole = cleanText(role, 200);
    if (!cleanRole || !Array.isArray(list)) continue;
    const criteria = list
      .filter((c: unknown) => typeof c === 'string' && (c as string).trim())
      .slice(0, 10)
      .map((c: string) => c.trim().slice(0, 120));
    if (criteria.length === 0) continue;
    out[cleanRole] = criteria;
    if (Object.keys(out).length >= 10) break;
  }
  return out;
}

// Phase 5 (C6): every round of one candidate journey, with the scores
// carried forward. Returns the rounds ordered by round number, each
// with its per-criterion average and its overall average. When the
// Phase 5 columns do not exist yet the query fails and the caller
// falls back to the single round it already has.
async function loadRounds(admin: any, interview: any) {
  const groupId = (interview as any).round_group_id || interview.id;
  const empty = (iv: any) => ({
    id: iv.id,
    roundNumber: (iv as any).round_number || 1,
    title: iv.title,
    roleTitle: iv.role_title,
    status: iv.status,
    scheduledAt: iv.scheduled_at,
    startedAt: iv.started_at,
    endedAt: iv.ended_at,
    averageByCriterion: {} as Record<string, number>,
    overallAverage: null as number | null,
    scoreCount: 0,
  });
  const { data, error } = await admin
    .from('interviews')
    .select('id, round_number, title, role_title, status, scheduled_at, started_at, ended_at')
    .eq('round_group_id', groupId)
    .order('round_number', { ascending: true });
  if (error || !data || data.length === 0) return [empty(interview)];
  const ids = (data as any[]).map((r) => r.id);
  const { data: scores } = await admin
    .from('interview_scores')
    .select('interview_id, criterion, score')
    .in('interview_id', ids);
  const byInterview: Record<string, any[]> = {};
  for (const s of scores || []) {
    (byInterview[s.interview_id] = byInterview[s.interview_id] || []).push(s);
  }
  return (data as any[]).map((row: any) => {
    const mine = byInterview[row.id] || [];
    const byCriterion: Record<string, number[]> = {};
    for (const s of mine) {
      (byCriterion[s.criterion] = byCriterion[s.criterion] || []).push(s.score);
    }
    const averageByCriterion: Record<string, number> = {};
    for (const [c, vals] of Object.entries(byCriterion)) {
      averageByCriterion[c] = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
    }
    const overallAverage = mine.length > 0
      ? Math.round((mine.reduce((a: number, s: any) => a + s.score, 0) / mine.length) * 10) / 10
      : null;
    return {
      id: row.id,
      roundNumber: row.round_number || 1,
      title: row.title,
      roleTitle: row.role_title,
      status: row.status,
      scheduledAt: row.scheduled_at,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      averageByCriterion,
      overallAverage,
      scoreCount: mine.length,
    };
  });
}

// Creator company for the email header: the name typed in setup
// wins, then the profile organisation, then a named workspace.
// Personal Workspace is not a company, so it is never shown as one.
async function creatorCompany(admin: any, caller: any, typed?: string): Promise<string> {
  const fromSetup = cleanText(typed || '', 120);
  if (fromSetup) return fromSetup;
  try {
    let { data } = await admin.from('profiles').select('organisation, workspace_name').eq('id', caller.id).maybeSingle();
    if (!data) {
      const retry = await admin.from('profiles').select('workspace_name').eq('id', caller.id).maybeSingle();
      data = retry.data;
    }
    const org = cleanText((data as any)?.organisation || '', 120);
    if (org) return org;
    const workspace = cleanText((data as any)?.workspace_name || '', 120);
    if (workspace && workspace.toLowerCase() !== 'personal workspace') return workspace;
  } catch (e) { /* company is decoration, never a blocker */ }
  return '';
}

function cleanOfferedSlots(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const t = new Date(item).getTime();
    if (!Number.isFinite(t) || t < now || t > now + 90 * 24 * 60 * 60 * 1000) continue;
    const iso = new Date(t).toISOString();
    if (!out.includes(iso)) out.push(iso);
  }
  return out.sort().slice(0, 10);
}

// Phase 5 (C6, C7, C12): the shared interview creation used by both
// `create` and `next-round`, so a second round is built exactly like
// a first one, with the same candidate, role, panel, questions and
// rubrics, and the same invite emails. Returns { error } (a Response
// to return as-is) when the meeting or the interview row cannot be
// created, otherwise the created interview, links and mail results.
async function createInterviewRecord(
  admin: any,
  caller: any,
  opts: {
    title: string;
    roleTitle: string;
    description: string;
    durationMinutes: number;
    scheduledAt: string;
    candidate: { name: string; email: string; phone: string };
    interviewers: { name: string; email: string }[];
    questions: { text: string; timeLimitSeconds?: number }[];
    criteria: string[];
    roleRubrics: Record<string, string[]>;
    roundNumber: number;
    roundGroupId: string | null;
    previousInterviewId: string | null;
    companyName?: string;
    offeredSlots?: string[];
  },
): Promise<any> {
  const { title, roleTitle, description, durationMinutes, scheduledAt } = opts;
  const candidateEmail = typeof opts.candidate.email === 'string' && isEmail(opts.candidate.email) ? opts.candidate.email.trim() : '';

  const meetingId = crypto.randomUUID();
  const { error: meetingError } = await admin.from('meetings').insert([{
    id: meetingId,
    user_id: caller.id,
    admin_id: caller.id,
    title,
    time: scheduledAt,
    duration: String(durationMinutes),
    status: 'Scheduled',
    host: caller.user_metadata?.full_name || caller.email || 'Host',
    require_waiting_room: true,
    passcode: null,
  }]);
  if (meetingError) return { error: internalError(TAG, meetingError) };

  const { data: interview, error: interviewError } = await admin.from('interviews').insert([{
    meeting_id: meetingId,
    host_id: caller.id,
    title,
    role_title: roleTitle,
    description,
    duration_minutes: durationMinutes,
    scheduled_at: scheduledAt,
    status: 'scheduled',
  }]).select().maybeSingle();
  if (interviewError || !interview) {
    await admin.from('meetings').delete().eq('id', meetingId);
    return { error: internalError(TAG, interviewError) };
  }

  const participants: any[] = [];
  const { data: candRow } = await admin.from('interview_participants').insert([{
    interview_id: interview.id,
    role: 'candidate',
    name: cleanText(opts.candidate.name, 120),
    email: candidateEmail,
    phone: cleanText(opts.candidate.phone, 40),
  }]).select().maybeSingle();
  if (candRow) {
    participants.push(candRow);
    // The candidate gets a meeting_participants row in Waiting, so
    // the host sees them in the waiting list and admits them through
    // the normal flow. The row id is stored here so the invite link
    // can point the candidate's browser at it (the token route
    // accepts an admitted row id as the credential).
    const { data: candMeetRow } = await admin.from('meeting_participants').insert([{
      meeting_id: meetingId,
      user_id: null,
      name: cleanText(opts.candidate.name, 120),
      status: 'Waiting',
      role: 'Participant',
    }]).select().maybeSingle();
    if (candMeetRow) {
      await admin.from('interview_participants').update({ meeting_participant_id: (candMeetRow as any).id }).eq('id', (candRow as any).id);
      (candRow as any).meeting_participant_id = (candMeetRow as any).id;
    }
  }
  for (const iv of opts.interviewers) {
    if (!iv || typeof iv.name !== 'string' || !iv.name.trim()) continue;
    const email = typeof iv.email === 'string' && isEmail(iv.email) ? iv.email.trim() : '';
    let userId: string | null = null;
    if (email) {
      try {
        const found = await admin.auth.admin.getUserByEmail(email);
        if (found?.data?.user) userId = found.data.user.id;
      } catch (e) { /* no account for this email: token link still works */ }
    }
    const { data: ivRow } = await admin.from('interview_participants').insert([{
      interview_id: interview.id,
      role: 'interviewer',
      name: cleanText(iv.name, 120),
      email,
      user_id: userId,
    }]).select().maybeSingle();
    if (ivRow) {
      participants.push(ivRow);
      // Interviewers are pre-admitted: their invite link opens the
      // room without waiting. Same row-id link as the candidate.
      const { data: ivMeetRow } = await admin.from('meeting_participants').insert([{
        meeting_id: meetingId,
        user_id: userId,
        name: cleanText(iv.name, 120),
        status: 'Admitted',
        role: 'Participant',
      }]).select().maybeSingle();
      if (ivMeetRow) {
        await admin.from('interview_participants').update({ meeting_participant_id: (ivMeetRow as any).id }).eq('id', (ivRow as any).id);
        (ivRow as any).meeting_participant_id = (ivMeetRow as any).id;
      }
    }
  }

  const qRows = opts.questions
    .filter((q: any) => q && typeof q.text === 'string' && q.text.trim())
    .slice(0, 50)
    .map((q: any, i: number) => ({
      interview_id: interview.id,
      question_text: cleanText(q.text, 1000),
      sort_order: i,
      time_limit_seconds: typeof q.timeLimitSeconds === 'number' && q.timeLimitSeconds > 0
        ? Math.min(3600, Math.round(q.timeLimitSeconds)) : null,
    }));
  if (qRows.length > 0) await admin.from('interview_questions').insert(qRows);
  // The scoring rubric criteria live on the interview row, so the
  // rubric UI has them even before anyone has scored.
  const cleanCriteria = opts.criteria.filter((c: any) => typeof c === 'string' && c.trim()).slice(0, 10).map((c: string) => c.trim());
  if (cleanCriteria.length > 0) {
    await admin.from('interviews').update({ criteria: cleanCriteria }).eq('id', interview.id);
  }
  // Phase 5 (C6, C7): the round link and the per-role rubrics, written
  // as a separate best-effort update. When giinmeet_phase5_c6_c7_c12.sql
  // has not been run yet the columns do not exist and this update
  // fails silently; the interview still works as a plain round 1 and
  // the simple rubric above still lands.
  const roundUpdate = await admin.from('interviews').update({
    round_number: opts.roundNumber,
    round_group_id: opts.roundGroupId || interview.id,
    previous_interview_id: opts.previousInterviewId,
    role_rubrics: opts.roleRubrics,
  }).eq('id', interview.id);
  if (roundUpdate && roundUpdate.error) { /* Phase 5 columns not added yet */ }

  // Offered times are saved before the invite email goes out, so
  // the candidate email can carry real time-choice buttons. Saving
  // is best effort: without the interview_slots table the buttons
  // still open the pre-room, and the host copy in setup says the
  // times are on-device until the SQL runs.
  const offeredSlots = cleanOfferedSlots(opts.offeredSlots);
  let slotsSaved = false;
  if (offeredSlots.length >= 2) {
    const { error: slotError } = await admin.from('interview_slots').insert(
      offeredSlots.map((slotAt) => ({ interview_id: interview.id, slot_at: slotAt, picked_by_name: '', picked_at: null })),
    );
    slotsSaved = !slotError;
  }
  const companyName = await creatorCompany(admin, caller, opts.companyName);
  const when = offeredSlots.length >= 2
    ? `Choose one of ${Math.min(3, offeredSlots.length)} times below`
    : new Date(scheduledAt).toLocaleString();
  const mailResults: { candidate: boolean; interviewers: boolean[] } = { candidate: false, interviewers: [] };
  const cand = participants.find((p) => p.role === 'candidate');
  if (cand && cand.email) {
    const link = joinLink(interview.id, cand.token);
    const organiserName = caller.user_metadata?.full_name || '';
    const slotOptions = offeredSlots.slice(0, 3).map((slotAt) => ({
      label: new Date(slotAt).toLocaleString(),
      // Opens the pre-room with this time preselected. The candidate
      // confirms there, so a mail scanner prefetching the link can
      // never book a time by itself.
      url: `${link}&slot=${encodeURIComponent(slotAt)}`,
    }));
    const { subject, text, html } = inviteEmailBody(cand.name, title, roleTitle, link, when, true, opts.roundNumber, practiceLink(interview.id, cand.token), organiserName, companyName, slotOptions);
    const r = await sendMail(cand.email, subject, text, html, { replyTo: caller.email || undefined, fromName: companyName ? `${companyName} via GIIN Meet` : 'GIIN Meet' });
    mailResults.candidate = r.ok;
  }
  for (const p of participants.filter((x) => x.role === 'interviewer')) {
    if (!p.email) { mailResults.interviewers.push(false); continue; }
    const link = joinLink(interview.id, p.token);
    const organiserName = caller.user_metadata?.full_name || '';
    const { subject, text, html } = inviteEmailBody(p.name, title, roleTitle, link, new Date(scheduledAt).toLocaleString(), false, opts.roundNumber, undefined, organiserName, companyName);
    const r = await sendMail(p.email, subject, text, html, { replyTo: caller.email || undefined, fromName: companyName ? `${companyName} via GIIN Meet` : 'GIIN Meet' });
    mailResults.interviewers.push(r.ok);
  }

  return {
    interview: {
      ...interview,
      criteria: cleanCriteria,
      role_rubrics: opts.roleRubrics,
      round_number: opts.roundNumber,
      round_group_id: opts.roundGroupId || interview.id,
      previous_interview_id: opts.previousInterviewId,
    },
    meetingId,
    links: {
      candidate: cand ? joinLink(interview.id, cand.token) : null,
      interviewers: participants.filter((p) => p.role === 'interviewer').map((p) => ({ name: p.name, link: joinLink(interview.id, p.token) })),
    },
    mail: mailResults,
    slotsSaved,
    companyName,
    emailConfigured: mailerConfigured(),
  };
}

function icsContent(title: string, roleTitle: string, start: Date, minutes: number, link: string): string {
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const end = new Date(start.getTime() + minutes * 60000);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GIIN Meet//Interview//EN',
    'BEGIN:VEVENT',
    `UID:${Date.now()}@giinmeet`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${(title || 'Interview').replace(/[,;\\]/g, ' ')}`,
    `DESCRIPTION:${(roleTitle || '').replace(/[,;\\]/g, ' ')} Interview link: ${link}`,
    `LOCATION:${link}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'interviews', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req, 128 * 1024);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const action = typeof body.action === 'string' ? body.action : '';
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken : undefined;
    const interviewId = typeof body.interviewId === 'string' ? body.interviewId : '';
    const token = typeof body.token === 'string' ? body.token : undefined;

    // ---- verify-token: the invite link credential. No sign-in. ----
    if (action === 'verify-token') {
      if (!isUuid(interviewId) || !token) {
        return errorWithSecurity('BAD_REQUEST', 'That interview link is not valid.', 400);
      }
      const interview = await loadInterview(admin, interviewId);
      if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      return jsonWithSecurity({
        ok: true,
        role: row.role,
        name: row.name,
        meetingParticipantId: (row as any).meeting_participant_id || null,
        interview: {
          id: interview.id,
          meetingId: interview.meeting_id,
          title: interview.title,
          roleTitle: interview.role_title,
          description: interview.description,
          durationMinutes: interview.duration_minutes,
          scheduledAt: interview.scheduled_at,
          status: interview.status,
        },
        emailConfigured: mailerConfigured(),
        identityConfirmed: !!row.identity_confirmed,
      });
    }

    // ---- status: the candidate's read-only view of the state. ----
    if (action === 'status') {
      if (!isUuid(interviewId) || !token) {
        return errorWithSecurity('BAD_REQUEST', 'That interview link is not valid.', 400);
      }
      const interview = await loadInterview(admin, interviewId);
      if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      return jsonWithSecurity({ ok: true, status: interview.status });
    }

    // ---- otp-request: email a 6-digit code to the candidate. ----
    if (action === 'otp-request') {
      if (!isUuid(interviewId) || !token) {
        return errorWithSecurity('BAD_REQUEST', 'That interview link is not valid.', 400);
      }
      const interview = await loadInterview(admin, interviewId);
      if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row || row.role !== 'candidate' || !isEmail(row.email)) {
        return errorWithSecurity('BAD_REQUEST', 'No email address is on file for this candidate.', 400);
      }
      if (!mailerConfigured()) {
        return jsonWithSecurity({ ok: false, sent: false, reason: 'NO_EMAIL' });
      }
      const code = String(Math.floor(100000 + Math.random() * 900000));
      const hash = createHash('sha256').update(code).digest('hex');
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      await admin.from('interview_participants').update({ otp_hash: hash, otp_expires_at: expiresAt }).eq('id', row.id);
      const otpText = `Hi ${row.name},\n\nYour one-time code to confirm your identity for the interview "${interview.title}" is: ${code}\n\nIt expires in 10 minutes. Do not share it with anyone.\n\nGIIN Meet, Global Impact Innovators Ltd\n${APP_ORIGIN}`;
      const otpHtml = brandedEmailHtml({
        subject: `Your GIIN Meet interview code: ${code}`,
        preheader: 'Your one-time interview identity code. It expires in 10 minutes.',
        heading: 'Interview code',
        subheading: interview.title,
        bodyHtml: `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;">Hi ${escapeHtml(row.name)},</p><p style="margin:0 0 18px;font-size:16px;line-height:1.6;">Your one-time code for <strong>${escapeHtml(interview.title)}</strong> is:</p><p style="margin:0 0 18px;text-align:center;font-size:34px;font-weight:bold;letter-spacing:8px;color:#00205B;">${code}</p><p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">It expires in 10 minutes. Do not share it with anyone.</p>`,
      });
      const result = await sendMail(row.email, `Your GIIN Meet interview code: ${code}`, otpText, otpHtml);
      if (!result.ok) return jsonWithSecurity({ ok: false, sent: false, reason: result.reason });
      return jsonWithSecurity({ ok: true, sent: true });
    }

    // ---- otp-verify: check the code, mark identity confirmed. ----
    if (action === 'otp-verify') {
      if (!isUuid(interviewId) || !token) {
        return errorWithSecurity('BAD_REQUEST', 'That interview link is not valid.', 400);
      }
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!/^\d{6}$/.test(code)) return errorWithSecurity('BAD_REQUEST', 'Enter the 6-digit code.', 400);
      const interview = await loadInterview(admin, interviewId);
      if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row || row.role !== 'candidate') return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const hash = createHash('sha256').update(code).digest('hex');
      const stored = (row as any).otp_hash as string | undefined;
      const expiresAt = (row as any).otp_expires_at as string | undefined;
      if (!stored || !expiresAt || new Date(expiresAt).getTime() < Date.now() || !secretsEqual(hash, stored)) {
        return errorWithSecurity('INVALID_CODE', 'That code is wrong or has expired. Ask for a new one.', 400);
      }
      await admin.from('interview_participants').update({
        identity_confirmed: true,
        identity_method: 'email-code',
        identity_confirmed_at: new Date().toISOString(),
        otp_hash: null,
        otp_expires_at: null,
      }).eq('id', row.id);
      return jsonWithSecurity({ ok: true });
    }

    // ---- candidate-joined: remember the candidate's participant row ----
    // The candidate's LiveKit identity IS their meeting_participants row
    // id, so the lead interviewer uses it to find the candidate's
    // remote tracks for recording.
    if (action === 'candidate-joined') {
      if (!isUuid(interviewId) || !token) {
        return errorWithSecurity('BAD_REQUEST', 'That interview link is not valid.', 400);
      }
      const interview = await loadInterview(admin, interviewId);
      if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview does not exist.', 404);
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row || row.role !== 'candidate') return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const participantRowId = typeof body.participantRowId === 'string' ? body.participantRowId : '';
      if (!isUuid(participantRowId)) return errorWithSecurity('BAD_REQUEST', 'No participant row was given.', 400);
      await admin.from('interviews').update({ candidate_row_id: participantRowId, status: 'live', started_at: interview.started_at || new Date().toISOString() }).eq('id', interviewId);
      return jsonWithSecurity({ ok: true });
    }

    // ---- id-shown: candidate held their ID to the camera. ----
    if (action === 'id-shown') {
      if (!isUuid(interviewId) || !token) {
        return errorWithSecurity('BAD_REQUEST', 'That interview link is not valid.', 400);
      }
      const interview = await loadInterview(admin, interviewId);
      if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row || row.role !== 'candidate') return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      await admin.from('interview_participants').update({ id_shown_at: new Date().toISOString() }).eq('id', row.id);
      return jsonWithSecurity({ ok: true });
    }

    // ---- feedback-submit: the candidate's short feedback after. ----
    if (action === 'feedback-submit') {
      if (!isUuid(interviewId) || !token) {
        return errorWithSecurity('BAD_REQUEST', 'That interview link is not valid.', 400);
      }
      const interview = await loadInterview(admin, interviewId);
      if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row || row.role !== 'candidate') return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      const rating = typeof body.rating === 'number' ? Math.max(1, Math.min(5, Math.round(body.rating))) : null;
      const comment = cleanText(body.comment, 1000);
      await admin.from('interview_feedback').insert([{ interview_id: interviewId, rating, comment }]);
      return jsonWithSecurity({ ok: true });
    }

    // Everything below needs a signed-in caller.
    const caller = await getCaller(admin, accessToken);
    if (!caller) return errorWithSecurity('UNAUTHORIZED', 'Sign in to manage interviews.', 401);

    // ---- create ----
    if (action === 'create') {
      const title = cleanText(body.title, 200);
      if (!title) return errorWithSecurity('BAD_REQUEST', 'Give the interview a title.', 400);
      const roleTitle = cleanText(body.roleTitle, 200);
      const description = cleanText(body.description, 2000);
      const durationMinutes = typeof body.durationMinutes === 'number'
        ? Math.max(5, Math.min(480, Math.round(body.durationMinutes)))
        : 60;
      const scheduledAt = typeof body.scheduledAt === 'string' && body.scheduledAt
        ? new Date(body.scheduledAt).toISOString()
        : new Date().toISOString();
      const candidate = body.candidate as any;
      if (!candidate || typeof candidate.name !== 'string' || !candidate.name.trim()) {
        return errorWithSecurity('BAD_REQUEST', 'Add the candidate name.', 400);
      }
      const result = await createInterviewRecord(admin, caller, {
        title,
        roleTitle,
        description,
        durationMinutes,
        scheduledAt,
        candidate: {
          name: candidate.name,
          email: typeof candidate.email === 'string' ? candidate.email : '',
          phone: typeof candidate.phone === 'string' ? candidate.phone : '',
        },
        interviewers: Array.isArray(body.interviewers) ? body.interviewers : [],
        questions: Array.isArray(body.questions) ? body.questions : [],
        criteria: Array.isArray(body.criteria) ? body.criteria : [],
        roleRubrics: cleanRoleRubrics(body.roleRubrics),
        roundNumber: typeof body.roundNumber === 'number' ? Math.max(1, Math.min(20, Math.round(body.roundNumber))) : 1,
        roundGroupId: typeof body.roundGroupId === 'string' && isUuid(body.roundGroupId) ? body.roundGroupId : null,
        previousInterviewId: typeof body.previousInterviewId === 'string' && isUuid(body.previousInterviewId) ? body.previousInterviewId : null,
        companyName: typeof body.companyName === 'string' ? body.companyName : '',
        offeredSlots: Array.isArray(body.offeredSlots) ? body.offeredSlots : [],
      });
      if (result.error) return result.error;
      return jsonWithSecurity({
        ok: true,
        interview: result.interview,
        meetingId: result.meetingId,
        links: result.links,
        mail: result.mail,
        slotsSaved: result.slotsSaved,
        companyName: result.companyName,
        emailConfigured: result.emailConfigured,
      });
    }

    // ---- for-me: interviews this signed-in person is invited to ----
    // Matched by the email on their account, so an invite appears on
    // their dashboard as soon as it is created, with no link hunting.
    // The token returned is their own invite credential, the same one
    // in their email, and it only ever goes to the signed-in owner of
    // that email address. Hosts see their own interviews in list.
    //
    // Active invites are upcoming or currently live only, plus any
    // with a future time choice option still open (Suku live defect
    // 31 Dec 2026: expired invites from 30 Nov and 17 Dec still
    // showed as active because status alone was checked and the
    // scheduled window never was). Ended, completed, cancelled and
    // expired interviews go to past, history only, and past entries
    // never carry a token or a join link.
    if (action === 'for-me') {
      const email = String(caller.email || '').trim().toLowerCase();
      if (!isEmail(email)) return jsonWithSecurity({ ok: true, invites: [], past: [] });
      const { data: parts } = await admin
        .from('interview_participants')
        .select('interview_id, role, name, token')
        .ilike('email', email)
        .limit(50);
      const nowMs = Date.now();
      const invites: any[] = [];
      const past: any[] = [];
      for (const part of parts || []) {
        const { data: iv } = await admin
          .from('interviews')
          .select('id, host_id, title, role_title, description, duration_minutes, scheduled_at, status, created_at, started_at, ended_at')
          .eq('id', (part as any).interview_id)
          .maybeSingle();
        if (!iv || (iv as any).host_id === caller.id) continue;
        // Open time choice options, best effort: without the
        // interview_slots table the scheduled window alone decides.
        let slotAts: string[] = [];
        try {
          const { data: slotRows } = await admin.from('interview_slots')
            .select('slot_at, picked_at').eq('interview_id', (iv as any).id)
            .order('slot_at', { ascending: true }).limit(10);
          slotAts = (slotRows || [])
            .filter((r: any) => !r.picked_at)
            .map((r: any) => String(r.slot_at || ''))
            .filter(Boolean);
        } catch (e) { /* slots are an extra, never a blocker */ }
        const window_ = classifyInvite({
          status: (iv as any).status,
          scheduledAt: (iv as any).scheduled_at,
          durationMinutes: (iv as any).duration_minutes,
          startedAt: (iv as any).started_at,
          endedAt: (iv as any).ended_at,
          createdAt: (iv as any).created_at,
          slotAts,
        }, nowMs);
        let hostName = '';
        let companyName = '';
        try {
          const { data: host } = await admin.from('profiles')
            .select('name, organisation, workspace_name').eq('id', (iv as any).host_id).maybeSingle()
            .then((r: any) => r, () => ({ data: null }));
          hostName = String((host as any)?.name || '');
          companyName = String((host as any)?.organisation || '').trim()
            || (String((host as any)?.workspace_name || '').trim().toLowerCase() !== 'personal workspace'
              ? String((host as any)?.workspace_name || '').trim() : '');
        } catch (e) { /* host label is decoration */ }
        const base = {
          interviewId: (iv as any).id,
          role: (part as any).role,
          name: (part as any).name,
          title: (iv as any).title,
          roleTitle: (iv as any).role_title,
          description: (iv as any).description,
          durationMinutes: (iv as any).duration_minutes,
          scheduledAt: (iv as any).scheduled_at,
          // Carry the full classify input so the dashboard recheck
          // reaches the same answer as the server (late-started
          // live interviews must keep Enter on both sides).
          startedAt: (iv as any).started_at,
          endedAt: (iv as any).ended_at,
          createdAt: (iv as any).created_at,
          status: (iv as any).status,
          hostName,
          companyName,
        };
        if (window_.phase === 'past') {
          // History only: no token, no join or practice link.
          past.push({ ...base, pastReason: window_.pastReason });
        } else {
          invites.push({
            ...base,
            token: (part as any).token,
            phase: window_.phase,
            nextSlotAt: window_.nextSlotAt,
            slotAts,
            joinLink: joinLink((iv as any).id, (part as any).token),
            practiceLink: practiceLink((iv as any).id, (part as any).token),
            _window: window_,
          });
        }
      }
      invites.sort((a, b) => compareActiveInvites(a._window, b._window));
      for (const invite of invites) delete invite._window;
      past.sort((a, b) => String(b.scheduledAt || '').localeCompare(String(a.scheduledAt || '')));
      return jsonWithSecurity({ ok: true, invites, past: past.slice(0, 20) });
    }

    // ---- list ----
    if (action === 'list') {
      const { data } = await admin
        .from('interviews')
        .select('*')
        .eq('host_id', caller.id)
        .order('created_at', { ascending: false })
        .limit(50);
      const rows = data || [];
      // Phase 5 (C6): how many rounds each candidate journey has, so
      // the list can say "Round 2 of 3". The 50-row limit can split a
      // very large group; the count is exact within the listed rows.
      const groupCounts: Record<string, number> = {};
      for (const row of rows) {
        const g = (row as any).round_group_id || row.id;
        groupCounts[g] = (groupCounts[g] || 0) + 1;
      }
      const withCandidates = await Promise.all(rows.map(async (row: any) => {
        const { data: cand } = await admin
          .from('interview_participants')
          .select('name, identity_confirmed')
          .eq('interview_id', row.id)
          .eq('role', 'candidate')
          .maybeSingle();
        const { count } = await admin
          .from('interview_events')
          .select('id', { count: 'exact', head: true })
          .eq('interview_id', row.id);
        return { ...row, roundNumber: (row as any).round_number || 1, roundsTotal: groupCounts[(row as any).round_group_id || row.id] || 1, candidateName: (cand as any)?.name || '', identityConfirmed: !!(cand as any)?.identity_confirmed, eventCount: count || 0 };
      }));
      return jsonWithSecurity({ ok: true, interviews: withCandidates });
    }

    // The rest need a valid interview id.
    if (!isUuid(interviewId)) return errorWithSecurity('BAD_REQUEST', 'That interview id is not valid.', 400);
    const interview = await loadInterview(admin, interviewId);
    if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview does not exist.', 404);
    const mine = await callerInterviewRole(admin, interview, accessToken, token);
    const isHost = interview.host_id === caller.id;
    const isLead = isHost || mine.role === 'lead';
    const isInterviewer = isLead || mine.role === 'interviewer';

    // ---- next-round: one-click second-round invite (C12) ----
    // Host only. Builds the next round from this interview: same
    // candidate, same role, same panel, same questions, same rubrics.
    // The new interview starts now, so the invite link works at once.
    if (action === 'next-round') {
      if (!isHost) return errorWithSecurity('FORBIDDEN', 'Only the host can invite a candidate to the next round.', 403);
      if (interview.status === 'cancelled') return errorWithSecurity('BAD_REQUEST', 'That interview was cancelled.', 400);
      const { data: parts } = await admin.from('interview_participants').select('role, name, email, phone').eq('interview_id', interviewId);
      const { data: qs } = await admin.from('interview_questions').select('question_text, sort_order, time_limit_seconds').eq('interview_id', interviewId).order('sort_order');
      const cand = (parts || []).find((p: any) => p.role === 'candidate');
      if (!cand) return errorWithSecurity('BAD_REQUEST', 'That interview has no candidate to invite.', 400);
      const scheduledAt = typeof body.scheduledAt === 'string' && body.scheduledAt
        ? new Date(body.scheduledAt).toISOString()
        : new Date().toISOString();
      const result = await createInterviewRecord(admin, caller, {
        title: interview.title,
        roleTitle: interview.role_title || '',
        description: interview.description || '',
        durationMinutes: interview.duration_minutes || 60,
        scheduledAt,
        candidate: { name: cand.name, email: cand.email || '', phone: cand.phone || '' },
        interviewers: (parts || []).filter((p: any) => p.role !== 'candidate').map((p: any) => ({ name: p.name, email: p.email || '' })),
        questions: (qs || []).map((q: any) => ({ text: q.question_text, timeLimitSeconds: q.time_limit_seconds || undefined })),
        criteria: Array.isArray(interview.criteria) ? interview.criteria : [],
        roleRubrics: cleanRoleRubrics(interview.role_rubrics),
        roundNumber: ((interview as any).round_number || 1) + 1,
        roundGroupId: (interview as any).round_group_id || interviewId,
        previousInterviewId: interviewId,
      });
      if (result.error) return result.error;
      return jsonWithSecurity({
        ok: true,
        interview: result.interview,
        meetingId: result.meetingId,
        links: result.links,
        mail: result.mail,
        emailConfigured: result.emailConfigured,
      });
    }

    // ---- get: full record for host or interviewer ----
    if (action === 'get') {
      if (!isInterviewer) return errorWithSecurity('FORBIDDEN', 'You are not part of this interview.', 403);
      const { data: parts } = await admin.from('interview_participants').select('id, role, name, email, user_id, identity_confirmed, identity_method, id_shown_at').eq('interview_id', interviewId);
      const { data: qs } = await admin.from('interview_questions').select('id, question_text, sort_order, time_limit_seconds').eq('interview_id', interviewId).order('sort_order');
      const { data: notes } = await admin.from('interview_notes').select('interviewer_id, interviewer_name, question_id, note_text').eq('interview_id', interviewId);
      const { data: scores } = await admin.from('interview_scores').select('interviewer_id, interviewer_name, criterion, score').eq('interview_id', interviewId);
      const { data: feedback } = await admin.from('interview_feedback').select('rating, comment, created_at').eq('interview_id', interviewId);
      // Phase 5 (C7): the rubric for this interview's role wins. A
      // developer and a manager are scored on different criteria.
      // When the role has no rubric, the simple criteria list on the
      // interview row is the fallback, then any criteria already
      // scored.
      const roleRubrics = cleanRoleRubrics((interview as any).role_rubrics);
      const rubricForRole = interview.role_title && Array.isArray(roleRubrics[interview.role_title]) && roleRubrics[interview.role_title].length > 0
        ? roleRubrics[interview.role_title]
        : null;
      const criteria = rubricForRole
        || (Array.isArray((interview as any).criteria) && (interview as any).criteria.length > 0
          ? (interview as any).criteria
          : Array.from(new Set((scores || []).map((s: any) => s.criterion))));
      // Phase 5 (C6): the whole journey, with scores carried forward.
      const rounds = await loadRounds(admin, interview);
      return jsonWithSecurity({
        ok: true,
        interview: { ...interview, criteria },
        participants: parts || [],
        questions: qs || [],
        notes: notes || [],
        scores: scores || [],
        feedback: feedback || [],
        myRole: isLead ? 'lead' : 'interviewer',
        roleRubrics,
        rubricRole: rubricForRole ? interview.role_title : null,
        rounds,
      });
    }

    // ---- for-meeting: signed-in host or interviewer entering the room ----
    if (action === 'for-meeting') {
      const meetingId = typeof body.meetingId === 'string' ? body.meetingId : '';
      if (!isUuid(meetingId)) return errorWithSecurity('BAD_REQUEST', 'That meeting id is not valid.', 400);
      const { data: iv } = await admin
        .from('interviews')
        .select('id, meeting_id, title, role_title, duration_minutes, scheduled_at, status, candidate_row_id')
        .eq('meeting_id', meetingId)
        .in('status', ['scheduled', 'live', 'paused'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!iv) return jsonWithSecurity({ ok: true, interview: null });
      const role = await callerInterviewRole(admin, iv, accessToken, undefined);
      if (role.role !== 'lead' && role.role !== 'interviewer') {
        return jsonWithSecurity({ ok: true, interview: null });
      }
      const { data: cand } = await admin
        .from('interview_participants')
        .select('id, name, identity_confirmed, id_shown_at')
        .eq('interview_id', (iv as any).id)
        .eq('role', 'candidate')
        .maybeSingle();
      return jsonWithSecurity({
        ok: true,
        interview: { ...(iv as any), role: role.role, candidateName: (cand as any)?.name || '', candidateRowId: (iv as any).candidate_row_id || null, candidateIdentityConfirmed: !!(cand as any)?.identity_confirmed, candidateIdShown: !!(cand as any)?.id_shown_at },
      });
    }

    // ---- send-to-waiting: lead sends the candidate back to the lobby ----
    if (action === 'send-to-waiting') {
      if (!isLead) return errorWithSecurity('FORBIDDEN', 'Only the lead interviewer can send the candidate back.', 403);
      const candidateRowId = (interview as any).candidate_row_id as string | undefined;
      if (candidateRowId) {
        await admin.from('meeting_participants').update({ status: 'Waiting' }).eq('id', candidateRowId).eq('meeting_id', interview.meeting_id);
      }
      await admin.from('interview_events').insert([{
        interview_id: interviewId,
        client_id: `stw-${Date.now()}`,
        event_type: 'candidate-sent-to-waiting',
        detail: 'Candidate sent back to the waiting room',
        severity: 'medium',
        occurred_at: new Date().toISOString(),
        actor: 'interviewer',
      }]);
      return jsonWithSecurity({ ok: true });
    }

    // ---- end ----
    if (action === 'end') {
      if (!isLead) return errorWithSecurity('FORBIDDEN', 'Only the lead interviewer can end the interview.', 403);
      await admin.from('interviews').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', interviewId);
      await admin.from('meetings').update({ status: 'Completed' }).eq('id', interview.meeting_id);
      return jsonWithSecurity({ ok: true });
    }

    // ---- pause ----
    if (action === 'pause') {
      if (!isLead) return errorWithSecurity('FORBIDDEN', 'Only the lead interviewer can pause the interview.', 403);
      const paused = body.paused === true;
      await admin.from('interviews').update({ status: paused ? 'paused' : 'live' }).eq('id', interviewId);
      return jsonWithSecurity({ ok: true, status: paused ? 'paused' : 'live' });
    }

    // ---- resend-link ----
    if (action === 'resend-link') {
      if (!isHost) return errorWithSecurity('FORBIDDEN', 'Only the host can resend links.', 403);
      const participantId = typeof body.participantId === 'string' ? body.participantId : '';
      if (!isUuid(participantId)) return errorWithSecurity('BAD_REQUEST', 'Choose a participant.', 400);
      const { data: row } = await admin.from('interview_participants').select('*').eq('id', participantId).eq('interview_id', interviewId).maybeSingle();
      if (!row || !isEmail((row as any).email)) return errorWithSecurity('BAD_REQUEST', 'That participant has no email address.', 400);
      const link = joinLink(interviewId, (row as any).token);
      const when = new Date(interview.scheduled_at || interview.created_at).toLocaleString();
      const isCand = (row as any).role === 'candidate';
      const companyName = await creatorCompany(admin, caller);
      let slotOptions: { label: string; url: string }[] = [];
      if (isCand) {
        const { data: slotRows } = await admin.from('interview_slots')
          .select('slot_at').eq('interview_id', interviewId).order('slot_at', { ascending: true }).limit(3);
        slotOptions = (slotRows || []).map((r: any) => ({
          label: new Date(r.slot_at).toLocaleString(),
          url: `${link}&slot=${encodeURIComponent(new Date(r.slot_at).toISOString())}`,
        }));
      }
      const { subject, text, html } = inviteEmailBody((row as any).name, interview.title, interview.role_title, link, slotOptions.length > 0 ? `Choose one of ${slotOptions.length} times below` : when, isCand, undefined, isCand ? practiceLink(interviewId, (row as any).token) : undefined, caller.user_metadata?.full_name || '', companyName, slotOptions);
      const r = await sendMail((row as any).email, subject, text, html, { replyTo: caller.email || undefined, fromName: companyName ? `${companyName} via GIIN Meet` : 'GIIN Meet' });
      if (!r.ok) return jsonWithSecurity({ ok: false, sent: false, reason: r.reason });
      return jsonWithSecurity({ ok: true, sent: true });
    }

    // ---- confirm-identity (ID to camera) ----
    if (action === 'confirm-identity') {
      if (!isLead) return errorWithSecurity('FORBIDDEN', 'Only the lead interviewer can confirm identity.', 403);
      const participantId = typeof body.participantId === 'string' ? body.participantId : '';
      if (!isUuid(participantId)) return errorWithSecurity('BAD_REQUEST', 'Choose a participant.', 400);
      await admin.from('interview_participants').update({
        identity_confirmed: true,
        identity_method: 'id-camera',
        identity_confirmed_at: new Date().toISOString(),
      }).eq('id', participantId).eq('interview_id', interviewId).eq('role', 'candidate');
      return jsonWithSecurity({ ok: true });
    }

    // ---- ask-question: lead puts a question up, written to the timeline ----
    // Phase 2 (C1): the question-asked event carries the question id in
    // interview_events.question_id (giinmeet_phase2_flags.sql), so the
    // timeline knows exactly when each question started and later flags
    // can be pinned to it. The question text stays in detail, as before.
    if (action === 'ask-question') {
      if (!isLead) return errorWithSecurity('FORBIDDEN', 'Only the lead interviewer can ask a question.', 403);
      const questionId = typeof body.questionId === 'string' ? body.questionId : '';
      const { data: q } = await admin.from('interview_questions').select('id, question_text').eq('id', questionId).eq('interview_id', interviewId).maybeSingle();
      if (!q) return errorWithSecurity('BAD_REQUEST', 'That question does not exist.', 400);
      const now = new Date().toISOString();
      const { error: askErr } = await admin.from('interview_events').insert([{
        interview_id: interviewId,
        client_id: `q-${questionId}-${Date.now()}`,
        event_type: 'question-asked',
        detail: (q as any).question_text,
        severity: 'low',
        occurred_at: now,
        actor: 'interviewer',
        question_id: questionId,
      }]);
      if (askErr && (askErr as any).code === '42703') {
        // The Phase 2 column has not been added yet: record the question
        // without the id pin. The panel and report still pin flags to
        // this question by its time.
        await admin.from('interview_events').insert([{
          interview_id: interviewId,
          client_id: `q-${questionId}-${Date.now()}`,
          event_type: 'question-asked',
          detail: (q as any).question_text,
          severity: 'low',
          occurred_at: now,
          actor: 'interviewer',
        }]);
      }
      return jsonWithSecurity({ ok: true, askedAt: now });
    }

    // ---- notes-save / scores-save: interviewer only ----
    if (action === 'notes-save') {
      if (!isInterviewer) return errorWithSecurity('FORBIDDEN', 'Only an interviewer can save notes.', 403);
      const questionId = typeof body.questionId === 'string' && isUuid(body.questionId) ? body.questionId : null;
      const text = cleanText(body.text, 5000);
      const who = mine.participant?.id || caller.id;
      const whoName = mine.participant?.name || caller.user_metadata?.full_name || caller.email || 'Interviewer';
      await admin.from('interview_notes').upsert([{
        interview_id: interviewId,
        interviewer_id: who,
        interviewer_name: whoName,
        question_id: questionId,
        note_text: text,
        updated_at: new Date().toISOString(),
      }], { onConflict: 'interview_id,interviewer_id,question_id' });
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'scores-save') {
      if (!isInterviewer) return errorWithSecurity('FORBIDDEN', 'Only an interviewer can save scores.', 403);
      const criterion = cleanText(body.criterion, 120);
      const score = typeof body.score === 'number' ? Math.max(1, Math.min(5, Math.round(body.score))) : 0;
      if (!criterion || !score) return errorWithSecurity('BAD_REQUEST', 'Give a criterion and a score from 1 to 5.', 400);
      const who = mine.participant?.id || caller.id;
      const whoName = mine.participant?.name || caller.user_metadata?.full_name || caller.email || 'Interviewer';
      await admin.from('interview_scores').upsert([{
        interview_id: interviewId,
        interviewer_id: who,
        interviewer_name: whoName,
        criterion,
        score,
        updated_at: new Date().toISOString(),
      }], { onConflict: 'interview_id,interviewer_id,criterion' });
      return jsonWithSecurity({ ok: true });
    }

    // ---- questions-save: host only, replaces the question set ----
    if (action === 'questions-save') {
      if (!isHost) return errorWithSecurity('FORBIDDEN', 'Only the host can change the questions.', 403);
      const questions = Array.isArray(body.questions) ? body.questions : [];
      await admin.from('interview_questions').delete().eq('interview_id', interviewId);
      const qRows = questions
        .filter((q: any) => q && typeof q.text === 'string' && q.text.trim())
        .slice(0, 50)
        .map((q: any, i: number) => ({
          interview_id: interviewId,
          question_text: cleanText(q.text, 1000),
          sort_order: i,
          time_limit_seconds: typeof q.timeLimitSeconds === 'number' && q.timeLimitSeconds > 0
            ? Math.min(3600, Math.round(q.timeLimitSeconds)) : null,
        }));
      if (qRows.length > 0) await admin.from('interview_questions').insert(qRows);
      return jsonWithSecurity({ ok: true, count: qRows.length });
    }

    // ---- rubrics-save: host replaces the per-role rubrics (C7) ----
    if (action === 'rubrics-save') {
      if (!isHost) return errorWithSecurity('FORBIDDEN', 'Only the host can change the scoring rubrics.', 403);
      const roleRubrics = cleanRoleRubrics(body.roleRubrics);
      const { error } = await admin.from('interviews').update({ role_rubrics: roleRubrics }).eq('id', interviewId);
      if (error) {
        if ((error as any).code === '42703') {
          return errorWithSecurity('BAD_REQUEST', 'Run giinmeet_phase5_c6_c7_c12.sql in Supabase first, then save the rubric again.', 400);
        }
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, roleRubrics });
    }

    // ---- templates ----
    if (action === 'templates-list') {
      const { data } = await admin.from('interview_templates').select('*').eq('host_id', caller.id).order('created_at', { ascending: false }).limit(20);
      return jsonWithSecurity({ ok: true, templates: data || [] });
    }
    if (action === 'templates-save') {
      const name = cleanText(body.name, 120);
      if (!name) return errorWithSecurity('BAD_REQUEST', 'Name the template.', 400);
      const questions = Array.isArray(body.questions) ? body.questions.filter((q: any) => q && typeof q.text === 'string' && q.text.trim()).slice(0, 50) : [];
      const criteria = Array.isArray(body.criteria) ? body.criteria.filter((c: any) => typeof c === 'string' && c.trim()).slice(0, 10) : [];
      const { data, error } = await admin.from('interview_templates').insert([{
        host_id: caller.id,
        name,
        role_title: cleanText(body.roleTitle, 200),
        questions,
        criteria,
        default_time_limit_seconds: typeof body.defaultTimeLimitSeconds === 'number' ? Math.min(3600, Math.round(body.defaultTimeLimitSeconds)) : null,
      }]).select().maybeSingle();
      if (error || !data) return internalError(TAG, error);
      return jsonWithSecurity({ ok: true, template: data });
    }

    // ---- recording-link: signed URL for the stored recording ----
    if (action === 'recording-link') {
      if (!isInterviewer) return errorWithSecurity('FORBIDDEN', 'Only an interviewer can open the recording.', 403);
      if (!interview.recording_path) return errorWithSecurity('NOT_FOUND', 'No recording was uploaded for this interview yet.', 404);
      const { data, error } = await admin.storage.from('interview-recordings').createSignedUrl(interview.recording_path, 3600);
      if (error || !data?.signedUrl) return internalError(TAG, error);
      return jsonWithSecurity({ ok: true, url: data.signedUrl });
    }

    // ---- transcript-save: Phase 5 (C8). The lead interviewer's
    // client saves the live caption lines with their exact times, so
    // the report can mark each flag at the line that was being spoken.
    // Lines are stored as JSON in interviews.transcript_text (the
    // existing column, no new table). A plain-text transcript saved
    // before this change stays plain text and the report says so.
    if (action === 'transcript-save') {
      if (!isInterviewer) return errorWithSecurity('FORBIDDEN', 'Only an interviewer can save the transcript.', 403);
      const rawLines = Array.isArray(body.lines) ? body.lines : [];
      if (rawLines.length === 0) return jsonWithSecurity({ ok: true, saved: 0 });
      const lines = rawLines.slice(0, 500).map((l: any) => ({
        name: typeof l?.name === 'string' ? cleanText(l.name, 120) : '',
        text: cleanText(l?.text, 2000),
        time: typeof l?.time === 'string' ? cleanText(l.time, 20) : '',
        at: typeof l?.at === 'string' && !Number.isNaN(new Date(l.at).getTime()) ? new Date(l.at).toISOString() : null,
      })).filter((l: any) => l.text);
      if (lines.length === 0) return jsonWithSecurity({ ok: true, saved: 0 });
      await admin.from('interviews').update({ transcript_text: JSON.stringify(lines) }).eq('id', interviewId);
      return jsonWithSecurity({ ok: true, saved: lines.length });
    }

    // ---- analytics: Phase 5 (C11). Host only. Counts from stored
    // data only: flags (medium and high events) per candidate, time
    // per question from question-asked events, and scores from
    // interview_scores. A question with no next question and no
    // interview end has no measured time and is left out of the
    // average, never guessed.
    if (action === 'analytics') {
      if (!isHost) return errorWithSecurity('FORBIDDEN', 'Only the host can see interview analytics.', 403);
      const roleTitle = typeof body.roleTitle === 'string' ? cleanText(body.roleTitle, 200) : '';
      const { data: allRows } = await admin
        .from('interviews')
        .select('role_title')
        .eq('host_id', caller.id)
        .order('created_at', { ascending: false })
        .limit(200);
      const roles = Array.from(new Set((allRows || []).map((r: any) => r.role_title).filter((r: any) => typeof r === 'string' && r.trim())));
      let query = admin
        .from('interviews')
        .select('id, title, role_title, status, scheduled_at, started_at, ended_at')
        .eq('host_id', caller.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (roleTitle) query = query.eq('role_title', roleTitle);
      const { data: ivRows } = await query;
      const list = ivRows || [];
      const interviews: any[] = [];
      let flagSum = 0;
      let scoreSum = 0;
      let scoreInterviews = 0;
      let questionSecondsSum = 0;
      let measuredQuestions = 0;
      for (const iv of list) {
        const { data: cand } = await admin
          .from('interview_participants')
          .select('name')
          .eq('interview_id', (iv as any).id)
          .eq('role', 'candidate')
          .maybeSingle();
        const { count: flagCount } = await admin
          .from('interview_events')
          .select('id', { count: 'exact', head: true })
          .eq('interview_id', (iv as any).id)
          .in('severity', ['medium', 'high']);
        const { data: scores } = await admin
          .from('interview_scores')
          .select('score')
          .eq('interview_id', (iv as any).id);
        const scoreList = (scores || []).map((s: any) => s.score).filter((s: any) => typeof s === 'number');
        const avgScore = scoreList.length > 0 ? scoreList.reduce((a: number, b: number) => a + b, 0) / scoreList.length : null;
        const { data: asked } = await admin
          .from('interview_events')
          .select('occurred_at, detail, question_id')
          .eq('interview_id', (iv as any).id)
          .eq('event_type', 'question-asked')
          .order('occurred_at', { ascending: true })
          .limit(50);
        const askedList = asked || [];
        const endedAt = (iv as any).ended_at ? new Date((iv as any).ended_at).getTime() : null;
        const questions = askedList.map((a: any, i: number) => {
          const start = new Date(a.occurred_at).getTime();
          const next = i + 1 < askedList.length ? new Date(askedList[i + 1].occurred_at).getTime() : endedAt;
          const seconds = next !== null && !Number.isNaN(start) && next > start ? Math.round((next - start) / 1000) : null;
          if (seconds !== null) {
            questionSecondsSum += seconds;
            measuredQuestions += 1;
          }
          return { text: typeof a.detail === 'string' ? a.detail : '', seconds };
        });
        const flags = flagCount || 0;
        flagSum += flags;
        if (avgScore !== null) {
          scoreSum += avgScore;
          scoreInterviews += 1;
        }
        interviews.push({
          id: (iv as any).id,
          title: (iv as any).title,
          roleTitle: (iv as any).role_title,
          candidateName: (cand as any)?.name || '',
          status: (iv as any).status,
          scheduledAt: (iv as any).scheduled_at,
          flagCount: flags,
          avgScore,
          scoreCount: scoreList.length,
          questions,
        });
      }
      return jsonWithSecurity({
        ok: true,
        roles,
        role: roleTitle || null,
        summary: {
          interviews: list.length,
          candidates: interviews.filter((i) => i.candidateName).length,
          avgFlagsPerCandidate: list.length > 0 ? flagSum / list.length : null,
          avgScore: scoreInterviews > 0 ? scoreSum / scoreInterviews : null,
          avgSecondsPerQuestion: measuredQuestions > 0 ? questionSecondsSum / measuredQuestions : null,
          measuredQuestions,
        },
        interviews,
      });
    }

    // ---- ics: calendar file for one participant ----
    if (action === 'ics') {
      if (!isInterviewer && !isHost) return errorWithSecurity('FORBIDDEN', 'Only an interviewer can download the invite.', 403);
      const participantId = typeof body.participantId === 'string' ? body.participantId : '';
      let link = '';
      if (isUuid(participantId)) {
        const { data: row } = await admin.from('interview_participants').select('token').eq('id', participantId).eq('interview_id', interviewId).maybeSingle();
        if (row) link = joinLink(interviewId, (row as any).token);
      }
      const start = new Date(interview.scheduled_at || interview.created_at);
      const ics = icsContent(interview.title, interview.role_title, start, interview.duration_minutes, link);
      return new Response(ics, {
        status: 200,
        headers: { ...{ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="interview-${interviewId.slice(0, 8)}.ics"` } },
      });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (e: any) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError(TAG, e);
  }
}
