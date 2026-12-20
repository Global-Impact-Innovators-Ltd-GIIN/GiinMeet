// Parity Wave I: group settings (rename, photo, description, members,
// admin roles). GET ?groupId=... returns the group and
// its members with roles. POST { accessToken, groupId, action, ... }
// runs one change. Server only (service-role key). Needs
// giinmeet_parity_group_settings.sql: without the photo_url,
// description and role columns the mutations answer NOT_CONFIGURED
// instead of pretending the change was saved. Only a group member can
// read it; only an admin or the creator can change it; only the
// creator can remove an admin or change an admin's role, and the
// creator can never be removed.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, cleanText, errorWithSecurity, getAdminClient, getCaller,
  internalError, isUuid, jsonWithSecurity, readJsonBody,
} from '../../_lib/security';
import { bearerToken } from '../../_lib/bearer';

const TAG = 'GroupSettings';
const NOT_CONFIGURED = 'Group settings need the database setup first (run giinmeet_parity_group_settings.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

const isMissingColumn = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42703' || /column .* does not exist/i.test(msg);
};

const notConfiguredOrInternal = (err: any) => {
  if (isMissingTable(err) || isMissingColumn(err)) {
    return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
  }
  return internalError(TAG, err);
};

async function requireCaller(req: NextRequest, body: Record<string, unknown>) {
  const admin = getAdminClient();
  if (!admin) return { admin: null, user: null, misconfigured: true };
  const token = (body.accessToken as string) || bearerToken(req) || undefined;
  const user = await getCaller(admin, token);
  return { admin, user, misconfigured: false };
}

async function loadGroup(admin: any, groupId: string) {
  const { data, error } = await admin
    .from('groups')
    .select('id,name,creator_id,photo_url,description')
    .eq('id', groupId)
    .maybeSingle();
  if (error && isMissingColumn(error)) {
    const fallback = await admin.from('groups').select('id,name,creator_id').eq('id', groupId).maybeSingle();
    if (fallback.error) return { group: null, error: fallback.error, setupNeeded: true };
    return { group: { ...fallback.data, photo_url: '', description: '' }, error: null, setupNeeded: true };
  }
  if (error) return { group: null, error, setupNeeded: false };
  return { group: data, error: null, setupNeeded: false };
}

async function loadMembers(admin: any, groupId: string) {
  const { data, error } = await admin
    .from('group_members')
    .select('user_id,role,joined_at')
    .eq('group_id', groupId)
    .order('joined_at', { ascending: true });
  let rows: any[] = [];
  if (error && isMissingColumn(error)) {
    const fallback = await admin.from('group_members').select('user_id,joined_at').eq('group_id', groupId).order('joined_at', { ascending: true });
    if (fallback.error) return { members: [], error: fallback.error };
    rows = (fallback.data || []).map((r: any) => ({ ...r, role: 'member' }));
  } else if (error) {
    return { members: [], error };
  } else {
    rows = data || [];
  }
  const userIds = rows.map((r: any) => r.user_id).filter(Boolean);
  let profiles: Record<string, any> = {};
  if (userIds.length > 0) {
    const { data: profs } = await admin.from('profiles').select('id,name,email,avatar_url').in('id', userIds);
    for (const p of profs || []) profiles[p.id] = p;
  }
  return {
    members: rows.map((r: any) => ({
      userId: r.user_id,
      name: profiles[r.user_id]?.name || '',
      email: profiles[r.user_id]?.email || '',
      avatarUrl: profiles[r.user_id]?.avatar_url || '',
      role: r.role === 'admin' || r.role === 'creator' ? r.role : 'member',
      joinedAt: r.joined_at || '',
    })),
    error: null,
  };
}

