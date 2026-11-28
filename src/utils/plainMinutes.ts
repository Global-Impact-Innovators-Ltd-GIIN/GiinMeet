// Phase 6 (D8), plain meeting minutes, built only from the transcript.
//
// No AI, no key, no rewriting. Every line in the minutes is a quoted
// line from the saved transcript, with the speaker and the time it was
// said. Sections are mechanical time blocks (opening, discussion,
// closing), never a summary of what a section "was about". Decisions
// are listed only when a transcript line states one in plain words
// (see DECISION_PATTERNS); a decision that was made but never said in
// those words is NOT listed, and the minutes say so plainly. If the
// transcript is empty there are no minutes, only an honest note.
//
// Pure functions only, no React, no network, so the server route that
// stores the minutes and the dashboard panel that shows them build
// exactly the same text.

export interface TranscriptLine {
  name: string;
  text: string;
  time: string;
}

export interface MinutesSection {
  title: string;
  lines: TranscriptLine[];
}

export interface MinutesDecision {
  speaker: string;
  time: string;
  text: string;
}

export interface PlainMinutes {
  sourceLineCount: number;
  generatedAt: string;
  speakers: { name: string; lines: number }[];
  sections: MinutesSection[];
  decisions: MinutesDecision[];
  keyLines: TranscriptLine[];
  minutesText: string;
}

// A line counts as a stated decision only when it uses one of these
// plain phrases. The match is on the speaker's own words, and the
// minutes quote the whole line, never a shortened version of it.
const DECISION_PATTERNS: RegExp[] = [
  /\bwe decided\b/i,
  /\bwe have decided\b/i,
  /\bdecision is\b/i,
  /\bit is decided\b/i,
  /\bwe agreed\b/i,
  /\bwe have agreed\b/i,
  /\bagreed that\b/i,
  /\bwe will go with\b/i,
  /\blet'?s go with\b/i,
  /\bwe chose\b/i,
  /\bwe choose\b/i,
  /\bfinal decision\b/i,
  /\bnous avons d[ée]cid[ée]\b/i,
  /\bon a d[ée]cid[ée]\b/i,
  /\bnous sommes d'accord\b/i,
  /\bon choisit\b/i,
];

export function isDecisionLine(text: string): boolean {
  return DECISION_PATTERNS.some((re) => re.test(text));
}

function timeRange(lines: TranscriptLine[]): string {
  const first = lines[0]?.time || '';
  const last = lines[lines.length - 1]?.time || '';
  if (first && last && first !== last) return ` (${first} to ${last})`;
  if (first) return ` (${first})`;
  return '';
}

function buildSections(lines: TranscriptLine[]): MinutesSection[] {
  if (lines.length === 0) return [];
  if (lines.length <= 8) {
    return [{ title: `Whole meeting${timeRange(lines)}`, lines }];
  }
  const quarter = Math.max(1, Math.floor(lines.length / 4));
  const opening = lines.slice(0, quarter);
  const closing = lines.slice(lines.length - quarter);
  const discussion = lines.slice(quarter, lines.length - quarter);
  const sections: MinutesSection[] = [
    { title: `Opening${timeRange(opening)}`, lines: opening },
    { title: `Discussion${timeRange(discussion)}`, lines: discussion },
    { title: `Closing${timeRange(closing)}`, lines: closing },
  ];
  return sections.filter((s) => s.lines.length > 0);
}

export function buildPlainMinutes(lines: TranscriptLine[]): PlainMinutes {
  const clean: TranscriptLine[] = lines
    .filter((l) => l && typeof l.text === 'string' && l.text.trim().length > 0)
    .map((l) => ({
      name: typeof l.name === 'string' && l.name.trim() ? l.name.slice(0, 120) : 'Guest',
      text: String(l.text).slice(0, 2000),
      time: typeof l.time === 'string' ? l.time.slice(0, 16) : '',
    }));
  const generatedAt = new Date().toISOString();
  const speakerCounts = new Map<string, number>();
  for (const l of clean) speakerCounts.set(l.name, (speakerCounts.get(l.name) || 0) + 1);
  const speakers = [...speakerCounts.entries()]
    .map(([name, count]) => ({ name, lines: count }))
    .sort((a, b) => b.lines - a.lines);
  const decisions: MinutesDecision[] = clean
    .filter((l) => isDecisionLine(l.text))
    .map((l) => ({ speaker: l.name, time: l.time, text: l.text }));
  const keyLines: TranscriptLine[] = clean.filter((l) => l.text.trim().endsWith('?')).slice(0, 10);
  const sections = buildSections(clean);

  const out: string[] = [];
  out.push('Meeting minutes (plain version)');
  out.push('');
  out.push(
    'Source: these minutes were built only from the saved transcript of this meeting. ' +
      'No AI was used, nothing was added, and nothing was rewritten. ' +
      'Every line below is a direct quote from the transcript, with the speaker and the time it was said.',
  );
  out.push(`Transcript lines used: ${clean.length}. Generated: ${generatedAt}.`);
  out.push('');
  if (clean.length === 0) {
    out.push('There is no saved transcript for this meeting, so there are no minutes to write. ' +
      'Minutes appear here once captions were on and the transcript was saved at the end of the meeting.');
    return {
      sourceLineCount: 0,
      generatedAt,
      speakers: [],
      sections: [],
      decisions: [],
      keyLines: [],
      minutesText: out.join('\n'),
    };
  }
  out.push(`People who spoke: ${speakers.map((s) => `${s.name} (${s.lines})`).join(', ')}.`);
  out.push('');
  for (const section of sections) {
    out.push(section.title);
    for (const l of section.lines) {
      out.push(`${l.name}${l.time ? ` (${l.time})` : ''}: ${l.text}`);
    }
    out.push('');
  }
  out.push('Decisions stated in the meeting');
  if (decisions.length === 0) {
    out.push(
      'No decision was stated in the transcript. ' +
        'Only lines that state a decision in plain words are listed here, so a decision that was ' +
        'made but never said in those words does not appear. Check the transcript above before ' +
        'treating this as a full record of decisions.',
    );
  } else {
    for (const d of decisions) {
      out.push(`- ${d.speaker}${d.time ? ` (${d.time})` : ''}: ${d.text}`);
    }
    out.push(
      'These are exact quotes from the transcript, not summaries. ' +
        'If a decision was made but not said in these words, it is not listed here.',
    );
  }
  out.push('');
  out.push('Questions asked (exact words from the transcript)');
  if (keyLines.length === 0) {
    out.push('No question was asked in the transcript.');
  } else {
    for (const l of keyLines) {
      out.push(`- ${l.name}${l.time ? ` (${l.time})` : ''}: ${l.text}`);
    }
  }
  return {
    sourceLineCount: clean.length,
    generatedAt,
    speakers,
    sections,
    decisions,
    keyLines,
    minutesText: out.join('\n'),
  };
}
