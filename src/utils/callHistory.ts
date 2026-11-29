// Parity Wave B (Calls): on-device call history and favourites.
//
// The Calls hub works before giinmeet_parity_calls.sql runs, because
// recent calls and favourites live on this device first. Every write
// here also fires a best-effort server save through giinApi; a server
// that answers NOT_CONFIGURED is ignored silently, the device record
// stands and the hub never pretends the server save worked.
import { giinApi } from '../supabaseClient';

export type CallKind = 'voice' | 'video' | 'group';
export type CallDirection = 'incoming' | 'outgoing';
export type CallStatus = 'dialing' | 'answered' | 'missed' | 'declined' | 'cancelled';

export interface CallHistoryEntry {
  id: string;
  meetingId: string;
  otherUserId?: string;
  otherName: string;
  kind: CallKind;
  direction: CallDirection;
  status: CallStatus;
  startedAt: string;
  endedAt?: string;
  durationSeconds?: number;
}

export interface CallFavourite {
  contactUserId?: string;
  contactName: string;
  contactPhone?: string;
}

const historyKey = (userId: string) => `giin_call_history_${userId}`;
const favouritesKey = (userId: string) => `giin_call_favourites_${userId}`;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch (e) {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    /* storage full or unavailable: the hub shows what it can */
  }
}

export function loadCallHistory(userId: string): CallHistoryEntry[] {
  const rows = readJson<CallHistoryEntry[]>(historyKey(userId), []);
  return Array.isArray(rows) ? rows : [];
}

export function loadCallFavourites(userId: string): CallFavourite[] {
  const rows = readJson<CallFavourite[]>(favouritesKey(userId), []);
  return Array.isArray(rows) ? rows : [];
}

export function isFavourite(userId: string, contactUserId?: string, contactName?: string): boolean {
  return loadCallFavourites(userId).some(
    (f) => (contactUserId && f.contactUserId === contactUserId) || (contactName && f.contactName === contactName),
  );
}

export function toggleFavouriteLocal(userId: string, fav: CallFavourite): CallFavourite[] {
  const rows = loadCallFavourites(userId);
  const idx = rows.findIndex(
    (f) => (fav.contactUserId && f.contactUserId === fav.contactUserId) || f.contactName === fav.contactName,
  );
  let next: CallFavourite[];
  if (idx >= 0) {
    next = rows.filter((_, i) => i !== idx);
    void giinApi.removeCallFavourite({ contactUserId: fav.contactUserId, contactName: fav.contactName });
  } else {
    next = [fav, ...rows];
    void giinApi.addCallFavourite(fav);
  }
  writeJson(favouritesKey(userId), next);
  return next;
}

export function recordCallStart(
  userId: string,
  entry: { meetingId: string; otherUserId?: string; otherName: string; kind: CallKind; direction: CallDirection },
): CallHistoryEntry {
  const rows = loadCallHistory(userId);
  const now = new Date().toISOString();
  const existing = rows.find((r) => r.meetingId === entry.meetingId);
  const next: CallHistoryEntry = existing
    ? { ...existing, status: 'dialing', startedAt: now, endedAt: undefined, durationSeconds: undefined }
    : {
        id: `call_${entry.meetingId}`,
        meetingId: entry.meetingId,
        otherUserId: entry.otherUserId,
        otherName: entry.otherName,
        kind: entry.kind,
        direction: entry.direction,
        status: 'dialing',
        startedAt: now,
      };
  const rest = rows.filter((r) => r.meetingId !== entry.meetingId);
  writeJson(historyKey(userId), [next, ...rest].slice(0, 100));
  void giinApi.recordCallHistory({
    meetingId: entry.meetingId,
    otherUserId: entry.otherUserId,
    otherName: entry.otherName,
    kind: entry.kind,
    direction: entry.direction,
    status: 'dialing',
  });
  return next;
}

