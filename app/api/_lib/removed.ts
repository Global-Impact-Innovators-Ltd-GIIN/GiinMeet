// Removed participants registry (Suku, 2026-12-11): a person the
// host removed cannot join again until the host re-invites them.
// Open meeting, rejoin grace, waiting admission and token all check
// here. Storage uses the existing messages table, no new SQL: latest
// row with thread_id 'host-removed:<meetingId>', text = JSON list.
// Chat reads thread_id = meetingId, so this never shows in chat.
// This exists because the 'Removed' status value needs a SQL file
// that may not have run; the registry works either way.
import type { SupabaseClient } from '@supabase/supabase-js';

export type RemovedEntry = {
  rowId: string | null;
  userId: string | null;
  name: string | null;
  removedAt: string;
};

const norm = (s: string | null | undefined) => String(s || '').trim().toLowerCase();

export async function loadRemoved(admin: SupabaseClient, meetingId: string): Promise<RemovedEntry[]> {
  try {
    const { data } = await admin
      .from('messages')
      .select('text')
      .eq('thread_id', `host-removed:${meetingId}`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data?.text) {
      const parsed = JSON.parse(data.text);
      if (Array.isArray(parsed)) return parsed.filter(e => e && typeof e === 'object');
    }
  } catch { /* empty registry */ }
  return [];
}

async function saveRemoved(admin: SupabaseClient, meetingId: string, entries: RemovedEntry[], userId: string | null) {
  const { error } = await admin.from('messages').insert([{
    thread_id: `host-removed:${meetingId}`,
    sender_name: 'Host controls',
    text: JSON.stringify(entries.slice(-100)),
    user_id: userId,
  }]);
  return error;
}

// Does an entry match this person? Row id or account id exact.
// Guest name matches only a guest entry, so a signed-in person who
// shares a removed guest name is not blocked by name alone when
// their account is known and different. Callers pass name only for
// guest joins, or when checking a fresh join by display name.
export function matchesRemoved(
  entry: RemovedEntry,
  who: { rowId?: string | null; userId?: string | null; guestName?: string | null },
): boolean {
  if (who.rowId && entry.rowId && who.rowId === entry.rowId) return true;
  if (who.userId && entry.userId && who.userId === entry.userId) return true;
  if (who.guestName && !entry.userId && norm(entry.name) && norm(entry.name) === norm(who.guestName)) return true;
  return false;
}

export async function isRemovedPerson(
  admin: SupabaseClient,
  meetingId: string,
  who: { rowId?: string | null; userId?: string | null; guestName?: string | null },
): Promise<boolean> {
  if (!who.rowId && !who.userId && !who.guestName) return false;
  const entries = await loadRemoved(admin, meetingId);
  return entries.some(e => matchesRemoved(e, who));
}

export async function addRemoved(
  admin: SupabaseClient,
  meetingId: string,
  entry: Omit<RemovedEntry, 'removedAt'>,
  byUserId: string | null,
) {
  const entries = await loadRemoved(admin, meetingId);
  const kept = entries.filter(e => !matchesRemoved(e, { rowId: entry.rowId, userId: entry.userId, guestName: entry.userId ? null : entry.name }));
  kept.push({ ...entry, removedAt: new Date().toISOString() });
  return saveRemoved(admin, meetingId, kept, byUserId);
}

export async function clearRemoved(
  admin: SupabaseClient,
  meetingId: string,
  who: { rowId?: string | null; userId?: string | null; guestName?: string | null },
  byUserId: string | null,
) {
  const entries = await loadRemoved(admin, meetingId);
  const kept = entries.filter(e => !matchesRemoved(e, who));
  if (kept.length === entries.length) return null;
  return saveRemoved(admin, meetingId, kept, byUserId);
}
