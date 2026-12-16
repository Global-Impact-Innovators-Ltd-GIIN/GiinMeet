// Talk-time balance for a meeting, worked out from the saved transcript.
//
// This is an ESTIMATE of who had the floor, not a stopwatch. The captions
// record what each person said but not how long it took, so speaking time
// is taken from the number of words at a typical pace of 150 words a minute.
// Anyone who never spoke, or whose speech was not captioned, does not
// appear. The wording on screen must say so, and must stay neutral: the
// point is that quiet voices get noticed, not that anyone is scored.
import type { TableExportData } from './tableExport';

export const WORDS_PER_SECOND = 2.5; // 150 words a minute
export const MIN_WORDS_FOR_REPORT = 20;
export const DOMINANT_SHARE = 60; // one voice over 60 percent of the words

export interface TranscriptLineLike {
  name?: string | null;
  text?: string | null;
}

export interface TalkTimeRow {
  name: string;
  lines: number;
  words: number;
  seconds: number;
  sharePct: number;
}

export interface TalkTimeReport {
  rows: TalkTimeRow[];
  speakerCount: number;
  totalWords: number;
  totalSeconds: number;
  // False when too little was said to read anything into the shares.
  enoughData: boolean;
  // One voice took most of the time (only with two or more speakers).
  dominated: boolean;
  // People who had far less than an even share (three or more speakers).
  quiet: string[];
}

export function countWords(text: string): number {
  if (!text) return 0;
  let n = 0;
  for (const token of text.split(/\s+/)) {
    if (/[\p{L}\p{N}]/u.test(token)) n++;
  }
  return n;
}

const cleanName = (raw: unknown): string => {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  return s || 'Unknown speaker';
};

// Whole-number shares that add up to exactly 100 (largest remainder).
function wholeShares(words: number[], total: number): number[] {
  if (total <= 0) return words.map(() => 0);
  const raw = words.map((w) => (w / total) * 100);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (left <= 0) break;
    floors[o.i]++;
    left--;
  }
  return floors;
}

export function talkTimeReport(lines: TranscriptLineLike[] | null | undefined): TalkTimeReport {
  const by = new Map<string, { name: string; lines: number; words: number }>();
  for (const line of Array.isArray(lines) ? lines : []) {
    const words = countWords(typeof line?.text === 'string' ? line.text : '');
    if (words === 0) continue;
    const name = cleanName(line?.name);
    const key = name.toLowerCase();
    const row = by.get(key) || { name, lines: 0, words: 0 };
    row.lines++;
    row.words += words;
    by.set(key, row);
  }
  const speakers = [...by.values()].sort((a, b) => b.words - a.words || a.name.localeCompare(b.name));
  const totalWords = speakers.reduce((a, r) => a + r.words, 0);
  const shares = wholeShares(speakers.map((r) => r.words), totalWords);
  const rows: TalkTimeRow[] = speakers.map((r, i) => ({
    name: r.name,
    lines: r.lines,
    words: r.words,
    seconds: Math.round(r.words / WORDS_PER_SECOND),
    sharePct: shares[i],
  }));
  const enoughData = totalWords >= MIN_WORDS_FOR_REPORT;
  const n = rows.length;
  // The rules use the exact share, not the rounded one shown on screen, so
  // 60.4 percent counts as over 60 even though it is displayed as 60.
  const exact = (words: number): number => (totalWords > 0 ? (words / totalWords) * 100 : 0);
  const dominated = enoughData && n >= 2 && exact(rows[0].words) > DOMINANT_SHARE;
  const evenShare = n > 0 ? 100 / n : 0;
  const quiet = enoughData && n >= 3 ? rows.filter((r) => exact(r.words) < evenShare / 2).map((r) => r.name) : [];
  return {
    rows,
    speakerCount: n,
    totalWords,
    totalSeconds: rows.reduce((a, r) => a + r.seconds, 0),
    enoughData,
    dominated,
    quiet,
  };
}

// What the meeting record reply means. Only a successful reply (ok true) with
// no saved lines says "no transcript". Any failure, such as FORBIDDEN,
// UNAUTHORIZED, NOT_FOUND, a server error or no reply at all, is an error the
// person can retry, so it is never shown as a false "No transcript was saved".
export type TranscriptRecordResult =
  | { kind: 'lines'; lines: TranscriptLineLike[] }
  | { kind: 'none' }
  | { kind: 'error' };

export function classifyTranscriptRecord(rec: any): TranscriptRecordResult {
  if (!rec || typeof rec !== 'object' || rec.error || rec.ok !== true) return { kind: 'error' };
  const lines = rec.transcript && rec.transcript.lines;
  if (Array.isArray(lines) && lines.length > 0) return { kind: 'lines', lines };
  return { kind: 'none' };
}

// "45 s", "3 min", "3 min 20 s".
export function formatSpeakingTime(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0;
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r === 0 ? m + ' min' : m + ' min ' + r + ' s';
}

// Same table shape the other downloads use (PDF, Word, Excel).
export function talkTimeTable(report: TalkTimeReport, meta: { meetingTitle: string; meetingId: string; dateLabel: string }): TableExportData {
  return {
    title: 'Talk-time balance, ' + meta.meetingTitle,
    subtitle: meta.dateLabel + ' · estimated from the captions, about 150 words a minute',
    headers: ['Speaker', 'Lines', 'Words', 'Estimated speaking time', 'Share'],
    rows: report.rows.map((r) => [r.name, r.lines, r.words, formatSpeakingTime(r.seconds), r.sharePct + '%']),
    filenameBase: 'giinmeet-talktime-' + String(meta.meetingId).slice(0, 8),
  };
}
