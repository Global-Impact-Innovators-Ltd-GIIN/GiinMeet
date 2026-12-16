// Join input parser (Suku, 2026-12-11): the dashboard Join box must
// accept every GiinMeet link form a person can copy, not only the old
// long invite link. Personal room handle links, short abc-defg-hij
// code links, old long links, /s/ links, bare handles and bare codes,
// with or without https, trailing slash or query, all parse here.
// Resolution (handle to meeting, code to meeting) stays server-side.
import { MEETING_CODE_RE } from './meetingCode';

export type ParsedJoinInput =
  | { kind: 'meetingId'; value: string; passcode: string | null }
  | { kind: 'meetingCode'; value: string; passcode: string | null }
  | { kind: 'shortCode'; value: string; passcode: string | null }
  | { kind: 'handle'; value: string; rawSegment: string; passcode: string | null }
  | { kind: 'callCode'; value: string; passcode: string | null }
  | { kind: 'interview'; value: string; token: string; passcode: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,28}[a-z0-9]$/;
const SHORT_CODE_RE = /^[A-Za-z0-9_-]{6,16}$/;
const RESERVED = new Set(['superadmin', 'api', 'dashboard', 'join', 'room', 'login', 'signup', 's', 'meeting', 'call']);

export function parseJoinInput(raw: string): ParsedJoinInput | null {
  let input = (raw || '').trim().replace(/^["'<]+|["'>]+$/g, '').trim();
  if (!input) return null;
  // Pasted invite text: take the token that looks like a link or code.
  if (/\s/.test(input)) {
    const token = input.split(/\s+/).find((part) =>
      /giinmeet|nimdaukus|\/|\?id=|[a-z]{3}-[a-z]{4}-[a-z]{3}/i.test(part),
    );
    if (token) input = token.replace(/[.,;]+$/, '');
  }

  const passcodeMatch = input.match(/[?&]passcode=([A-Za-z0-9]+)/i);
  // Labelled passcode in pasted invite text, or a code written beside
  // the meeting ID, counts too. A passcode alone still returns null
  // below, because it cannot identify a meeting.
  const labelledPasscode = input.match(/passcode\s*[:#]?\s*([A-Za-z0-9]{4,12})/i);
  const besidePasscode = input.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[\s,]+([A-Za-z0-9]{4,12})\b/i);
  const passcode = passcodeMatch ? passcodeMatch[1]
    : labelledPasscode ? labelledPasscode[1]
    : besidePasscode ? besidePasscode[1] : null;

  // Interview invite link: pre-room route with its own token.
  const interviewMatch = input.match(/[?&]interview=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  const tokenMatch = input.match(/[?&]token=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (interviewMatch && tokenMatch) {
    return { kind: 'interview', value: interviewMatch[1].toLowerCase(), token: tokenMatch[1].toLowerCase(), passcode: null };
  }
  // Meeting ID written without hyphens.
  const bareHex = input.replace(/[^0-9a-f]/gi, '');
  if (/^[0-9a-f]{32}$/i.test(input.trim()) && bareHex.length === 32) {
    const h = bareHex.toLowerCase();
    return { kind: 'meetingId', value: `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`, passcode };
  }

  const idMatch = input.match(/[?&]id=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (idMatch) return { kind: 'meetingId', value: idMatch[1].toLowerCase(), passcode };
  if (UUID_RE.test(input)) return { kind: 'meetingId', value: input.toLowerCase(), passcode };

  // Reduce any link form to its path segments: strip protocol, host,
  // hash route marker, query and trailing slash.
  let path = input.replace(/^https?:\/\//i, '');
  const hashAt = path.indexOf('#');
  if (hashAt >= 0) path = path.slice(hashAt + 1);
  path = path.split('?')[0];
  let segments = path.split('/').map((s) => {
    try { return decodeURIComponent(s).trim(); } catch { return s.trim(); }
  }).filter(Boolean);
  // Drop a leading host segment (giinmeet.nimdaukus.com, localhost:3000).
  if (segments.length > 1 && (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(segments[0]) || /^localhost(:\d+)?$/i.test(segments[0]))) {
    segments = segments.slice(1);
  }
  if (!segments.length) return null;

  const [first, second] = segments;
  const firstLower = first.toLowerCase();

  if (segments.length >= 2 && second) {
    if (firstLower === 's' && SHORT_CODE_RE.test(second)) {
      return { kind: 'shortCode', value: second, passcode };
    }
    if (firstLower === 'room' && HANDLE_RE.test(second.toLowerCase())) {
      return { kind: 'handle', value: second.toLowerCase(), rawSegment: second, passcode };
    }
    if (firstLower === 'call' && SHORT_CODE_RE.test(second)) {
      return { kind: 'callCode', value: second.toLowerCase(), passcode };
    }
    if ((firstLower === 'join' || firstLower === 'meeting') && UUID_RE.test(second)) {
      return { kind: 'meetingId', value: second.toLowerCase(), passcode };
    }
    // Unknown multi-segment path: a meeting code may still sit in it.
    const codeInPath = segments.find((s) => MEETING_CODE_RE.test(s.toLowerCase()));
    if (codeInPath) return { kind: 'meetingCode', value: codeInPath.toLowerCase(), passcode };
    return null;
  }

  const segment = first.replace(/[.,;]+$/, '');
  const lower = segment.toLowerCase();
  if (UUID_RE.test(segment)) return { kind: 'meetingId', value: lower, passcode };
  if (MEETING_CODE_RE.test(lower)) return { kind: 'meetingCode', value: lower, passcode };
  if (RESERVED.has(lower)) return null;
  // One segment is a personal handle, or an old bare short code.
  // The caller resolves the handle server-side first, then falls
  // back to the short-code lookup with the raw segment.
  if (HANDLE_RE.test(lower) || SHORT_CODE_RE.test(segment)) {
    return { kind: 'handle', value: lower, rawSegment: segment, passcode };
  }
  return null;
}
