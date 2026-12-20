// GiinMeet Live Interview Mode, Phase 2 (C2) , interviewer whispers.
//
// GET ?interviewId=...   (the credential is a header, never the address)
//   Credential: Authorization Bearer (signed in) or X-Interview-Token (invite link).
//   Interviewer or lead only. Returns the whisper history for one
//   interview, oldest first. The candidate never reads this route:
//   a candidate token gets 403, the same as a stranger.
// POST { interviewId, text }   (same header credentials)
//   Interviewer or lead only. Saves one whisper to
//   interview_whispers and returns it. The sender name comes from
//   the server-verified participant row (or the host), never from
//   anything the client claims, so a whisper cannot be forged as
//   another interviewer.
//
// Every interview table has RLS enabled with NO public policy: only
// this service-role client reads or writes them. Run
// giinmeet_phase2_whispers.sql in Supabase before this route can
// store anything; until then both verbs answer 500 and the panel
// shows the load error and retries on its poll.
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
import { bearerToken, interviewGuestToken } from '../../_lib/bearer';

const TAG = 'interview-whispers';

// Interviewer or lead only, by signed-in session first, then by a
// verified invite token. The candidate's row is never accepted here.
async function callerMayWhisper(admin: any, interview: any, accessToken: string | undefined, token: string | undefined) {
  if (accessToken) {
    const caller = await getCaller(admin, accessToken);
    if (caller) {
      if (interview.host_id === caller.id) return { name: 'Host', participantId: null as string | null };
      const { data: row } = await admin
        .from('interview_participants')
        .select('id, name')
        .eq('interview_id', interview.id)
        .eq('user_id', caller.id)
        .in('role', ['interviewer', 'lead'])
        .maybeSingle();
      if (row) return { name: row.name, participantId: row.id };
    }
  }
  if (token && isUuid(token)) {
    const { data: row } = await admin
      .from('interview_participants')
      .select('id, name')
      .eq('interview_id', interview.id)
      .eq('token', token)
      .in('role', ['interviewer', 'lead'])
      .maybeSingle();
    if (row) return { name: row.name, participantId: row.id };
  }
  return null;
}

async function loadInterview(admin: any, interviewId: string) {
  const { data, error } = await admin
    .from('interviews')
    .select('id, host_id')
    .eq('id', interviewId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'interview-whispers-get', 60, 60 * 1000);
    if (limited) return limited;
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const url = new URL(req.url);
    const interviewId = url.searchParams.get('interviewId') || '';
    const accessToken = bearerToken(req) || undefined;
    const token = interviewGuestToken(req);
    if (!isUuid(interviewId)) return errorWithSecurity('BAD_REQUEST', 'That interview id is not valid.', 400);
    const interview = await loadInterview(admin, interviewId);
    if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview does not exist.', 404);
    if (!(await callerMayWhisper(admin, interview, accessToken, token))) {
      return errorWithSecurity('FORBIDDEN', 'You are not part of this interview.', 403);
    }
    const { data, error } = await admin
      .from('interview_whispers')
      .select('id, sender_name, text, created_at')
      .eq('interview_id', interviewId)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) return internalError(TAG, error);
    return jsonWithSecurity({ ok: true, whispers: data || [] });
  } catch (e: any) {
    return internalError(TAG, e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'interview-whispers', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req, 64 * 1024);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const interviewId = typeof body.interviewId === 'string' ? body.interviewId : '';
    const token = interviewGuestToken(req);
    const accessToken = bearerToken(req) || undefined;
    if (!isUuid(interviewId)) return errorWithSecurity('BAD_REQUEST', 'That interview id is not valid.', 400);
    const text = cleanText(body.text, 1000);
    if (!text) return errorWithSecurity('BAD_REQUEST', 'Write a message first.', 400);
    const interview = await loadInterview(admin, interviewId);
    if (!interview) return errorWithSecurity('NOT_FOUND', 'That interview does not exist.', 404);
    const who = await callerMayWhisper(admin, interview, accessToken, token);
    if (!who) return errorWithSecurity('FORBIDDEN', 'You are not part of this interview.', 403);
    const { data, error } = await admin
      .from('interview_whispers')
      .insert({ interview_id: interviewId, sender_id: who.participantId, sender_name: who.name, text })
      .select('id, sender_name, text, created_at')
      .single();
    if (error) return internalError(TAG, error);
    return jsonWithSecurity({ ok: true, whisper: data });
  } catch (e: any) {
    if (e instanceof Error && e.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError(TAG, e);
  }
}
