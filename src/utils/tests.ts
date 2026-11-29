// GiinMeet Online Tests (parity build, Wave A) — pure logic, no React.
// Types, per-candidate paper generation, auto-grading, integrity
// summaries, import parsing and CSV export. Everything here is
// deterministic and unit-testable without a browser or a database.
//
// HONEST LIMITS, written into the product copy as well:
// - A web page cannot truly block the browser or OS screenshot and
//   screen-recording keys, so a screenshot attempt is detected where
//   the browser allows it, shown as blocked, and recorded as a flag.
// - A web page cannot force-close the user's other apps or tabs, so
//   the environment check asks the student to close them, records
//   their confirmation, and flags anything still detected. It never
//   claims a close it did not perform.
// - There is no face-recognition model in the app, so the face check
//   captures a start photo for the host to compare with the registered
//   photo. It never claims an automatic match.

export type QuestionType =
  | 'mcq'
  | 'true_false'
  | 'short_answer'
  | 'essay'
  | 'matching'
  | 'fill_blank'
  | 'code'
  | 'file_upload';

export const QUESTION_TYPES: { value: QuestionType; labelKey: string }[] = [
  { value: 'mcq', labelKey: 'tests.qtype_mcq' },
  { value: 'true_false', labelKey: 'tests.qtype_true_false' },
  { value: 'short_answer', labelKey: 'tests.qtype_short_answer' },
  { value: 'essay', labelKey: 'tests.qtype_essay' },
  { value: 'matching', labelKey: 'tests.qtype_matching' },
  { value: 'fill_blank', labelKey: 'tests.qtype_fill_blank' },
  { value: 'code', labelKey: 'tests.qtype_code' },
  { value: 'file_upload', labelKey: 'tests.qtype_file_upload' },
];

export interface TestQuestion {
  id: string;
  text: string;
  type: QuestionType;
  marks: number;
  category: string;
  topic: string;
  section: string;
  options?: string[];
  correctIndex?: number;
  correctBoolean?: boolean;
  correctText?: string;
  pairs?: { left: string; right: string }[];
  blanks?: string[];
  codeLanguage?: string;
  expectedKeywords?: string[];
  explanation?: string;
  rubric?: string;
  fileTypes?: string;
}

export interface RubricLevel {
  label: string;
  points: number;
  description: string;
}

export type TestTemplateKind = 'class_test' | 'entrance_exam' | 'certification' | 'job_screening';
export type TestKind = 'class' | 'company';
export type ReleaseMode = 'instant' | 'held';
export type ShowAnswersMode = 'never' | 'after_submit' | 'after_release';
export type RetakeCounts = 'highest' | 'latest';

export interface TestDef {
  id: string;
  title: string;
  subject: string;
  description: string;
  instructions: string;
  kind: TestKind;
  template: TestTemplateKind;
  lessonLink: string;
  timeLimitMinutes: number;
  perQuestionSeconds: number;
  passMark: number;
  randomiseQuestions: boolean;
  randomiseOptions: boolean;
  drawFromBank: boolean;
  drawCount: number;
  opensAt: string;
  closesAt: string;
  attemptsAllowed: number;
  allowFlag: boolean;
  allowCalculator: boolean;
  allowNotepad: boolean;
  allowScratch: boolean;
  showReviewBeforeSubmit: boolean;
  allowResume: boolean;
  largeTextDefault: boolean;
  extraTimeMinutes: number;
  releaseMode: ReleaseMode;
  showAnswers: ShowAnswersMode;
  practice: boolean;
  feeCents: number;
  currency: string;
  certificateOn: boolean;
  seats: number;
  passcode: string;
  linkExpiry: string;
  retakeMax: number;
  retakeWaitHours: number;
  retakeCounts: RetakeCounts;
  status: 'draft' | 'published' | 'closed';
  createdBy: string;
  createdAt: string;
  questionIds: string[];
}

export type FlagKind =
  | 'tab_switch'
  | 'fullscreen_exit'
  | 'screenshot_attempt'
  | 'copy_paste'
  | 'right_click'
  | 'camera_off'
  | 'mic_off'
  | 'second_screen'
  | 'extra_window'
  | 'ai_detected'
  | 'time_away'
  | 'face_check'
  | 'paste_code';