async function callerMembership(admin: any, groupId: string, userId: string) {
  const { data: group } = await admin.from('groups').select('creator_id').eq('id', groupId).maybeSingle();
  const isCreator = group?.creator_id === userId;
  if (isCreator) return { isMember: true, isAdmin: true, isCreator: true, role: 'creator' };
  const { data: row } = await admin
    .from('group_members')
    .select('user_id,role')
    .eq('group_id', groupId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!row) return { isMember: false, isAdmin: false, isCreator: false, role: 'member' };
  return { isMember: true, isAdmin: row.role === 'admin', isCreator: false, role: row.role === 'admin' ? 'admin' : 'member' };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'group-settings-get', 60, 60 * 1000);
    if (limited) return limited;
    const { admin, user, misconfigured } = await requireCaller(req, {});
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to open group settings.', 401);
    const groupId = req.nextUrl.searchParams.get('groupId') || '';
    if (!isUuid(groupId)) return errorWithSecurity('BAD_REQUEST', 'A group is needed to open its settings.', 400);
    const { group, error, setupNeeded } = await loadGroup(admin, groupId);
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    if (!group) return errorWithSecurity('NOT_FOUND', 'That group was not found.', 404);
    const membership = await callerMembership(admin, groupId, user.id);
    if (!membership.isMember) return errorWithSecurity('FORBIDDEN', 'Only members of this group can open its settings.', 403);
    const { members, error: membersError } = await loadMembers(admin, groupId);
    if (membersError) {
      if (isMissingTable(membersError)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, membersError);
    }
    return jsonWithSecurity({
      ok: true,
      setupNeeded,
      group: {
        id: group.id,
        name: group.name || '',
        description: group.description || '',
        photoUrl: group.photo_url || '',
        creatorId: group.creator_id || '',
      },
      members,
      myRole: membership.isCreator ? 'creator' : membership.role,
    });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'group-settings-save', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req, 4 * 1024 * 1024);
    const { admin, user, misconfigured } = await requireCaller(req, body);
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to change group settings.', 401);
    const groupId = cleanText(body.groupId, 100);
    if (!isUuid(groupId)) return errorWithSecurity('BAD_REQUEST', 'A group is needed to change its settings.', 400);
    const action = String(body.action || '');
    const validActions = ['rename', 'set-photo', 'set-description', 'add-member', 'remove-member', 'set-role'];
    if (!validActions.includes(action)) return errorWithSecurity('BAD_REQUEST', 'That group change is not supported.', 400);

    const { group, error: groupError } = await loadGroup(admin, groupId);
    if (groupError) return notConfiguredOrInternal(groupError);
    if (!group) return errorWithSecurity('NOT_FOUND', 'That group was not found.', 404);
    const membership = await callerMembership(admin, groupId, user.id);
    if (!membership.isMember) return errorWithSecurity('FORBIDDEN', 'Only members of this group can change its settings.', 403);
    if (!membership.isAdmin) return errorWithSecurity('FORBIDDEN', 'Only a group admin or the creator can change group settings.', 403);
    const isCreator = membership.isCreator;

    if (action === 'rename') {
      const name = cleanText(body.name, 200);
      if (!name) return errorWithSecurity('BAD_REQUEST', 'A group needs a name.', 400);
      const { error } = await admin.from('groups').update({ name }).eq('id', groupId);
      if (error) return notConfiguredOrInternal(error);
      return jsonWithSecurity({ ok: true, name });
    }

    if (action === 'set-photo') {
      const photoUrl = cleanText(body.photoUrl, 3000000);
      if (photoUrl && !photoUrl.startsWith('http') && !photoUrl.startsWith('data:image/')) {
        return errorWithSecurity('BAD_REQUEST', 'A group photo must be an image link or an uploaded image.', 400);
      }
      const { error } = await admin.from('groups').update({ photo_url: photoUrl }).eq('id', groupId);
      if (error) return notConfiguredOrInternal(error);
      return jsonWithSecurity({ ok: true, photoUrl });
    }

    if (action === 'set-description') {
      const description = cleanText(body.description, 2000);
      const { error } = await admin.from('groups').update({ description }).eq('id', groupId);
      if (error) return notConfiguredOrInternal(error);
      return jsonWithSecurity({ ok: true, description });
    }

    if (action === 'add-member') {
      const targetId = cleanText(body.userId, 100);
      if (!isUuid(targetId)) return errorWithSecurity('BAD_REQUEST', 'Pick a contact to add.', 400);
      const { data: profile } = await admin.from('profiles').select('id').eq('id', targetId).maybeSingle();
      if (!profile) return errorWithSecurity('BAD_REQUEST', 'That person was not found.', 400);
      const { error } = await admin.from('group_members').insert([{ group_id: groupId, user_id: targetId, role: 'member' }]);
      if (error) {
        if (String((error as any).code) === '23505') return jsonWithSecurity({ ok: true, alreadyMember: true });
        return notConfiguredOrInternal(error);
      }
      return jsonWithSecurity({ ok: true, added: true });
    }

    if (action === 'remove-member') {
      const targetId = cleanText(body.userId, 100);
      if (!isUuid(targetId)) return errorWithSecurity('BAD_REQUEST', 'Pick a member to remove.', 400);
      if (targetId === group.creator_id) return errorWithSecurity('BAD_REQUEST', 'The creator cannot be removed from the group.', 400);
      if (targetId === user.id && isCreator) return errorWithSecurity('BAD_REQUEST', 'The creator cannot leave the group this way.', 400);
      const target = await admin.from('group_members').select('user_id,role').eq('group_id', groupId).eq('user_id', targetId).maybeSingle();
      if (!target.data) return errorWithSecurity('NOT_FOUND', 'That person is not a member of this group.', 404);
      if (target.data.role === 'admin' && !isCreator) {
        return errorWithSecurity('FORBIDDEN', 'Only the creator can remove an admin.', 403);
      }
      const { error } = await admin.from('group_members').delete().eq('group_id', groupId).eq('user_id', targetId);
      if (error) return notConfiguredOrInternal(error);
      return jsonWithSecurity({ ok: true, removed: true });
    }

    // set-role
    const targetId = cleanText(body.userId, 100);
    if (!isUuid(targetId)) return errorWithSecurity('BAD_REQUEST', 'Pick a member to change.', 400);
    const role = String(body.role || '');
    if (role !== 'admin' && role !== 'member') return errorWithSecurity('BAD_REQUEST', 'A member is either an admin or a member.', 400);
    if (targetId === group.creator_id) return errorWithSecurity('BAD_REQUEST', 'The creator already leads the group.', 400);
    const target = await admin.from('group_members').select('user_id,role').eq('group_id', groupId).eq('user_id', targetId).maybeSingle();
    if (!target.data) return errorWithSecurity('NOT_FOUND', 'That person is not a member of this group.', 404);
    if (target.data.role === 'admin' && role === 'member' && !isCreator) {
      return errorWithSecurity('FORBIDDEN', 'Only the creator can take away an admin role.', 403);
    }
    const { error } = await admin.from('group_members').update({ role }).eq('group_id', groupId).eq('user_id', targetId);
    if (error) return notConfiguredOrInternal(error);
    return jsonWithSecurity({ ok: true, role });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That photo is too large.', 413);
    return internalError(TAG, err);
  }
}
