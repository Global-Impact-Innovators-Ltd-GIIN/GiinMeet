// Meeting notes email: right after the meeting, the notes go straight
// to people's emails.
//
// POST { meetingId, accessToken?, participantRowId?, mode, toEmail? }
//   mode 'auto' ..... host only, called when the host ends the meeting.
//                    Every signed-in participant gets one email with
//                    their own private notes plus the shared notes.
//                    A second automatic send to the same address is
//                    never sent twice for one meeting (the email log
//                    table stops it), and ending the meeting twice
//                    sends nothing twice.
//   mode 'manual' ... any admitted participant, the Library "Email my
//                    notes" button. Sends only to the caller: their own
//                    private notes plus the shared notes. A signed-in
//                    caller is emailed at their profile address; a guest
//                    (no account, no address on file) supplies the
//                    address in toEmail, which must be a valid email.
//
// Guests without an account have no email on file: the join flow
// collects a name, not an email address. In automatic mode those guests
// are listed in the noEmail answer, honestly, and nothing is faked as
// sent to them. The fix for that is a follow-up: collect an email when
// a guest joins, which is a change to the join flow and is not built
// here.
//
// The email goes through the existing mailer (Resend, from
// noreply@mail.nimdaukus.com). With no RESEND_API_KEY configured it
// answers NO_RESEND_CONFIG and nothing is sent. No AI anywhere: the
// email is the notes as people wrote them, word for word.
// Rate limited: 5 sends per meeting per hour per mode, plus the
// per-IP limit every route has.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  errorWithSecurity,
  getAdminClient,
  internalError,
  isEmail,
  isUuid,
  jsonWithSecurity,
  rateLimit,
  readJsonBody,
} from '../../_lib/security';
import { resolveC2bCaller } from '../../_lib/c2b';
import { sendMail } from '../../../../src/utils/mailer';

const APP_ORIGIN = 'https://giinmeet.nimdaukus.com';
const MAX_NOTES_PER_SECTION = 100;

interface NoteRow {
  id: string;
  body: string;
  visibility: string | null;
  user_id: string | null;
  author_key: string | null;
  author_name: string | null;
  updated_by_name: string | null;
  updated_at: string | null;
}