export type FlagSeverity = 'low' | 'medium' | 'high';

export interface TestFlag {
  id: string;
  kind: FlagKind;
  severity: FlagSeverity;
  at: string;
  detail: string;
  awaySeconds?: number;
}

export interface TestAttempt {
  id: string;
  testId: string;
  paperId: string;
  candidateName: string;
  candidateEmail: string;
  token: string;
  status: 'in_progress' | 'submitted' | 'graded' | 'reopened';
  startedAt: string;
  submittedAt: string | null;
  endsAt: string;
  extraTimeMinutes: number;
  paper: TestQuestion[];
  answers: Record<string, unknown>;
  flagged: string[];
  flags: TestFlag[];
  timeAwaySeconds: number;
  autoScore: number | null;
  manualScore: number | null;
  totalScore: number | null;
  passed: boolean | null;
  released: boolean;
  startPhoto: string | null;
  faceCheckNote: string;
  resumedCount: number;
  largeText: boolean;
  // Paid tests: until a provider is connected every payment is a
  // reservation, never money received. The host grants access by hand.
  paymentStatus: 'free' | 'reserved' | 'paid' | 'host_granted';
  sectionScores: Record<string, { earned: number; possible: number }>;
}

export interface TestInvitation {
  id: string;
  testId: string;
  name: string;
  email: string;
  token: string;
  linkExpiry: string;
  sentAt: string | null;
  openedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  status: 'pending' | 'sent' | 'opened' | 'started' | 'finished' | 'failed';
  mailError: string;
}

export interface TestCertificate {
  id: string;
  code: string;
  testId: string;
  attemptId: string;
  candidateName: string;
  candidateEmail: string;
  testTitle: string;
  scorePercent: number;
  issuedAt: string;
  emailed: boolean;
}

export interface TestMessage {
  id: string;
  testId: string;
  attemptId: string;
  fromHost: boolean;
  text: string;
  at: string;
}

export const TEST_TEMPLATES: { kind: TestTemplateKind; defaults: Partial<TestDef> }[] = [
  {
    kind: 'class_test',
    defaults: {
      timeLimitMinutes: 45, perQuestionSeconds: 0, passMark: 50, attemptsAllowed: 1,
      allowFlag: true, allowCalculator: true, allowNotepad: true, allowScratch: true,
      showReviewBeforeSubmit: true, allowResume: true, releaseMode: 'instant',
      showAnswers: 'after_submit', practice: false, retakeMax: 1, retakeWaitHours: 24, retakeCounts: 'highest',
    },
  },
  {
    kind: 'entrance_exam',
    defaults: {
      timeLimitMinutes: 90, perQuestionSeconds: 0, passMark: 60, attemptsAllowed: 1,
      allowFlag: true, allowCalculator: false, allowNotepad: true, allowScratch: true,
      showReviewBeforeSubmit: true, allowResume: false, releaseMode: 'held',
      showAnswers: 'after_release', practice: false, retakeMax: 0, retakeWaitHours: 0, retakeCounts: 'latest',
    },
  },
  {
    kind: 'certification',
    defaults: {
      timeLimitMinutes: 120, perQuestionSeconds: 0, passMark: 70, attemptsAllowed: 2,
      allowFlag: true, allowCalculator: true, allowNotepad: false, allowScratch: true,
      showReviewBeforeSubmit: true, allowResume: false, releaseMode: 'held',
      showAnswers: 'after_release', practice: false, retakeMax: 2, retakeWaitHours: 72, retakeCounts: 'highest',
    },
  },
  {
    kind: 'job_screening',
    defaults: {
      timeLimitMinutes: 60, perQuestionSeconds: 90, passMark: 65, attemptsAllowed: 1,
      allowFlag: false, allowCalculator: true, allowNotepad: false, allowScratch: true,
      showReviewBeforeSubmit: false, allowResume: false, releaseMode: 'held',
      showAnswers: 'never', practice: false, retakeMax: 0, retakeWaitHours: 0, retakeCounts: 'latest',
    },
  },
];

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function newPaperId(): string {
  const year = new Date().getFullYear();
  const num = String(Math.floor(1000 + Math.random() * 9000));
  const letter = String.fromCharCode(65 + Math.floor(Math.random() * 26));
  return `GM-${year}-${num}-${letter}`;
}

