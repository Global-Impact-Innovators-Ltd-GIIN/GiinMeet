-- Parity Wave D, Learning (New 32 lesson library, New 33 assignments,
-- New 7 classroom mode attendance).
--
-- Lessons, lesson progress, assignments, rubrics, submissions,
-- per-row submission scores and classroom attendance. Run once in the
-- Supabase SQL Editor. Until it runs, the lesson library and
-- assignments hubs say so plainly and fall back to the on-device copy.
--
-- Row level security is ON for every table and no client policy is
-- created: only the server routes (service-role key) read and write
-- these tables, the same pattern as the other phase SQL files.

-- Lessons: one row per lesson. Slides, files and the end quiz are
-- jsonb so a lesson keeps its order without extra join tables.
create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  title text not null,
  description text not null default '',
  class_name text not null default '',
  subject text not null default '',
  kind text not null default 'slides' check (kind in ('slides', 'video', 'mixed')),
  video_url text not null default '',
  video_minutes integer not null default 0 check (video_minutes >= 0),
  slides jsonb not null default '[]'::jsonb,
  notes text not null default '',
  files jsonb not null default '[]'::jsonb,
  release text not null default 'now' check (release in ('now', 'scheduled')),
  release_at timestamptz,
  prerequisite_id uuid,
  completion_rule text not null default 'open-all' check (completion_rule in ('open-all', 'watch-video', 'pass-quiz')),
  quiz jsonb not null default '[]'::jsonb,
  pass_mark integer not null default 60 check (pass_mark >= 0 and pass_mark <= 100),
  captions_language text not null default 'auto' check (captions_language in ('en', 'fr', 'rw', 'auto')),
  allow_downloads boolean not null default true,
  certificate_on_complete boolean not null default false,
  allow_questions boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists lessons_owner_idx on public.lessons (owner_id, created_at desc);
alter table public.lessons enable row level security;

-- Lesson progress: one row per person per lesson, upsert on
-- (lesson_id, user_id) so marking complete twice never duplicates.
create table if not exists public.lesson_progress (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  user_id uuid not null,
  completed_at timestamptz not null default now(),
  unique (lesson_id, user_id)
);
create index if not exists lesson_progress_user_idx on public.lesson_progress (user_id);
alter table public.lesson_progress enable row level security;

-- Assignments: one row per assignment. The rubric is jsonb
-- (criterion id, label, marks) so the total is always the sum of
-- the rows the teacher built.
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  title text not null,
  instructions text not null default '',
  class_name text not null default '',
  lesson_id uuid references public.lessons (id) on delete set null,
  due_at timestamptz,
  rubric jsonb not null default '[]'::jsonb,
  hand_in_format text not null default 'any' check (hand_in_format in ('any', 'files', 'photos', 'text')),
  attempts text not null default 'once' check (attempts in ('once', 'twice', 'unlimited')),
  mark_release text not null default 'as-marked' check (mark_release in ('as-marked', 'after-all', 'manual')),
  allow_late boolean not null default true,
  late_penalty text not null default 'none' check (late_penalty in ('none', '10-day', '25-day', 'half-cap')),
  similarity_check boolean not null default false,
  anonymous_marking boolean not null default false,
  group_work boolean not null default false,
  reminders boolean not null default true,
  max_file_mb integer not null default 25 check (max_file_mb in (10, 25, 50, 100)),
  created_at timestamptz not null default now()
);
create index if not exists assignments_owner_idx on public.assignments (owner_id, created_at desc);
create index if not exists assignments_class_idx on public.assignments (class_name);
alter table public.assignments enable row level security;

-- Assignment submissions: one row per hand-in.
create table if not exists public.assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  student_name text not null default '',
  submitted_at timestamptz not null default now(),
  format text not null default 'Files',
  pages text not null default '',
  text text not null default '',
  file_name text not null default '',
  late boolean not null default false,
  score integer,
  feedback text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists assignment_submissions_assignment_idx on public.assignment_submissions (assignment_id, submitted_at);
alter table public.assignment_submissions enable row level security;

-- Submission scores: one row per rubric criterion per submission,
-- upsert on (submission_id, criterion_id). The submission total is
-- the sum of these rows.
create table if not exists public.submission_scores (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.assignment_submissions (id) on delete cascade,
  criterion_id text not null,
  marks integer not null default 0 check (marks >= 0),
  unique (submission_id, criterion_id)
);
create index if not exists submission_scores_submission_idx on public.submission_scores (submission_id);
alter table public.submission_scores enable row level security;

-- Classroom attendance: one row per person per meeting, upsert on
-- (meeting_id, participant_key). Written by the classroom mode end
-- step from the same attendance record the existing attendance report
-- already builds; it is a second copy for the class record, not a
-- replacement for meeting_attendance.
create table if not exists public.classroom_attendance (
  id uuid primary key default gen_random_uuid(),
  meeting_id text not null,
  participant_key text not null,
  name text not null default '',
  joined_at timestamptz,
  left_at timestamptz,
  created_at timestamptz not null default now(),
  unique (meeting_id, participant_key)
);
create index if not exists classroom_attendance_meeting_idx on public.classroom_attendance (meeting_id);
alter table public.classroom_attendance enable row level security;
