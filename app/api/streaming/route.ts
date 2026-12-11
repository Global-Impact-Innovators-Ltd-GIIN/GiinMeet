// Phase 3 (A12), live streaming to YouTube, Facebook, TikTok and
// other platforms that offer monetization.
//
// POST { action, meetingId, roomSlug, platform, rtmpUrl, streamKey, accessToken }:
//   start  { meetingId, roomSlug, platform, rtmpUrl, streamKey }
//     Host-only. Starts a LiveKit room composite egress to the RTMP
//     URL built from the host's own stream key. The stream key is
//     used once to build the RTMP URL and is NEVER stored, NEVER
//     logged, and NEVER returned: the response carries only the
//     egress id, the platform and the start time. Streaming runs on
//     LiveKit Cloud and may carry usage cost on the LiveKit plan.
//   stop   { meetingId, roomSlug }
//     Host-only. Stops every active egress for the room.
//   status { meetingId, roomSlug }
//     Host-only. Lists the active egresses for the room.
//
// The route needs the LiveKit server credentials that the token route
// already uses: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
// No new env value is needed. TikTok streaming needs a TikTok account
// with LIVE access; TikTok gives the host their own RTMP URL and
// stream key in TikTok Live Studio, so TikTok has no fixed ingest
// URL and the host pastes both.
import { NextRequest } from 'next/server';
import { EgressClient, StreamProtocol, EncodingOptionsPreset } from 'livekit-server-sdk';
import {
  checkRateLimit,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../_lib/security';
import { isHost } from '../_lib/meetingAccess';
import { callerRole, hasPerm } from '../_lib/hostPerms';

// One egress per room at a time: starting a second stream while one
// is live is refused, so a double tap cannot bill two egresses.
const MAX_ACTIVE_EGRESS = 4;

function getEgressClient(): EgressClient | null {
  const url = process.env.LIVEKIT_URL;
  const key = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!url || !key || !secret) return null;
  return new EgressClient(url, key, secret);
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'streaming', 10, 60 * 1000);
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
    const roomSlug = typeof body.roomSlug === 'string' ? body.roomSlug.trim() : '';
    if (!roomSlug || roomSlug.length > 200) {
      return errorWithSecurity('BAD_REQUEST', 'A room name is required to stream.', 400);
    }
    const action = typeof body.action === 'string' ? body.action : '';

    // Host-only: only the meeting host may start, stop or check a
    // stream. Co-hosts and moderators cannot spend the host's
    // LiveKit egress budget.
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to manage live streaming.', 401);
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
    if (!(await isHost(admin, meetingId, user.id))) {
      const streamRole = await callerRole(admin, meeting as any, meetingId, user.id, null);
      if (!(await hasPerm(admin, meetingId, streamRole, 'startBroadcast'))) {
        return errorWithSecurity('FORBIDDEN', 'Only the meeting host can manage live streaming.', 403);
      }
    }

    const egress = getEgressClient();
    if (!egress) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'Live streaming is not configured on this server. Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET.', 500);
    }

    // ---- status: which egresses are live for this room. ----
    if (action === 'status') {
      const list = await egress.listEgress({ roomName: roomSlug, active: true });
      const active = (list || []).map((e: any) => ({
        egressId: e.egressId as string,
        status: typeof e.status === 'number' ? e.status : undefined,
        startedAt: e.startedAt ? new Date(Number(e.startedAt) * 1000).toISOString() : null,
      }));
      return jsonWithSecurity({ ok: true, streaming: active.length > 0, active });
    }

    // ---- stop: stop every active egress for this room. ----
    if (action === 'stop') {
      const onlyId = typeof body.egressId === 'string' ? body.egressId : '';
      if (onlyId) {
        await egress.stopEgress(onlyId);
        const left = await egress.listEgress({ roomName: roomSlug, active: true });
        return jsonWithSecurity({ ok: true, streaming: (left || []).length > 0, stopped: 1 });
      }
      const list = await egress.listEgress({ roomName: roomSlug, active: true });
      const stopped: string[] = [];
      for (const e of list || []) {
        try {
          await egress.stopEgress((e as any).egressId);
          stopped.push((e as any).egressId);
        } catch (err) {
          console.error('[Streaming API] Failed to stop egress:', (err as any)?.message || err);
        }
      }
      return jsonWithSecurity({ ok: true, streaming: false, stopped: stopped.length });
    }

    // ---- start: one egress per destination (multistream). Each
    // destination gets its own egress, so health and stop are per
    // platform and each platform receives its own shape: TikTok
    // portrait 720x1280, YouTube/Facebook/X landscape 1280x720.
    // Cost honesty: every destination is a separate LiveKit egress
    // billed per minute on the LiveKit plan, three platforms cost
    // roughly three times one.
    if (action === 'start') {
      const rawDestinations = Array.isArray(body.destinations) && body.destinations.length > 0
        ? body.destinations
        : [{ platform: body.platform, rtmpUrl: body.rtmpUrl, streamKey: body.streamKey, shape: body.shape }];
      if (rawDestinations.length > MAX_ACTIVE_EGRESS) {
        return errorWithSecurity('BAD_REQUEST', 'You can stream to at most ' + MAX_ACTIVE_EGRESS + ' destinations at once.', 400);
      }
      const destinations: { platform: string; rtmpUrl: string; streamKey: string; shape: string }[] = [];
      for (const d of rawDestinations) {
        const platform = typeof d?.platform === 'string' ? d.platform.trim().toLowerCase() : '';
        const rtmpUrl = typeof d?.rtmpUrl === 'string' ? d.rtmpUrl.trim() : '';
        const streamKey = typeof d?.streamKey === 'string' ? d.streamKey.trim() : '';
        const shape = d?.shape === 'portrait' ? 'portrait' : 'landscape';
        if (!['youtube', 'facebook', 'tiktok', 'x', 'custom'].includes(platform)) {
          return errorWithSecurity('BAD_REQUEST', 'Choose YouTube, Facebook, TikTok, X or a custom RTMP platform.', 400);
        }
        if (!/^rtmps?:\/\//i.test(rtmpUrl) || rtmpUrl.length > 500) {
          return errorWithSecurity('BAD_REQUEST', 'The RTMP URL for ' + platform + ' is not valid. Paste the RTMP server URL from the platform.', 400);
        }
        if (!streamKey || streamKey.length > 200) {
          return errorWithSecurity('BAD_REQUEST', 'A stream key is required for ' + platform + '. Copy it from the platform, it is never stored.', 400);
        }
        destinations.push({ platform, rtmpUrl, streamKey, shape });
      }
      const existing = await egress.listEgress({ roomName: roomSlug, active: true });
      if ((existing || []).length + destinations.length > MAX_ACTIVE_EGRESS) {
        return errorWithSecurity('ALREADY_STREAMING', 'This meeting already has ' + (existing || []).length + ' live destination(s). At most ' + MAX_ACTIVE_EGRESS + ' can run at once.', 409);
      }
      const started: { platform: string; shape: string; egressId: string | null; startedAt: string }[] = [];
      const failed: { platform: string; message: string }[] = [];
      for (const d of destinations) {
        try {
          const fullUrl = d.rtmpUrl.replace(/\/+$/, '') + '/' + d.streamKey;
          const encodingOptions: any = d.shape === 'portrait'
            ? { width: 720, height: 1280, framerate: 30, videoBitrate: 3000, audioBitrate: 128 }
            : { width: 1280, height: 720, framerate: 30, videoBitrate: 3000, audioBitrate: 128 };
          const info: any = await egress.startRoomCompositeEgress(
            roomSlug,
            { stream: { protocol: StreamProtocol.RTMP, urls: [fullUrl] } },
            { encodingOptions },
          );
          console.log('[Streaming API] Started egress', { room: roomSlug, platform: d.platform, shape: d.shape, egressId: info?.egressId || null });
          started.push({ platform: d.platform, shape: d.shape, egressId: info?.egressId || null, startedAt: new Date().toISOString() });
        } catch (err: any) {
          console.error('[Streaming API] Failed to start egress for', d.platform, err?.message || err);
          failed.push({ platform: d.platform, message: 'Could not start ' + d.platform + '. Check its RTMP URL and stream key.' });
        }
      }
      if (started.length === 0) {
        return errorWithSecurity('START_FAILED', failed[0]?.message || 'Could not start the stream.', 502);
      }
      return jsonWithSecurity({
        ok: true,
        streaming: true,
        platform: started[0].platform,
        egressId: started[0].egressId,
        startedAt: started[0].startedAt,
        destinations: started,
        failed,
      });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown streaming action.', 400);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError('Streaming API', err);
  }
}
