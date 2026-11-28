// Phase 5 (C8): live transcript with flag markers, shared by the
// interviewer panel (live) and the post-interview report (stored).
//
// A flag marker sits exactly where the flag happened in the
// transcript: before the first line spoken at or after the flag's
// time, so a reviewer reads what was said at that moment instead of
// guessing. Each marker shows the flag type, severity, time and, when
// known, the question that was live (C1 pin).
//
// Time honesty: a line is placed by its exact timestamp (`at`, ISO)
// when one was stored. Live room lines only carry a display time
// ("14:32"), so those are placed by the minute, and the note under
// the transcript says so. A stored transcript with no per-line times
// (plain text) cannot be aligned line by line: the transcript is
// shown as written and the flags are listed below it with their
// times, instead of markers being guessed into the wrong place.
import React, { useMemo } from 'react';
import { Flag } from 'lucide-react';
import { t } from '../i18n';

export interface TranscriptLine {
  name?: string;
  text: string;
  time?: string;
  at?: string | null;
}

export interface FlagMarker {
  occurredAt: string;
  type: string;
  severity: string;
  detail?: string;
  questionLabel?: string | null;
}

function lineTimeMs(line: TranscriptLine): number | null {
  if (line.at) {
    const ms = new Date(line.at).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  if (line.time) {
    const m = line.time.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (m) {
      let hour = parseInt(m[1], 10);
      const minute = parseInt(m[2], 10);
      const second = m[3] ? parseInt(m[3], 10) : 0;
      const ampm = (m[4] || '').toLowerCase();
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      const d = new Date();
      d.setHours(hour, minute, second, 0);
      return d.getTime();
    }
  }
  return null;
}

function flagTimeMs(flag: FlagMarker): number | null {
  const ms = new Date(flag.occurredAt).getTime();
  return Number.isNaN(ms) ? null : ms;
}

// A stored transcript is either timed lines (JSON, written by the
// transcript-save action) or plain text. Returns null for plain
// text, so the caller renders it without guessed markers.
export function parseStoredTranscript(raw: string): TranscriptLine[] | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return null;
    const lines = parsed
      .filter((l: any) => l && typeof l.text === 'string' && l.text.trim())
      .map((l: any) => ({
        name: typeof l.name === 'string' ? l.name : undefined,
        text: l.text,
        time: typeof l.time === 'string' ? l.time : undefined,
        at: typeof l.at === 'string' ? l.at : null,
      }));
    return lines.length > 0 ? lines : null;
  } catch (e) {
    return null;
  }
}

type Row =
  | { kind: 'line'; key: string; line: TranscriptLine }
  | { kind: 'flag'; key: string; flag: FlagMarker };

export const InterviewTranscriptWithFlags: React.FC<{
  lines: TranscriptLine[];
  flags: FlagMarker[];
  emptyText?: string;
}> = ({ lines, flags, emptyText }) => {
  const { rows, timed, flagsAfterEnd } = useMemo(() => {
    const orderedFlags = [...flags].sort((a, b) => {
      const am = flagTimeMs(a);
      const bm = flagTimeMs(b);
      if (am === null && bm === null) return 0;
      if (am === null) return 1;
      if (bm === null) return -1;
      return am - bm;
    });
    const timedLines = lines.map((line, i) => ({ line, ms: lineTimeMs(line), index: i }));
    const hasTimes = timedLines.some((l) => l.ms !== null);
    if (!hasTimes) {
      return { rows: lines.map((line, i) => ({ kind: 'line' as const, key: `line-${i}`, line })), timed: false, flagsAfterEnd: orderedFlags };
    }
    const rows: Row[] = [];
    let flagIdx = 0;
    const placeFlagsBefore = (lineMs: number | null) => {
      while (flagIdx < orderedFlags.length) {
        const fms = flagTimeMs(orderedFlags[flagIdx]);
        if (fms === null) break;
        if (lineMs !== null && fms > lineMs) break;
        rows.push({ kind: 'flag', key: `flag-${flagIdx}`, flag: orderedFlags[flagIdx] });
        flagIdx += 1;
      }
    };
    for (const { line, ms } of timedLines) {
      placeFlagsBefore(ms);
      rows.push({ kind: 'line', key: `line-${line.text.slice(0, 24)}-${rows.length}`, line });
    }
    const remaining: FlagMarker[] = [];
    while (flagIdx < orderedFlags.length) {
      remaining.push(orderedFlags[flagIdx]);
      flagIdx += 1;
    }
    for (const f of remaining) rows.push({ kind: 'flag', key: `flag-end-${f.occurredAt}-${f.type}`, flag: f });
    return { rows, timed: true, flagsAfterEnd: [] as FlagMarker[] };
  }, [lines, flags]);

  if (lines.length === 0) {
    return <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{emptyText || t('interview.no_transcript_captured')}</p>;
  }

  const severityColor = (s: string) => (s === 'high' ? '#EF4444' : s === 'medium' ? '#D97706' : '#6B7280');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '320px', overflowY: 'auto', padding: '0.75rem', border: '1px solid var(--border-color)', borderRadius: '8px' }}>
        {rows.map((row) => {
          if (row.kind === 'line') {
            const l = row.line;
            return (
              <div key={row.key} style={{ fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.55 }}>
                <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginRight: '0.5rem', whiteSpace: 'nowrap' }}>
                  {l.at ? new Date(l.at).toLocaleTimeString() : l.time || ''}
                </span>
                {l.name ? <strong>{l.name}: </strong> : null}
                {l.text}
              </div>
            );
          }
          const f = row.flag;
          return (
            <div
              key={row.key}
              role="note"
              aria-label={t('interview.flag_marker', { v1: f.type, v2: new Date(f.occurredAt).toLocaleTimeString() })}
              style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', padding: '0.5rem 0.6rem', borderLeft: `3px solid ${severityColor(f.severity)}`, backgroundColor: 'rgba(239, 68, 68, 0.06)', borderRadius: '0 6px 6px 0', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45 }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, color: severityColor(f.severity) }}>
                <Flag size={13} /> {t('interview.flag')}: {f.detail || f.type} ({f.severity})
                <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>{new Date(f.occurredAt).toLocaleTimeString()}</span>
              </span>
              {f.questionLabel && <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{f.questionLabel}</span>}
            </div>
          );
        })}
      </div>
      {timed && flags.length > 0 && (
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('interview.flag_markers_note')}</span>
      )}
      {!timed && flagsAfterEnd.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.5rem' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>{t('interview.flags_during_this_interview')}</span>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('interview.transcript_has_no_line_times')}</span>
          {flagsAfterEnd.map((f, i) => (
            <div key={i} style={{ display: 'flex', gap: '0.6rem', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
              <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{new Date(f.occurredAt).toLocaleTimeString()}</span>
              <span style={{ fontWeight: 700, color: severityColor(f.severity), whiteSpace: 'nowrap' }}>{f.severity}</span>
              <span>{f.detail || f.type}{f.questionLabel ? ` (${f.questionLabel})` : ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
