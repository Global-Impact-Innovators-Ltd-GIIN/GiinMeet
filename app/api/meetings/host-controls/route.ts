// Host controls: permission matrix and pre-assigned roles.
//
// POST { meetingId, accessToken?, participantRowId?, action, ... }
//   get              host or role holder: matrix, my role, my perms,
//                    and for the host the pre-assigned list.
//   set-perms        host only: save the matrix, applies live.
//   preassign        host (or assignRoles): { email, role }.
//   remove-preassign host (or assignRoles): { rowId }.
//   assign           host (or assignRoles): { participantRowId, role }
//                    for someone already in the meeting.
//
// Pre-assigned people arrive with their role: the rejoin and token
// routes claim the pre-assigned row for the verified sign-in email.
// A guest with a matching name only never gets a role.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, errorWithSecurity, getAdminClient, getCaller,
  internalError, isEmail, isUuid, jsonWithSecurity, readJsonBody,
} from '../../_lib/security';
import {
  callerRole, cleanPerms, hasPerm, isPreassignName, loadPerms,
  preassignName, savePerms, PERMISSIONS,
} from '../../_lib/hostPerms';
import { loadRemoved } from '../../_lib/removed';

const ROLES = ['CoHost', 'Moderator', 'Participant'];

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-host-controls', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = typeof body.meetingId === 'string' ? body.meetingId : '';
    if (!isUuid(meetingId)) return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);

    const { data: meeting } = await admin
      .from('meetings')
      .select('id, admin_id, user_id, status')
      .eq('id', meetingId)
      .maybeSingle();
    if (!meeting) return errorWithSecurity('NOT_FOUND', 'This meeting could not be found.', 404);

    const user = await getCaller(admin, body.accessToken as string | undefined);
    const rowId = typeof body.participantRowId === 'string' && isUuid(body.participantRowId) ? body.participantRowId : null;
    const role = await callerRole(admin, meeting as any, meetingId, user?.id || null, rowId);
    const action = typeof body.action === 'string' ? body.action : 'get';
    const perms = await loadPerms(admin, meetingId);
    const myPerms = role === 'Host'
      ? Object.fromEntries(PERMISSIONS.map(p => [p, true]))
      : role ? perms[role] : null;

    if (action === 'get') {
      if (!role) return errorWithSecurity('FORBIDDEN', 'Only the host, a co-host or a moderator can see host controls.', 403);
      let preassigned: any[] = [];
      if (role === 'Host' || perms[role as 'CoHost']?.assignRoles) {
        const { data: rows } = await admin
          .from('meeting_participants')
          .select('id, user_id, name, status, role')
          .eq('meeting_id', meetingId)
          .in('role', ['CoHost', 'Moderator'])
          .in('status', ['Declined', 'Left', 'Waiting'])
          .order('updated_at', { ascending: false })
          .limit(50);
        preassigned = await Promise.all(((rows || []) as any[]).map(async r => {
          let email: string | null = null;
          let name = isPreassignName(r.name) ? null : r.name;
          if (r.user_id) {
            const { data: profile } = await admin.from('profiles').select('name, email').eq('id', r.user_id).maybeSingle();
            email = (profile as any)?.email || null;
            name = name || (profile as any)?.name || null;
          }
          return { rowId: r.id, role: r.role, status: r.status, name, email, pending: isPreassignName(r.name) };
        }));
      }
      // Removed people, for host re-invite. Registry plus any
      // Removed rows, deduped by row id.
      let removed: any[] = [];
      if (role === 'Host' || perms[role as 'CoHost']?.admit) {
        const entries = await loadRemoved(admin, meetingId);
        const { data: removedRows } = await admin
          .from('meeting_participants')
          .select('id, user_id, name, status')
          .eq('meeting_id', meetingId)
          .eq('status', 'Removed')
          .order('updated_at', { ascending: false })
          .limit(50);
        const byId = new Map<string, any>();
        for (const e of entries) {
          if (e.rowId) byId.set(e.rowId, { id: e.rowId, user_id: e.userId, name: e.name || 'Participant' });
        }
        for (const r of (removedRows || []) as any[]) byId.set(r.id, r);
        removed = [...byId.values()];
      }
      return jsonWithSecurity({ ok: true, perms, myRole: role, myPerms, preassigned, removed });
    }

    if (action === 'set-perms') {
      if (role !== 'Host') return errorWithSecurity('FORBIDDEN', 'Only the host can change role permissions.', 403);
      const next = cleanPerms(body.perms);
      const error = await savePerms(admin, meetingId, next, user?.id || null);
      if (error) return errorWithSecurity('DB_ERROR', 'Could not save permissions.', 500);
      return jsonWithSecurity({ ok: true, perms: next });
    }

    const canAssign = role === 'Host' || (await hasPerm(admin, meetingId, role, 'assignRoles'));
    if (!canAssign) return errorWithSecurity('FORBIDDEN', 'You do not have permission to assign roles.', 403);

    if (action === 'preassign') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const newRole = body.role;
      if (!isEmail(email)) return errorWithSecurity('BAD_REQUEST', 'Enter a valid email.', 400);
      if (newRole !== 'CoHost' && newRole !== 'Moderator') return errorWithSecurity('BAD_REQUEST', 'Role must be CoHost or Moderator.', 400);
      if (user?.email && email === user.email.trim().toLowerCase()) {
        return errorWithSecurity('BAD_REQUEST', 'You are already the host.', 400);
      }
      // Resolve the account if it exists. Several profiles can share
      // an email (Google plus password); assign every matching id.
      const { data: profiles } = await admin
        .from('profiles')
        .select('id, name, email')
        .ilike('email', email)
        .limit(5);
      const now = new Date().toISOString();
      if (profiles && profiles.length > 0) {
        for (const profile of profiles as any[]) {
          const { data: existing } = await admin
            .from('meeting_participants')
            .select('id, status, role')
            .eq('meeting_id', meetingId)
            .eq('user_id', profile.id)
            .maybeSingle();
          if (existing) {
            if ((existing as any).role === 'Admin') continue;
            await admin.from('meeting_participants')
              .update({ role: newRole, updated_at: now })
              .eq('id', (existing as any).id);
          } else {
            const { error } = await admin.from('meeting_participants').insert([{
              meeting_id: meetingId, user_id: profile.id,
              name: profile.name || email, status: 'Declined', role: newRole,
            }]);
            if (error) return errorWithSecurity('DB_ERROR', 'Could not pre-assign that role.', 500);
          }
        }
        return jsonWithSecurity({ ok: true, pending: false, email, role: newRole });
      }
      // No account yet: store only the email hash. When that email
      // signs in and joins, the row is claimed automatically.
      const marker = preassignName(email);
      const { data: existing } = await admin
        .from('meeting_participants')
        .select('id')
        .eq('meeting_id', meetingId)
        .eq('name', marker)
        .maybeSingle();
      if (existing) {
        await admin.from('meeting_participants')
          .update({ role: newRole, status: 'Declined', updated_at: now })
          .eq('id', (existing as any).id);
      } else {
        const { error } = await admin.from('meeting_participants').insert([{
          meeting_id: meetingId, user_id: null, name: marker, status: 'Declined', role: newRole,
        }]);
        if (error) return errorWithSecurity('DB_ERROR', 'Could not pre-assign that role.', 500);
      }
      return jsonWithSecurity({ ok: true, pending: true, email, role: newRole });
    }

    if (action === 'remove-preassign') {
      const targetId = typeof body.rowId === 'string' ? body.rowId : '';
      if (!isUuid(targetId)) return errorWithSecurity('BAD_REQUEST', 'Choose an assignment to remove.', 400);
      const { data: target } = await admin
        .from('meeting_participants')
        .select('id, status, role, name')
        .eq('id', targetId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!target) return errorWithSecurity('NOT_FOUND', 'That assignment was not found.', 404);
      if ((target as any).status === 'Admitted') {
        return errorWithSecurity('BAD_REQUEST', 'They are in the meeting. Change their role in Participants.', 400);
      }
      await admin.from('meeting_participants')
        .update({ role: 'Participant', updated_at: new Date().toISOString() })
        .eq('id', targetId);
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'assign') {
      const targetId = typeof body.participantRowId === 'string' ? body.participantRowId : '';
      const newRole = body.role;
      if (!isUuid(targetId) || !ROLES.includes(newRole)) {
        return errorWithSecurity('BAD_REQUEST', 'Choose a participant and a role.', 400);
      }
      const { data: target } = await admin
        .from('meeting_participants')
        .select('id, user_id, status, role')
        .eq('id', targetId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!target) return errorWithSecurity('NOT_FOUND', 'That participant is not in this meeting.', 404);
      const hostId = (meeting as any).admin_id || (meeting as any).user_id;
      if ((target as any).role === 'Admin' || ((target as any).user_id && (target as any).user_id === hostId)) {
        return errorWithSecurity('BAD_REQUEST', 'The host role cannot be changed here.', 400);
      }
      if ((target as any).status !== 'Admitted') {
        return errorWithSecurity('BAD_REQUEST', 'Admit them first, or pre-assign by email.', 400);
      }
      const { error } = await admin.from('meeting_participants')
        .update({ role: newRole, updated_at: new Date().toISOString() })
        .eq('id', targetId);
      if (error) return errorWithSecurity('DB_ERROR', 'Could not change the role.', 500);
      return jsonWithSecurity({ ok: true, role: newRole });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (err) {
    return internalError('Host Controls API', err);
  }
}
