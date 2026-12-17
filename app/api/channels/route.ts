// Wave C, New 10 - Channels API.
// GET  (Authorization: Bearer)            -> { ok, channels } (follower counts, following flag)
// GET ?kind=posts -> { ok, posts } (all posts, newest first)
// POST { accessToken, action, ... }:
//   create { name, description, color, visibility, picture, invites }
//   follow / unfollow { channelId }
//   view { channelId }            (counts one view on every post of the channel)
//   post { channelId, text, kind, imageData, pollQuestion, pollOptions }
//   react { postId, emoji }       (empty emoji clears the caller's reaction)
//   vote { postId, optionIndex }
//   update { channelId, name, description, visibility, picture } (owner only)
// 401 without a session token. 501 NOT_CONFIGURED until
// giinmeet_parity_social.sql runs. RLS is on with no client policies,
// so only this service-role route reads and writes these tables.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, errorWithSecurity, getAdminClient, getCaller,
  internalError, isUuid, jsonWithSecurity, readJsonBody, cleanText,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const NOT_CONFIGURED = 'Channels need the Wave C database setup first (run giinmeet_parity_social.sql).';

function missingTable(error: any): boolean {
  return !!error && (error.code === '42P01' || String(error.message || '').includes('does not exist'));
}

function toChannel(row: any, followingIds: Set<string>): any {
  return {
    id: row.id, name: row.name, description: row.description || '', color: row.color || '#2563EB',
    picture: row.picture || null, visibility: row.visibility || 'public',
    ownerId: row.owner_id, ownerName: row.owner_name || '',
    followers: row.follower_count || 0, following: followingIds.has(row.id),
    muted: false, createdAt: row.created_at,
  };
}

