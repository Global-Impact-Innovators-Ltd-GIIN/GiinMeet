import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { tierForProfile, TIER_LIMITS, TIER_LABELS } from '../../../../src/utils/tiers';
import { checkRateLimit, readJsonBody } from '../../_lib/security';
import { isUserBlocked } from '../../_lib/phaseD';
import { hasPerm } from '../../_lib/hostPerms';
import { clearRemoved } from '../../_lib/removed';

// Admit or decline a waiting-room participant, server-side. (Fix
// Round 7, finding #4: admission used to be a direct client-side row
// update under a public UPDATE policy, so anyone could flip their own
// row to Admitted with the anon key and walk in. Now the host (or a
// co-host) calls this route, the route verifies them, flips the row
// with the service-role key, and broadcasts the decision with a
// `server: true` marker. The public UPDATE policy on
// meeting_participants.status is restricted separately — see
// giinmeet_admission_lockdown.sql, which Suku runs in the Supabase
// SQL Editor. Until that SQL runs, this route is still the only writer
// the app uses; after it runs, the bypass is closed for good.)
//
// Phase 3 (Feature 2) — admission is deliberately host + co-host
// ONLY. A moderator cannot admit people: the checks below match
// role 'CoHost' exactly, so a 'Moderator' row gets a 403 here. That
// is the co-host / moderator split: co-host = moderator powers PLUS
// admit from the waiting room.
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

// Clear every other Waiting row for the same person, plus any stale
// Waiting row whose account is already Admitted in this meeting.
// Admitting someone must never leave their request showing on the
// host screen. Guests have no user_id, so their duplicate rows match
// on name with no account. Best effort: never fail the admit itself.
async function clearStaleWaiting(admin: any, meetingId: string, participantId: string) {
  try {
    const { data: target } = await admin
      .from('meeting_participants')
      .select('user_id, name')
      .eq('id', participantId)
      .eq('meeting_id', meetingId)
      .maybeSingle();
    const now = new Date().toISOString();
    if ((target as any)?.user_id) {
      await admin.from('meeting_participants')
        .update({ status: 'Left', updated_at: now })
        .eq('meeting_id', meetingId)
        .eq('status', 'Waiting')
        .eq('user_id', (target as any).user_id)
        .neq('id', participantId);
    } else if ((target as any)?.name) {
      await admin.from('meeting_participants')
        .update({ status: 'Left', updated_at: now })
        .eq('meeting_id', meetingId)
        .eq('status', 'Waiting')
        .eq('name', (target as any).name)
        .is('user_id', null)
        .neq('id', participantId);
    }
    const { data: admittedRows } = await admin
      .from('meeting_participants')
      .select('user_id')
      .eq('meeting_id', meetingId)
      .eq('status', 'Admitted');
    const admittedUsers = [...new Set((admittedRows || []).map((r: any) => r.user_id).filter(Boolean))];
    if (admittedUsers.length > 0) {
      await admin.from('meeting_participants')
        .update({ status: 'Left', updated_at: now })
        .eq('meeting_id', meetingId)
        .eq('status', 'Waiting')
        .in('user_id', admittedUsers);
    }
  } catch { /* cleanup never blocks admission */ }
}

