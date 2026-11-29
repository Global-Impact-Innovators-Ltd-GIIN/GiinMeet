// Parity Wave D, Learning (New 32 lessons, New 33 assignments).
//
// One shared store for the lesson library and assignments. The server
// routes (app/api/lessons, app/api/assignments) are the real home once
// giinmeet_parity_learning.sql has run in Supabase; until then every
// hub says so plainly and falls back to the on-device copy in
// localStorage, never pretending the server saved it. The seed rows
// are the three prototype lessons and the one prototype assignment, so
// the library is not empty on first open.

export interface LessonSlide {
  id: string;
  title: string;
  body: string;
}

export interface LessonFileItem {
  id: string;
  name: string;
  kind: string;
}

export interface LessonQuizQuestion {
  id: string;
  question: string;
  answer: string;
}

export interface Lesson {
  id: string;
  title: string;
  description: string;
  className: string;
  subject: string;
  kind: 'slides' | 'video' | 'mixed';
  videoUrl: string;
  videoMinutes: number;
  slides: LessonSlide[];
  notes: string;
  files: LessonFileItem[];
  release: 'now' | 'scheduled';
  releaseAt: string;
  prerequisiteId: string;
  completionRule: 'open-all' | 'watch-video' | 'pass-quiz';
  quiz: LessonQuizQuestion[];
  passMark: number;
  captionsLanguage: 'en' | 'fr' | 'rw' | 'auto';
  allowDownloads: boolean;
  certificateOnComplete: boolean;
  allowQuestions: boolean;
  createdAt: string;
  serverSaved: boolean;
}

export interface RubricCriterion {
  id: string;
  label: string;
  marks: number;
}

export interface Assignment {
  id: string;
  title: string;
  instructions: string;
  className: string;
  lessonId: string;
  dueAt: string;
  rubric: RubricCriterion[];
  handInFormat: 'any' | 'files' | 'photos' | 'text';
  attempts: 'once' | 'twice' | 'unlimited';
  markRelease: 'as-marked' | 'after-all' | 'manual';
  allowLate: boolean;
  latePenalty: 'none' | '10-day' | '25-day' | 'half-cap';
  similarityCheck: boolean;
  anonymousMarking: boolean;
  groupWork: boolean;
  reminders: boolean;
  maxFileMb: number;
  createdAt: string;
  serverSaved: boolean;
}

export interface AssignmentSubmission {
  id: string;
  assignmentId: string;
  studentName: string;
  submittedAt: string;
  format: string;
  pages: string;
  text: string;
  fileName: string;
  late: boolean;
  score: number | null;
  feedback: string;
}

export interface SubmissionScore {
  criterionId: string;
  marks: number;
}

const LESSONS_KEY = 'giin_lessons_v1';
const ASSIGNMENTS_KEY = 'giin_assignments_v1';
const SUBMISSIONS_KEY = 'giin_submissions_v1';
const PROGRESS_KEY = 'giin_lesson_progress_v1';
const SEEDED_KEY = 'giin_learning_seeded_v1';

