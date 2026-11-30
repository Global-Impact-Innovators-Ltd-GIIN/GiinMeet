// Parity Wave I, chat settings, group settings and member profiles.
// On-device store for per-thread chat settings plus the group display
// overrides, with best-effort server sync through giinApi. The server
// copy lives in chat_thread_settings (see giinmeet_parity_group_settings.sql);
// until Suku runs that file the settings live on this device only and
// the panels say so plainly. Nothing here throws.

export type ThreadNotifyMode = 'all' | 'mentions' | 'muted';

export interface ThreadChatSettings {
  threadId: string;
  notifyMode: ThreadNotifyMode;
  updatedAt: string;
  serverSaved: boolean;
}

export interface GroupDisplayOverride {
  name?: string;
  photoUrl?: string;
  description?: string;
}

const SETTINGS_KEY = 'giinmeet_thread_chat_settings_v1';
const OVERRIDES_KEY = 'giinmeet_group_display_overrides_v1';
export const THREAD_SETTINGS_CHANGED_EVENT = 'giinmeet-thread-settings-changed';

function readRecord(key: string): Record<string, any> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeRecord(key: string, record: Record<string, any>): void {
  try {
    localStorage.setItem(key, JSON.stringify(record));
  } catch {
    // Private mode or a full store: the in-memory read still works for
    // this session, the setting just does not survive a reload.
  }
}

function emitChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent(THREAD_SETTINGS_CHANGED_EVENT));
  } catch {
    // Non-browser render: listeners simply never fire.
  }
}

export function getThreadNotifyMode(threadId: string): ThreadNotifyMode {
  const rec = readRecord(SETTINGS_KEY)[threadId];
  const mode = rec?.notifyMode;
  return mode === 'mentions' || mode === 'muted' ? mode : 'all';
}

export function getThreadSettings(threadId: string): ThreadChatSettings {
  const rec = readRecord(SETTINGS_KEY)[threadId];
  return {
    threadId,
    notifyMode: getThreadNotifyMode(threadId),
    updatedAt: typeof rec?.updatedAt === 'string' ? rec.updatedAt : '',
    serverSaved: rec?.serverSaved === true,
  };
}

export function isThreadMuted(threadId: string): boolean {
  return getThreadNotifyMode(threadId) === 'muted';
}

/** Should an incoming message in this thread raise a notification
 *  (in-app banner sound and unread badge)? Muted never notifies.
 *  Mentions-only notifies only when the message mentions the user.
 *  All notifies on every message from someone else. */
export function shouldNotifyForThread(threadId: string, mentioned: boolean): boolean {
  const mode = getThreadNotifyMode(threadId);
  if (mode === 'muted') return false;
  if (mode === 'mentions') return mentioned;
  return true;
}

export function setThreadNotifyMode(
  threadId: string,
  mode: ThreadNotifyMode,
  serverSaved: boolean,
): ThreadChatSettings {
  const record = readRecord(SETTINGS_KEY);
  const entry: ThreadChatSettings = {
    threadId,
    notifyMode: mode,
    updatedAt: new Date().toISOString(),
    serverSaved,
  };
  record[threadId] = entry;
  writeRecord(SETTINGS_KEY, record);
  emitChanged();
  return entry;
}

/** Merge server rows (from listChatSettings) into the local copy.
 *  A server row wins when it is newer than the local one. */
export function mergeServerThreadSettings(rows: any[]): void {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const record = readRecord(SETTINGS_KEY);
  let changed = false;
  for (const row of rows) {
    const threadId = typeof row?.thread_id === 'string' ? row.thread_id : '';
    const mode = row?.notify_mode;
    if (!threadId) continue;
    if (mode !== 'all' && mode !== 'mentions' && mode !== 'muted') continue;
    const local = record[threadId];
    const serverAt = typeof row?.updated_at === 'string' ? row.updated_at : '';
    if (!local || !local.updatedAt || (serverAt && serverAt >= local.updatedAt)) {
      record[threadId] = {
        threadId,
        notifyMode: mode,
        updatedAt: serverAt || new Date().toISOString(),
        serverSaved: true,
      };
      changed = true;
    }
  }
  if (changed) {
    writeRecord(SETTINGS_KEY, record);
    emitChanged();
  }
}

// ---------------------------------------------------------------------------
// Group display overrides (rename and photo before the SQL runs).
// ---------------------------------------------------------------------------

export function getGroupDisplayOverride(threadId: string): GroupDisplayOverride {
  const rec = readRecord(OVERRIDES_KEY)[threadId];
  if (!rec || typeof rec !== 'object') return {};
  return {
    name: typeof rec.name === 'string' ? rec.name : undefined,
    photoUrl: typeof rec.photoUrl === 'string' ? rec.photoUrl : undefined,
    description: typeof rec.description === 'string' ? rec.description : undefined,
  };
}

export function setGroupDisplayOverride(threadId: string, patch: GroupDisplayOverride): GroupDisplayOverride {
  const record = readRecord(OVERRIDES_KEY);
  const next: GroupDisplayOverride = { ...(record[threadId] || {}), ...patch };
  record[threadId] = next;
  writeRecord(OVERRIDES_KEY, record);
  emitChanged();
  return next;
}

export function clearGroupDisplayOverride(threadId: string): void {
  const record = readRecord(OVERRIDES_KEY);
  delete record[threadId];
  writeRecord(OVERRIDES_KEY, record);
  emitChanged();
}

// ---------------------------------------------------------------------------
// Group roles. The database stores the role on group_members.role
// (added by giinmeet_parity_group_settings.sql); the group creator is
// always the creator, whatever the row says.
// ---------------------------------------------------------------------------

export type GroupRole = 'creator' | 'admin' | 'member';

export function groupRoleOf(
  memberRow: { role?: string | null; user_id?: string; id?: string } | null | undefined,
  creatorId: string | null | undefined,
  userId: string | null | undefined,
): GroupRole {
  if (userId && creatorId && userId === creatorId) return 'creator';
  const raw = String(memberRow?.role || '').toLowerCase();
  if (raw === 'creator') return 'creator';
  if (raw === 'admin') return 'admin';
  return 'member';
}

export function isGroupAdminOrCreator(role: GroupRole): boolean {
  return role === 'admin' || role === 'creator';
}

// ---------------------------------------------------------------------------
// Shared files in a thread, for the member profile "shared in this
// group" section. File messages are stored as [FILE:name|type|data].
// ---------------------------------------------------------------------------

export interface SharedFileItem {
  id: string;
  fileName: string;
  fileType: string;
  fileData: string;
  sender: string;
  time: string;
}

export function extractSharedFiles(messages: any[]): SharedFileItem[] {
  const out: SharedFileItem[] = [];
  for (const m of messages || []) {
    if (typeof m?.text !== 'string' || !m.text.includes('[FILE:')) continue;
    const match = m.text.match(/^\[FILE:([^|]+)\|([^|]+)\|(.+)\]$/);
    if (!match) continue;
    out.push({
      id: String(m.id || `${m.sender || 'file'}-${out.length}`),
      fileName: match[1],
      fileType: match[2],
      fileData: match[3],
      sender: String(m.sender || ''),
      time: String(m.time || ''),
    });
  }
  return out;
}
