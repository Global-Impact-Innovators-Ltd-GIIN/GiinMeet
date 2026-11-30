// Parity Wave K, New 43: offline mode.
//
// On-device caching of chats and notes for offline reading, plus an
// outbox queue for messages written offline that sends automatically
// on reconnect, in order.
//
// Deliberately NOT a service worker: a previous stale service worker
// broke the live site, so offline works through on-device data
// caching plus the outbox only. Live meetings, calls and video are
// NOT offline-capable (they need a connection) and the UI says so.
//
// The chat message cache reuses the per-thread keys the chat client
// already keeps (giin_chat_messages_<threadId>) and the thread list
// the app already keeps (giin_chat_threads). This file adds one
// snapshot index over them (saved time, counts) plus the notes cache
// and the outbox, so the Offline panel can show what is actually
// saved on this device. Nothing here ever stores a PIN.
//
// This file is hook-free on purpose: supabaseClient.ts imports it,
// and supabaseClient.ts is also imported by server API routes, so a
// React import here would break the production build. The online
// status hook lives in src/hooks/useOnlineStatus.ts.

export const OFFLINE_CHATS_KEY = 'giinmeet_offline_chats_v1';
export const OFFLINE_NOTES_KEY = 'giinmeet_offline_notes_v1';
export const OFFLINE_OUTBOX_KEY = 'giinmeet_offline_outbox_v1';

export interface OfflineChatThread {
  id: string;
  name: string;
  messageCount: number;
  lastText: string;
  lastTime: string;
}

export interface OfflineChatSnapshot {
  savedAt: string;
  threads: OfflineChatThread[];
}

export interface OfflineNote {
  id: string;
  meetingId: string;
  meetingTitle: string;
  body: string;
  visibility: string;
  updatedAt: string;
}

export interface OfflineNotesSnapshot {
  savedAt: string;
  notes: OfflineNote[];
}

export interface OfflineOutboxItem {
  id: string;
  threadId: string;
  threadTitle: string;
  // The exact text sent to the server (already encrypted for DMs and
  // whispers by the caller), so a flush replays the real send.
  text: string;
  // The plain display text shown in the thread while it waits.
  displayText: string;
  senderName: string;
  userId?: string;
  createdAt: string;
  status: 'queued' | 'sending' | 'failed';
  error?: string;
}

// ---------------------------------------------------------------------------
// Connection state: browser online/offline events plus a failed-request
// signal. A failed network request (a fetch that throws) reports
// itself through reportRequestFailed, so a connection that drops
// without an offline event still shows the offline state.
// ---------------------------------------------------------------------------
export function isOnlineNow(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function reportRequestFailed(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('giinmeet:request-failed'));
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: offline reading degrades to the
    // per-thread keys the chat client already keeps.
  }
}

// ---------------------------------------------------------------------------
// Chat snapshot: one row per thread the user has opened, with the last
// messages kept in the existing per-thread keys. Saved whenever a
// thread loads successfully while online.
// ---------------------------------------------------------------------------
const MAX_SNAPSHOT_MESSAGES = 100;

export function saveChatSnapshotForThread(threadId: string, name: string, messages: any[]): void {
  if (!threadId || !Array.isArray(messages)) return;
  const prev = readJson<OfflineChatSnapshot>(OFFLINE_CHATS_KEY, { savedAt: '', threads: [] });
  const kept = messages.slice(-MAX_SNAPSHOT_MESSAGES).map((m: any) => ({
    id: String(m?.id ?? ''),
    sender: String(m?.sender ?? m?.sender_name ?? ''),
    text: String(m?.text ?? ''),
    time: String(m?.time ?? ''),
    self: !!m?.self,
  }));
  try {
    localStorage.setItem(`giin_chat_messages_${threadId}`, JSON.stringify(kept));
  } catch {
    // Keep going: the snapshot index below still records the thread.
  }
  const last = kept.length > 0 ? kept[kept.length - 1] : null;
  const threads = prev.threads.filter((t) => t.id !== threadId);
  threads.unshift({
    id: threadId,
    name: name || threadId,
    messageCount: kept.length,
    lastText: last ? last.text : '',
    lastTime: last ? last.time : '',
  });
  writeJson(OFFLINE_CHATS_KEY, { savedAt: new Date().toISOString(), threads: threads.slice(0, 50) });
}

export function loadChatSnapshot(): OfflineChatSnapshot {
  return readJson<OfflineChatSnapshot>(OFFLINE_CHATS_KEY, { savedAt: '', threads: [] });
}

