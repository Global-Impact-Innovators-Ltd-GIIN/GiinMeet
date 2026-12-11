import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit, readJsonBody } from '../../_lib/security';
import { isUserBlocked } from '../../_lib/phaseD';
import { preassignName } from '../../_lib/hostPerms';
import { withinRejoinGrace } from '../../_lib/rejoinGrace';
import { isRemovedPerson } from '../../_lib/removed';

// Round 9 (9A): reactivate a participant's existing row on rejoin,
// server-side (the admission lockdown blocks client status writes, so
// the client cannot do this itself).
//
//   - No row -> { found: false } (the client inserts a fresh row).
//   - Row 'Removed' -> 403 REMOVED. A kicked guest can never rejoin
//     unless the host re-invites them through the admit route.
//   - Row 'Admitted' -> straight back inside the 3 minute rejoin
//     grace; gone longer (disconnect, no leave recorded) returns to
//     'Waiting' unless the meeting is open or host/co-host.
//   - Row 'Left' / 'Waiting' / 'Declined' -> set to the requested
//     status, BUT 'Admitted' is only granted when the meeting bypasses
//     the waiting room, the caller is the host, or the caller proves
//     they were actually in the room before and left within the
//     3 minute grace: a LEFT LiveKit allocation
//     row for their identity. A waiting guest who only closed the tab
//     has no allocation row, so they go back to 'Waiting' — the
//     waitroom cannot be skipped by leaving and coming back.
//
// The caller proves ownership with their participant row id (a random
// UUID only they hold) or a signed-in session token. A client-supplied
// userId is never trusted on its own.

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function isCurrentHost(meeting: { admin_id?: string | null; user_id?: string | null } | null, userId: string) {
  if (!meeting) return false;
  if (meeting.admin_id) return meeting.admin_id === userId;
  return meeting.user_id === userId;
}

