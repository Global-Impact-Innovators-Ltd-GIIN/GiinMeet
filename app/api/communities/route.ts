// Wave C, New 11 - Communities API.
// GET  (Authorization: Bearer) -> { ok, communities }
// POST { accessToken, action, ... }:
//   create { name, about, type, color, picture, groups, invites }
//   announce { communityId, text } (admin only, or any member when
//     the community allows member announcements)
//   invite { communityId, invites } (admin only)
//   update { communityId, name, about, allowLinkJoin,
//     membersCanCreateGroups, announcementsAdminOnly, picture } (owner only)
//   leave { communityId }
// 401 without a session token. 501 NOT_CONFIGURED until
// giinmeet_parity_social.sql runs. RLS is on with no client policies,
// so only this service-role route reads and writes these tables.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, errorWithSecurity, getAdminClient, getCaller,
  internalError, isUuid, jsonWithSecurity, readJsonBody, cleanText,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const NOT_CONFIGURED = 'Communities need the Wave C database setup first (run giinmeet_parity_social.sql).';

function missingTable(error: any): boolean {
  return !!error && (error.code === '42P01' || String(error.message || '').includes('does not exist'));
}

function toCommunity(row: any, members: any[], groups: any[]): any {
  return {
    id: row.id, name: row.name, about: row.about || '', type: row.type || 'Other',
    color: row.color || '#059669', picture: row.picture || null,
    ownerId: row.owner_id, ownerName: row.owner_name || '',
    memberCount: members.length, groups, members,
    invites: row.invites || [], allowLinkJoin: row.allow_link_join !== false,
    membersCanCreateGroups: row.members_can_create_groups !== false,
    announcementsAdminOnly: row.announcements_admin_only !== false,
    announcement: row.announcement || '', createdAt: row.created_at,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'communities', 60, 60 * 1000);
    if (limited) return limited;
    const accessToken = bearerToken(req) || undefined;
    if (!accessToken) return errorWithSecurity('UNAUTHORIZED', 'Sign in first.', 401);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, accessToken);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to open communities.', 401);
    const { data, error } = await admin.from('communities')
      .select('id, name, about, type, color, picture, owner_id, owner_name, invites, allow_link_join, members_can_create_groups, announcements_admin_only, announcement, created_at')
      .order('created_at', { ascending: false });
    if (error) {
      if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
      return internalError('communities-list', error);
    }
    const ids = (data || []).map((c: any) => c.id);
    const { data: members } = ids.length
      ? await admin.from('community_members').select('community_id, user_id, name, email, role').in('community_id', ids)
      : { data: [] };
    const { data: groups } = ids.length
      ? await admin.from('community_groups').select('community_id, name, team_id').in('community_id', ids)
      : { data: [] };
    const communities = (data || []).map((c: any) => toCommunity(
      c,
      (members || []).filter((m: any) => m.community_id === c.id).map((m: any) => ({ id: m.user_id, name: m.name, email: m.email, role: m.role })),
      (groups || []).filter((g: any) => g.community_id === c.id).map((g: any) => ({ name: g.name, teamId: g.team_id })),
    ));
    return jsonWithSecurity({ ok: true, communities });
  } catch (err) {
    return internalError('communities-get', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'communities', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    if (!body.accessToken || typeof body.accessToken !== 'string') return errorWithSecurity('UNAUTHORIZED', 'Sign in first.', 401);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to change communities.', 401);
    const action = String(body.action || '');
    const displayName = (user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || user.email || 'Someone';

    if (action === 'create') {
      const name = cleanText(body.name, 80);
      if (!name) return errorWithSecurity('BAD_REQUEST', 'Give the community a name first.', 400);
      const type = ['School', 'Company', 'Church', 'Other'].includes(String(body.type)) ? String(body.type) : 'Other';
      const invites = Array.isArray(body.invites) ? body.invites.map((e: any) => cleanText(e, 254)).filter(Boolean).slice(0, 50) : [];
      const { data, error } = await admin.from('communities').insert({
        name, about: cleanText(body.about, 500), type,
        color: cleanText(body.color, 10) || '#059669',
        picture: typeof body.picture === 'string' ? body.picture.slice(0, 200000) : null,
        owner_id: user.id, owner_name: displayName, invites,
        allow_link_join: true, members_can_create_groups: true, announcements_admin_only: true,
      }).select('id, name, about, type, color, picture, owner_id, owner_name, invites, allow_link_join, members_can_create_groups, announcements_admin_only, announcement, created_at').single();
      if (error) {
        if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
        return internalError('communities-create', error);
      }
      await admin.from('community_members').insert({ community_id: data.id, user_id: user.id, name: displayName, email: user.email || '', role: 'admin' });
      const groups = Array.isArray(body.groups) ? body.groups.slice(0, 20) : [];
      for (const g of groups) {
        const gName = cleanText(g?.name, 80);
        if (!gName) continue;
        await admin.from('community_groups').insert({
          community_id: data.id, name: gName,
          team_id: isUuid(g?.teamId) ? g.teamId : null,
        });
      }
      return jsonWithSecurity({
        ok: true,
        community: toCommunity(data, [{ id: user.id, name: displayName, email: user.email || '', role: 'admin' }],
          groups.map((g: any) => ({ name: cleanText(g?.name, 80), teamId: isUuid(g?.teamId) ? g.teamId : null })).filter((g: any) => g.name)),
      });
    }

    const communityId = body.communityId as string;
    if (!isUuid(communityId)) return errorWithSecurity('BAD_REQUEST', 'A valid community is required.', 400);
    const { data: com } = await admin.from('communities')
      .select('id, owner_id, announcements_admin_only').eq('id', communityId).maybeSingle();
    if (!com) return errorWithSecurity('NOT_FOUND', 'That community does not exist.', 404);
    const { data: membership } = await admin.from('community_members')
      .select('role').eq('community_id', communityId).eq('user_id', user.id).maybeSingle();

    if (action === 'announce') {
      if (!membership) return errorWithSecurity('FORBIDDEN', 'Only members can post announcements here.', 403);
      if (com.announcements_admin_only && membership.role !== 'admin' && com.owner_id !== user.id) {
        return errorWithSecurity('FORBIDDEN', 'Only admins post announcements here.', 403);
      }
      const text = cleanText(body.text, 2000);
      if (!text) return errorWithSecurity('BAD_REQUEST', 'Write the announcement first.', 400);
      const { error } = await admin.from('communities').update({ announcement: text }).eq('id', communityId);
      if (error) return internalError('communities-announce', error);
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'invite') {
      if (com.owner_id !== user.id && membership?.role !== 'admin') {
        return errorWithSecurity('FORBIDDEN', 'Only an admin can invite people here.', 403);
      }
      const invites = Array.isArray(body.invites) ? body.invites.map((e: any) => cleanText(e, 254)).filter(Boolean).slice(0, 50) : [];
      const { data: current } = await admin.from('communities').select('invites').eq('id', communityId).maybeSingle();
      const merged = [...new Set([...(current?.invites || []), ...invites])];
      await admin.from('communities').update({ invites: merged }).eq('id', communityId);
      return jsonWithSecurity({ ok: true, invites: merged });
    }

    if (action === 'update') {
      if (com.owner_id !== user.id) return errorWithSecurity('FORBIDDEN', 'Only the community owner can change its settings.', 403);
      const name = cleanText(body.name, 80);
      if (!name) return errorWithSecurity('BAD_REQUEST', 'Give the community a name first.', 400);
      const { error } = await admin.from('communities').update({
        name, about: cleanText(body.about, 500),
        allow_link_join: body.allowLinkJoin !== false,
        members_can_create_groups: body.membersCanCreateGroups !== false,
        announcements_admin_only: body.announcementsAdminOnly !== false,
        picture: typeof body.picture === 'string' ? body.picture.slice(0, 200000) : null,
      }).eq('id', communityId);
      if (error) return internalError('communities-update', error);
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'leave') {
      if (!membership) return errorWithSecurity('FORBIDDEN', 'You are not a member of this community.', 403);
      if (com.owner_id === user.id) return errorWithSecurity('FORBIDDEN', 'The owner cannot leave their own community.', 403);
      await admin.from('community_members').delete().eq('community_id', communityId).eq('user_id', user.id);
      return jsonWithSecurity({ ok: true });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (err) {
    return internalError('communities-post', err);
  }
}
