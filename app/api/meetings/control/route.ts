import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { RoomServiceClient, TrackType } from 'livekit-server-sdk';
import { checkRateLimit, isUuid, readJsonBody } from '../../_lib/security';
import { hasPerm } from '../../_lib/hostPerms';
import { addRemoved } from '../../_lib/removed';

// Room controls, host-verified server-side. (Fix Round 7, findings
// #1 + #3: every participant used to broadcast mute/kick/settings to
// the room with no sender check, and guests never even received those
// broadcasts — the sig-webrtc channel was passcode-gated and
// loadDetails sets passcode='' for every non-host. Now the client
// calls this route, the route verifies the caller is the host (or a
// co-host / moderator, for moderation actions), and the SERVER
// broadcasts the event with a `server: true` marker. Receivers ignore
// these events without the marker, so a participant can no longer
// mute, kick, or reconfigure anyone from the browser.)
//
// Phase 3 (Feature 2) — role split, all verified here:
//   - mute-all, mute-participant, unmute-participant, disable-video-all, remove-participant:
//     host, co-host, or moderator. (Remove used to be host-only; it is
//     an in-meeting moderation power, so moderators and co-hosts get
//     it — BUT a co-host / moderator can never remove the host or
//     another role-holder; only the host can remove a co-host or a
//     moderator. See the guard in the remove block below.)
//   - settings-update: host only. Ending the meeting, locking it, and
//     transferring the host role stay host-only too (their own routes).
//   - chat-settings (Phase 4, B5): host, co-host, or moderator. The
//     two chat toggles only (chat off for participants, slow mode),
//     broadcast as a settings-update so existing receivers handle
//     them. Every other setting stays on the host-only path above.
//   - Admit from the waiting room is NOT here: it is the admit route,
//     host + co-host only. A moderator cannot admit people.
//   - remove-participant also deletes the participant row server-side,
//     so the kicked guest leaves even if the broadcast is missed (the
//     participants poll has a self-row-gone check as well).
//
// The broadcast goes out on the sig-webrtc-<id> channel, the same
// channel every client in the room is subscribed to. The server joins
// it with the service-role client and sends once — no websocket is
// kept open.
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
    try { await admin.removeChannel(ch); } catch (e) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    } /* already gone */ }
  }
}

const MODERATOR_ACTIONS = ['mute-all', 'mute-participant', 'unmute-participant', 'disable-video-all', 'remove-participant', 'chat-settings'];
const HOST_ONLY_ACTIONS = ['settings-update'];

