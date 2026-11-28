// Phase 4 (B6), pinned chat messages.
//
// Pins live in their own table so every participant in the room sees
// the same pinned messages. A pin snapshots the sender and the text
// at pin time, so the pinned area still reads correctly later.
//
// GET ?meetingId=...&accessToken=...
//   Host or admitted participant only. Returns { ok, pins } in pin order.
// POST { meetingId, accessToken, messageId }
//   Pin one chat message. Host, co-host, or moderator only (the host
//   grants those roles, so "any participant the host allows" is exactly
//   co-hosts and moderators; everyone else gets 403). The message must
//   be a real chat message of this meeting. Pinning the same message
//   twice keeps one pin.
// DELETE ?meetingId=...&messageId=...&accessToken=...
//   Unpin one message. Same permission as pinning.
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

const TABLE_MISSING =
  'Pinned messages need the Phase 4 database setup first (run giinmeet_phase4_chat.sql).';

async function canPin(admin: any, meetingId: string, userId: string): Promise<boolean> {
  if (await isHost(admin, meetingId, userId)) return true;
  const { data: row } = await admin
    .from('meeting_participants')
    .select('id, role')
    .eq('meeting_id', meetingId)
    .eq('user_id', userId)
    .eq('status', 'Admitted')
    .maybeSingle();
  if (!row) return false;
  return (row as any).role === 'CoHost' || (row as any).role === 'Moderator';
}

function toPin(p: any) {
  return {
    id: p.id,
    messageId: p.message_id,
    senderName: p.sender_name,
    text: p.text,
    pinnedByName: p.pinned_by_name || null,
    pinnedAt: p.pinned_at,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'pinned-messages', 60, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    const accessToken = req.nextUrl.searchParams.get('accessToken') || undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, accessToken);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to read pinned messages.', 401);
    }
    if (!(await isHostOrAdmitted(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'You cannot read this meeting record.', 403);
    }
    const { data, error } = await admin
      .from('meeting_pinned_messages')
      .select('id, message_id, sender_name, text, pinned_by_name, pinned_at')
      .eq('meeting_id', meetingId)
      .order('pinned_at', { ascending: true });
    if (error) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, pins: [] });
    }
    return jsonWithSecurity({ ok: true, pins: (data || []).map(toPin) });
  } catch (err) {
    return internalError('Pinned Messages API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'pinned-messages', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    const messageId = body.messageId as string | undefined;
    if (!isUuid(meetingId) || !isUuid(messageId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting and message are required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to pin a message.', 401);
    }
    if (!(await canPin(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'Only the host, a co-host, or a moderator can pin messages.', 403);
    }
    const { data: message } = await admin
      .from('messages')
      .select('id, sender_name, text')
      .eq('id', messageId)
      .eq('thread_id', meetingId)
      .maybeSingle();
    if (!message) {
      return errorWithSecurity('NOT_FOUND', 'That message was not found in this meeting.', 404);
    }
    const { data, error } = await admin
      .from('meeting_pinned_messages')
      .upsert(
        {
          meeting_id: meetingId,
          message_id: messageId,
          sender_name: (message as any).sender_name || 'Participant',
          text: (message as any).text || '',
          pinned_by: user.id,
          pinned_by_name: (user as any).user_metadata?.full_name || (user as any).email || null,
        },
        { onConflict: 'meeting_id,message_id' },
      )
      .select('id, message_id, sender_name, text, pinned_by_name, pinned_at')
      .maybeSingle();
    if (error || !data) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    return jsonWithSecurity({ ok: true, pin: toPin(data) });
  } catch (err) {
    return internalError('Pinned Messages API', err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'pinned-messages', 30, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    const messageId = req.nextUrl.searchParams.get('messageId') || '';
    const accessToken = req.nextUrl.searchParams.get('accessToken') || undefined;
    if (!isUuid(meetingId) || !isUuid(messageId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting and message are required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, accessToken);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to unpin a message.', 401);
    }
    if (!(await canPin(admin, meetingId, user.id))) {
      return errorWithSecurity('FORBIDDEN', 'Only the host, a co-host, or a moderator can unpin messages.', 403);
    }
    const { error } = await admin
      .from('meeting_pinned_messages')
      .delete()
      .eq('meeting_id', meetingId)
      .eq('message_id', messageId);
    if (error) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    return jsonWithSecurity({ ok: true });
  } catch (err) {
    return internalError('Pinned Messages API', err);
  }
}
