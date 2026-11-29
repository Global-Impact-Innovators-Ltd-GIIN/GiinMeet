// Parity Wave B (Calls): voicemail on a missed call.
// When a call is not answered, the caller can leave a short voice
// message for the person they called. The message lives in the
// existing 'chat-files' storage bucket under voicemail/; the row here
// only holds its path. Caps, enforced server-side: 60 seconds, 2 MB.
// Uploads go through a signed upload URL minted here, so the client
// never needs storage credentials.
//
// POST { action, accessToken, ... }
//   action 'request-upload' { receiverId, fileSize, durationSeconds }
//     -> { ok, uploadUrl, storagePath } (signed, one use)
//   action 'confirm' { storagePath, receiverId, durationSeconds, callId? }
//     -> registers the voicemail after the upload lands
//   action 'list' {} -> the caller's own received voicemails, with
//     play URLs, newest first. Unplayed ones are the "waiting" set.
//   action 'played' { voicemailId } -> the receiver marks one played.
// Every call needs a signed-in caller; without one it answers 401.
// A missing table answers NOT_CONFIGURED, never a fake list.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';

const TABLE_MISSING = 'Voicemail needs the Calls database setup first (run giinmeet_parity_calls.sql).';
const BUCKET = 'chat-files';
const MAX_SECONDS = 60;
const MAX_BYTES = 2 * 1024 * 1024;

function toVoicemail(r: any, url: string, self: boolean) {
  return {
    id: r.id,
    senderId: r.sender_id,
    senderName: r.sender_name,
    callId: r.call_id,
    url,
    durationSeconds: r.duration_seconds,
    played: r.played,
    createdAt: r.created_at,
    self,
  };
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'calls-voicemail', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to use voicemail.', 401);
    }
    const action = cleanText(body.action, 20) || 'list';

    if (action === 'list') {
      const { data, error } = await admin
        .from('call_voicemails')
        .select('id, receiver_id, sender_id, sender_name, call_id, storage_path, duration_seconds, played, created_at')
        .eq('receiver_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, voicemails: [] });
      }
      return jsonWithSecurity({
        ok: true,
        voicemails: ((data || []) as any[]).map((v) => {
          const { data: urlData } = admin.storage.from(BUCKET).getPublicUrl(v.storage_path);
          return toVoicemail(v, urlData?.publicUrl || '', v.sender_id === user.id);
        }),
      });
    }

    if (action === 'played') {
      const voicemailId = typeof body.voicemailId === 'string' ? body.voicemailId : '';
      if (!isUuid(voicemailId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid voicemail is required.', 400);
      }
      const { error } = await admin
        .from('call_voicemails')
        .update({ played: true })
        .eq('id', voicemailId)
        .eq('receiver_id', user.id);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true });
    }

    if (action === 'request-upload') {
      const receiverId = typeof body.receiverId === 'string' ? body.receiverId : '';
      if (!isUuid(receiverId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid person to leave voicemail for is required.', 400);
      }
      if (receiverId === user.id) {
        return errorWithSecurity('BAD_REQUEST', 'You cannot leave yourself a voicemail.', 400);
      }
      const fileSize = Number(body.fileSize);
      const durationSeconds = Number(body.durationSeconds);
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_BYTES) {
        return errorWithSecurity('BAD_REQUEST', 'Voicemails are limited to 2 MB.', 400);
      }
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > MAX_SECONDS) {
        return errorWithSecurity('BAD_REQUEST', 'Voicemails are limited to 60 seconds.', 400);
      }
      const safeName = `${Date.now()}-${user.id.slice(0, 8)}.webm`;
      const storagePath = `voicemail/${receiverId}/${safeName}`;
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(storagePath);
      if (error || !data?.signedUrl) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: 'Voicemail needs the chat files storage bucket first (run giinmeet_phase2_chat_files_bucket.sql).' });
      }
      return jsonWithSecurity({ ok: true, uploadUrl: data.signedUrl, storagePath });
    }

    if (action === 'confirm') {
      const storagePath = cleanText(body.storagePath, 200);
      const receiverId = typeof body.receiverId === 'string' ? body.receiverId : '';
      const durationSeconds = Number(body.durationSeconds);
      if (!isUuid(receiverId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid person to leave voicemail for is required.', 400);
      }
      if (!storagePath.startsWith(`voicemail/${receiverId}/`)) {
        return errorWithSecurity('BAD_REQUEST', 'That voicemail path is not valid.', 400);
      }
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > MAX_SECONDS) {
        return errorWithSecurity('BAD_REQUEST', 'Voicemails are limited to 60 seconds.', 400);
      }
      const { data: fileList } = await admin.storage.from(BUCKET).list(`voicemail/${receiverId}`, { limit: 100 });
      const found = (fileList || []).find((f: any) => `voicemail/${receiverId}/${f.name}` === storagePath);
      if (!found) {
        return errorWithSecurity('NOT_FOUND', 'The voicemail upload did not arrive. Please record it again.', 404);
      }
      if (typeof (found as any).metadata?.size === 'number' && (found as any).metadata.size > MAX_BYTES) {
        await admin.storage.from(BUCKET).remove([storagePath]);
        return errorWithSecurity('BAD_REQUEST', 'Voicemails are limited to 2 MB.', 400);
      }
      const { data: profile } = await admin.from('profiles').select('name').eq('id', user.id).maybeSingle();
      const { data, error } = await admin
        .from('call_voicemails')
        .insert([
          {
            receiver_id: receiverId,
            sender_id: user.id,
            sender_name: (profile as any)?.name || 'Someone',
            call_id: cleanText(body.callId, 80),
            storage_path: storagePath,
            duration_seconds: Math.round(durationSeconds),
          },
        ])
        .select('id, receiver_id, sender_id, sender_name, call_id, storage_path, duration_seconds, played, created_at')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      const { data: urlData } = admin.storage.from(BUCKET).getPublicUrl(storagePath);
      return jsonWithSecurity({ ok: true, voicemail: toVoicemail(data, urlData?.publicUrl || '', false) });
    }

    return errorWithSecurity('BAD_REQUEST', 'That voicemail action is not known.', 400);
  } catch (err) {
    return internalError('Calls Voicemail API', err);
  }
}
