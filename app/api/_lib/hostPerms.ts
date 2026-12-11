// Host controls: role permissions and pre-assigned roles.
//
// Storage uses tables that already exist in production, no new SQL:
//   - Permission matrix: latest row in `messages` with
//     thread_id = 'host-perms:<meetingId>', text = JSON matrix.
//     Chat reads thread_id = meetingId, so this never shows in chat.
//   - Pre-assigned role: a meeting_participants row with role
//     CoHost/Moderator and status 'Declined' (not in the room yet).
//     When the account exists the row carries user_id and the profile
//     name. When it does not, name = 'preassign:<sha256(email)>' so
//     the email itself is never stored or readable; the claim on join
//     hashes the verified sign-in email and compares.
import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export const PERMISSIONS = [
  'muteOthers',
  'removeOthers',
  'admit',
  'manageChat',
  'startPolls',
  'shareApproval',
  'bringOnStage',
  'startBroadcast',
  'record',
  'endMeeting',
  'assignRoles',
] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type RoleName = 'CoHost' | 'Moderator';
export type PermMatrix = Record<RoleName, Record<Permission, boolean>>;

export const DEFAULT_PERMS: PermMatrix = {
  CoHost: {
    muteOthers: true,
    removeOthers: true,
    admit: true,
    manageChat: true,
    startPolls: true,
    shareApproval: true,
    bringOnStage: true,
    startBroadcast: true,
    record: true,
    endMeeting: false,
    assignRoles: true,
  },
  Moderator: {
    muteOthers: true,
    removeOthers: false,
    admit: true,
    manageChat: true,
    startPolls: false,
    shareApproval: false,
    bringOnStage: false,
    startBroadcast: false,
    record: false,
    endMeeting: false,
    assignRoles: false,
  },
};

export function cleanPerms(raw: unknown): PermMatrix {
  const out: PermMatrix = JSON.parse(JSON.stringify(DEFAULT_PERMS));
  if (!raw || typeof raw !== 'object') return out;
  for (const role of ['CoHost', 'Moderator'] as RoleName[]) {
    const r = (raw as any)[role];
    if (!r || typeof r !== 'object') continue;
    for (const p of PERMISSIONS) {
      if (typeof r[p] === 'boolean') out[role][p] = r[p];
    }
  }
  return out;
}

export async function loadPerms(admin: SupabaseClient, meetingId: string): Promise<PermMatrix> {
  try {
    const { data } = await admin
      .from('messages')
      .select('text')
      .eq('thread_id', `host-perms:${meetingId}`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data?.text) return cleanPerms(JSON.parse(data.text));
  } catch { /* defaults stand */ }
  return cleanPerms(null);
}

export async function savePerms(admin: SupabaseClient, meetingId: string, perms: PermMatrix, userId: string | null) {
  const { error } = await admin.from('messages').insert([{
    thread_id: `host-perms:${meetingId}`,
    sender_name: 'Host controls',
    text: JSON.stringify(perms),
    user_id: userId,
  }]);
  return error;
}

export function preassignName(email: string): string {
  const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
  return `preassign:${hash}`;
}

export function isPreassignName(name: string | null | undefined): boolean {
  return !!name && name.startsWith('preassign:');
}

// Caller role in this meeting: 'Host', 'CoHost', 'Moderator' or null.
// Verified from the meeting row plus the participant row, never body.
export async function callerRole(
  admin: SupabaseClient,
  meeting: { admin_id?: string | null; user_id?: string | null },
  meetingId: string,
  userId: string | null,
  participantRowId: string | null,
): Promise<'Host' | RoleName | null> {
  const hostId = meeting.admin_id || meeting.user_id || null;
  if (userId && hostId && userId === hostId) return 'Host';
  let row: any = null;
  if (participantRowId) {
    const { data } = await admin
      .from('meeting_participants')
      .select('id, user_id, status, role')
      .eq('id', participantRowId)
      .eq('meeting_id', meetingId)
      .maybeSingle();
    row = data;
  }
  if (!row && userId) {
    const { data } = await admin
      .from('meeting_participants')
      .select('id, user_id, status, role')
      .eq('meeting_id', meetingId)
      .eq('user_id', userId)
      .maybeSingle();
    row = data;
  }
  if (!row || row.status !== 'Admitted') return null;
  if (hostId && row.user_id && row.user_id === hostId) return 'Host';
  if (row.role === 'CoHost' || row.role === 'Moderator') return row.role;
  return null;
}

export async function hasPerm(
  admin: SupabaseClient,
  meetingId: string,
  role: 'Host' | RoleName | null,
  perm: Permission,
): Promise<boolean> {
  if (role === 'Host') return true;
  if (!role) return false;
  const perms = await loadPerms(admin, meetingId);
  return perms[role][perm] === true;
}
