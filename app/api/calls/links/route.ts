// Parity Wave B (Calls): call links with passcode and expiry.
// A call link is a short code that opens one meeting. The code alone
// never joins: when a passcode was set, the opener must type it, and
// an expired link never joins. The meeting passcode is returned only
// after the call-link passcode checks out, never on resolve.
//
// POST { action, ... }
//   action 'create' { accessToken, meetingId, title, passcode?, expiryHours, waitingRoom }
//     Host only: the caller must host the meeting.
//   action 'list' { accessToken } -> the caller's links, newest first.
//   action 'resolve' { code } -> public: title, requiresPasscode,
//     expired, expiresAt, meetingId. No passcodes in the answer.
//   action 'verify' { code, passcode? } -> public, rate limited:
//     wrong or expired answers ok:false, never the meeting passcode.
//     Right answers ok:true with meetingId and the meeting passcode
//     the join gate needs.
// A missing table answers NOT_CONFIGURED; the app then falls back to
// the normal meeting join link with the same passcode and expiry.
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
import { isHost } from '../../_lib/meetingAccess';

const TABLE_MISSING = 'Call links need the Calls database setup first (run giinmeet_parity_calls.sql).';
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function makeCode(): string {
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

function cleanCode(v: unknown): string {
  return typeof v === 'string' ? v.trim().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) : '';
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'calls-links', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const action = cleanText(body.action, 20) || 'list';

    if (action === 'resolve' || action === 'verify') {
      const code = cleanCode(body.code);
      if (!code) {
        return errorWithSecurity('BAD_REQUEST', 'A call link code is required.', 400);
      }
      const { data, error } = await admin
        .from('call_links')
        .select('code, meeting_id, title, passcode, expires_at, waiting_room')
        .eq('code', code)
        .maybeSingle();
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      if (!data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_FOUND', message: 'That call link does not exist.' });
      }
      const expired = !!data.expires_at && new Date(data.expires_at).getTime() <= Date.now();
      if (action === 'resolve') {
        return jsonWithSecurity({
          ok: true,
          code: data.code,
          meetingId: data.meeting_id,
          title: data.title,
          requiresPasscode: !!data.passcode,
          waitingRoom: data.waiting_room,
          expiresAt: data.expires_at,
          expired,
        });
      }
      // verify
      if (expired) {
        return jsonWithSecurity({ ok: false, reason: 'EXPIRED', message: 'That call link has expired.' });
      }
      if (data.passcode && cleanText(body.passcode, 20) !== data.passcode) {
        return jsonWithSecurity({ ok: false, reason: 'WRONG_PASSCODE', message: 'That passcode is not right for this call link.' });
      }
      const { data: meeting, error: meetingError } = await admin
        .from('meetings')
        .select('id, passcode')
        .eq('id', data.meeting_id)
        .maybeSingle();
      if (meetingError || !meeting) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_FOUND', message: 'That call no longer exists.' });
      }
      return jsonWithSecurity({ ok: true, meetingId: meeting.id, passcode: meeting.passcode || '', title: data.title });
    }

    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to manage call links.', 401);
    }

    if (action === 'list') {
      const { data, error } = await admin
        .from('call_links')
        .select('code, meeting_id, title, passcode, expires_at, waiting_room, created_at')
        .eq('host_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, links: [] });
      }
      return jsonWithSecurity({
        ok: true,
        links: ((data || []) as any[]).map((l) => ({
          code: l.code,
          meetingId: l.meeting_id,
          title: l.title,
          hasPasscode: !!l.passcode,
          passcode: l.passcode || '',
          expiresAt: l.expires_at,
          waitingRoom: l.waiting_room,
          createdAt: l.created_at,
        })),
      });
    }

    if (action === 'create') {
      const meetingId = typeof body.meetingId === 'string' ? body.meetingId : '';
      if (!isUuid(meetingId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required for a call link.', 400);
      }
      if (!(await isHost(admin, meetingId, user.id))) {
        return errorWithSecurity('FORBIDDEN', 'Only the host of the call can make a link for it.', 403);
      }
      const expiryHours = Number(body.expiryHours);
      const expiresAt =
        Number.isFinite(expiryHours) && expiryHours > 0
          ? new Date(Date.now() + expiryHours * 3600 * 1000).toISOString()
          : null;
      const passcode = cleanText(body.passcode, 20);
      const title = cleanText(body.title, 120) || 'Call';
      let code = '';
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = makeCode();
        const { data: existing } = await admin.from('call_links').select('code').eq('code', candidate).maybeSingle();
        if (!existing) {
          code = candidate;
          break;
        }
      }
      if (!code) {
        return errorWithSecurity('BAD_REQUEST', 'A link code could not be made. Please try again.', 400);
      }
      const { data, error } = await admin
        .from('call_links')
        .insert([
          {
            code,
            meeting_id: meetingId,
            host_id: user.id,
            title,
            passcode: passcode || null,
            expires_at: expiresAt,
            waiting_room: body.waitingRoom !== false,
          },
        ])
        .select('code, meeting_id, title, passcode, expires_at, waiting_room, created_at')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({
        ok: true,
        link: {
          code: data.code,
          meetingId: data.meeting_id,
          title: data.title,
          hasPasscode: !!data.passcode,
          passcode: data.passcode || '',
          expiresAt: data.expires_at,
          waitingRoom: data.waiting_room,
          createdAt: data.created_at,
        },
      });
    }

    return errorWithSecurity('BAD_REQUEST', 'That call link action is not known.', 400);
  } catch (err) {
    return internalError('Calls Links API', err);
  }
}