export function loadCachedThreadMessages(threadId: string): any[] {
  return readJson<any[]>(`giin_chat_messages_${threadId}`, []);
}

// ---------------------------------------------------------------------------
// Notes snapshot: meeting notes the user has opened while online,
// saved when the notes load succeeds. Read-only offline: editing a
// note needs a connection, and the panel says so.
// ---------------------------------------------------------------------------
const MAX_SNAPSHOT_NOTES = 200;

export function saveOfflineNotes(meetingId: string, meetingTitle: string, notes: any[]): void {
  if (!meetingId || !Array.isArray(notes) || notes.length === 0) return;
  const prev = readJson<OfflineNotesSnapshot>(OFFLINE_NOTES_KEY, { savedAt: '', notes: [] });
  const incoming: OfflineNote[] = notes
    .filter((n: any) => n && typeof n.body === 'string' && n.body.trim() !== '')
    .map((n: any) => ({
      id: String(n.id ?? `${meetingId}:${n.body.slice(0, 24)}`),
      meetingId,
      meetingTitle: meetingTitle || meetingId,
      body: String(n.body),
      visibility: String(n.visibility || 'shared'),
      updatedAt: String(n.updated_at || n.updatedAt || ''),
    }));
  if (incoming.length === 0) return;
  const rest = prev.notes.filter((n) => n.meetingId !== meetingId);
  const merged = [...incoming, ...rest].slice(0, MAX_SNAPSHOT_NOTES);
  writeJson(OFFLINE_NOTES_KEY, { savedAt: new Date().toISOString(), notes: merged });
}

export function loadOfflineNotes(): OfflineNotesSnapshot {
  return readJson<OfflineNotesSnapshot>(OFFLINE_NOTES_KEY, { savedAt: '', notes: [] });
}

// ---------------------------------------------------------------------------
// Outbox: messages written offline, sent in order on reconnect.
// ---------------------------------------------------------------------------
export function listOutbox(): OfflineOutboxItem[] {
  const items = readJson<OfflineOutboxItem[]>(OFFLINE_OUTBOX_KEY, []);
  return Array.isArray(items) ? items : [];
}

export function enqueueOfflineMessage(item: Omit<OfflineOutboxItem, 'status'>): OfflineOutboxItem {
  const queued: OfflineOutboxItem = { ...item, status: 'queued' };
  const items = listOutbox();
  items.push(queued);
  writeJson(OFFLINE_OUTBOX_KEY, items);
  return queued;
}

export function removeOutboxItem(id: string): void {
  writeJson(OFFLINE_OUTBOX_KEY, listOutbox().filter((i) => i.id !== id));
}

export function markOutboxItem(id: string, patch: Partial<OfflineOutboxItem>): void {
  writeJson(
    OFFLINE_OUTBOX_KEY,
    listOutbox().map((i) => (i.id === id ? { ...i, ...patch } : i)),
  );
}

export function markOutboxFailed(id: string, error: string): void {
  markOutboxItem(id, { status: 'failed', error });
}

export interface FlushResult {
  sent: number;
  failed: number;
  sentIds: string[];
  failedIds: string[];
}

// Send every queued message in the order it was written. A failed
// send is marked failed with its reason and does not block the rest
// of the queue. Returns how many went and how many failed.
export async function flushOutbox(
  sendFn: (item: OfflineOutboxItem) => Promise<unknown>,
): Promise<FlushResult> {
  const items = listOutbox().filter((i) => i.status === 'queued' || i.status === 'failed');
  let sent = 0;
  let failed = 0;
  const sentIds: string[] = [];
  const failedIds: string[] = [];
  for (const item of items) {
    markOutboxItem(item.id, { status: 'sending', error: undefined });
    try {
      await sendFn(item);
      removeOutboxItem(item.id);
      sent += 1;
      sentIds.push(item.id);
    } catch (e: any) {
      markOutboxFailed(item.id, String(e?.message || e || 'Could not send the message.'));
      failed += 1;
      failedIds.push(item.id);
    }
  }
  return { sent, failed, sentIds, failedIds };
}

export function clearOfflineData(): void {
  // Only the offline snapshot index and the notes snapshot are
  // cleared. The per-thread message keys and the thread list belong
  // to the chat client itself (its normal read cache), so clearing
  // them here would delete the chat history, not just the offline
  // copy. The outbox is never cleared here: a message waiting to
  // send must not be deleted by a cache clear.
  try {
    localStorage.removeItem(OFFLINE_CHATS_KEY);
    localStorage.removeItem(OFFLINE_NOTES_KEY);
  } catch {
    // Clearing is best-effort.
  }
}