export function newCertificateCode(): string {
  const year = new Date().getFullYear();
  return `GM-CERT-${year}-${String(Math.floor(1000 + Math.random() * 9000))}`;
}

export function newPasscode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '0123456789';
  let out = '';
  for (let i = 0; i < 3; i++) out += letters[Math.floor(Math.random() * letters.length)];
  out += '-';
  for (let i = 0; i < 4; i++) out += digits[Math.floor(Math.random() * digits.length)];
  return out;
}

// Seeded random: the same seed always draws the same paper, a
// different seed draws a different one. The seed comes from the
// candidate's attempt token, so no two candidates share a paper.
export function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function shuffleWith<T>(items: T[], rand: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

// Draw one candidate's paper: pick questions from the bank (or the
// test's own list), shuffle question order and shuffle MCQ options
// per candidate, remapping the correct index. The returned paper is
// a snapshot stored on the attempt, so grading never drifts.
export function drawPaper(test: TestDef, bank: TestQuestion[], seed: string): TestQuestion[] {
  const rand = seededRandom(seed + '::' + test.id);
  let pool: TestQuestion[];
  if (test.drawFromBank) {
    pool = bank.filter((q) => test.questionIds.length === 0 || test.questionIds.includes(q.id));
    if (pool.length === 0) pool = bank;
    pool = shuffleWith(pool, rand).slice(0, Math.max(1, test.drawCount || pool.length));
  } else {
    pool = test.questionIds
      .map((id) => bank.find((q) => q.id === id))
      .filter((q): q is TestQuestion => !!q);
  }
  const ordered = test.randomiseQuestions ? shuffleWith(pool, rand) : [...pool];
  return ordered.map((q) => {
    if (q.type === 'mcq' && test.randomiseOptions && q.options && q.options.length > 1) {
      const indexed = q.options.map((text, idx) => ({ text, idx }));
      const shuffled = shuffleWith(indexed, rand);
      return {
        ...q,
        options: shuffled.map((o) => o.text),
        correctIndex: shuffled.findIndex((o) => o.idx === q.correctIndex),
      };
    }
    if (q.type === 'matching' && q.pairs && test.randomiseOptions) {
      return { ...q, pairs: shuffleWith(q.pairs, rand) };
    }
    return { ...q };
  });
}

export function totalMarks(questions: TestQuestion[]): number {
  return questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0);
}

