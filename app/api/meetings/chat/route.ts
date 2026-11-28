import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit, isUuid, readJsonBody } from '../../_lib/security';

// Phase 4 (B5), host chat controls: delete one meeting chat message
// for everyone in the room. There is no DELETE policy on the
// messages table, so this route deletes the row with the service-role
// client after verifying the caller is the host, a co-host or a
// moderator (the same dual credential as the control route: a
// signed-in session token, or an admitted guest co-host's /
// moderator's participant row id). The server then broadcasts
// 'chat-message-deleted' with a `server: true` marker on the
// sig-webrtc channel, so every client removes the message at once.
// Clients that miss the broadcast still drop the message on their
// next chat poll, because the row is gone from the database.
//
// No new table or column is needed, and no SQL needs to run for this.
function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function isCurrentHost(meeting: { admin_id?: string | null; user_id?: string | null } | null, userId: string | null | undefined) {
  if (!meeting || !userId) return false;
  if (meeting.admin_id) return meeting.admin_id === userId;
  return meeting.user_id === userId;
}

async function broadcastToRoom(admin: any, meetingId: string, event: string, payload: any) {
  const channelName = 'sig-webrtc-' + meetingId;
  const ch = admin.channel(channelName, { config: { broadcast: { self: false } } });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out joining the room channel.')), 8000);
      ch.subscribe((status: string) => {
        if (status === 'SUBSCRIBED') { clearTimeout(timer); resolve(); }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timer); reject(new Error('Could not join the room channel (' + status + ').')); }
      });
    });
    const result = await ch.send({ type: 'broadcast', event, payload });
    if (result && result !== 'ok') throw new Error('The room did not accept the broadcast.');
  } finally {
    try { await admin.removeChannel(ch); } catch (e) { /* already gone */ }
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-chat-delete', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const { meetingId, messageId, accessToken, participantRowId } = body;
    if (!meetingId || typeof meetingId !== 'string' || !isUuid(meetingId)) {
      return NextResponse.json({ error: 'BAD_REQUEST', message: 'meetingId is required.' }, { status: 400 });
    }
    if (!messageId || typeof messageId !== 'string' || !isUuid(messageId)) {
      return NextResponse.json({ error: 'BAD_REQUEST', message: 'Choose a message to delete.' }, { status: 400 });
    }
    const admin = getAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'SERVER_MISCONFIGURED', message: 'The video service is not configured on this server.' }, { status: 500 });
    }
    if (!accessToken && !participantRowId) {
      return NextResponse.json({ error: 'UNAUTHORIZED', message: 'Only the host, a co-host or a moderator can delete chat messages.' }, { status: 401 });
    }

    const { data: meeting } = await admin
      .from('meetings')
      .select('id, admin_id, user_id, status')
      .eq('id', meetingId)
      .maybeSingle();
    if (!meeting) {
      return NextResponse.json({ error: 'NOT_FOUND', message: 'This meeting could not be found.' }, { status: 404 });
    }
    if (meeting.status === 'Completed') {
      return NextResponse.json({ error: 'MEETING_ENDED', message: 'This meeting has ended.' }, { status: 403 });
    }

    let isHost = false;
    let isModerator = false;
    if (accessToken) {
      const { data: { user }, error: userError } = await admin.auth.getUser(accessToken);
      if (userError || !user) {
        return NextResponse.json({ error: 'UNAUTHORIZED', message: 'Your session is invalid or has expired. Please sign in again.' }, { status: 401 });
      }
      isHost = isCurrentHost(meeting, user.id);
      if (!isHost) {
        const { data: coRow } = await admin
          .from('meeting_participants')
          .select('id')
          .eq('meeting_id', meetingId)
          .eq('user_id', user.id)
          .in('role', ['CoHost', 'Moderator'])
          .eq('status', 'Admitted')
          .maybeSingle();
        isModerator = !!coRow;
      }
    } else {
      const { data: grow } = await admin
        .from('meeting_participants')
        .select('id, user_id, status, role')
        .eq('id', participantRowId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!grow || grow.status !== 'Admitted' || (grow.role !== 'CoHost' && grow.role !== 'Moderator')) {
        return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host, a co-host or a moderator can delete chat messages.' }, { status: 403 });
      }
      isModerator = true;
      isHost = isCurrentHost(meeting, grow.user_id);
    }
    if (!isHost && !isModerator) {
      return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host, a co-host or a moderator can delete chat messages.' }, { status: 403 });
    }

    // Delete the row only when it belongs to this meeting, so a
    // message id from another meeting can never be deleted here.
    const { data: deleted, error: deleteError } = await admin
      .from('messages')
      .delete()
      .eq('id', messageId)
      .eq('thread_id', meetingId)
      .select('id');
    if (deleteError) {
      console.error('[Chat API] Failed to delete message row:', deleteError);
      return NextResponse.json({ error: 'DB_ERROR', message: 'Could not delete the message.' }, { status: 500 });
    }
    if (!deleted || deleted.length === 0) {
      return NextResponse.json({ error: 'NOT_FOUND', message: 'That message is already gone.' }, { status: 404 });
    }

    try {
      await broadcastToRoom(admin, meetingId, 'chat-message-deleted', { server: true, messageId });
    } catch (e: any) {
      // The row is already gone, so the next chat poll drops the
      // message everywhere anyway. The delete still stands.
      console.error('[Chat API] Delete broadcast failed:', e?.message || e);
    }

    return NextResponse.json({ ok: true, messageId });
  } catch (err: any) {
    console.error('[Chat API] Internal Exception:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR', message: 'An unexpected server error occurred.' }, { status: 500 });
  }
}
