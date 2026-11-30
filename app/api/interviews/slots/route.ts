// Parity Wave J, New 29: candidate self-scheduling for interviews.
//
// The interviewer offers times when setting up an interview; the
// candidate picks one from the invite link, and the interview time
// follows the pick. Slots are only the ones the interviewer offered:
// the candidate sees nothing else, and a pick moves both
// interviews.scheduled_at and the linked meetings.time to the picked
// time, so the room, the list and the calendar invite all agree.
//
// GET ?interviewId=...&token=... (candidate invite token, no sign-in)
//   or ?interviewId=...&accessToken=... (host or interviewer).
//   Returns the offered slots and the pick, if any.
// POST { action, ... }
//   offer { accessToken, interviewId, slots: string[] }
//     Host only. Replaces the offered times (2 to 10, all in the
//     future). A pick on a time that is still offered survives.
//   pick { interviewId, token, slot }
//     Candidate only, while the interview is still scheduled. Marks
//     the slot picked and moves the interview to that time.
//   clear { accessToken, interviewId }
//     Host only. Clears the pick; the interview time stays where it
//     is until the host sets a new time or the candidate picks again.
// Server only (service-role key). Needs
// giinmeet_parity_interview_finish.sql: without the interview_slots
// table the route answers NOT_CONFIGURED instead of pretending the
// times were saved.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';

const TAG = 'Interview Slots';
const NOT_CONFIGURED = 'Interview slots need the database setup first (run giinmeet_parity_interview_finish.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

const toSlot = (row: any): any => ({
  slotAt: row.slot_at,
  pickedByName: row.picked_by_name || '',
  pickedAt: row.picked_at || null,
  serverSaved: true,
});

async function loadParticipantByToken(admin: any, interviewId: string, token: string) {
  if (!token || !isUuid(token)) return null;
  const { data } = await admin
    .from('interview_participants')
    .select('*')
    .eq('interview_id', interviewId)
    .eq('token', token)
    .maybeSingle();
  return data || null;
}

async function callerInterviewRole(admin: any, interview: any, caller: any) {
  if (!caller) return null;
  if (interview.host_id === caller.id) return 'host';
  const { data } = await admin
    .from('interview_participants')
    .select('role')
    .eq('interview_id', interview.id)
    .eq('user_id', caller.id)
    .maybeSingle();
  return (data as any)?.role || null;
}

