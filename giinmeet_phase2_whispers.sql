-- GiinMeet Live Interview Mode, Phase 2 (C2) , interviewer whispers.
--
-- Run in the Supabase dashboard: SQL Editor > New query, paste, Run.
-- Idempotent: safe to run twice (IF NOT EXISTS).
-- MUST be run before the whisper channel works: until this table
-- exists, GET and POST /api/interviews/whispers answer 500 and the
-- interview panel shows "The private messages could not be loaded."
-- The rest of the interview still works without it.
--
-- What it creates:
--   * interview_whispers , one row per private message between
--     interviewers, linked to the interview. Rows are append-only:
--     no UPDATE or DELETE policy exists, so a whisper cannot be
--     edited or erased after it is sent.
--   * No public SELECT/INSERT/UPDATE policy on the table: every read
--     and write goes through the service-role API route in
--     app/api/interviews/whispers, which verifies the caller is a
--     lead or interviewer on that interview. The candidate's token
--     gets 403. The anon key alone reads nothing from this table.
--   * Live delivery is a Supabase Realtime broadcast ping with NO
--     content (see InterviewWhisper.tsx); message text only ever
--     travels through the API route, so no table publication or
--     Realtime postgres_changes setup is needed for this table.

create table if not exists public.interview_whispers (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references public.interviews(id) on delete cascade,
  sender_id uuid,
  sender_name text not null default '',
  text text not null,
  created_at timestamptz not null default now()
);

alter table public.interview_whispers enable row level security;

create index if not exists interview_whispers_interview_created_idx
  on public.interview_whispers (interview_id, created_at);