export function completeCallLocal(userId: string, meetingId: string, status: CallStatus): CallHistoryEntry | null {
  const rows = loadCallHistory(userId);
  const row = rows.find((r) => r.meetingId === meetingId);
  if (!row) return null;
  const endedAt = new Date().toISOString();
  const durationSeconds = Math.max(0, Math.round((new Date(endedAt).getTime() - new Date(row.startedAt).getTime()) / 1000));
  const next: CallHistoryEntry = { ...row, status, endedAt, durationSeconds };
  writeJson(
    historyKey(userId),
    rows.map((r) => (r.meetingId === meetingId ? next : r)),
  );
  void giinApi.completeCallHistory(meetingId, status, durationSeconds);
  return next;
}

export function markCallAnswered(userId: string, meetingId: string): CallHistoryEntry | null {
  const rows = loadCallHistory(userId);
  const row = rows.find((r) => r.meetingId === meetingId);
  if (!row) return null;
  const next: CallHistoryEntry = { ...row, status: 'answered' };
  writeJson(
    historyKey(userId),
    rows.map((r) => (r.meetingId === meetingId ? next : r)),
  );
  void giinApi.recordCallHistory({
    meetingId,
    otherUserId: row.otherUserId,
    otherName: row.otherName,
    kind: row.kind,
    direction: row.direction,
    status: 'answered',
  });
  return next;
}

export function markLatestDialingAnswered(userId: string): CallHistoryEntry | null {
  const rows = loadCallHistory(userId);
  const row = rows.find((r) => r.status === 'dialing' && r.direction === 'outgoing');
  if (!row) return null;
  return markCallAnswered(userId, row.meetingId);
}

// Finish the latest still-dialing outgoing call (the realtime
// accept/decline handlers run in a stale closure and cannot see the
// dialing state, so they finish by recency instead of by id).
export function completeLatestDialing(userId: string, status: CallStatus): CallHistoryEntry | null {
  const rows = loadCallHistory(userId);
  const row = rows.find((r) => r.status === 'dialing' && r.direction === 'outgoing');
  if (!row) return null;
  return completeCallLocal(userId, row.meetingId, status);
}

export function mergeServerHistory(userId: string, serverRows: any[]): CallHistoryEntry[] {
  if (!Array.isArray(serverRows) || serverRows.length === 0) return loadCallHistory(userId);
  const local = loadCallHistory(userId);
  const byMeeting = new Map<string, CallHistoryEntry>();
  for (const r of local) byMeeting.set(r.meetingId, r);
  for (const s of serverRows) {
    const meetingId = String(s.meetingId || '');
    if (!meetingId) continue;
    const prev = byMeeting.get(meetingId);
    const mapped: CallHistoryEntry = {
      id: `call_${meetingId}`,
      meetingId,
      otherUserId: s.otherUserId || undefined,
      otherName: String(s.otherName || 'Call'),
      kind: (s.kind === 'voice' || s.kind === 'group' ? s.kind : 'video') as CallKind,
      direction: (s.direction === 'incoming' ? 'incoming' : 'outgoing') as CallDirection,
      status: (['dialing', 'answered', 'missed', 'declined', 'cancelled'].includes(s.status) ? s.status : 'answered') as CallStatus,
      startedAt: String(s.startedAt || new Date().toISOString()),
      endedAt: s.endedAt || undefined,
      durationSeconds: typeof s.durationSeconds === 'number' ? s.durationSeconds : undefined,
    };
    // The device record is fresher while a call is live; the server
    // record wins once the call is finished.
    if (!prev || prev.status === 'dialing' || mapped.status !== 'dialing') byMeeting.set(meetingId, mapped);
  }
  const merged = [...byMeeting.values()].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)).slice(0, 100);
  writeJson(historyKey(userId), merged);
  return merged;
}

export function formatCallDuration(seconds?: number): string {
  if (seconds === undefined || seconds === null) return '';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function formatCallTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now.getTime() - 24 * 3600 * 1000).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Today ${time}`;
  if (yesterday) return `Yesterday ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`;
}