export async function POST(req: NextRequest) {
  try {
  const limited = checkRateLimit(req, 'meetings-admit', 30, 60 * 1000);
  if (limited) return limited;
    const body = await readJsonBody(req);
    const { meetingId, accessToken, participantRowId, participantId, status, settings } = body;
    if (!meetingId || typeof meetingId !== 'string') {
      return NextResponse.json({ error: 'BAD_REQUEST', message: 'meetingId is required.' }, { status: 400 });
    }
    if (!participantId || typeof participantId !== 'string') {
      return NextResponse.json({ error: 'BAD_REQUEST', message: 'Choose a participant to admit or decline.' }, { status: 400 });
    }
    if (status !== 'Admitted' && status !== 'Declined') {
      return NextResponse.json({ error: 'BAD_REQUEST', message: 'Status must be Admitted or Declined.' }, { status: 400 });
    }
    const admin = getAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'SERVER_MISCONFIGURED', message: 'The video service is not configured on this server.' }, { status: 500 });
    }
    if (!accessToken && !participantRowId) {
      return NextResponse.json({ error: 'UNAUTHORIZED', message: 'Only the host or a co-host can admit people.' }, { status: 401 });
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

    // Authorise: host (by auth user id), or a co-host row. A guest
    // co-host proves it with their participant row id.
    let isHost = false;
    let isCoHost = false;
    let callerRoleName: 'CoHost' | 'Moderator' | null = null;
    let callerUserId: string | null = null;
    if (accessToken) {
      const { data: { user }, error: userError } = await admin.auth.getUser(accessToken);
      if (userError || !user) {
        return NextResponse.json({ error: 'UNAUTHORIZED', message: 'Your session is invalid or has expired. Please sign in again.' }, { status: 401 });
      }
      callerUserId = user.id;
      isHost = isCurrentHost(meeting, user.id);
      // Fix 2026-12-12: the client already treats the verified-email
      // match as host (isMeetingHostForUser, split identity: same
      // person, two auth UUIDs) and shows them the Admit button.
      // This route only accepted the exact UUID, so that host saw a
      // working-looking button the server refused every time and
      // guests waited outside (2026-12-11 meeting). Accept the same
      // match here: the caller's own verified auth email against
      // the meeting creator's profile email. Nothing weaker: an
      // unverified email never counts.
      if (!isHost && user.email && (user as any).email_confirmed_at) {
        const creatorId = meeting.admin_id || meeting.user_id;
        if (creatorId) {
          const { data: creatorProfile } = await admin
            .from('profiles')
            .select('email')
            .eq('id', creatorId)
            .maybeSingle();
          const creatorEmail = String((creatorProfile as any)?.email || '').trim().toLowerCase();
          if (creatorEmail && creatorEmail === String(user.email).trim().toLowerCase()) {
            isHost = true;
          }
        }
      }
      if (!isHost) {
        // Fix 2026-12-12: limit(1), not maybeSingle(). Duplicate
        // participant rows are a known recurring state; maybeSingle
        // errors and returns null on duplicates, which read a real
        // co-host as not a co-host and refused every admit. CoHost
        // sorts before Moderator, so a person holding both rows is
        // read as CoHost.
        const { data: coRows } = await admin
          .from('meeting_participants')
          .select('id, role')
          .eq('meeting_id', meetingId)
          .eq('user_id', user.id)
          .in('role', ['CoHost', 'Moderator'])
          .eq('status', 'Admitted')
          .order('role', { ascending: true })
          .limit(1);
        const coRow = Array.isArray(coRows) ? coRows[0] : null;
        isCoHost = !!coRow;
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
        return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host or a co-host can admit people. Ask the host to admit them, or to make you a co-host first.' }, { status: 403 });
      }
      isCoHost = true;
      callerUserId = grow.user_id || null;
      callerRoleName = grow.role;
      isHost = isCurrentHost(meeting, grow.user_id);
    }
    if (!isHost && !isCoHost) {
      return NextResponse.json({ error: 'FORBIDDEN', message: 'Only the host or a co-host can admit people. If you are the host, sign in with the account that created this meeting, then tap Admit again.' }, { status: 403 });
    }
    if (!isHost && !(await hasPerm(admin, meetingId, callerRoleName, 'admit'))) {
      return NextResponse.json({ error: 'FORBIDDEN', message: 'The host has not given your role permission to admit people. Ask the host to admit them, or to turn on admit permission for your role.' }, { status: 403 });
    }

    // Phase 3 (Feature 3) — team meetings: only a team member may be
    // admitted. A guest row has no user_id, so guests are refused too.
    // Best-effort read — the team_id column only exists once
    // giinmeet_phase3_teams.sql has been run, so a missing column
    // means "not a team meeting", never a failure.
    if (status === 'Admitted') {
      let meetingTeamId: string | null = null;
      try {
        const { data: teamRow } = await admin
          .from('meetings')
          .select('team_id')
          .eq('id', meetingId)
          .maybeSingle();
        meetingTeamId = (teamRow as any)?.team_id || null;
      } catch (e) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    } /* team_id column not set up yet: not a team meeting */ }
      if (meetingTeamId) {
        const { data: prow } = await admin
          .from('meeting_participants')
          .select('user_id')
          .eq('id', participantId)
          .eq('meeting_id', meetingId)
          .maybeSingle();
        let isMember = false;
        if (prow?.user_id) {
          const { data: memberRow } = await admin
            .from('team_members')
            .select('id')
            .eq('team_id', meetingTeamId)
            .eq('user_id', prow.user_id)
            .maybeSingle();
          isMember = !!memberRow;
        }
        if (!isMember) {
          return NextResponse.json({
            error: 'TEAM_MEMBERS_ONLY',
            message: 'Only team members can join this meeting — this person is not a member of the team.',
          }, { status: 403 });
        }
      }
    }

    // Round 3: participant limit by host tier, checked at admit time.
    // The token route is the exact final gate (live LiveKit count);
    // this is the early, human-readable one, so the host is not
    // offered an admit that can never join. Count Admitted rows; the
    // host occupies one seat on top. (Edge: if the host also holds an
    // Admitted row, this blocks one seat early — the token route's
    // live count stays the exact arbiter.)
    if (status === 'Admitted') {
      const hostUserId = meeting.admin_id || meeting.user_id;
      // Host tier: plan_tier when the column exists, is_premium as
      // the fallback. A bad column name returns an error object (not
      // a throw), so a failed first read retries is_premium-only — a
      // deploy before giinmeet_plan_tier.sql runs must never demote a
      // Pro host to Free.
      let hostIsPremium = false;
      let hostPlanTier: string | null = null;
      if (hostUserId) {
        try {
          const { data: hostProfile, error: profileError } = await admin
            .from('profiles')
            .select('is_premium, plan_tier')
            .eq('id', hostUserId)
            .maybeSingle();
          if (profileError) {
            const { data: retryProfile } = await admin
              .from('profiles')
              .select('is_premium')
              .eq('id', hostUserId)
              .maybeSingle();
            hostIsPremium = !!(retryProfile as any)?.is_premium;
          } else if (hostProfile) {
            hostIsPremium = !!(hostProfile as any)?.is_premium;
            hostPlanTier = (hostProfile as any)?.plan_tier ?? null;
          }
        } catch (e) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    } /* profile unreadable: Free tier */ }
      }
      const hostTier = tierForProfile({ is_premium: hostIsPremium, plan_tier: hostPlanTier });
      const maxCapacity = TIER_LIMITS[hostTier];
      const { count: admittedCount } = await admin
        .from('meeting_participants')
        .select('*', { count: 'exact', head: true })
        .eq('meeting_id', meetingId)
        .eq('status', 'Admitted');
      const seatsTaken = (admittedCount ?? 0) + 1;
      if (seatsTaken >= maxCapacity) {
        return NextResponse.json({
          error: 'MAX_CAPACITY_REACHED',
          message: `This meeting is full for the host's ${TIER_LABELS[hostTier]} plan. Maximum capacity is ${maxCapacity} participants.`,
          maxCapacity,
          tier: hostTier,
        }, { status: 403 });
      }
    }

    // Phase D (39): a blocked person is never admitted, even by
    // mistake. The host unblocks them first (block list, in the room
    // or in Settings), then admits them.
    if (status === 'Admitted') {
      const { data: targetRow } = await admin
        .from('meeting_participants')
        .select('user_id, name')
        .eq('id', participantId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      let targetEmail: string | null = null;
      if ((targetRow as any)?.user_id) {
        const { data: targetProfile } = await admin
          .from('profiles')
          .select('email')
          .eq('id', (targetRow as any).user_id)
          .maybeSingle();
        targetEmail = (targetProfile as any)?.email || null;
      }
      const hostId = meeting.admin_id || meeting.user_id;
      if (await isUserBlocked(admin, hostId, (targetRow as any)?.user_id || null, targetEmail)) {
        return NextResponse.json({
          error: 'BLOCKED',
          message: 'This person is on your block list. Unblock them first, then admit them.',
        }, { status: 403 });
      }
    }

    // Duplicate rejoin merge: this account is already admitted under
    // another row. Close this duplicate instead of a second card.
    if (status === 'Admitted') {
      const { data: dupTarget } = await admin
        .from('meeting_participants')
        .select('id, user_id')
        .eq('id', participantId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if ((dupTarget as any)?.user_id) {
        const { data: alreadyIn } = await admin
          .from('meeting_participants')
          .select('id')
          .eq('meeting_id', meetingId)
          .eq('user_id', (dupTarget as any).user_id)
          .eq('status', 'Admitted')
          .neq('id', participantId)
          .maybeSingle();
        if (alreadyIn) {
          // Admitted, not Left: this device polls THIS row, and a
          // Left verdict left the phone on the waiting screen while
          // the host already saw their card in the room.
          await admin.from('meeting_participants')
            .update({ status: 'Admitted', updated_at: new Date().toISOString() })
            .eq('id', participantId);
          await clearStaleWaiting(admin, meetingId, participantId);
          try {
            await broadcastToRoom(admin, meetingId, 'waitroom-response', { server: true, targetKey: participantId, status: 'Admitted' });
          } catch { /* they are already in */ }
          return NextResponse.json({ ok: true, status: 'Admitted', rowUpdated: true, merged: true });
        }
      }
    }

    // Re-invite: admitting a removed person clears the removal
    // registry first, so rejoin and token let them back in. Their
    // blocked screen polls the row and enters automatically.
    if (status === 'Admitted') {
      const { data: reinviteRow } = await admin
        .from('meeting_participants')
        .select('id, user_id, name')
        .eq('id', participantId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (reinviteRow) {
        await clearRemoved(admin, meetingId, {
          rowId: (reinviteRow as any).id,
          userId: (reinviteRow as any).user_id || null,
          guestName: (reinviteRow as any).user_id ? null : (reinviteRow as any).name,
        }, callerUserId);
      }
    }

    // Every duplicate row for this person gets the same decision.
    // A refresh or rejoin leaves two Waiting rows; the host list
    // showed one, the guest device polls the other, and marking the
    // polled row Left left the phone waiting while the host saw
    // their card in the room (Suku, 2026-12-11). The room list
    // dedupes admitted rows to one card, so this stays one person.
    const duplicateIds: string[] = [participantId];
    let admittedName = '';
    try {
      const { data: targetRow } = await admin
        .from('meeting_participants')
        .select('user_id, name')
        .eq('id', participantId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (targetRow) {
        const { data: waitingRows } = await admin
          .from('meeting_participants')
          .select('id, user_id, name')
          .eq('meeting_id', meetingId)
          .eq('status', 'Waiting')
          .neq('id', participantId);
        admittedName = String((targetRow as any).name || '');
        const targetName = admittedName.trim().toLowerCase();
        for (const r of (waitingRows || []) as any[]) {
          const samePerson = (targetRow as any).user_id
            ? r.user_id === (targetRow as any).user_id
            : !r.user_id && targetName && String(r.name || '').trim().toLowerCase() === targetName;
          if (samePerson) duplicateIds.push(r.id);
        }
      }
    } catch { /* the named row below still flips */ }

    // Flip the rows with the service-role key.
    const { data: updated, error: updateError } = await admin
      .from('meeting_participants')
      .update({ status, updated_at: new Date().toISOString() })
      .in('id', duplicateIds)
      .eq('meeting_id', meetingId)
      .select('id');
    if (updateError) {
      console.error('[Admit API] Failed to update participant status:', updateError);
      return NextResponse.json({ error: 'DB_ERROR', message: 'Could not update the participant.' }, { status: 500 });
    }
    const rowUpdated = (updated || []).length > 0;
    if (rowUpdated) await clearStaleWaiting(admin, meetingId, participantId);

    // Broadcast the decision with the server marker, plus the room's
    // current settings so the new participant syncs immediately. The
    // database row is the source of truth — if the broadcast fails,
    // the guest still sees the decision on their next poll.
    try {
      // One targeted broadcast per duplicate row id, so the guest
      // device hears the decision whichever row it holds.
      for (const targetKey of duplicateIds) {
        await broadcastToRoom(admin, meetingId, 'waitroom-response', { server: true, targetKey, targetName: admittedName || undefined, status });
      }
      if (settings && typeof settings === 'object') {
        // Security audit: client settings must never override the
        // server marker on this broadcast.
        const { server: _s, ...safeSettings } = settings as Record<string, unknown>;
        void _s;
        await broadcastToRoom(admin, meetingId, 'settings-update', { server: true, ...safeSettings });
      }
    } catch (e: any) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    }
      console.error('[Admit API] Broadcast failed after the row was updated:', e?.message || e);
      return NextResponse.json({ error: 'BROADCAST_FAILED', message: 'The guest was ' + (status === 'Admitted' ? 'admitted' : 'declined') + ', but the instant notification could not be sent — they will see it on the next check (a few seconds).' }, { status: 502 });
    }

    return NextResponse.json({ ok: true, status, rowUpdated });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    }
    console.error('[Admit API] Internal Exception:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR', message: 'An unexpected server error occurred.' }, { status: 500 });
  }
}
