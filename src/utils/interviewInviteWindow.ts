// Which interview invites belong on the active dashboard card.
//
// Suku live defect, 31 Dec 2026: expired invites dated 30 Nov 2026
// and 17 Dec 2026 still popped up as active with Enter Interview
// buttons. The dashboard endpoint filtered by status only, so an
// interview that was never ended or cancelled stayed "scheduled"
// forever and its invite never left the active card.
//
// One rule, shared by the server endpoint and the dashboard card so
// both agree even if one side is older than the other:
//
//   Active  = currently live, or upcoming, or a future time choice
//             option is still open.
//   Past    = ended, completed, cancelled, expired, or the whole
//             scheduled window plus a short grace has passed with
//             no future time choice option left open.
//
// Past invites belong in history only, with no Enter Interview
// action. All comparisons use absolute instants (epoch ms), never
// local wall clock strings, so the answer is the same in every
// timezone; only the displayed time changes with the viewer's zone.

export type InvitePhase = 'live' | 'upcoming' | 'past';

export type InvitePastReason =
  | 'ended'
  | 'completed'
  | 'cancelled'
  | 'expired'
  | 'window-passed';

export interface InviteWindowInput {
  status?: string | null;
  scheduledAt?: string | null;
  durationMinutes?: number | null;
  startedAt?: string | null;
  endedAt?: string | null;
  createdAt?: string | null;
  // Time choice options offered to the candidate, ISO instants.
  // Only future, still open options keep an invite active; the
  // caller passes open options, picked ones are left out.
  slotAts?: Array<string | null | undefined> | null;
}

export interface InviteClassification {
  phase: InvitePhase;
  // Set only when phase is 'past'.
  pastReason: InvitePastReason | null;
  // The instant this invite sorts by among active invites: the
  // nearest future slot when time choice is open, else the
  // scheduled start. Null sorts last (time to be confirmed).
  sortAtMs: number | null;
  // Nearest future open time choice option, when one exists.
  nextSlotAt: string | null;
  // End of the scheduled window including grace, when known.
  windowEndsAtMs: number | null;
}

// A late start or a short overrun must not vanish from the card the
// moment the scheduled end passes, but an invite from weeks ago
// must. One hour covers the first without allowing the second.
export const INVITE_GRACE_MINUTES = 60;

// An invite with no scheduled time and no open time choice option
// is "time to be confirmed" only while it is recent. After this it
// is treated as expired so it cannot sit on the card forever.
export const UNSCHEDULED_INVITE_MAX_AGE_DAYS = 30;

const PAST_STATUSES: Record<string, InvitePastReason> = {
  ended: 'ended',
  completed: 'completed',
  complete: 'completed',
  cancelled: 'cancelled',
  canceled: 'cancelled',
  expired: 'expired',
};

function parseMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function classifyInvite(
  input: InviteWindowInput,
  nowMs: number = Date.now(),
): InviteClassification {
  const status = String(input.status || '').trim().toLowerCase();
  const scheduledMs = parseMs(input.scheduledAt);
  const startedMs = parseMs(input.startedAt);
  const endedMs = parseMs(input.endedAt);
  const createdMs = parseMs(input.createdAt);
  const durationMs =
    Math.max(0, Number(input.durationMinutes) || 0) * 60_000;
  const graceMs = INVITE_GRACE_MINUTES * 60_000;

  const futureSlots = (input.slotAts || [])
    .map((slot) => ({ raw: slot, ms: parseMs(slot) }))
    .filter((slot): slot is { raw: string; ms: number } =>
      slot.ms !== null && slot.ms > nowMs)
    .sort((a, b) => a.ms - b.ms);
  const nextSlot = futureSlots[0] || null;

  // The latest moment this interview could still plausibly be
  // running: scheduled start or actual start, whichever is later,
  // plus its duration and the grace.
  const startMs = Math.max(scheduledMs ?? -Infinity, startedMs ?? -Infinity);
  const windowEndsAtMs = Number.isFinite(startMs)
    ? startMs + durationMs + graceMs
    : null;

  const past = (pastReason: InvitePastReason): InviteClassification => ({
    phase: 'past',
    pastReason,
    sortAtMs: scheduledMs,
    nextSlotAt: null,
    windowEndsAtMs,
  });

  // Terminal states are history at once, whatever the clock says,
  // and a future slot never resurrects a cancelled interview.
  if (PAST_STATUSES[status]) return past(PAST_STATUSES[status]);
  if (endedMs !== null && endedMs <= nowMs) return past('ended');

  // Currently live: active while the window is still plausible.
  // A row stuck on live weeks after its window is stale, not live.
  if (status === 'live' || status === 'paused') {
    if (windowEndsAtMs !== null && nowMs > windowEndsAtMs && !nextSlot) {
      return past('expired');
    }
    return {
      phase: 'live',
      pastReason: null,
      sortAtMs: scheduledMs ?? startedMs,
      nextSlotAt: nextSlot ? nextSlot.raw : null,
      windowEndsAtMs,
    };
  }

  // A future time choice option still open keeps the invite active
  // even when an earlier offered or scheduled time has passed:
  // the candidate can still pick the future time.
  if (nextSlot) {
    return {
      phase: 'upcoming',
      pastReason: null,
      sortAtMs: nextSlot.ms,
      nextSlotAt: nextSlot.raw,
      windowEndsAtMs,
    };
  }

  // No scheduled time: time to be confirmed while recent.
  if (scheduledMs === null) {
    const maxAgeMs = UNSCHEDULED_INVITE_MAX_AGE_DAYS * 24 * 60 * 60_000;
    if (createdMs !== null && nowMs - createdMs > maxAgeMs) {
      return past('expired');
    }
    return {
      phase: 'upcoming',
      pastReason: null,
      sortAtMs: null,
      nextSlotAt: null,
      windowEndsAtMs,
    };
  }

  // Scheduled: upcoming until the whole window plus grace passes.
  // This covers future interviews and one starting right now in
  // any timezone, because instants are compared, not wall clocks.
  if (windowEndsAtMs !== null && nowMs > windowEndsAtMs) {
    return past('window-passed');
  }
  return {
    phase: 'upcoming',
    pastReason: null,
    sortAtMs: scheduledMs,
    nextSlotAt: null,
    windowEndsAtMs,
  };
}

// Active order: live first, then nearest time, time to be
// confirmed last. Ties keep a stable title order for the caller.
export function compareActiveInvites(
  a: InviteClassification,
  b: InviteClassification,
): number {
  const rank = (c: InviteClassification) => (c.phase === 'live' ? 0 : 1);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  const aMs = a.sortAtMs ?? Number.POSITIVE_INFINITY;
  const bMs = b.sortAtMs ?? Number.POSITIVE_INFINITY;
  return aMs - bMs;
}

export function pastReasonLabel(reason: InvitePastReason | null): string {
  switch (reason) {
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'expired':
      return 'Expired';
    case 'ended':
      return 'Ended';
    default:
      return 'Past';
  }
}
