// Wave C, New 21 - Voice rooms API.
// GET  (Authorization: Bearer) -> { ok, rooms }
// POST { accessToken, action, ... }:
//   create { title, topic, rules, language } (caller becomes host)
//   join { roomId, mode }  (listener, speaker, or ask to speak)
//   leave { roomId }
//   end { roomId }         (host only, closes the room for everyone)
// 401 without a session token. 501 NOT_CONFIGURED until
// giinmeet_parity_social.sql runs. RLS is on with no client policies,
// so only this service-role route reads and writes these tables.
// Audio itself is device-side: this route tracks who is in the room,
// it does not carry voices. Remote audio needs a LiveKit token, and
// the token route only mints one for a real meeting row, so that
// wiring is still owed.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, errorWithSecurity, getAdminClient, getCaller,
  internalError, isUuid, jsonWithSecurity, readJsonBody, cleanText,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const NOT_CONFIGURED = 'Voice rooms need the Wave C database setup first (run giinmeet_parity_social.sql).';

function missingTable(error: any): boolean {
  return !!error && (error.code === '42P01' || String(error.message || '').includes('does not exist'));
}

function toRoom(row: any, participants: any[]): any {
  const speakers = participants.filter((p: any) => p.role === 'speaker').map((p: any) => ({ id: p.user_id, name: p.name }));
  const listeners = participants.filter((p: any) => p.role === 'listener').map((p: any) => ({ id: p.user_id, name: p.name }));
  const raisedHands = participants.filter((p: any) => p.hand_raised).map((p: any) => ({ id: p.user_id, name: p.name }));
  return {
    id: row.id, title: row.title, topic: row.topic || '', rules: row.rules || '',
    language: row.language || 'English', hostId: row.host_id, hostName: row.host_name || '',
    live: row.live !== false, listenerCount: listeners.length + speakers.length,
    speakers, listeners, raisedHands, createdAt: row.created_at,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'voice-rooms', 60, 60 * 1000);
    if (limited) return limited;
    const accessToken = bearerToken(req) || undefined;
    if (!accessToken) return errorWithSecurity('UNAUTHORIZED', 'Sign in first.', 401);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, accessToken);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to see voice rooms.', 401);
    const { data, error } = await admin.from('voice_rooms')
      .select('id, title, topic, rules, language, host_id, host_name, live, created_at')
      .order('created_at', { ascending: false }).limit(100);
    if (error) {
      if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
      return internalError('voice-rooms-list', error);
    }
    const ids = (data || []).map((r: any) => r.id);
    const { data: parts } = ids.length
      ? await admin.from('voice_room_participants').select('room_id, user_id, name, role, hand_raised').in('room_id', ids)
      : { data: [] };
    return jsonWithSecurity({
      ok: true,
      rooms: (data || []).map((r: any) => toRoom(r, (parts || []).filter((p: any) => p.room_id === r.id))),
    });
  } catch (err) {
    return internalError('voice-rooms-get', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'voice-rooms', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    if (!body.accessToken || typeof body.accessToken !== 'string') return errorWithSecurity('UNAUTHORIZED', 'Sign in first.', 401);
    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to use voice rooms.', 401);
    const action = String(body.action || '');
    const displayName = (user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || user.email || 'Someone';

    if (action === 'create') {
      const title = cleanText(body.title, 80);
      if (!title) return errorWithSecurity('BAD_REQUEST', 'Give the room a title first.', 400);
      const language = ['English', 'Francais', 'Kinyarwanda'].includes(String(body.language)) ? String(body.language) : 'English';
      const { data, error } = await admin.from('voice_rooms').insert({
        title, topic: cleanText(body.topic, 200),
        rules: cleanText(body.rules, 500) || 'One person speaks at a time, the host can mute anyone.',
        language, host_id: user.id, host_name: displayName, live: true,
      }).select('id, title, topic, rules, language, host_id, host_name, live, created_at').single();
      if (error) {
        if (missingTable(error)) return errorWithSecurity('NOT_CONFIGURED', NOT_CONFIGURED, 501);
        return internalError('voice-rooms-create', error);
      }
      await admin.from('voice_room_participants').insert({ room_id: data.id, user_id: user.id, name: displayName, role: 'speaker', hand_raised: false });
      return jsonWithSecurity({ ok: true, room: toRoom(data, [{ user_id: user.id, name: displayName, role: 'speaker', hand_raised: false }]) });
    }

    const roomId = body.roomId as string;
    if (!isUuid(roomId)) return errorWithSecurity('BAD_REQUEST', 'A valid room is required.', 400);
    const { data: room } = await admin.from('voice_rooms').select('id, host_id, live').eq('id', roomId).maybeSingle();
    if (!room) return errorWithSecurity('NOT_FOUND', 'That room does not exist.', 404);

    if (action === 'join') {
      if (!room.live) return errorWithSecurity('FORBIDDEN', 'That room has ended.', 403);
      const mode = String(body.mode || 'listener');
      const role = mode === 'speaker' ? 'speaker' : 'listener';
      await admin.from('voice_room_participants').upsert(
        { room_id: roomId, user_id: user.id, name: displayName, role, hand_raised: mode === 'ask' },
        { onConflict: 'room_id,user_id' },
      );
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'leave') {
      await admin.from('voice_room_participants').delete().eq('room_id', roomId).eq('user_id', user.id);
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'end') {
      if (room.host_id !== user.id) return errorWithSecurity('FORBIDDEN', 'Only the host can end the room.', 403);
      await admin.from('voice_rooms').update({ live: false }).eq('id', roomId);
      await admin.from('voice_room_participants').delete().eq('room_id', roomId);
      return jsonWithSecurity({ ok: true });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (err) {
    return internalError('voice-rooms-post', err);
  }
}
