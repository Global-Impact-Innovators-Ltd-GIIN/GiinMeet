// Wave C, New 12 - Status API.
// GET  (Authorization: Bearer) -> { ok, statuses } (live only, expires_at in
//   the future; expired rows are never returned)
// POST { accessToken, action, ... }:
//   create { kind, text, caption, color, imageData, audience }
//   view { statusId }   (records the caller in seen_by, counts a view)
//   react { statusId, emoji }
//   delete { statusId } (owner only)
// 401 without a session token. 501 NOT_CONFIGURED until
// giinmeet_parity_social.sql runs. RLS is on with no client policies,
// so only this service-role route reads and writes these tables.
// A status expires 24 hours after it is posted; the server never
// returns an expired one.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, errorWithSecurity, getAdminClient, getCaller,
  internalError, isUuid, jsonWithSecurity, readJsonBody, cleanText,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const NOT_CONFIGURED = 'Status needs the Wave C database setup first (run giinmeet_parity_social.sql).';

function missingTable(error: any): boolean {
  return !!error && (error.code === '42P01' || String(error.message || '').includes('does not exist'));
}

function toStatus(row: any, myName: string): any {
  const reactions: Record<string, number> = {};
  (row.status_reactions || []).forEach((r: any) => { reactions[r.emoji] = (reactions[r.emoji] || 0) + 1; });
  return {
    id: row.id, ownerId: row.owner_id, ownerName: row.owner_name || '',
    kind: row.kind || 'text', text: row.text || '', caption: row.caption || '',
    color: row.color || '#2563EB', imageData: row.image_data || null,
    audience: row.audience || 'contacts', views: row.view_count || 0,
    seenBy: row.seen_by || [], reactions,
    createdAt: row.created_at, expiresAt: row.expires_at,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'status', 60, 60 * 1000);
    if (limited) return limited;
    const accessToken = bearerToken(req) || undefined;
    if (!accessToken) return errorWithSecurity('UNAUTHORIZED', 'Sign in first.', 401);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, accessToken);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to see statuses.', 401);
    const displayName = (user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || user.email || 'Someone';
    const { data, error } = await admin.from('statuses')
      .select('id, owner_id, owner_name, kind, text, caption, color, image_data, audience, view_count, seen_by, created_at, expires_at, status_reactions(emoji, user_id)')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(200);
    if (error) {
      if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
      return internalError('status-list', error);
    }
    return jsonWithSecurity({ ok: true, statuses: (data || []).map((s: any) => toStatus(s, displayName)) });
  } catch (err) {
    return internalError('status-get', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'status', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    if (!body.accessToken || typeof body.accessToken !== 'string') return errorWithSecurity('UNAUTHORIZED', 'Sign in first.', 401);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to post a status.', 401);
    const action = String(body.action || '');
    const displayName = (user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || user.email || 'Someone';

    if (action === 'create') {
      const kind = body.kind === 'photo' ? 'photo' : 'text';
      const text = cleanText(body.text, 500);
      if (kind === 'text' && !text) return errorWithSecurity('BAD_REQUEST', 'Write your status first.', 400);
      const audience = ['contacts', 'everyone', 'close'].includes(String(body.audience)) ? String(body.audience) : 'contacts';
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await admin.from('statuses').insert({
        owner_id: user.id, owner_name: displayName, kind, text,
        caption: cleanText(body.caption, 200),
        color: cleanText(body.color, 10) || '#2563EB',
        image_data: typeof body.imageData === 'string' ? body.imageData.slice(0, 500000) : null,
        audience, view_count: 0, seen_by: [], expires_at: expiresAt,
      }).select('id, owner_id, owner_name, kind, text, caption, color, image_data, audience, view_count, seen_by, created_at, expires_at').single();
      if (error) {
        if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
        return internalError('status-create', error);
      }
      return jsonWithSecurity({ ok: true, status: toStatus({ ...data, status_reactions: [] }, displayName) });
    }

    const statusId = body.statusId as string;
    if (!isUuid(statusId)) return errorWithSecurity('BAD_REQUEST', 'A valid status is required.', 400);
    const { data: row } = await admin.from('statuses').select('id, owner_id, view_count, seen_by').eq('id', statusId).maybeSingle();
    if (!row) return errorWithSecurity('NOT_FOUND', 'That status does not exist or has expired.', 404);

    if (action === 'view') {
      if (row.owner_id === user.id) return jsonWithSecurity({ ok: true });
      const seenBy = Array.from(new Set([...(row.seen_by || []), displayName]));
      await admin.from('statuses').update({ view_count: (row.view_count || 0) + 1, seen_by: seenBy }).eq('id', statusId);
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'react') {
      const emoji = cleanText(body.emoji, 8);
      if (!emoji) return errorWithSecurity('BAD_REQUEST', 'Pick a reaction first.', 400);
      await admin.from('status_reactions').insert({ status_id: statusId, user_id: user.id, emoji });
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'delete') {
      if (row.owner_id !== user.id) return errorWithSecurity('FORBIDDEN', 'Only the owner can delete a status.', 403);
      await admin.from('statuses').delete().eq('id', statusId);
      return jsonWithSecurity({ ok: true });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (err) {
    return internalError('status-post', err);
  }
}
