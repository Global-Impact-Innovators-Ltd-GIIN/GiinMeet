-- Phase 6 (D1 + D8), meeting recap and plain minutes.
-- Run once in the Supabase SQL Editor.
--
-- D1, meeting_qa_questions: the questions asked in a meeting. Until
-- now questions lived only in the meeting room (broadcast, never
-- stored), so a recap could never list them. The host's browser saves
-- the room's question list when the meeting ends (fire-and-forget, a
-- missing table never blocks ending the meeting). Questions asked
-- before this SQL ran were never stored and cannot be recovered.
-- D8, meeting_minutes: one plain-minutes record per meeting, built
-- only from the saved transcript by the server route. No AI is used
-- and nothing is rewritten: the stored text quotes the transcript.
-- The route regenerates (upserts) on demand, so a late transcript
-- save can be minuted afterwards.
create table if not exists public.meeting_qa_questions (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  question_id text not null,
  text text not null default '',
  author text not null default 'Guest',
  upvotes integer not null default 0,
  answered boolean not null default false,
  asked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (meeting_id, question_id)
);

create index if not exists meeting_qa_questions_meeting_idx
  on public.meeting_qa_questions (meeting_id, asked_at);

create table if not exists public.meeting_minutes (
  meeting_id uuid primary key references public.meetings(id) on delete cascade,
  minutes_text text not null default '',
  sections jsonb not null default '[]'::jsonb,
  decisions jsonb not null default '[]'::jsonb,
  key_lines jsonb not null default '[]'::jsonb,
  source_line_count integer not null default 0,
  source_updated_at timestamptz,
  generated_by uuid,
  generated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.meeting_qa_questions enable row level security;
alter table public.meeting_minutes enable row level security;

-- No client-side policies: both tables are read and written only by
-- the server routes (/api/meetings/qa, /api/meetings/minutes and
-- /api/meetings/recap) with the service-role key, which bypasses row
-- level security. The routes check host or admitted-participant
-- access on every call.
