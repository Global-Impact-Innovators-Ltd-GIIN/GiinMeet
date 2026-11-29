// Parity Wave H, chat richness (reply, forward, pin, star, hide, edit,
// scheduled messages, view-once, stickers, tasks, AI helper) and the
// composer plus flows (location, contact, event, meeting link).
//
// Card messages travel inside the existing messages table as text
// payloads ([REPLY:...], [FWD:...], [STICKER:...], [LOCATION:...],
// [CONTACT:...], [EVENT:...], [VIEWONCE:...]), exactly like the existing
// [POLL:...], [FILE:...] and [DOODLE:...] payloads, so every client
// renders them. Per-person state that the messages table cannot hold
// (pins, stars, hides, edit history, scheduled sends, view-once views,
// tasks) lives in this on-device store first and syncs best-effort to
// /api/chat-richness when the SQL has run. Nothing here pretends the
// server saved it: every record carries serverSaved, and the UI says
// plainly when a copy is on this device only.

export interface RichFlag {
  pinned: boolean;
  starred: boolean;
  hidden: boolean;
  snapshotText: string;
  snapshotSender: string;
  threadName: string;
  time: string;
}

export interface RichEdit {
  text: string;
  at: string;
}

export interface RichTask {
  id: string;
  title: string;
  assigneeId: string;
  assigneeName: string;
  threadId: string;
  threadName: string;
  sourceMessageId: string;
  sourceText: string;
  sourceSender: string;
  dueAt: string;
  status: 'open' | 'done';
  createdAt: string;
  serverSaved: boolean;
}

export interface RichScheduled {
  id: string;
  threadId: string;
  threadName: string;
  text: string;
  sendAt: string;
  status: 'pending' | 'sent' | 'cancelled';
  createdAt: string;
  serverSaved: boolean;
}

export interface RichStore {
  flags: Record<string, RichFlag>;
  edits: Record<string, RichEdit[]>;
  editedText: Record<string, string>;
  tasks: RichTask[];
  scheduled: RichScheduled[];
  viewedOnce: Record<string, boolean>;
  locationStopped: Record<string, boolean>;
  stickerPacks: string[];
}

const STORE_KEY = 'giinmeet_chat_richness_v1';

export const CHAT_RICHNESS_SQL = 'giinmeet_parity_chat_richness.sql';

export function emptyRichStore(): RichStore {
  return { flags: {}, edits: {}, editedText: {}, tasks: [], scheduled: [], viewedOnce: {}, locationStopped: {}, stickerPacks: ['murakoze', 'liberian'] };
}

export function loadRichStore(): RichStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return emptyRichStore();
    const parsed = JSON.parse(raw) as Partial<RichStore>;
    const base = emptyRichStore();
    return {
      flags: parsed.flags || base.flags,
      edits: parsed.edits || base.edits,
      editedText: parsed.editedText || base.editedText,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : base.tasks,
      scheduled: Array.isArray(parsed.scheduled) ? parsed.scheduled : base.scheduled,
      viewedOnce: parsed.viewedOnce || base.viewedOnce,
      locationStopped: parsed.locationStopped || base.locationStopped,
      stickerPacks: Array.isArray(parsed.stickerPacks) && parsed.stickerPacks.length > 0 ? parsed.stickerPacks : base.stickerPacks,
    };
  } catch (e) {
    return emptyRichStore();
  }
}

export function saveRichStore(store: RichStore): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch (e) {
    /* storage unavailable, the in-memory copy still works for this page */
  }
}

export function richKey(threadId: string, messageId: string): string {
  return `${threadId}::${messageId}`;
}

