-- Parity Wave J, interview finish (New 29 candidate self-scheduling).
--
-- Interview slots: the times the interviewer offers for one interview,
-- and the one time the candidate picks. Run once in the Supabase SQL
-- Editor. Until it runs, the slots API answers NOT_CONFIGURED and the
-- slot picker works from the on-device copy only, and says so plainly.
--
-- Row level security is ON and no client policy is created: only the
-- server routes (service-role key) read and write this table, the same
-- pattern as the other phase and parity SQL files. The interview time
-- itself lives on the existing interviews.scheduled_at column (and the
-- linked meetings.time column); this table only holds the offer and
-- the pick, never a second copy of the interview time.

create table if not exists public.interview_slots (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null,
  slot_at timestamptz not null,
  picked_by_name text not null default '',
  picked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (interview_id, slot_at)
);
create index if not exists interview_slots_interview_idx on public.interview_slots (interview_id, slot_at);
alter table public.interview_slots enable row level security;
