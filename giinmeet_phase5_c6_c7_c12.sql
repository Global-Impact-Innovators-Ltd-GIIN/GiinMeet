-- GiinMeet Phase 5 (C6, C7, C12) — multi-round interviews, per-role
-- scoring rubrics, one-click second-round invite.
--
-- Run in the Supabase dashboard: SQL Editor > New query, paste, Run.
-- Idempotent: safe to run twice (IF NOT EXISTS + guarded backfill).
--
-- What it adds to public.interviews:
--   * round_number integer — 1 for the first round, 2 for the second,
--     and so on. Existing interviews stay at 1.
--   * round_group_id uuid — one value shared by every round of the
--     same candidate journey. For existing interviews it is backfilled
--     to their own id, so each old interview is a group of one.
--   * previous_interview_id uuid — the round this one follows, so the
--     panel and the report can walk the journey backwards.
--   * role_rubrics jsonb — the scoring criteria per role, for example
--     {"Developer": ["Communication", "Technical skill"], "Manager":
--     ["Communication", "Leadership", "Culture fit"]}. The simple
--     criteria list on the interview row stays as the fallback rubric
--     for any role with no entry here.
--
-- No new table, no new RLS policy: the interview tables stay locked
-- down with no public policy, and every read and write still goes
-- through the service-role API routes in app/api/interviews.
--
-- The API code tolerates these columns not existing yet (it writes
-- them best-effort and falls back to a single round), so the app
-- keeps working before this file is run, but rounds, role rubrics
-- and the second-round invite only take effect after it is run.

alter table public.interviews
  add column if not exists round_number integer not null default 1;

alter table public.interviews
  add column if not exists round_group_id uuid;

alter table public.interviews
  add column if not exists previous_interview_id uuid
  references public.interviews(id) on delete set null;

alter table public.interviews
  add column if not exists role_rubrics jsonb not null default '{}'::jsonb;

-- Every existing interview is its own one-round group.
update public.interviews
  set round_group_id = id
  where round_group_id is null;

create index if not exists interviews_round_group_idx
  on public.interviews (round_group_id, round_number);
