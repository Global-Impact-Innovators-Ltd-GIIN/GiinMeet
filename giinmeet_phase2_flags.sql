-- GiinMeet Live Interview Mode, Phase 2 (C1): pin flags to the question
-- being asked.
--
-- Run in the Supabase dashboard: SQL Editor > New query, paste, Run.
-- Run this BEFORE deploying the Phase 2 code. Idempotent: safe to run
-- twice (IF NOT EXISTS).
--
-- What it adds:
--   * interview_events.question_id: the question that was live when the
--     flag happened (references interview_questions, set null if the
--     question is deleted). Null means no question was live, or the
--     flag was recorded before this migration ran.
--   * An index so the report can filter flags by question.
--
-- If this file has not been run yet, the Phase 2 API routes still work:
-- they retry the insert and the read without the column, and the
-- interview panel and report pin flags to questions by time instead
-- (each question-asked event carries its exact time). Running this file
-- makes the pin exact instead of time based, so run it before the
-- next live interview.
alter table public.interview_events
  add column if not exists question_id uuid references public.interview_questions(id) on delete set null;

create index if not exists interview_events_question_idx
  on public.interview_events (interview_id, question_id);