export async function POST(req: NextRequest) {
  try {
  const limited = checkRateLimit(req, 'meetings-rejoin', 180, 60 * 1000);
  if (limited) return limited;
    const body = await readJsonBody(req);
    const { meetingId, participantRowId, accessToken, name, role, status } = body;
    // Phase C2b (11), organisation badge text for guests (and for
    // signed-in users whose profile has none). Saved best-effort: a
    // missing column must never break a rejoin.
    const organisation = typeof body.organisation === 'string' ? body.organisation.trim().slice(0, 80) : '';
    const saveOrganisation = async (rowId: string) => {
      if (!organisation) return;
      try {
        await admin.from('meeting_participants').update({ organisation }).eq('id', rowId);
      } catch (e) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    } /* column not set up yet: badge stays blank */ }
    };
    if (!meetingId || typeof meetingId !== 'string') {
      return NextResponse.json({ error: 'BAD_REQUEST', message: 'meetingId is required.' }, { status: 400 });
    }
    const admin = getAdminClient();
    if (!admin) {
      return NextResponse.json({ error: 'SERVER_MISCONFIGURED', message: 'The video service is not configured on this server.' }, { status: 500 });
    }

    // Find the caller's existing row.
    let row: { id: string; name: string; status: string; user_id: string | null; role: string; updated_at?: string | null } | null = null;
    let verifiedUserId: string | null = null;
    if (participantRowId && typeof participantRowId === 'string') {
      const { data } = await admin
        .from('meeting_participants')
        .select('id, name, status, user_id, role, updated_at')
        .eq('id', participantRowId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      row = data as any;
    }
    if (accessToken) {
      const { data: { user }, error: userError } = await admin.auth.getUser(accessToken);
      if (userError || !user) {
        return NextResponse.json({ error: 'UNAUTHORIZED', message: 'Your session is invalid or has expired. Please sign in again.' }, { status: 401 });
      }
      verifiedUserId = user.id;
      if (!row) {
      const { data } = await admin
        .from('meeting_participants')
        .select('id, name, status, user_id, role, updated_at')
        .eq('meeting_id', meetingId)
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })
        .maybeSingle();
      row = data as any;
      // Pre-assigned role claim: the host set this email as co-host
      // or moderator before they had an account. The row stores only
      // the email hash; the verified sign-in email must match it.
      if (!row && user.email) {
        const { data: pre } = await admin
          .from('meeting_participants')
          .select('id, name, status, user_id, role, updated_at')
          .eq('meeting_id', meetingId)
          .eq('name', preassignName(user.email))
          .in('role', ['CoHost', 'Moderator'])
          .maybeSingle();
        if (pre && !(await isRemovedPerson(admin, meetingId, { userId: user.id }))) {
          const display = (name && typeof name === 'string') ? name
            : (user.user_metadata?.name as string) || user.email;
          const { data: claimed } = await admin
            .from('meeting_participants')
            .update({ user_id: user.id, name: display, status: 'Admitted', updated_at: new Date().toISOString() })
            .eq('id', (pre as any).id)
            .select('id, name, status, user_id, role, updated_at')
            .maybeSingle();
          if (claimed) return NextResponse.json({ found: true, row: claimed });
        }
      }
      }
    }
    // Removed rule: registry or Removed row blocks every path,
    // fresh join, rejoin grace and open meeting included. A guest
    // fresh join matches on the name they join with.
    const removedWho = {
      rowId: row?.id || (typeof participantRowId === 'string' ? participantRowId : null),
      userId: verifiedUserId || row?.user_id || null,
      guestName: !verifiedUserId ? ((typeof name === 'string' && name) || row?.name || null) : null,
    };
    if (row?.status === 'Removed' || await isRemovedPerson(admin, meetingId, removedWho)) {
      return NextResponse.json({ error: 'REMOVED', message: 'Removed by host.' }, { status: 403 });
    }
    if (!row) return NextResponse.json({ found: false });
    // One identity per person: stale duplicate rows for this account
    // (refresh races) are closed, this row replaces the old session.
    if (verifiedUserId && row.user_id === verifiedUserId) {
      await admin.from('meeting_participants')
        .update({ status: 'Left', updated_at: new Date().toISOString() })
        .eq('meeting_id', meetingId)
        .eq('user_id', verifiedUserId)
        .neq('id', row.id)
        .in('status', ['Waiting', 'Admitted']);
    }
    // Phase D (39): a blocked user cannot reactivate an old row by
    // rejoining. The meeting host is the blocker; guests (no account)
    // are covered by the Removed / admit checks instead.
    if (verifiedUserId) {
      const { data: hostMeeting } = await admin
        .from('meetings')
        .select('admin_id, user_id')
        .eq('id', meetingId)
        .maybeSingle();
      if (hostMeeting) {
        const { data: callerProfile } = await admin
          .from('profiles')
          .select('email')
          .eq('id', verifiedUserId)
          .maybeSingle();
        if (await isUserBlocked(admin, (hostMeeting as any).admin_id || (hostMeeting as any).user_id, verifiedUserId, (callerProfile as any)?.email || null)) {
          return NextResponse.json({ error: 'BLOCKED', message: 'The host has blocked you from this meeting.' }, { status: 403 });
        }
      }
    }
    if (row.status === 'Removed') {
      return NextResponse.json({ error: 'REMOVED', message: 'Removed by host.' }, { status: 403 });
    }

    const requested = (status === 'Admitted' || status === 'Waiting' || status === 'Declined')
      ? status
      : (role === 'Admin' ? 'Admitted' : 'Waiting');

    // Heartbeat from inside the room: refresh last-seen only. It can
    // never grant admission, a Waiting row stays Waiting.
    if (body.heartbeat === true) {
      if (row.status === 'Admitted') {
        await admin.from('meeting_participants').update({ updated_at: new Date().toISOString() }).eq('id', row.id);
      }
      return NextResponse.json({ found: true, row });
    }

    // Already admitted: straight back inside the 3 minute grace
    // (refresh, quick drop). Gone longer than that, with no leave
    // recorded, means a disconnect: back to Waiting for the host,
    // unless the meeting is open or they are host or co-host.
    if (row.status === 'Admitted') {
      const { data: meeting } = await admin
        .from('meetings')
        .select('id, admin_id, user_id, require_waiting_room, status')
        .eq('id', meetingId)
        .maybeSingle();
      const openMeeting = meeting?.require_waiting_room === false;
      const callerIsHost = !!(verifiedUserId && isCurrentHost(meeting, verifiedUserId));
      const isRoleHolder = (row.role === 'Admin' || row.role === 'CoHost' || row.role === 'Moderator')
        && (!row.user_id || (!!verifiedUserId && row.user_id === verifiedUserId));
      if (!openMeeting && !callerIsHost && !isRoleHolder && !withinRejoinGrace(row.updated_at)) {
        // Admitted but never entered (no media allocation yet) is not
        // a disconnect: the host just let them in, keep the admission.
        const identity = row.user_id || row.id;
        const { data: rooms } = await admin.from('rooms').select('id').eq('slug', `meet-${meetingId}`);
        const roomId = (rooms || [])[0]?.id;
        let everEntered = false;
        if (roomId) {
          const { data: alloc } = await admin
            .from('participants')
            .select('id')
            .eq('room_id', roomId)
            .eq('user_id', identity)
            .maybeSingle();
          everEntered = !!alloc;
        }
        if (everEntered) {
          const { data: waiting } = await admin
            .from('meeting_participants')
            .update({ status: 'Waiting', updated_at: new Date().toISOString() })
            .eq('id', row.id)
            .select('id, name, status, user_id, role, updated_at')
            .maybeSingle();
          return NextResponse.json({ found: true, row: waiting || { ...row, status: 'Waiting' } });
        }
      }
      const patch: Record<string, string> = { updated_at: new Date().toISOString() };
      if (name && typeof name === 'string' && name !== row.name) patch.name = name;
      await admin.from('meeting_participants').update(patch).eq('id', row.id);
      row = { ...row, ...(patch.name ? { name: patch.name } : {}) };
      await saveOrganisation(row.id);
      return NextResponse.json({ found: true, row });
    }

    // Decide what the reactivation may grant.
    let granted: string = requested;
    if ((row.role === 'CoHost' || row.role === 'Moderator')
      && verifiedUserId && row.user_id === verifiedUserId && requested !== 'Declined') {
      granted = 'Admitted';
    }
    if (requested === 'Admitted') {
      const { data: meeting } = await admin
        .from('meetings')
        .select('id, admin_id, user_id, require_waiting_room, status')
        .eq('id', meetingId)
        .maybeSingle();
      if (!meeting || meeting.status === 'Completed') {
        return NextResponse.json({ error: 'MEETING_ENDED', message: 'This meeting has ended.' }, { status: 403 });
      }
      const bypass = meeting.require_waiting_room === false;
      const callerIsHost = !!(verifiedUserId && isCurrentHost(meeting, verifiedUserId));
      let wasInRoom = false;
      if (!bypass && !callerIsHost && row.status === 'Left' && withinRejoinGrace(row.updated_at)) {
        // Proof of prior admission: a LEFT LiveKit allocation row for
        // this identity means they were connected to the media room.
        const identity = verifiedUserId || row.id;
        const slug = `meet-${meetingId}`;
        const { data: rooms } = await admin.from('rooms').select('id').eq('slug', slug);
        const roomId = (rooms || [])[0]?.id;
        if (roomId) {
          const { data: alloc } = await admin
            .from('participants')
            .select('id')
            .eq('room_id', roomId)
            .eq('user_id', identity)
            .eq('status', 'LEFT')
            .maybeSingle();
          wasInRoom = !!alloc;
        }
      }
      // Pre-assigned co-hosts and moderators arrive with their role:
      // the host already approved them, no waiting room.
      const isRoleHolder = (row.role === 'CoHost' || row.role === 'Moderator')
        && !!verifiedUserId && row.user_id === verifiedUserId;
      if (!bypass && !callerIsHost && !wasInRoom && !isRoleHolder) granted = 'Waiting';
    }

    const { data: updated, error: updateError } = await admin
      .from('meeting_participants')
      .update({ status: granted, name: (name && typeof name === 'string') ? name : row.name, updated_at: new Date().toISOString() })
      .eq('id', row.id)
      .select('id, name, status, user_id, role, updated_at')
      .maybeSingle();
    if (updateError) {
      console.error('[Rejoin API] Failed to reactivate participant row:', updateError);
      return NextResponse.json({ error: 'DB_ERROR', message: 'Could not rejoin the meeting.' }, { status: 500 });
    }
    if (updated) await saveOrganisation(updated.id);
    return NextResponse.json({ found: true, row: updated });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE', message: 'That request is too large.' }, { status: 413 });
    }
    console.error('[Rejoin API] Internal Exception:', err);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR', message: 'An unexpected server error occurred.' }, { status: 500 });
  }
}