export const newId = (): string => {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch (e) { /* fall through */ }
  return `local-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
};

const readList = <T,>(key: string): T[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch (e) {
    return [];
  }
};

const writeList = (key: string, list: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch (e) { /* storage unavailable: the in-memory copy still renders */ }
};

export const seedLearningStore = (): void => {
  try {
    if (localStorage.getItem(SEEDED_KEY)) return;
    if (readList<Lesson>(LESSONS_KEY).length > 0 || readList<Assignment>(ASSIGNMENTS_KEY).length > 0) {
      localStorage.setItem(SEEDED_KEY, '1');
      return;
    }
    const now = new Date().toISOString();
    const lessons: Lesson[] = [
      {
        id: 'seed-lesson-subnetting', title: 'IP addressing and subnetting', description: 'How a /24 network splits into subnets, and how to count hosts.',
        className: 'S4 Networking', subject: 'Networking', kind: 'slides', videoUrl: '', videoMinutes: 0,
        slides: [
          { id: 's1', title: 'What a /24 gives you', body: 'A /24 network gives us 256 addresses. The mask decides how they split.' },
          { id: 's2', title: 'Network and broadcast', body: 'The first address is the network, the last is the broadcast. Hosts are total addresses minus 2.' },
          { id: 's3', title: 'Worked example', body: '192.168.1.0 /26 gives 64 addresses: 62 hosts, network .0, broadcast .63.' },
        ],
        notes: 'Bring a calculator. Work every example on paper before checking the answer.',
        files: [{ id: 'f1', name: 'Subnetting worksheet.pdf', kind: 'PDF' }],
        release: 'now', releaseAt: '', prerequisiteId: '', completionRule: 'open-all', quiz: [], passMark: 60,
        captionsLanguage: 'auto', allowDownloads: true, certificateOnComplete: false, allowQuestions: true,
        createdAt: now, serverSaved: false,
      },
      {
        id: 'seed-lesson-switch', title: 'Switch setup walkthrough', description: 'Set up a switch from first boot: hostname, VLANs and access ports.',
        className: 'S4 Networking', subject: 'Networking', kind: 'video', videoUrl: '', videoMinutes: 11,
        slides: [
          { id: 's1', title: 'First boot', body: 'Connect the console cable, open the terminal, and answer the first setup questions.' },
          { id: 's2', title: 'VLAN 10', body: 'Create VLAN 10, name it, and assign the access ports that belong to it.' },
        ],
        notes: 'Follow along on your own switch or in the lab simulator.',
        files: [],
        release: 'now', releaseAt: '', prerequisiteId: 'seed-lesson-subnetting', completionRule: 'watch-video', quiz: [], passMark: 60,
        captionsLanguage: 'auto', allowDownloads: true, certificateOnComplete: false, allowQuestions: true,
        createdAt: now, serverSaved: false,
      },
      {
        id: 'seed-lesson-maintenance', title: 'Computer maintenance, Part 2', description: 'Cleaning, checking and keeping a computer healthy.',
        className: 'S5 Networking', subject: 'Maintenance', kind: 'slides', videoUrl: '', videoMinutes: 0,
        slides: [
          { id: 's1', title: 'Dust and heat', body: 'Dust blocks airflow. Clean vents and fans with the computer off and unplugged.' },
          { id: 's2', title: 'Check the drive', body: 'Check free space and drive health before a drive fails, not after.' },
        ],
        notes: 'Never open a power supply. If it smells burnt, stop and tell the teacher.',
        files: [{ id: 'f1', name: 'Maintenance checklist.pdf', kind: 'PDF' }],
        release: 'now', releaseAt: '', prerequisiteId: '', completionRule: 'open-all', quiz: [], passMark: 60,
        captionsLanguage: 'auto', allowDownloads: true, certificateOnComplete: false, allowQuestions: true,
        createdAt: now, serverSaved: false,
      },
    ];
    const assignments: Assignment[] = [
      {
        id: 'seed-assign-subnetting', title: 'Subnetting worksheet, questions 1-6',
        instructions: 'Work through questions 1 to 6 on paper first, then photograph or scan your pages and hand them in here. Show your working: the rubric gives most marks for the method, not just the answer.',
        className: 'S4 Networking', lessonId: 'seed-lesson-subnetting', dueAt: '',
        rubric: [
          { id: 'r1', label: 'Correct network address', marks: 5 },
          { id: 'r2', label: 'Correct broadcast address', marks: 5 },
          { id: 'r3', label: 'Host count, minus 2', marks: 5 },
          { id: 'r4', label: 'Working shown, step by step', marks: 5 },
        ],
        handInFormat: 'any', attempts: 'once', markRelease: 'as-marked', allowLate: true,
        latePenalty: '10-day', similarityCheck: false, anonymousMarking: false, groupWork: false,
        reminders: true, maxFileMb: 25, createdAt: now, serverSaved: false,
      },
    ];
    const submissions: AssignmentSubmission[] = [
      {
        id: 'seed-sub-asha', assignmentId: 'seed-assign-subnetting', studentName: 'Asha',
        submittedAt: now, format: 'PDF', pages: '2 pages', text: 'Q1 /27 gives 32 addresses, 30 hosts. Q2 network 192.168.1.64. Q3 broadcast .95. Q4 hosts counted as 32 (should be 30). Q5-Q6 correct with working shown.',
        fileName: 'asha-subnetting.pdf', late: false, score: 18, feedback: 'Strong working throughout. Just re-check Q4: hosts are total addresses minus 2.',
      },
      {
        id: 'seed-sub-grace', assignmentId: 'seed-assign-subnetting', studentName: 'Grace',
        submittedAt: now, format: 'Photo', pages: '3 photos', text: 'Handwritten pages, questions 1 to 6 with working.',
        fileName: 'grace-pages.jpg', late: false, score: null, feedback: '',
      },
    ];
    writeList(LESSONS_KEY, lessons);
    writeList(ASSIGNMENTS_KEY, assignments);
    writeList(SUBMISSIONS_KEY, submissions);
    localStorage.setItem(SEEDED_KEY, '1');
  } catch (e) { /* seeding is best-effort */ }
};

export const loadLessons = (): Lesson[] => {
  seedLearningStore();
  return readList<Lesson>(LESSONS_KEY);
};

export const saveLessons = (lessons: Lesson[]): void => writeList(LESSONS_KEY, lessons);

export const loadAssignments = (): Assignment[] => {
  seedLearningStore();
  return readList<Assignment>(ASSIGNMENTS_KEY);
};

export const saveAssignments = (assignments: Assignment[]): void => writeList(ASSIGNMENTS_KEY, assignments);

export const loadSubmissions = (): AssignmentSubmission[] => {
  seedLearningStore();
  return readList<AssignmentSubmission>(SUBMISSIONS_KEY);
};

export const saveSubmissions = (submissions: AssignmentSubmission[]): void => writeList(SUBMISSIONS_KEY, submissions);

export const loadCompletedLessons = (): string[] => readList<string>(PROGRESS_KEY);

export const markLessonCompleteLocal = (lessonId: string): string[] => {
  const done = loadCompletedLessons();
  if (!done.includes(lessonId)) {
    done.push(lessonId);
    writeList(PROGRESS_KEY, done);
  }
  return done;
};

export const rubricTotal = (rubric: RubricCriterion[]): number =>
  rubric.reduce((sum, c) => sum + (Number(c.marks) || 0), 0);

export const fmtDue = (dueAt: string): string => {
  if (!dueAt) return '';
  const d = new Date(dueAt);
  if (Number.isNaN(d.getTime())) return dueAt;
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};
