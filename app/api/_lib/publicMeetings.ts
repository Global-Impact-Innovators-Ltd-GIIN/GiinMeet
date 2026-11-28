// Phase 7 (E14), shared public API meeting logic, used by both the
// original /api/public-api/meetings route (Phase D, 42) and the new
// versioned /api/v1/meetings routes. The two routes share auth,
// validation, the meeting insert and the meeting.created webhook;
// they differ only in rate-limit scope, the paid gate (v1 enforces
// it per call, the original route only gates key creation) and the
// extra v1 operations (read one, join link, cancel).
import type { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from './security';
import { deliverMeetingEvent, deliverSlackNotices, verifyApiKey } from './phaseD';
import { tierForProfile, TIER_LIMITS } from '../../../src/utils/tiers';

export { checkRateLimit, cleanText, errorWithSecurity, getAdminClient, internalError, isUuid, jsonWithSecurity, readJsonBody };

const PASSCODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generatePasscode(): string {
  let out = '';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (const b of bytes) out += PASSCODE_CHARS[b % PASSCODE_CHARS.length];
  return out;
}

/** Verify the x-api-key header. Returns the key owner's user id, or
 *  an error response to return directly. The raw key is never logged
 *  and never stored, only its hash (see phaseD.ts). */
export async function authenticateApiKey(req: NextRequest, admin: any) {
  const rawKey = req.headers.get('x-api-key') || '';
  if (!rawKey) {
    return { error: errorWithSecurity('UNAUTHORIZED', 'An API key is required. Send it as the x-api-key header.', 401) };
  }
  const verified = await verifyApiKey(admin, rawKey);
  if (!verified) {
    return { error: errorWithSecurity('UNAUTHORIZED', 'That API key is not valid, or it has been revoked.', 401) };
  }
  return { ownerId: verified.ownerId };
}

export function publicMeetingJson(m: any, origin: string) {
  return {
    id: m.id,
    title: m.title,
    time: m.time,
    duration: m.duration,
    status: m.status,
    host: m.host,
    require_waiting_room: m.require_waiting_room,
    created_at: m.created_at,
    join_url: `${origin}/#/join?id=${m.id}`,
  };
}

/** List the key owner's meetings, newest first (50 max). */
export async function listMeetingsForOwner(admin: any, ownerId: string, origin: string) {
  const { data, error } = await admin
    .from('meetings')
    .select('id,title,time,duration,status,host,require_waiting_room,created_at')
    .eq('user_id', ownerId)
    .order('time', { ascending: false })
    .limit(50);
  if (error) {
    return { error: errorWithSecurity('DB_ERROR', 'Could not list meetings.', 500) };
  }
  return { meetings: (data || []).map((m: any) => publicMeetingJson(m, origin)) };
}

/** Read one meeting of the key owner, or null when it is not theirs.
 *  A meeting that belongs to someone else answers the same as a
 *  meeting that does not exist, so keys cannot probe other accounts. */
export async function getMeetingForOwner(admin: any, ownerId: string, meetingId: string) {
  const { data, error } = await admin
    .from('meetings')
    .select('id,title,time,duration,status,host,require_waiting_room,created_at,organisation_id')
    .eq('id', meetingId)
    .eq('user_id', ownerId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

/** True when the caller owns the organisation or is one of its admins. */
export async function callerOwnsOrAdminsOrg(admin: any, userId: string, orgId: string): Promise<boolean> {
  try {
    const { data: org } = await admin
      .from('organisations')
      .select('owner_id')
      .eq('id', orgId)
      .maybeSingle();
    if (!org) return false;
    if ((org as any).owner_id === userId) return true;
    const { data: member } = await admin
      .from('organisation_members')
      .select('role')
      .eq('org_id', orgId)
      .eq('user_id', userId)
      .maybeSingle();
    return (member as any)?.role === 'admin';
  } catch {
    return false;
  }
}

/** Create a meeting for the key owner. Returns { meeting } on success
 *  (plus organisationStored false when an organisation_id was asked
 *  for but the meetings.organisation_id column does not exist yet),
 *  or { error } with a response to return directly. Fires the
 *  meeting.created webhook for the key owner. The LiveKit room row is
 *  best-effort: the join flow retries it, so a failure there must not
 *  fail the creation. */
export async function createMeetingForOwner(
  admin: any,
  ownerId: string,
  body: any,
  origin: string,
  organisationId?: string | null,
) {
  const title = cleanText(body.title, 200);
  if (!title) {
    return { error: errorWithSecurity('BAD_REQUEST', 'title is required (up to 200 characters).', 400) };
  }
  const time = typeof body.time === 'string' ? body.time : '';
  const when = new Date(time);
  if (!time || Number.isNaN(when.getTime())) {
    return { error: errorWithSecurity('BAD_REQUEST', 'time is required, as an ISO 8601 date and time.', 400) };
  }
  const duration = cleanText(body.duration, 40) || '40m limit';
  const requireWaitingRoom =
    typeof body.require_waiting_room === 'boolean' ? body.require_waiting_room : true;
  const passcode =
    body.passcode === null
      ? null
      : typeof body.passcode === 'string' && body.passcode.trim()
        ? body.passcode.trim().slice(0, 20)
        : generatePasscode();

  // Owner tier decides the LiveKit room capacity, same as the app.
  let hostIsPremium = false;
  let hostPlanTier: string | null = null;
  let ownerName = 'You';
  try {
    const { data: profile } = await admin
      .from('profiles')
      .select('is_premium, plan_tier, name')
      .eq('id', ownerId)
      .maybeSingle();
    hostIsPremium = !!(profile as any)?.is_premium;
    hostPlanTier = (profile as any)?.plan_tier ?? null;
    ownerName = (profile as any)?.name || 'You';
  } catch {
    /* profile unreadable: Free tier, name "You" */
  }
  const tier = tierForProfile({ is_premium: hostIsPremium, plan_tier: hostPlanTier });

  const meetingId = randomUUID();
  const insert: Record<string, unknown> = {
    id: meetingId,
    user_id: ownerId,
    admin_id: ownerId,
    title,
    time: when.toISOString(),
    duration,
    status: 'Scheduled',
    host: ownerName,
    require_waiting_room: requireWaitingRoom,
    passcode,
  };
  let organisationStored = false;
  if (organisationId) {
    // The organisation_id column comes from the Phase 3 teams setup;
    // when it does not exist yet the insert must still succeed, so
    // try with it and fall back to without it instead of failing.
    insert.organisation_id = organisationId;
    const { error } = await admin.from('meetings').insert(insert);
    if (error) {
      delete insert.organisation_id;
      const retry = await admin.from('meetings').insert(insert);
      if (retry.error) {
        console.error('[Public API Meetings] Insert failed:', retry.error.message);
        return { error: errorWithSecurity('DB_ERROR', 'Could not create the meeting.', 500) };
      }
    } else {
      organisationStored = true;
    }
  } else {
    const { error } = await admin.from('meetings').insert(insert);
    if (error) {
      console.error('[Public API Meetings] Insert failed:', error.message);
      return { error: errorWithSecurity('DB_ERROR', 'Could not create the meeting.', 500) };
    }
  }
  // The LiveKit room row, best-effort: the join flow retries it,
  // so a failure here must not fail the meeting creation.
  try {
    await admin.from('rooms').insert({
      room_name: title,
      slug: `meet-${meetingId}`,
      organization_id: ownerId,
      host_id: ownerId,
      is_active: true,
      max_capacity: TIER_LIMITS[tier],
      current_engine: 'LIVEKIT',
    });
  } catch {
    /* retried on join */
  }

  const meeting = {
    id: meetingId,
    title,
    time: when.toISOString(),
    duration,
    status: 'Scheduled',
    host: ownerName,
    require_waiting_room: requireWaitingRoom,
    passcode,
    join_url: `${origin}/#/join?id=${meetingId}`,
    ...(organisationId && organisationStored ? { organisation_id: organisationId } : {}),
  };
  await deliverMeetingEvent(admin, ownerId, 'meeting.created', {
    id: meetingId,
    title,
    time: when.toISOString(),
  });
  // Phase 7 (E15): the same event as a Slack notice, but only for
  // meetings that carry an organisation with a Slack integration.
  // Meetings without an organisation get no Slack notice, and a
  // missing or dead Slack URL never fails the creation.
  await deliverSlackNotices(admin, {
    id: meetingId,
    title,
    time: when.toISOString(),
    organisation_id: organisationStored ? organisationId || null : null,
  }, 'meeting.created');
  return { meeting, organisationStored: organisationId ? organisationStored : undefined };
}
