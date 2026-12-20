// Phase 7 (E4), sign language interpreter spotlight.
//
// The host designates one person in the meeting as the sign
// language interpreter. Viewers who turn on "always show the
// interpreter large" see that person on the big card (speaker,
// side-by-side and focus views) or first in the pinned row (grid
// view). The choice is per viewer, on their own device: it never
// changes what anyone else sees, and the host designation is the
// only part shared by the whole room.
//
// No AI service is wired in here, and no paid service: this is a
// human being signing, chosen by the host.
//
// GET ?meetingId=...&participantRowId=...
//   The designated sign interpreter (or active: false when none).
// POST { meetingId, accessToken?, participantRowId?, action, ... }
//   action 'set'  { interpreterKey } .. host designates the
//         sign interpreter (any admitted person, host included).
//   action 'stop' ..................... host removes the designation.
// Only the host may set or stop it. Rate limited per IP.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';
import { isAdmittedKey, nameForKey, resolveC2bCaller } from '../../_lib/c2b';
import { bearerToken } from '../../_lib/bearer';

const TABLE_MISSING = 'Sign interpretation needs the Phase 7 database setup first (run giinmeet_phase7_sign_interpreter.sql).';

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'sign-interpreter', 60, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    const accessToken = bearerToken(req) || undefined;
    const participantRowId = req.nextUrl.searchParams.get('participantRowId') || undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const caller = await resolveC2bCaller(admin, meetingId, { accessToken, participantRowId });
    if (!caller) {
      return errorWithSecurity('UNAUTHORIZED', 'Join the meeting to use sign interpretation.', 401);
    }
    const { data, error } = await admin
      .from('meeting_sign_interpreter')
      .select('interpreter_key, interpreter_name, active')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (error) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    if (!data || !(data as any).active) {
      return jsonWithSecurity({ ok: true, active: false });
    }
    return jsonWithSecurity({
      ok: true,
      active: true,
      interpreterKey: (data as any).interpreter_key,
      interpreterName: (data as any).interpreter_name,
    });
  } catch (err) {
    return internalError('Sign Interpreter API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'sign-interpreter', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    const action = cleanText(body.action, 20);
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const caller = await resolveC2bCaller(admin, meetingId, body);
    if (!caller || !caller.isHost) {
      return errorWithSecurity('FORBIDDEN', 'Only the host can set the sign interpreter.', 403);
    }

    if (action === 'stop') {
      await admin
        .from('meeting_sign_interpreter')
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq('meeting_id', meetingId);
      return jsonWithSecurity({ ok: true, active: false });
    }

    if (action === 'set') {
      const interpreterKey = cleanText(body.interpreterKey, 64);
      if (!interpreterKey) {
        return errorWithSecurity('BAD_REQUEST', 'Pick someone in the meeting to interpret in sign language.', 400);
      }
      // The host may designate themself: the host's own user id is
      // accepted even when they have no participant row of their own.
      const isSelfHost = caller.isHost && !!caller.userId && interpreterKey === caller.userId;
      if (!isSelfHost && !(await isAdmittedKey(admin, meetingId!, interpreterKey))) {
        return errorWithSecurity('NOT_FOUND', 'That person is not in this meeting.', 404);
      }
      const name = (await nameForKey(admin, meetingId!, interpreterKey)) || (isSelfHost ? caller.name : null) || 'Interpreter';
      const { error } = await admin.from('meeting_sign_interpreter').upsert(
        [
          {
            meeting_id: meetingId,
            interpreter_key: interpreterKey,
            interpreter_name: name,
            active: true,
            updated_at: new Date().toISOString(),
          },
        ],
        { onConflict: 'meeting_id' },
      );
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, active: true, interpreterKey, interpreterName: name });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown sign interpreter action.', 400);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError('Sign Interpreter API', err);
  }
}
