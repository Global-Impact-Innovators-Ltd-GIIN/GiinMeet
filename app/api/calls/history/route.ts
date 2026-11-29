// Parity Wave B (Calls): call history, server side.
// The Calls hub also keeps history on the device, so the hub works
// before giinmeet_parity_calls.sql runs. This route is the shared,
// per-account record: one row per user per meeting, updated when the
// call ends with its real status and duration.
//
// POST { action, accessToken, ... }
//   action 'record' { meetingId, otherUserId?, otherName, kind, direction, status? }
//   action 'complete' { meetingId, status, durationSeconds? }
//   action 'list' {} -> the caller's own rows, newest first, 50 max.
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

const TABLE_MISSING = 'Call history needs the Calls database setup first (run giinmeet_parity_calls.sql).';

function cleanKind(v: unknown): string {
  return v === 'voice' || v === 'group' ? String(v) : 'video';
}

function cleanDirection(v: unknown): string {
  return v === 'incoming' ? 'incoming' : 'outgoing';
}

function cleanStatus(v: unknown): string {
  const s = typeof v === 'string' ? v : 'answered';
  return ['dialing', 'answered', 'missed', 'declined', 'cancelled'].includes(s) ? s : 'answered';
}

function toEntry(r: any) {
  return {
    id: r.id,
    meetingId: r.meeting_id,
    otherUserId: r.other_user_id,
    otherName: r.other_name,
    kind: r.kind,
    direction: r.direction,
    status: r.status,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSeconds: r.duration_seconds,
  };
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'calls-history', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to see your call history.', 401);
    }
    const action = cleanText(body.action, 20) || 'list';

    if (action === 'list') {
      const { data, error } = await admin
        .from('call_history')
        .select('id, meeting_id, other_user_id, other_name, kind, direction, status, started_at, ended_at, duration_seconds')
        .eq('user_id', user.id)
        .order('started_at', { ascending: false })
        .limit(50);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, entries: [] });
      }
      return jsonWithSecurity({ ok: true, entries: ((data || []) as any[]).map(toEntry) });
    }

    if (action === 'record') {
      const meetingId = typeof body.meetingId === 'string' ? body.meetingId : '';
      if (!isUuid(meetingId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required to record a call.', 400);
      }
      const row = {
        user_id: user.id,
        other_user_id: typeof body.otherUserId === 'string' && isUuid(body.otherUserId) ? body.otherUserId : null,
        other_name: cleanText(body.otherName, 120),
        kind: cleanKind(body.kind),
        direction: cleanDirection(body.direction),
        status: cleanStatus(body.status),
        meeting_id: meetingId,
        started_at: new Date().toISOString(),
      };
      const { data, error } = await admin
        .from('call_history')
        .upsert([row], { onConflict: 'user_id,meeting_id' })
        .select('id, meeting_id, other_user_id, other_name, kind, direction, status, started_at, ended_at, duration_seconds')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, entry: toEntry(data) });
    }

    if (action === 'complete') {
      const meetingId = typeof body.meetingId === 'string' ? body.meetingId : '';
      if (!isUuid(meetingId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required to finish a call record.', 400);
      }
      const status = cleanStatus(body.status);
      const durationSeconds = Math.max(0, Math.min(24 * 3600, Math.round(Number(body.durationSeconds) || 0)));
      const { data, error } = await admin
        .from('call_history')
        .update({ status, duration_seconds: durationSeconds, ended_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('user_id', user.id)
        .eq('meeting_id', meetingId)
        .select('id, meeting_id, other_user_id, other_name, kind, direction, status, started_at, ended_at, duration_seconds')
        .maybeSingle();
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      if (!data) {
        return jsonWithSecurity({ ok: true, entry: null });
      }
      return jsonWithSecurity({ ok: true, entry: toEntry(data) });
    }

    return errorWithSecurity('BAD_REQUEST', 'That call history action is not known.', 400);
  } catch (err) {
    return internalError('Calls History API', err);
  }
}