interface Recipient {
  email: string;
  userId: string | null;
  participantRowId: string | null;
  name: string;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtWhen(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function buildText(title: string, when: string, privates: NoteRow[], shared: NoteRow[], padText: string): string {
  const lines: string[] = [];
  lines.push(`Here are your notes from ${title}${when ? ` (${when})` : ''}.`, '');
  lines.push('YOUR PRIVATE NOTES');
  if (privates.length === 0) {
    lines.push('You did not write any private notes in this meeting.');
  } else {
    for (const n of privates.slice(0, MAX_NOTES_PER_SECTION)) lines.push(`- ${n.body}`);
    if (privates.length > MAX_NOTES_PER_SECTION) lines.push(`(and ${privates.length - MAX_NOTES_PER_SECTION} more private notes, read them in the Library.)`);
  }
  lines.push('', 'SHARED NOTES');
  if (shared.length === 0) {
    lines.push('No shared notes were taken in this meeting.');
  } else {
    for (const n of shared.slice(0, MAX_NOTES_PER_SECTION)) {
      const who = n.author_name || n.updated_by_name || '';
      lines.push(who ? `- ${who}: ${n.body}` : `- ${n.body}`);
    }
    if (shared.length > MAX_NOTES_PER_SECTION) lines.push(`(and ${shared.length - MAX_NOTES_PER_SECTION} more shared notes, read them in the Library.)`);
  }
  if (padText) {
    lines.push('', 'SHARED NOTES PAD', padText);
  }
  lines.push('', 'You can read these notes again in GiinMeet, in the Library, under this meeting.');
  lines.push('You are receiving this because you attended this meeting.');
  return lines.join('\n');
}

function buildHtml(title: string, when: string, privates: NoteRow[], shared: NoteRow[], padText: string): string {
  const noteItems = (rows: NoteRow[]) =>
    rows.slice(0, MAX_NOTES_PER_SECTION).map((n) => {
      const who = n.author_name || n.updated_by_name || '';
      return `<li>${who ? `<strong>${esc(who)}:</strong> ` : ''}${esc(n.body).replace(/\n/g, '<br>')}</li>`;
    }).join('');
  const more = (rows: NoteRow[]) =>
    rows.length > MAX_NOTES_PER_SECTION
      ? `<p>(and ${rows.length - MAX_NOTES_PER_SECTION} more notes, read them in the Library.)</p>`
      : '';
  return [
    `<p>Here are your notes from <strong>${esc(title)}</strong>${when ? ` (${esc(when)})` : ''}.</p>`,
    '<h3>Your private notes</h3>',
    privates.length === 0
      ? '<p>You did not write any private notes in this meeting.</p>'
      : `<ul>${noteItems(privates)}</ul>${more(privates)}`,
    '<h3>Shared notes</h3>',
    shared.length === 0
      ? '<p>No shared notes were taken in this meeting.</p>'
      : `<ul>${noteItems(shared)}</ul>${more(shared)}`,
    padText ? `<h3>Shared notes pad</h3><p>${esc(padText).replace(/\n/g, '<br>')}</p>` : '',
    `<p><a href="${APP_ORIGIN}/#/dashboard">Read your notes again in GiinMeet</a></p>`,
    '<p style="color:#64748B;font-size:12px">You are receiving this because you attended this meeting.</p>',
  ].join('');
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'notes-email', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    const mode = body.mode === 'manual' ? 'manual' : 'auto';
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const caller = await resolveC2bCaller(admin, meetingId, body);
    if (!caller) {
      return errorWithSecurity('UNAUTHORIZED', 'Join the meeting to email its notes.', 401);
    }
    if (mode === 'auto' && !caller.isHost) {
      return errorWithSecurity('FORBIDDEN', 'Only the meeting host can send the notes to everyone.', 403);
    }
    const sendLimit = rateLimit(`notes-email-${mode}:${meetingId}`, 5, 60 * 60 * 1000);
    if (!sendLimit.allowed) {
      return errorWithSecurity(
        'RATE_LIMITED',
        'The notes for this meeting were already emailed recently. Please wait a while before sending them again.',
        429,
      );
    }

    const { data: meeting } = await admin
      .from('meetings')
      .select('id, title, time, admin_id, user_id')
      .eq('id', meetingId)
      .maybeSingle();
    if (!meeting) {
      return errorWithSecurity('NOT_FOUND', 'The meeting could not be found.', 404);
    }
    const title = String((meeting as any).title || 'GiinMeet meeting');
    const when = fmtWhen((meeting as any).time || null);

    // All notes for the meeting, split per recipient below. A missing
    // table (SQL not run yet) means there are no notes to email.
    let allNotes: NoteRow[] = [];
    let notesConfigured = true;
    try {
      const { data, error } = await admin
        .from('meeting_notes')
        .select('id, body, visibility, user_id, author_key, author_name, updated_by_name, updated_at')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: true });
      if (error) notesConfigured = false;
      else allNotes = (data || []) as NoteRow[];
    } catch (e) {
      notesConfigured = false;
    }
    if (!notesConfigured) {
      return jsonWithSecurity({
        ok: false,
        reason: 'NOT_CONFIGURED',
        message: 'Notes need the database setup first (run giinmeet_notes.sql).',
      });
    }
    const shared = allNotes.filter((n) => (n.visibility || 'shared') === 'shared');

    // The shared pad text, if the host saved it or it is still there.
    let padText = '';
    try {
      const { data: pad } = await admin
        .from('meeting_live_notes')
        .select('body')
        .eq('meeting_id', meetingId)
        .maybeSingle();
      padText = String((pad as any)?.body || '').trim();
    } catch (e) {
      padText = '';
    }

