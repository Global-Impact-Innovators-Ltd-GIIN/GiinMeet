// Phase 4 (B3), chat saved with the meeting.
//
// The chat messages already persist in the messages table (thread_id
// is the meeting id), so the saved chat is a frozen record of them,
// tied to the meeting, readable after the meeting ends.
//
// POST { meetingId, accessToken }
//   Host only. Snapshots every chat message of the meeting into
//   meeting_saved_chats (plain text plus the message list), so the
//   record stays put even if the live chat changes later. Called
//   fire-and-forget when the host ends the meeting, and from the
//   dashboard record panel. A missing table never fails the meeting
//   end, it answers NOT_CONFIGURED instead.
// GET ?meetingId=...
//   Host or admitted participant only. Returns { ok, saved, messages }.
//   `saved` is the frozen record (null when nothing was saved yet);
//   `messages` always comes from the live messages table, so the saved
//   chat is viewable and downloadable after the meeting even when the
//   host never pressed save and even before the Phase 4 SQL has run.
// Rate limited; every value validated server-side.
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
import { bearerToken } from '../../_lib/bearer';

const TABLE_MISSING =
  'Saved chat needs the Phase 4 database setup first (run giinmeet_phase4_chat.sql).';

function toMessage(m: any) {
  return {
    id: m.id,
    senderName: m.sender_name,
    text: m.text,
    createdAt: m.created_at,
  };
}

async function loadMessages(admin: any, meetingId: string) {
  const { data, error } = await admin
    .from('messages')
    .select('id, sender_name, text, created_at')
    .eq('thread_id', meetingId)
    .order('created_at', { ascending: true });
  if (error) return null;
  return (data || []).map(toMessage);
}

function chatTextFor(title: string | null, messages: any[]): string {
  const lines = messages.map(
    (m) => `[${m.createdAt ? new Date(m.createdAt).toLocaleString() : ''}] ${m.senderName}: ${m.text}`,
  );
  return [`GiinMeet saved chat${title ? ` - ${title}` : ''}`, `Messages: ${messages.length}`, '', ...lines].join('\n');
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'saved-chat', 60, 60 * 1000);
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
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to read the saved chat.', 401);
    }
    if (!(await isHostOrAdmitted(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'You cannot read this meeting record.', 403);
    }
    const messages = await loadMessages(admin, meetingId);
    if (messages === null) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: 'The meeting chat could not be loaded.', saved: null, messages: [] });
    }
    const { data: saved } = await admin
      .from('meeting_saved_chats')
      .select('meeting_id, title, message_count, chat_text, messages, saved_at')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    return jsonWithSecurity({
      ok: true,
      saved: saved
        ? {
            title: (saved as any).title,
            messageCount: (saved as any).message_count,
            chatText: (saved as any).chat_text,
            messages: (saved as any).messages || [],
            savedAt: (saved as any).saved_at,
          }
        : null,
      messages,
    });
  } catch (err) {
    return internalError('Saved Chat API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'saved-chat', 30, 60 * 1000);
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
      return errorWithSecurity('UNAUTHORIZED', 'Only the meeting host can save the chat.', 401);
    }
    if (!(await isHost(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'Only the meeting host can save the chat.', 403);
    }
    const { data: meeting } = await admin
      .from('meetings')
      .select('id, title')
      .eq('id', meetingId)
      .maybeSingle();
    const messages = await loadMessages(admin, meetingId);
    if (messages === null) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: 'The meeting chat could not be loaded.' });
    }
    const title = (meeting as any)?.title || null;
    const { data, error } = await admin
      .from('meeting_saved_chats')
      .upsert(
        {
          meeting_id: meetingId,
          title,
          saved_by: user.id,
          message_count: messages.length,
          chat_text: chatTextFor(title, messages),
          messages,
          saved_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'meeting_id' },
      )
      .select('meeting_id, title, message_count, saved_at')
      .maybeSingle();
    if (error || !data) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    return jsonWithSecurity({ ok: true, messageCount: (data as any).message_count, savedAt: (data as any).saved_at });
  } catch (err) {
    return internalError('Saved Chat API', err);
  }
}