function cleanSlots(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  const out: string[] = [];
  for (const s of raw) {
    if (typeof s !== 'string') continue;
    const t = new Date(s).getTime();
    if (!Number.isFinite(t) || t < now || t > now + 90 * 24 * 60 * 60 * 1000) continue;
    const iso = new Date(t).toISOString();
    if (!out.includes(iso)) out.push(iso);
  }
  return out.slice(0, 10);
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'interview-slots-get', 60, 60 * 1000);
    if (limited) return limited;
    const interviewId = (req.nextUrl.searchParams.get('interviewId') || '').trim();
    if (!isUuid(interviewId)) {
      return errorWithSecurity('BAD_REQUEST', 'That interview id is not valid.', 400);
    }
    const token = (req.nextUrl.searchParams.get('token') || '').trim();
    const accessToken = (req.nextUrl.searchParams.get('accessToken') || '').trim();
    if (!token && !accessToken) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in or open the interview link to see the times.', 401);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const { data: interview } = await admin
      .from('interviews')
      .select('id, host_id, scheduled_at, status')
      .eq('id', interviewId)
      .maybeSingle();
    if (!interview) {
      return errorWithSecurity('NOT_FOUND', 'That interview does not exist.', 404);
    }
    if (token) {
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
    } else {
      const caller = await getCaller(admin, accessToken);
      if (!caller) return errorWithSecurity('UNAUTHORIZED', 'Sign in to see the interview times.', 401);
      const role = await callerInterviewRole(admin, interview, caller);
      if (!role) return errorWithSecurity('FORBIDDEN', 'You are not part of this interview.', 403);
    }
    const { data, error } = await admin
      .from('interview_slots')
      .select('slot_at, picked_by_name, picked_at')
      .eq('interview_id', interviewId)
      .order('slot_at', { ascending: true });
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    const slots = (data || []).map(toSlot);
    const picked = slots.find((s: any) => s.pickedAt) || null;
    return jsonWithSecurity({
      ok: true,
      slots,
      picked,
      scheduledAt: (interview as any).scheduled_at || null,
      status: (interview as any).status || '',
    });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'interview-slots-post', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const action = typeof body.action === 'string' ? body.action : '';
    const interviewId = typeof body.interviewId === 'string' ? body.interviewId.trim() : '';
    if (!isUuid(interviewId)) {
      return errorWithSecurity('BAD_REQUEST', 'That interview id is not valid.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    // Auth first, before the interview lookup: a call with no
    // credential at all answers 401, never 404.
    if (action === 'offer' || action === 'clear') {
      if (typeof body.accessToken !== 'string' || !body.accessToken.trim()) {
        return errorWithSecurity('UNAUTHORIZED', 'Sign in to change the interview times.', 401);
      }
    } else if (action === 'pick') {
      if (typeof body.token !== 'string' || !isUuid(body.token.trim())) {
        return errorWithSecurity('UNAUTHORIZED', 'Open the interview link to pick a time.', 401);
      }
    } else {
      return errorWithSecurity('BAD_REQUEST', 'That slots action is not known.', 400);
    }
    const { data: interview } = await admin
      .from('interviews')
      .select('id, host_id, meeting_id, scheduled_at, status')
      .eq('id', interviewId)
      .maybeSingle();
    if (!interview) {
      return errorWithSecurity('NOT_FOUND', 'That interview does not exist.', 404);
    }

    // ---- offer: host replaces the offered times ----
    if (action === 'offer') {
      const caller = await getCaller(admin, body.accessToken as string | undefined);
      if (!caller) return errorWithSecurity('UNAUTHORIZED', 'Sign in to offer interview times.', 401);
      if ((interview as any).host_id !== caller.id) {
        return errorWithSecurity('FORBIDDEN', 'Only the host can offer interview times.', 403);
      }
      const slots = cleanSlots(body.slots);
      if (slots.length < 2) {
        return errorWithSecurity('BAD_REQUEST', 'Offer at least 2 future times.', 400);
      }
      const { data: existing, error: loadError } = await admin
        .from('interview_slots')
        .select('slot_at, picked_by_name, picked_at')
        .eq('interview_id', interviewId);
      if (loadError) {
        if (isMissingTable(loadError)) return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, loadError);
      }
      const keptPick = (existing || []).find((r: any) => r.picked_at && slots.includes(new Date(r.slot_at).toISOString()));
      const { error: deleteError } = await admin.from('interview_slots').delete().eq('interview_id', interviewId);
      if (deleteError) return internalError(TAG, deleteError);
      const rows = slots.map((slotAt) => ({
        interview_id: interviewId,
        slot_at: slotAt,
        picked_by_name: keptPick && new Date(keptPick.slot_at).toISOString() === slotAt ? keptPick.picked_by_name : '',
        picked_at: keptPick && new Date(keptPick.slot_at).toISOString() === slotAt ? keptPick.picked_at : null,
      }));
      const { data, error } = await admin.from('interview_slots').insert(rows).select('slot_at, picked_by_name, picked_at');
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      const saved = (data || []).map(toSlot);
      return jsonWithSecurity({ ok: true, slots: saved, picked: saved.find((s: any) => s.pickedAt) || null });
    }

    // ---- pick: candidate picks one offered time ----
    if (action === 'pick') {
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      const row = await loadParticipantByToken(admin, interviewId, token);
      if (!row) return errorWithSecurity('NOT_FOUND', 'That interview link is not valid.', 404);
      if (row.role !== 'candidate') {
        return errorWithSecurity('FORBIDDEN', 'Only the candidate picks the interview time.', 403);
      }
      if ((interview as any).status !== 'scheduled') {
        return errorWithSecurity('BAD_REQUEST', 'This interview is no longer open for picking a time.', 400);
      }
      const slot = typeof body.slot === 'string' ? new Date(body.slot).getTime() : NaN;
      if (!Number.isFinite(slot)) {
        return errorWithSecurity('BAD_REQUEST', 'Pick one of the offered times.', 400);
      }
      const slotIso = new Date(slot).toISOString();
      const { data: offered, error: loadError } = await admin
        .from('interview_slots')
        .select('slot_at, picked_by_name, picked_at')
        .eq('interview_id', interviewId);
      if (loadError) {
        if (isMissingTable(loadError)) return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, loadError);
      }
      const match = (offered || []).find((r: any) => new Date(r.slot_at).toISOString() === slotIso);
      if (!match) {
        return errorWithSecurity('BAD_REQUEST', 'That time was not offered. Pick one of the offered times.', 400);
      }
      if (match.picked_at && match.picked_by_name !== row.name) {
        return errorWithSecurity('BAD_REQUEST', 'That time is already taken. Pick another offered time.', 400);
      }
      // One pick per interview: clear any earlier pick, then mark this one.
      await admin.from('interview_slots').update({ picked_by_name: '', picked_at: null }).eq('interview_id', interviewId);
      const { error: pickError } = await admin
        .from('interview_slots')
        .update({ picked_by_name: row.name || 'Candidate', picked_at: new Date().toISOString() })
        .eq('interview_id', interviewId)
        .eq('slot_at', match.slot_at);
      if (pickError) return internalError(TAG, pickError);
      // The interview time follows the pick, on the interview row and
      // on the linked meeting, so the list and the room agree.
      await admin.from('interviews').update({ scheduled_at: slotIso }).eq('id', interviewId);
      if ((interview as any).meeting_id) {
        await admin.from('meetings').update({ time: slotIso }).eq('id', (interview as any).meeting_id);
      }
      const { data: saved } = await admin
        .from('interview_slots')
        .select('slot_at, picked_by_name, picked_at')
        .eq('interview_id', interviewId)
        .order('slot_at', { ascending: true });
      const slots = (saved || []).map(toSlot);
      return jsonWithSecurity({ ok: true, slots, picked: slots.find((s: any) => s.pickedAt) || null, scheduledAt: slotIso });
    }

    // ---- clear: host clears the pick ----
    if (action === 'clear') {
      const caller = await getCaller(admin, body.accessToken as string | undefined);
      if (!caller) return errorWithSecurity('UNAUTHORIZED', 'Sign in to change the interview times.', 401);
      if ((interview as any).host_id !== caller.id) {
        return errorWithSecurity('FORBIDDEN', 'Only the host can clear the pick.', 403);
      }
      const { error } = await admin
        .from('interview_slots')
        .update({ picked_by_name: '', picked_at: null })
        .eq('interview_id', interviewId);
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      const { data } = await admin
        .from('interview_slots')
        .select('slot_at, picked_by_name, picked_at')
        .eq('interview_id', interviewId)
        .order('slot_at', { ascending: true });
      const slots = (data || []).map(toSlot);
      return jsonWithSecurity({ ok: true, slots, picked: null });
    }

    return errorWithSecurity('BAD_REQUEST', 'That slots action is not known.', 400);
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