export async function POST(req: NextRequest) {
  try {
  const limited = checkRateLimit(req, 'meetings-control', 30, 60 * 1000);
  if (limited) return limited;
    const body = await readJsonBody(req);
    const { meetingId, accessToken, participantRowId, action, targetUserId, targetRowId, settings } = body;
    if (!meetingId || typeof meetingId !== 'string') {
      return NextResponse.json({ error: 'BAD_REQUEST', message: 'meetingId is required.' }, { status: 400 });
    }
    if (!action || (MODERATOR_ACTIONS.indexOf(action) === -1 && HOST_ONLY_ACTIONS.indexOf(action) === -1)) {
      return NextResponse.json({ error: 'BAD_REQUEST', message: 'Unknown control action.' }, { status: 400 });
    }
    const admin = getAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'SERVER_MISCONFIGURED', message: 'The video service is not configured on this server.' }, { status: 500 });
    }

    // Caller credential: a signed-in user's session token, or a guest
    // co-host's / moderator's participant row id (the same dual
    // credential the token route uses). One of them is required.
    if (!accessToken && !participantRowId) {
      return NextResponse.json({ error: 'UNAUTHORIZED', message: 'Only the host, a co-host or a moderator can control the room.' }, { status: 401 });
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

    // Authorise: host (by auth user id), or a co-host / moderator row.
    // A guest role-holder proves it with their participant row id.
    // isModerator covers BOTH granted roles: 'CoHost' and 'Moderator'.
    let isHost = false;
    let isModerator = false;
    let callerRoleName: 'CoHost' | 'Moderator' | null = null;
    let callerUserId: string | null = null;
    if (accessToken) {
      const { data: { user }, error: userError } = await admin.auth.getUser(accessToken);
      if (userError || !user) {
        return NextResponse.json({ error: 'UNAUTHORIZED', message: 'Your session is invalid or has expired. Please sign in again.' }, { status: 401 });
      }
      callerUserId = user.id;
      isHost = isCurrentHost(meeting, user.id);
      if (!isHost) {
        const { data: coRow } = await admin
          .from('meeting_participants')
          .select('id, role')
          .eq('meeting_id', meetingId)
          .eq('user_id', user.id)
          .in('role', ['CoHost', 'Moderator'])
          .eq('status', 'Admitted')
          .maybeSingle();
        isModerator = !!coRow;
        callerRoleName = (coRow as any)?.role || null;
      }
    } else {
      const { data: grow } = await admin
        .from('meeting_participants')
        .select('id, user_id, status, role')
        .eq('id', participantRowId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!grow || grow.status !== 'Admitted' || (grow.role !== 'CoHost' && grow.role !== 'Moderator')) {
        return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host, a co-host or a moderator can control the room.' }, { status: 403 });
      }
      isModerator = true;
      callerUserId = grow.user_id || null;
      callerRoleName = grow.role;
      isHost = isCurrentHost(meeting, grow.user_id);
    }

    const hostOnly = HOST_ONLY_ACTIONS.indexOf(action) !== -1;
    if (hostOnly && !isHost) {
      return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the meeting host can do that.' }, { status: 403 });
    }
    if (!isHost && !isModerator) {
      return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host, a co-host or a moderator can control the room.' }, { status: 403 });
    }
    // Host permission matrix, enforced server-side.
    if (!isHost) {
      const needed = action === 'remove-participant' ? 'removeOthers'
        : action === 'chat-settings' ? 'manageChat' : 'muteOthers';
      if (!(await hasPerm(admin, meetingId, callerRoleName, needed as any))) {
        return NextResponse.json({ error: 'FORBIDDEN', message: 'The host has not given your role that permission.' }, { status: 403 });
      }
    }

    // Kick: delete the row server-side first, so the guest leaves even
    // if the broadcast is missed (the participants poll has a
    // self-row-gone check as a second line of defence).
    let rowDeleted = false;
    if (action === 'remove-participant') {
      const key = targetRowId || targetUserId;
      if (!key) {
        return NextResponse.json({ error: 'BAD_REQUEST', message: 'Choose a participant to remove.' }, { status: 400 });
      }
      // Security audit: the key below is interpolated into a PostgREST
      // .or() filter string. A non-UUID value could inject extra
      // filters (commas separate filters), widening the remove to
      // every participant in the meeting. Both key forms are UUIDs.
      if (!isUuid(key)) {
        return NextResponse.json({ error: 'BAD_REQUEST', message: 'Choose a participant to remove.' }, { status: 400 });
      }
      // Phase 3 (Feature 2): a co-host / moderator may remove ordinary
      // participants, but never the host and never another role-holder.
      // Only the host can remove a co-host or a moderator (and only the
      // host can remove the host — nobody else). Without this, two
      // moderators could remove each other, and a moderator could
      // remove the host who granted them the role.
      if (!isHost) {
        const hostUserId = meeting.admin_id || meeting.user_id;
        if (targetUserId && hostUserId && targetUserId === hostUserId) {
          return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host can remove the host.' }, { status: 403 });
        }
        const { data: targetRow } = await admin
          .from('meeting_participants')
          .select('id, user_id, role')
          .eq('meeting_id', meetingId)
          .or('id.eq.' + key + ',user_id.eq.' + key)
          .maybeSingle();
        if (targetRow && targetRow.user_id && hostUserId && targetRow.user_id === hostUserId) {
          return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host can remove the host.' }, { status: 403 });
        }
        if (targetRow && (targetRow.role === 'CoHost' || targetRow.role === 'Moderator')) {
          return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host can remove a co-host or a moderator.' }, { status: 403 });
        }
      }
      // Removed rule (Suku, 2026-12-11): removed means no join,
      // no rejoin grace, no waiting admission, no token, open
      // meeting included, until the host re-invites. The registry
      // (existing messages table, no new SQL) is written FIRST, so
      // the block holds even if the 'Removed' status value is not
      // set up in the database yet. The row is never deleted: a
      // deleted row let a removed guest join fresh with the link.
      const { data: targetRows } = await admin
        .from('meeting_participants')
        .select('id, user_id, name')
        .eq('meeting_id', meetingId)
        .or('id.eq.' + key + ',user_id.eq.' + key);
      const targets = (targetRows || []) as any[];
      if (targets.length === 0) {
        return NextResponse.json({ error: 'NOT_FOUND', message: 'That participant is not in this meeting.' }, { status: 404 });
      }
      for (const t of targets) {
        const regError = await addRemoved(admin, meetingId,
          { rowId: t.id, userId: t.user_id || null, name: t.name || null }, callerUserId);
        if (regError) {
          console.error('[Control API] Failed to record removal:', regError);
          return NextResponse.json({ error: 'DB_ERROR', message: 'Could not remove the participant from the meeting.' }, { status: 500 });
        }
      }
      const nowIso = new Date().toISOString();
      const { data: removed, error: removeError } = await admin
        .from('meeting_participants')
        .update({ status: 'Removed', updated_at: nowIso })
        .eq('meeting_id', meetingId)
        .or('id.eq.' + key + ',user_id.eq.' + key)
        .select('id');
      if (removeError) {
        // 'Removed' status not set up yet: Declined keeps the row
        // for the host re-invite list, the registry does the block.
        const { data: declined, error: declineError } = await admin
          .from('meeting_participants')
          .update({ status: 'Declined', updated_at: nowIso })
          .eq('meeting_id', meetingId)
          .or('id.eq.' + key + ',user_id.eq.' + key)
          .select('id');
        if (declineError) {
          console.error('[Control API] Failed to remove participant row:', declineError);
          return NextResponse.json({ error: 'DB_ERROR', message: 'Could not remove the participant from the meeting.' }, { status: 500 });
        }
        rowDeleted = (declined || []).length > 0;
      } else {
        rowDeleted = (removed || []).length > 0;
      }
      // Duplicate rows for the same guest name must not stay live.
      for (const t of targets) {
        if (!t.user_id && t.name) {
          await admin.from('meeting_participants')
            .update({ status: 'Declined', updated_at: nowIso })
            .eq('meeting_id', meetingId)
            .eq('name', t.name)
            .is('user_id', null)
            .in('status', ['Admitted', 'Waiting']);
        }
      }
    }

    // LiveKit enforcement, in parallel and after the response
    // (Suku, 2026-12-11: Remove was slow, and host mute must be
    // instant authority with no acceptance step). The old code
    // awaited up to twelve sequential LiveKit removals (six rooms
    // times two identity forms, most of them failing round trips)
    // BEFORE broadcasting, so the person lingered. Now every attempt
    // runs at once and none of it blocks the broadcast or the host.
    // Mute is enforced at the LiveKit server too, so the mic is off
    // even if the target client is slow, and unmute stays the
    // person's own choice on their device.
    const livekitWork = async () => {
      const lkUrl = process.env.LIVEKIT_URL;
      const lkKey = process.env.LIVEKIT_API_KEY;
      const lkSecret = process.env.LIVEKIT_API_SECRET;
      if (!lkUrl || !lkKey || !lkSecret) return;
      const { data: roomRow } = await admin.from('rooms').select('slug').eq('slug', 'meet-' + meetingId).eq('is_active', true).maybeSingle();
      const mainSlug = (roomRow as any)?.slug || ('meet-' + meetingId);
      const roomService = new RoomServiceClient(lkUrl, lkKey, lkSecret);
      const roomSlugs = [mainSlug, 1, 2, 3, 4, 5].map(n => typeof n === 'number' ? `${mainSlug}-breakout-${n}` : n);
      const identities = Array.from(new Set([targetUserId, targetRowId].filter(Boolean))) as string[];
      const jobs: Promise<unknown>[] = [];
      if (action === 'remove-participant' && rowDeleted) {
        for (const slug of roomSlugs) {
          for (const identity of identities) {
            jobs.push(roomService.removeParticipant(slug, identity).catch(() => null));
          }
        }
      }
      if (action === 'mute-participant' || action === 'unmute-participant') {
        for (const slug of roomSlugs) {
          for (const identity of identities) {
            jobs.push((async () => {
              const info = await roomService.getParticipant(slug, identity);
              await Promise.all((info.tracks || [])
                .filter((tr: any) => tr.type === TrackType.AUDIO)
                .map((tr: any) => roomService.mutePublishedTrack(slug, identity, tr.sid, action === 'mute-participant').catch(() => null)));
            })().catch(() => null));
          }
        }
      }
      if (action === 'mute-all') {
        const hostIdentity = meeting.admin_id || meeting.user_id;
        for (const slug of roomSlugs) {
          jobs.push((async () => {
            const list = await roomService.listParticipants(slug);
            await Promise.all(list
              .filter((pt: any) => pt.identity !== hostIdentity)
              .flatMap((pt: any) => (pt.tracks || [])
                .filter((tr: any) => tr.type === TrackType.AUDIO)
                .map((tr: any) => roomService.mutePublishedTrack(slug, pt.identity, tr.sid, true).catch(() => null))));
          })().catch(() => null));
        }
      }
      await Promise.allSettled(jobs);
    };
    if (action === 'remove-participant' || action === 'mute-participant' || action === 'unmute-participant' || action === 'mute-all') {
      try {
        after(livekitWork);
      } catch (e) {
        void livekitWork().catch(() => null);
      }
    }

    // Broadcast the control event with the server marker. Receivers
    // ignore these events without it.
    const payload: any = { server: true };
    if (targetUserId) payload.targetUserId = targetUserId;
    if (targetRowId) payload.targetRowId = targetRowId;
    if (action === 'settings-update') {
      if (!settings || typeof settings !== 'object') {
        return NextResponse.json({ error: 'BAD_REQUEST', message: 'Settings are required.' }, { status: 400 });
      }
      // Security audit: client settings must never override the
      // server marker or retarget the broadcast at someone else.
      const { server: _s, targetUserId: _tu, targetRowId: _tr, ...safeSettings } = settings as Record<string, unknown>;
      void _s; void _tu; void _tr;
      Object.assign(payload, safeSettings);
    }
    if (action === 'chat-settings') {
      if (!settings || typeof settings !== 'object') {
        return NextResponse.json({ error: 'BAD_REQUEST', message: 'Settings are required.' }, { status: 400 });
      }
      // A chat-settings call may only carry the two chat toggles,
      // never the waiting room, the meeting lock or anything else.
      if (typeof (settings as Record<string, unknown>).isChatLocked === 'boolean') payload.isChatLocked = (settings as Record<string, unknown>).isChatLocked;
      if (typeof (settings as Record<string, unknown>).isChatSlowMode === 'boolean') payload.isChatSlowMode = (settings as Record<string, unknown>).isChatSlowMode;
    }
    try {
      // Chat settings go out as a settings-update, so the receivers
      // that already handle the chat lock pick them up unchanged.
      await broadcastToRoom(admin, meetingId, action === 'chat-settings' ? 'settings-update' : action, payload);
    } catch (e: any) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    }
      console.error('[Control API] Broadcast failed:', e?.message || e);
      return NextResponse.json({ error: 'BROADCAST_FAILED', message: 'The room could not be reached. Please try again.' }, { status: 502 });
    }

    return NextResponse.json({ ok: true, action, rowDeleted });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    }
    console.error('[Control API] Internal Exception:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR', message: 'An unexpected server error occurred.' }, { status: 500 });
  }
}
