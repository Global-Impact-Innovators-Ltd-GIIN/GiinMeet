// Parity Wave G, Highlights (New 9) plus share a moment (New 40).
//
// A highlight is a marked moment, not a video clip. A web app cannot
// cut a real video clip from a LiveKit recording by itself, and cloud
// recording is blocked (LiveKit Ship, about $50 a month, Suku decided
// not to switch it on), so nothing here pretends a clip file exists.
// A highlight records the meeting, the time into the meeting, who
// marked it and a short note. The server routes (app/api/highlights)
// are the real home once giinmeet_parity_highlights.sql has run in
// Supabase; until then every hub says so plainly and falls back to
// the on-device copy in localStorage, never pretending the server
// saved it.

export interface MeetingHighlight {
  id: string;
  meetingId: string;
  meetingTitle: string;
  note: string;
  markedBy: string;
  markedByName: string;
  timestampSeconds: number;
  createdAt: string;
  serverSaved: boolean;
}

export const HIGHLIGHTS_LOCAL_KEY = 'giinmeet_highlights_local_v1';
export const HIGHLIGHTS_NOT_SET_UP_MESSAGE =
  'Highlights need the database setup first (run giinmeet_parity_highlights.sql). Until then moments are saved on this device only.';

export const newHighlightId = (): string => {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch (e) { /* fall through */ }
  return `local-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
};

/** Clock time into the meeting: 12:34, or 1:02:03 past the hour. */
export const formatHighlightClock = (totalSeconds: number): string => {
  const secs = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

const readLocalList = (): MeetingHighlight[] => {
  try {
    const raw = localStorage.getItem(HIGHLIGHTS_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MeetingHighlight[]) : [];
  } catch (e) {
    return [];
  }
};

const writeLocalList = (list: MeetingHighlight[]): void => {
  try {
    localStorage.setItem(HIGHLIGHTS_LOCAL_KEY, JSON.stringify(list));
  } catch (e) { /* storage full or unavailable: the in-memory copy still shows */ }
};

export const listLocalHighlights = (): MeetingHighlight[] => readLocalList();

export const saveLocalHighlight = (highlight: MeetingHighlight): MeetingHighlight => {
  const list = readLocalList().filter((h) => h.id !== highlight.id);
  list.unshift(highlight);
  writeLocalList(list);
  return highlight;
};

export const markLocalHighlightServerSaved = (id: string): void => {
  writeLocalList(readLocalList().map((h) => (h.id === id ? { ...h, serverSaved: true } : h)));
};

export const deleteLocalHighlight = (id: string): void => {
  writeLocalList(readLocalList().filter((h) => h.id !== id));
};

export const countLocalHighlightsForMeeting = (meetingId: string): number =>
  readLocalList().filter((h) => h.meetingId === meetingId).length;

/** Merge server rows over the local copy, server rows win on id. */
export const mergeHighlights = (local: MeetingHighlight[], server: MeetingHighlight[]): MeetingHighlight[] => {
  const byId = new Map<string, MeetingHighlight>();
  local.forEach((h) => byId.set(h.id, h));
  server.forEach((h) => byId.set(h.id, { ...h, serverSaved: true }));
  return Array.from(byId.values()).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
};

/** The link a highlight is shared with. It opens the Highlights hub
 *  on this highlight for a signed-in user; it is not a public video
 *  page, because there is no clip file to play. */
export const buildHighlightLink = (highlightId: string): string => {
  try {
    return `${window.location.origin}${window.location.pathname}#/highlights/${highlightId}`;
  } catch (e) {
    return `#/highlights/${highlightId}`;
  }
};

export const buildHighlightShareText = (highlight: MeetingHighlight): string => {
  const note = (highlight.note || '').trim();
  const where = highlight.meetingTitle
    ? ` in ${highlight.meetingTitle} at ${formatHighlightClock(highlight.timestampSeconds)}`
    : ` at ${formatHighlightClock(highlight.timestampSeconds)}`;
  return note
    ? `GiinMeet highlight${where}: ${note} ${buildHighlightLink(highlight.id)}`
    : `GiinMeet highlight${where}. ${buildHighlightLink(highlight.id)}`;
};

/** WhatsApp share: a wa.me link with the highlight text. It opens
 *  WhatsApp in a new tab; the user picks the chat there. */
export const buildWhatsAppShareUrl = (highlight: MeetingHighlight): string =>
  `https://wa.me/?text=${encodeURIComponent(buildHighlightShareText(highlight))}`;

/** TikTok has no upload API without keys, so there is no direct post.
 *  The caption is copied and the user posts from the TikTok app. */
export const buildTikTokCaption = (highlight: MeetingHighlight): string => {
  const note = (highlight.note || '').trim();
  const base = note || 'A moment from our GiinMeet meeting';
  return `${base} ${buildHighlightLink(highlight.id)} #GiinMeet`;
};

export const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch (e2) {
      return false;
    }
  }
};
