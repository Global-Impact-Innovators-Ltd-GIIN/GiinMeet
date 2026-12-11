// Phase 3 (A13), backstage green room for events.
//
// POST { action, meetingId, accessToken, enabled }:
//   get          { meetingId }
//     Anyone admitted (or the host) reads whether the green room is
//     on and whether the event is live yet. No sign-in is needed
//     beyond the caller token when present; the flags carry no
//     private data. Missing columns (SQL not run yet) read as
//     "green room off", never a failure.
//   set-enabled { meetingId, enabled }
//     Host or co-host turns the green room on or off for this event.
//     Turning it off also clears the live flag, so the next event
//     starts backstage again.
//   go-live    { meetingId }
//     Host or co-host only. Sets the event live and admits everyone
//     waiting in the lobby, up to the host tier capacity, with one
//     targeted broadcast per guest (the same admit-all the
//     waiting-room route sends). Speakers already in the main room
//     are never touched: no token is re-minted, nobody is re-admitted
//     or disconnected, the audience simply joins them.
//
// Needs giinmeet_phase3_a13_greenroom.sql run once in the Supabase
// SQL Editor (adds green_room_enabled and green_room_live to
// meetings). Until then set-enabled and go-live answer
// GREEN_ROOM_NOT_SET_UP and the room behaves as before.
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
import { tierForProfile, TIER_LIMITS } from '../../../../src/utils/tiers';
import { hasPerm } from '../../_lib/hostPerms';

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
    try { await admin.removeChannel(ch); } catch { /* already gone */ }
  }
}

async function stageRole(
  admin: any,
  meeting: { admin_id?: string | null; user_id?: string | null; id?: string },
  userId: string,
): Promise<'Host' | 'CoHost' | 'Moderator' | null> {
  if (meeting.admin_id ? meeting.admin_id === userId : meeting.user_id === userId) return 'Host';
  const { data: coRow } = await admin
    .from('meeting_participants')
    .select('id, role')
    .eq('meeting_id', (meeting as any).id)
    .eq('user_id', userId)
    .in('role', ['CoHost', 'Moderator'])
    .eq('status', 'Admitted')
    .maybeSingle();
  return (coRow as any)?.role || null;
}

async function isHostOrCoHost(
  admin: any,
  meeting: { admin_id?: string | null; user_id?: string | null; id?: string },
  userId: string,
): Promise<boolean> {
  if (meeting.admin_id ? meeting.admin_id === userId : meeting.user_id === userId) return true;
  const { data: coRow } = await admin
    .from('meeting_participants')
    .select('id')
    .eq('meeting_id', (meeting as any).id)
    .eq('user_id', userId)
    .eq('role', 'CoHost')
    .eq('status', 'Admitted')
    .maybeSingle();
  return !!coRow;
}

// Best-effort read of the green room flags. A missing column (the
// SQL file not run yet) returns nulls instead of failing the call.
async function readGreenRoom(admin: any, meetingId: string): Promise<{ enabled: boolean; live: boolean; configured: boolean }> {
  try {
    const { data, error } = await admin
      .from('meetings')
      .select('green_room_enabled,green_room_live')
      .eq('id', meetingId)
      .maybeSingle();
    if (error || !data) return { enabled: false, live: false, configured: false };
    return {
      enabled: !!(data as any).green_room_enabled,
      live: !!(data as any).green_room_live,
      configured: true,
    };
  } catch {
    return { enabled: false, live: false, configured: false };
  }
}