function toPost(row: any, myReactions: Map<string, string>): any {
  const reactions: Record<string, number> = {};
  (row.reactions || []).forEach((r: any) => { reactions[r.emoji] = (reactions[r.emoji] || 0) + 1; });
  return {
    id: row.id, channelId: row.channel_id, authorName: row.author_name || '',
    text: row.text || '', kind: row.kind || 'text', imageData: row.image_data || null,
    pollQuestion: row.poll_question || undefined,
    pollOptions: row.poll_options || undefined,
    views: row.view_count || 0, reactions,
    myReaction: myReactions.get(row.id) || null, createdAt: row.created_at,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'channels', 60, 60 * 1000);
    if (limited) return limited;
    const accessToken = bearerToken(req) || undefined;
    if (!accessToken) return errorWithSecurity('UNAUTHORIZED', 'Sign in first.', 401);
    const kind = req.nextUrl.searchParams.get('kind') || '';
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, accessToken);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to open channels.', 401);
    if (kind === 'posts') {
      const { data, error } = await admin.from('channel_posts')
        .select('id, channel_id, author_name, text, kind, image_data, poll_question, poll_options, view_count, created_at, channel_post_reactions(emoji, user_id)')
        .order('created_at', { ascending: false }).limit(200);
      if (error) {
        if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
        return internalError('channels-posts', error);
      }
      const mine = new Map<string, string>();
      (data || []).forEach((p: any) => {
        (p.channel_post_reactions || []).forEach((r: any) => { if (r.user_id === user.id) mine.set(p.id, r.emoji); });
      });
      return jsonWithSecurity({ ok: true, posts: (data || []).map((p: any) => toPost({ ...p, reactions: p.channel_post_reactions || [] }, mine)) });
    }
    const { data, error } = await admin.from('social_channels')
      .select('id, name, description, color, picture, visibility, owner_id, owner_name, follower_count, created_at')
      .order('created_at', { ascending: false });
    if (error) {
      if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
      return internalError('channels-list', error);
    }
    const { data: follows } = await admin.from('channel_follows').select('channel_id').eq('user_id', user.id);
    const followingIds = new Set((follows || []).map((f: any) => f.channel_id));
    return jsonWithSecurity({ ok: true, channels: (data || []).map((c: any) => toChannel(c, followingIds)) });
  } catch (err) {
    return internalError('channels-get', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'channels', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    if (!body.accessToken || typeof body.accessToken !== 'string') return errorWithSecurity('UNAUTHORIZED', 'Sign in first.', 401);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to change channels.', 401);
    const action = String(body.action || '');
    const displayName = (user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || user.email || 'Someone';

    if (action === 'create') {
      const name = cleanText(body.name, 80);
      if (!name) return errorWithSecurity('BAD_REQUEST', 'Give the channel a name first.', 400);
      const color = cleanText(body.color, 10) || '#2563EB';
      const visibility = body.visibility === 'private' ? 'private' : 'public';
      const { data, error } = await admin.from('social_channels').insert({
        name, description: cleanText(body.description, 500), color, visibility,
        picture: typeof body.picture === 'string' ? body.picture.slice(0, 200000) : null,
        owner_id: user.id, owner_name: displayName, follower_count: 1,
      }).select('id, name, description, color, picture, visibility, owner_id, owner_name, follower_count, created_at').single();
      if (error) {
        if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
        return internalError('channels-create', error);
      }
      await admin.from('channel_follows').insert({ channel_id: data.id, user_id: user.id });
      return jsonWithSecurity({ ok: true, channel: toChannel(data, new Set([data.id])) });
    }

    if (action === 'follow' || action === 'unfollow') {
      const channelId = body.channelId as string;
      if (!isUuid(channelId)) return errorWithSecurity('BAD_REQUEST', 'A valid channel is required.', 400);
      if (action === 'follow') {
        await admin.from('channel_follows').insert({ channel_id: channelId, user_id: user.id });
      } else {
        await admin.from('channel_follows').delete().eq('channel_id', channelId).eq('user_id', user.id);
      }
      const { count } = await admin.from('channel_follows').select('id', { count: 'exact', head: true }).eq('channel_id', channelId);
      await admin.from('social_channels').update({ follower_count: count || 0 }).eq('id', channelId);
      return jsonWithSecurity({ ok: true, followers: count || 0 });
    }

    if (action === 'view') {
      const channelId = body.channelId as string;
      if (!isUuid(channelId)) return errorWithSecurity('BAD_REQUEST', 'A valid channel is required.', 400);
      const { data: rows } = await admin.from('channel_posts').select('id, view_count').eq('channel_id', channelId);
      for (const row of rows || []) {
        await admin.from('channel_posts').update({ view_count: (row.view_count || 0) + 1 }).eq('id', row.id);
      }
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'post') {
      const channelId = body.channelId as string;
      if (!isUuid(channelId)) return errorWithSecurity('BAD_REQUEST', 'A valid channel is required.', 400);
      const { data: ch } = await admin.from('social_channels').select('owner_id').eq('id', channelId).maybeSingle();
      if (!ch) return errorWithSecurity('NOT_FOUND', 'That channel does not exist.', 404);
      if (ch.owner_id !== user.id) return errorWithSecurity('FORBIDDEN', 'Only the channel owner can post here.', 403);
      const kind = body.kind === 'photo' ? 'photo' : body.kind === 'poll' ? 'poll' : 'text';
      const text = cleanText(body.text, 2000);
      if (!text && kind === 'text') return errorWithSecurity('BAD_REQUEST', 'Write something first.', 400);
      const pollOptions = Array.isArray(body.pollOptions)
        ? body.pollOptions.slice(0, 6).map((o: any) => ({ label: cleanText(o?.label, 120), votes: 0 })).filter((o: any) => o.label)
        : null;
      if (kind === 'poll' && (!pollOptions || pollOptions.length < 2)) {
        return errorWithSecurity('BAD_REQUEST', 'A poll needs a question and at least two options.', 400);
      }
      const { data, error } = await admin.from('channel_posts').insert({
        channel_id: channelId, author_id: user.id, author_name: displayName, text,
        kind, image_data: typeof body.imageData === 'string' ? body.imageData.slice(0, 500000) : null,
        poll_question: kind === 'poll' ? cleanText(body.pollQuestion, 200) : null,
        poll_options: kind === 'poll' ? pollOptions : null, view_count: 0,
      }).select('id, channel_id, author_name, text, kind, image_data, poll_question, poll_options, view_count, created_at').single();
      if (error) {
        if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
        return internalError('channels-post', error);
      }
      return jsonWithSecurity({ ok: true, post: toPost({ ...data, reactions: [] }, new Map()) });
    }

    if (action === 'react') {
      const postId = body.postId as string;
      const emoji = cleanText(body.emoji, 8);
      if (!isUuid(postId)) return errorWithSecurity('BAD_REQUEST', 'A valid post is required.', 400);
      await admin.from('channel_post_reactions').delete().eq('post_id', postId).eq('user_id', user.id);
      if (emoji) await admin.from('channel_post_reactions').insert({ post_id: postId, user_id: user.id, emoji });
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'vote') {
      const postId = body.postId as string;
      const idx = Number(body.optionIndex);
      if (!isUuid(postId) || !Number.isInteger(idx) || idx < 0) return errorWithSecurity('BAD_REQUEST', 'A valid post and option are required.', 400);
      const { data: post } = await admin.from('channel_posts').select('poll_options').eq('id', postId).maybeSingle();
      if (!post || !Array.isArray(post.poll_options) || !post.poll_options[idx]) {
        return errorWithSecurity('NOT_FOUND', 'That poll does not exist.', 404);
      }
      const options = post.poll_options.map((o: any, i: number) => i === idx ? { ...o, votes: (o.votes || 0) + 1 } : o);
      await admin.from('channel_posts').update({ poll_options: options }).eq('id', postId);
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'update') {
      const channelId = body.channelId as string;
      if (!isUuid(channelId)) return errorWithSecurity('BAD_REQUEST', 'A valid channel is required.', 400);
      const { data: ch } = await admin.from('social_channels').select('owner_id').eq('id', channelId).maybeSingle();
      if (!ch) return errorWithSecurity('NOT_FOUND', 'That channel does not exist.', 404);
      if (ch.owner_id !== user.id) return errorWithSecurity('FORBIDDEN', 'Only the channel owner can change its settings.', 403);
      const name = cleanText(body.name, 80);
      if (!name) return errorWithSecurity('BAD_REQUEST', 'Give the channel a name first.', 400);
      const { error } = await admin.from('social_channels').update({
        name, description: cleanText(body.description, 500),
        visibility: body.visibility === 'private' ? 'private' : 'public',
        picture: typeof body.picture === 'string' ? body.picture.slice(0, 200000) : null,
      }).eq('id', channelId);
      if (error) return internalError('channels-update', error);
      return jsonWithSecurity({ ok: true });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (err) {
    return internalError('channels-post', err);
  }
}
