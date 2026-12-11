// Rejoin grace (Suku, 2026-12-11): a person who leaves or drops has
// 3 minutes to come straight back. After that they join again through
// the link and the host admits them again, unless the meeting is open
// (require_waiting_room false) or they are host or co-host.
// meeting_participants.updated_at is the last-seen stamp: the leave
// route sets it on leave, the token route sets it on entry, and the
// room heartbeat refreshes it every minute while someone is inside.
export const REJOIN_GRACE_MS = 3 * 60 * 1000;

export function withinRejoinGrace(updatedAt: string | null | undefined): boolean {
  if (!updatedAt) return false;
  const t = new Date(updatedAt).getTime();
  if (!Number.isFinite(t)) return false;
  return Date.now() - t <= REJOIN_GRACE_MS;
}