function normText(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

// Auto-grade one question. Returns { earned, autoGraded }. Short
// answers, essays, code without keywords and file uploads are never
// auto-graded: they go to the manual marking screen.
export function autoGradeQuestion(q: TestQuestion, answer: unknown): { earned: number; autoGraded: boolean } {
  if (q.type === 'mcq') {
    return { earned: Number(answer) === q.correctIndex ? q.marks : 0, autoGraded: true };
  }
  if (q.type === 'true_false') {
    return { earned: Boolean(answer) === Boolean(q.correctBoolean) ? q.marks : 0, autoGraded: true };
  }
  if (q.type === 'matching') {
    if (!q.pairs || !answer || typeof answer !== 'object') return { earned: 0, autoGraded: true };
    const given = answer as Record<string, string>;
    const per = q.marks / Math.max(1, q.pairs.length);
    let earned = 0;
    q.pairs.forEach((p, i) => {
      if (normText(given[String(i)] ?? given[p.left]) === normText(p.right)) earned += per;
    });
    return { earned: Math.round(earned * 100) / 100, autoGraded: true };
  }
  if (q.type === 'fill_blank') {
    const accepted = (q.blanks || []).map((b) => b.split('|').map((s) => normText(s)));
    const given = Array.isArray(answer) ? answer.map((a) => normText(a)) : [normText(answer)];
    if (accepted.length === 0) return { earned: 0, autoGraded: false };
    const per = q.marks / accepted.length;
    let earned = 0;
    accepted.forEach((alts, i) => {
      if (alts.includes(given[i] || '')) earned += per;
    });
    return { earned: Math.round(earned * 100) / 100, autoGraded: true };
  }
  if (q.type === 'code') {
    const keywords = (q.expectedKeywords || []).map((k) => normText(k)).filter(Boolean);
    if (keywords.length === 0) return { earned: 0, autoGraded: false };
    const code = normText(answer);
    const hit = keywords.every((k) => code.includes(k));
    if (!hit) return { earned: 0, autoGraded: false };
    return { earned: q.marks, autoGraded: true };
  }
  return { earned: 0, autoGraded: false };
}

export interface GradeResult {
  autoScore: number;
  needsManual: TestQuestion[];
  sectionScores: Record<string, { earned: number; possible: number }>;
  possible: number;
}

export function gradeAttempt(paper: TestQuestion[], answers: Record<string, unknown>): GradeResult {
  let autoScore = 0;
  const needsManual: TestQuestion[] = [];
  const sectionScores: Record<string, { earned: number; possible: number }> = {};
  for (const q of paper) {
    const sec = q.section || 'General';
    if (!sectionScores[sec]) sectionScores[sec] = { earned: 0, possible: 0 };
    sectionScores[sec].possible += q.marks;
    const r = autoGradeQuestion(q, answers[q.id]);
    if (r.autoGraded) {
      autoScore += r.earned;
      sectionScores[sec].earned += r.earned;
    } else {
      needsManual.push(q);
    }
  }
  return { autoScore, needsManual, sectionScores, possible: totalMarks(paper) };
}

export function scorePercent(earned: number, possible: number): number {
  if (!possible) return 0;
  return Math.round((earned / possible) * 100);
}

export function flagSeverity(kind: FlagKind): FlagSeverity {
  if (kind === 'screenshot_attempt' || kind === 'ai_detected' || kind === 'second_screen') return 'high';
  if (kind === 'tab_switch' || kind === 'fullscreen_exit' || kind === 'copy_paste' || kind === 'extra_window') return 'medium';
  return 'low';
}

export function totalTimeAway(flags: TestFlag[]): number {
  return flags.reduce((sum, f) => sum + (f.awaySeconds || 0), 0);
}

export function integritySummary(flags: TestFlag[]): { high: number; medium: number; low: number; total: number } {
  const out = { high: 0, medium: 0, low: 0, total: flags.length };
  for (const f of flags) out[f.severity] += 1;
  return out;
}

// Import questions from a pasted file: JSON array, or CSV rows
// type,text,options (| separated),correct,marks,category,topic,section
export function parseImportedQuestions(raw: string): { questions: TestQuestion[]; errors: string[] } {
  const questions: TestQuestion[] = [];
  const errors: string[] = [];
  const text = raw.trim();
  if (!text) return { questions, errors: ['Nothing to import. Paste questions or choose a file first.'] };
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : parsed.questions || [];
      arr.forEach((row: any, i: number) => {
        const q = rowToQuestion(row, i, errors);
        if (q) questions.push(q);
      });
      return { questions, errors };
    } catch (e: any) {
      errors.push('That file is not valid JSON: ' + String(e?.message || e));
      return { questions, errors };
    }
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const start = lines[0] && /^type/i.test(lines[0]) ? 1 : 0;
  lines.slice(start).forEach((line, i) => {
    const cells = splitCsvLine(line);
    if (cells.length < 3) {
      errors.push(`Line ${i + start + 1}: needs at least type, text and marks.`);
      return;
    }
    const row: any = {
      type: cells[0],
      text: cells[1],
      options: cells[2] || '',
      correct: cells[3] || '',
      marks: cells[4] || '1',
      category: cells[5] || 'General',
      topic: cells[6] || '',
      section: cells[7] || 'General',
    };
    const q = rowToQuestion(row, i, errors);
    if (q) questions.push(q);
  });
  return { questions, errors };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; } else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function rowToQuestion(row: any, i: number, errors: string[]): TestQuestion | null {
  const type = String(row.type || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const map: Record<string, QuestionType> = {
    mcq: 'mcq', multiple_choice: 'mcq', true_false: 'true_false', truefalse: 'true_false',
    short_answer: 'short_answer', short: 'short_answer', essay: 'essay',
    matching: 'matching', fill_blank: 'fill_blank', fill_in_the_blank: 'fill_blank',
    code: 'code', code_question: 'code', file_upload: 'file_upload', file: 'file_upload',
  };
  const resolved = map[type];
  if (!resolved) {
    errors.push(`Row ${i + 1}: unknown question type "${row.type}".`);
    return null;
  }
  const options: string[] = Array.isArray(row.options)
    ? (row.options as unknown[]).map((x: unknown) => String(x))
    : String(row.options || '').split('|').map((s: string) => s.trim()).filter(Boolean);
  const q: TestQuestion = {
    id: newId('q'),
    text: String(row.text || row.question || '').trim(),
    type: resolved,
    marks: Number(row.marks) || 1,
    category: String(row.category || 'General'),
    topic: String(row.topic || ''),
    section: String(row.section || 'General'),
    explanation: String(row.explanation || ''),
    rubric: String(row.rubric || ''),
  };
  if (!q.text) {
    errors.push(`Row ${i + 1}: the question text is empty.`);
    return null;
  }
  if (resolved === 'mcq') {
    const opts = options.length >= 2 ? options : ['Option A', 'Option B'];
    q.options = opts;
    const correct = String(row.correct ?? row.correctIndex ?? '').trim();
    const byLetter = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.indexOf(correct.toUpperCase());
    const ci = byLetter >= 0 && byLetter < opts.length
      ? byLetter
      : opts.findIndex((o: string) => normText(o) === normText(correct));
    q.correctIndex = ci < 0 ? 0 : ci;
  }
  if (resolved === 'true_false') {
    q.correctBoolean = ['true', 't', 'yes', '1'].includes(normText(row.correct));
  }
  if (resolved === 'matching') {
    const pairs = Array.isArray(row.pairs) ? row.pairs : String(row.correct || '').split('|').map((s) => s.trim()).filter(Boolean);
    q.pairs = pairs.map((p: any): { left: string; right: string } => {
      if (typeof p === 'object') return { left: String(p.left || ''), right: String(p.right || '') };
      const parts = String(p).split('=');
      return { left: (parts[0] || '').trim(), right: (parts[1] || '').trim() };
    }).filter((p: { left: string; right: string }) => p.left && p.right);
  }
  if (resolved === 'fill_blank') {
    q.blanks = String(row.correct || '').split('|').map((s) => s.trim()).filter(Boolean);
    q.correctText = String(row.correct || '');
  }
  if (resolved === 'short_answer' || resolved === 'essay') {
    q.correctText = String(row.correct || '');
  }
  if (resolved === 'code') {
    q.codeLanguage = String(row.codeLanguage || row.language || 'javascript');
    q.expectedKeywords = String(row.correct || '').split('|').map((s) => s.trim()).filter(Boolean);
  }
  return q;
}

export function resultsToCsv(rows: Record<string, string | number | null>[]): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v: string | number | null): string => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [headers.map(esc).join(',')];
  for (const r of rows) lines.push(headers.map((h) => esc(r[h] ?? '')).join(','));
  return lines.join('\n');
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function isTestOpen(test: TestDef, now: Date = new Date()): boolean {
  if (test.status !== 'published') return false;
  if (test.opensAt && new Date(test.opensAt) > now) return false;
  if (test.closesAt && new Date(test.closesAt) < now) return false;
  return true;
}