    // Who gets an email.
    const recipients: Recipient[] = [];
    const noEmail: string[] = [];
    if (mode === 'manual') {
      if (caller.userId) {
        const { data: profile } = await admin
          .from('profiles')
          .select('email')
          .eq('id', caller.userId)
          .maybeSingle();
        const email = (profile as any)?.email;
        if (email && isEmail(email)) {
          recipients.push({ email: String(email).toLowerCase(), userId: caller.userId, participantRowId: caller.participantRowId, name: caller.name });
        } else {
          noEmail.push(caller.name);
        }
      } else {
        const toEmail = body.toEmail as string | undefined;
        if (toEmail && isEmail(toEmail)) {
          recipients.push({ email: String(toEmail).toLowerCase(), userId: null, participantRowId: caller.participantRowId, name: caller.name });
        } else {
          return jsonWithSecurity({
            ok: false,
            reason: 'NO_EMAIL',
            message: 'No email address is on file for this guest. Type the address to send the notes to.',
          });
        }
      }
    } else {
      const hostId = (meeting as any).admin_id || (meeting as any).user_id || null;
      const { data: participants } = await admin
        .from('meeting_participants')
        .select('id, user_id, name, status')
        .eq('meeting_id', meetingId)
        .eq('status', 'Admitted');
      const rows = (participants || []) as any[];
      const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
      if (hostId && !userIds.includes(hostId)) userIds.push(hostId);
      const emailsByUser = new Map<string, string>();
      if (userIds.length > 0) {
        const { data: profiles } = await admin
          .from('profiles')
          .select('id, email')
          .in('id', userIds);
        for (const p of profiles || []) {
          if ((p as any).email && isEmail((p as any).email)) {
            emailsByUser.set((p as any).id, String((p as any).email).toLowerCase());
          }
        }
      }
      const seenEmails = new Set<string>();
      const addRecipient = (email: string | undefined, userId: string | null, participantRowId: string | null, name: string) => {
        if (email && isEmail(email) && !seenEmails.has(String(email).toLowerCase())) {
          seenEmails.add(String(email).toLowerCase());
          recipients.push({ email: String(email).toLowerCase(), userId, participantRowId, name });
        }
      };
      if (hostId) {
        addRecipient(emailsByUser.get(hostId), hostId, null, 'Host');
      }
      for (const r of rows) {
        if (r.user_id) {
          addRecipient(emailsByUser.get(r.user_id), r.user_id, r.id, r.name || 'Participant');
        } else {
          noEmail.push(r.name || 'Guest');
        }
      }
      if (hostId && !emailsByUser.get(hostId) && !rows.some((r) => r.user_id === hostId)) {
        noEmail.push('Host');
      }
    }

    if (recipients.length === 0) {
      return jsonWithSecurity({
        ok: false,
        reason: 'NO_RECIPIENTS',
        message: 'Nobody to send to: no attendee email is on file.',
        noEmail,
      });
    }

    // Automatic sends skip anyone already emailed for this meeting.
    let alreadySent: string[] = [];
    if (mode === 'auto') {
      try {
        const { data: logged } = await admin
          .from('meeting_notes_email_log')
          .select('recipient_email')
          .eq('meeting_id', meetingId)
          .eq('kind', 'auto');
        alreadySent = ((logged || []) as any[]).map((r) => String(r.recipient_email).toLowerCase());
      } catch (e) {
        alreadySent = [];
      }
    }
    const toSend = recipients.filter((r) => !alreadySent.includes(r.email));
    const skipped = recipients.filter((r) => alreadySent.includes(r.email)).map((r) => r.email);
    if (toSend.length === 0) {
      return jsonWithSecurity({ ok: true, sent: [], skipped, noEmail, message: 'The notes were already emailed for this meeting.' });
    }

    const subject = `Your GiinMeet notes: ${title}`;
    let sent = 0;
    const failed: string[] = [];
    for (const r of toSend) {
      const privates = allNotes.filter(
        (n) =>
          (n.visibility || 'shared') === 'private' &&
          ((r.userId && n.user_id === r.userId) || (r.participantRowId && n.author_key === r.participantRowId)),
      );
      const text = buildText(title, when, privates, shared, padText);
      const html = buildHtml(title, when, privates, shared, padText);
      const result = await sendMail(r.email, subject, text, html);
      if (result.ok) {
        sent += 1;
        try {
          await admin.from('meeting_notes_email_log').insert([
            { meeting_id: meetingId, recipient_email: r.email, kind: mode },
          ]);
        } catch (e) {
          // The log is a record, never a reason to report a failure.
        }
      } else {
        failed.push(r.email);
        if ((result as any).reason === 'NO_RESEND_CONFIG') {
          return jsonWithSecurity({
            ok: false,
            reason: 'NO_RESEND_CONFIG',
            message: 'Notes emails need the email service configured (RESEND_API_KEY in Vercel). Nothing was sent.',
          });
        }
      }
    }
    if (sent === 0) {
      return jsonWithSecurity({
        ok: false,
        reason: 'SEND_FAILED',
        message: 'The notes could not be emailed. Please try again later.',
        failed,
        noEmail,
      });
    }
    return jsonWithSecurity({ ok: true, sent: toSend.filter((r) => !failed.includes(r.email)).map((r) => r.email), skipped, failed, noEmail });
  } catch (err) {
    return internalError('Meeting Notes Email API', err);
  }
}