export function newRichId(): string {
  if (typeof crypto !== 'undefined' && typeof (crypto as any).randomUUID === 'function') return (crypto as any).randomUUID();
  return `rich_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

// ---------------------------------------------------------------------------
// Sticker packs. No art files exist: every sticker is a drawn text chip,
// labelled as the starter pack, and the picker says real packs can be
// added later. Never claim artwork exists that does not.
// ---------------------------------------------------------------------------
export interface StickerPack {
  id: string;
  title: string;
  language: string;
  count: number;
  stickers: string[];
}

export const STICKER_PACKS: StickerPack[] = [
  {
    id: 'murakoze',
    title: 'Murakoze pack',
    language: 'Kinyarwanda',
    count: 24,
    stickers: ['Murakoze', 'Yego', 'Amakuru', 'Byiza', 'Ngwino', 'Turikumwe', 'Akazi', 'Umunsi mwiza'],
  },
  {
    id: 'liberian',
    title: 'Liberian Talk pack',
    language: 'Liberian English',
    count: 20,
    stickers: ['How da body', 'We inside', 'Small small', 'No wahala', 'Plenty thanks', 'Come quick', 'We move', 'Da lie'],
  },
];

export function stickerPackById(id: string): StickerPack | undefined {
  return STICKER_PACKS.find((p) => p.id === id);
}

// ---------------------------------------------------------------------------
// Payload builders and parsers. Fields that may contain | or ] are
// encodeURIComponent-ed on write and decoded on read.
// ---------------------------------------------------------------------------
const enc = (s: string): string => encodeURIComponent(s || '');
const dec = (s: string): string => {
  try {
    return decodeURIComponent(s || '');
  } catch (e) {
    return s || '';
  }
};

export function buildReplyPayload(parentId: string, parentSender: string, parentText: string, body: string): string {
  return `[REPLY:${parentId}|${enc(parentSender)}|${enc(parentText.slice(0, 200))}]${body}`;
}

export function parseReply(text: string): { parentId: string; parentSender: string; parentText: string; body: string } | null {
  const m = text.match(/^\[REPLY:([^\]|]+)\|([^\]|]*)\|([^\]]*)\]([\s\S]*)$/);
  if (!m) return null;
  return { parentId: m[1], parentSender: dec(m[2]), parentText: dec(m[3]), body: m[4] };
}

export function replyCount(messages: { text: string }[], parentId: string): number {
  let n = 0;
  for (const m of messages) {
    const r = parseReply(m.text || '');
    if (r && r.parentId === parentId) n += 1;
  }
  return n;
}

export function threadReplies<T extends { text: string }>(messages: T[], parentId: string): T[] {
  return messages.filter((m) => {
    const r = parseReply(m.text || '');
    return r !== null && r.parentId === parentId;
  });
}

export function buildForwardPayload(fromSender: string, text: string): string {
  return `[FWD:${enc(fromSender)}]${text}`;
}

export function parseForward(text: string): { fromSender: string; body: string } | null {
  const m = text.match(/^\[FWD:([^\]]*)\]([\s\S]*)$/);
  if (!m) return null;
  return { fromSender: dec(m[1]), body: m[2] };
}

export function buildStickerPayload(packId: string, label: string): string {
  return `[STICKER:${enc(packId)}|${enc(label)}]`;
}

export function parseSticker(text: string): { packId: string; label: string } | null {
  const m = text.match(/^\[STICKER:([^\]|]*)\|([^\]]*)\]$/);
  if (!m) return null;
  return { packId: dec(m[1]), label: dec(m[2]) };
}

export function buildLocationPayload(lat: number, lng: number, label: string, duration: string): string {
  return `[LOCATION:${lat}|${lng}|${enc(label)}|${enc(duration)}]`;
}

export function parseLocation(text: string): { lat: number; lng: number; label: string; duration: string } | null {
  const m = text.match(/^\[LOCATION:([^\]|]+)\|([^\]|]+)\|([^\]|]*)\|([^\]]*)\]$/);
  if (!m) return null;
  return { lat: parseFloat(m[1]), lng: parseFloat(m[2]), label: dec(m[3]), duration: dec(m[4]) };
}

export function buildContactPayload(name: string, email: string, id: string): string {
  return `[CONTACT:${enc(name)}|${enc(email)}|${enc(id)}]`;
}

export function parseContact(text: string): { name: string; email: string; id: string } | null {
  const m = text.match(/^\[CONTACT:([^\]|]*)\|([^\]|]*)\|([^\]]*)\]$/);
  if (!m) return null;
  return { name: dec(m[1]), email: dec(m[2]), id: dec(m[3]) };
}

export function buildEventPayload(title: string, date: string, start: string, end: string, where: string, details: string, meetingId: string, passcode: string): string {
  return `[EVENT:${enc(title)}|${enc(date)}|${enc(start)}|${enc(end)}|${enc(where)}|${enc(details)}|${enc(meetingId)}|${enc(passcode)}]`;
}

export function parseEvent(text: string): { title: string; date: string; start: string; end: string; where: string; details: string; meetingId: string; passcode: string } | null {
  const m = text.match(/^\[EVENT:([^\]]*)\]$/);
  if (!m) return null;
  const parts = m[1].split('|').map(dec);
  if (parts.length < 8) return null;
  return { title: parts[0], date: parts[1], start: parts[2], end: parts[3], where: parts[4], details: parts[5], meetingId: parts[6], passcode: parts[7] };
}

export function buildViewOncePayload(filePayload: string): string {
  return `[VIEWONCE:${filePayload}]`;
}

export function parseViewOnce(text: string): { filePayload: string } | null {
  const m = text.match(/^\[VIEWONCE:([\s\S]*)\]$/);
  if (!m) return null;
  return { filePayload: m[1] };
}

// Plain text of a message for quoting, tasks and the AI helper copy:
// strip card payload wrappers down to readable text, never fake content.
export function plainMessageText(text: string): string {
  const r = parseReply(text);
  if (r) return r.body;
  const f = parseForward(text);
  if (f) return plainMessageText(f.body);
  const s = parseSticker(text);
  if (s) return `Sticker: ${s.label}`;
  const l = parseLocation(text);
  if (l) return `Location: ${l.label}`;
  const c = parseContact(text);
  if (c) return `Contact: ${c.name}`;
  const e = parseEvent(text);
  if (e) return `Event: ${e.title} on ${e.date} at ${e.start}`;
  const v = parseViewOnce(text);
  if (v) return 'View-once photo';
  return text;
}