export function attemptsUsed(attempts: TestAttempt[], email: string, testId: string): number {
  return attempts.filter((a) => a.testId === testId && a.candidateEmail.toLowerCase() === email.toLowerCase()).length;
}

export function canRetake(test: TestDef, attempts: TestAttempt[], email: string): { ok: boolean; reason: string } {
  const mine = attempts
    .filter((a) => a.testId === test.id && a.candidateEmail.toLowerCase() === email.toLowerCase() && a.status !== 'in_progress')
    .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
  if (mine.length < test.attemptsAllowed) return { ok: true, reason: '' };
  if (mine.length === 0) return { ok: true, reason: '' };
  if (test.retakeMax <= 0) return { ok: false, reason: 'You have used all your attempts for this test.' };
  const retakes = mine.length - test.attemptsAllowed;
  if (retakes >= test.retakeMax) return { ok: false, reason: 'You have used all your retakes for this test.' };
  const last = mine[0];
  if (last.submittedAt && test.retakeWaitHours > 0) {
    const waitUntil = new Date(last.submittedAt).getTime() + test.retakeWaitHours * 3600 * 1000;
    if (Date.now() < waitUntil) {
      return { ok: false, reason: `You can retake this test after the waiting period ends on ${new Date(waitUntil).toLocaleString()}.` };
    }
  }
  return { ok: true, reason: '' };
}