function notConfigured() {
  return errorWithSecurity('GREEN_ROOM_NOT_SET_UP', 'The green room is not set up yet. Run giinmeet_phase3_a13_greenroom.sql in the Supabase SQL Editor once, then try again.', 500);
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-green-room', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);

    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : '';
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'That meeting id is not valid.', 400);
    }
    const action = typeof body.action === 'string' ? body.action : '';

    // ---- get: the flags, for anyone in the meeting. ----
    if (action === 'get') {
      const state = await readGreenRoom(admin, meetingId);
      return jsonWithSecurity({ ok: true, enabled: state.enabled, live: state.live, configured: state.configured });
    }

    // ---- the rest need a signed-in host or co-host. ----
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to manage the green room.', 401);
    }
    const { data: meeting } = await admin
      .from('meetings')
      .select('id,admin_id,user_id,status')
      .eq('id', meetingId)
      .maybeSingle();
    if (!meeting) {
      return errorWithSecurity('NOT_FOUND', 'This meeting could not be found.', 404);
    }
    if ((meeting as any).status === 'Completed') {
      return errorWithSecurity('MEETING_ENDED', 'This meeting has ended.', 403);
    }
    const greenRole = await stageRole(admin, meeting as any, user.id);
    if (!greenRole || !(await hasPerm(admin, meetingId, greenRole, 'bringOnStage'))) {
      return errorWithSecurity('FORBIDDEN', 'Only the host or a co-host can manage the green room.', 403);
    }

    // ---- set-enabled: turn the green room on or off. ----
    if (action === 'set-enabled') {
      if (typeof body.enabled !== 'boolean') {
        return errorWithSecurity('BAD_REQUEST', 'enabled must be true or false.', 400);
      }
      const enabled = body.enabled as boolean;
      const { error } = await admin
        .from('meetings')
        .update({
          green_room_enabled: enabled,
          // Turning the green room off also clears the live flag, so
          // the next event starts backstage again.
          ...(enabled ? {} : { green_room_live: false }),
        })
        .eq('id', meetingId);
      if (error) {
        const msg = String((error as any)?.message || error);
        if (/green_room/i.test(msg)) return notConfigured();
        console.error('[Green Room API] Failed to set green room:', error);
        return errorWithSecurity('DB_ERROR', 'Could not change the green room.', 500);
      }
      const state = await readGreenRoom(admin, meetingId);
      return jsonWithSecurity({ ok: true, enabled: state.enabled, live: state.live });
    }

    // ---- go-live: the event starts, the lobby is admitted. ----
    if (action === 'go-live') {
      const state = await readGreenRoom(admin, meetingId);
      if (!state.configured) return notConfigured();
      if (!state.enabled) {
        return errorWithSecurity('BAD_REQUEST', 'Turn the green room on first, then go live.', 400);
      }
      if (state.live) {
        return jsonWithSecurity({ ok: true, live: true, admitted: 0, waitingLeft: 0, alreadyLive: true });
      }
      const { error: liveError } = await admin
        .from('meetings')
        .update({ green_room_live: true })
        .eq('id', meetingId);
      if (liveError) {
        const msg = String((liveError as any)?.message || liveError);
        if (/green_room/i.test(msg)) return notConfigured();
        console.error('[Green Room API] Failed to go live:', liveError);
        return errorWithSecurity('DB_ERROR', 'Could not go live.', 500);
      }
      // Admit everyone waiting in the lobby, up to the host tier
      // capacity, exactly like the waiting-room admit-all. Speakers
      // already in the main room are not in this list, so they are
      // never touched.
      const hostUserId = (meeting as any).admin_id || (meeting as any).user_id;
      let hostIsPremium = false;
      let hostPlanTier: string | null = null;
      if (hostUserId) {
        try {
          const { data: hostProfile } = await admin
            .from('profiles')
            .select('is_premium, plan_tier')
            .eq('id', hostUserId)
            .maybeSingle();
          hostIsPremium = !!(hostProfile as any)?.is_premium;
          hostPlanTier = (hostProfile as any)?.plan_tier ?? null;
        } catch { /* Free tier */ }
      }
      const hostTier = tierForProfile({ is_premium: hostIsPremium, plan_tier: hostPlanTier });
      const maxCapacity = TIER_LIMITS[hostTier];
      const { count: admittedCount } = await admin
        .from('meeting_participants')
        .select('*', { count: 'exact', head: true })
        .eq('meeting_id', meetingId)
        .eq('status', 'Admitted');
      let seatsLeft = maxCapacity - ((admittedCount ?? 0) + 1);
      const { data: waiting } = await admin
        .from('meeting_participants')
        .select('id')
        .eq('meeting_id', meetingId)
        .eq('status', 'Waiting')
        .order('updated_at', { ascending: true });
      const rows = (waiting || []) as any[];
      let admitted = 0;
      const admittedIds: string[] = [];
      for (const row of rows) {
        if (seatsLeft <= 0) break;
        const { error } = await admin
          .from('meeting_participants')
          .update({ status: 'Admitted', updated_at: new Date().toISOString() })
          .eq('id', row.id)
          .eq('meeting_id', meetingId);
        if (!error) {
          admitted += 1;
          seatsLeft -= 1;
          admittedIds.push(row.id);
        }
      }
      for (const id of admittedIds) {
        try {
          await broadcastToRoom(admin, meetingId, 'waitroom-response', {
            server: true,
            targetKey: id,
            status: 'Admitted',
          });
        } catch (e) {
          console.error('[Green Room API] Go-live broadcast failed:', (e as any)?.message || e);
        }
      }
      // The room itself also hears that the event went live, so
      // backstage banners clear without waiting for the next poll.
      try {
        await broadcastToRoom(admin, meetingId, 'green-room-live', { server: true, live: true });
      } catch { /* the database flag is the source of truth */ }
      return jsonWithSecurity({
        ok: true,
        live: true,
        admitted,
        waitingLeft: rows.length - admitted,
        full: seatsLeft <= 0 && rows.length - admitted > 0,
      });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown green-room action.', 400);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError('Green Room API', err);
  }
}
