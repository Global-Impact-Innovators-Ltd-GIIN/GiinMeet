-- GiinMeet, Phase 7 (E4) schema: sign language interpreter spotlight.
--
-- RUN BY SUKU in the Supabase SQL Editor (GIIN org, project giinmeet,
-- ref umeptngfntryekzxifvq) AFTER giinmeet_phase7_interpretation.sql.
-- It only ADDS one table; it changes nothing that already exists, and
-- it is safe to run twice (IF NOT EXISTS).
-- Until it runs, the app keeps working without a sign interpreter:
-- the API answers NOT_CONFIGURED and the panel says plainly that
-- setup is needed instead of crashing.
--
-- SECURITY (standing rule):
--   * RLS enabled and NO client policies on purpose: only the
--     service role (the Next.js API routes, which re-verify the
--     session token and the DB role/host check server-side) may read
--     or write this table. A direct client query returns nothing.
--   * No secrets in this file.
--
-- WHAT it holds:
--   meeting_sign_interpreter .. one row per meeting: who the host
--   designated as the sign language interpreter. Viewers who turn
--   on "always show interpreter large" see that person on the big
--   card (speaker, side-by-side and focus views) or first in the
--   pinned row (grid view). The choice is per viewer, on their own
--   device, and it never changes what anyone else sees.

create table if not exists public.meeting_sign_interpreter (
  meeting_id uuid primary key references public.meetings(id) on delete cascade,
  interpreter_key text not null,
  interpreter_name text not null default 'Interpreter',
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.meeting_sign_interpreter enable row level security;
-- No client policies on purpose: service role (API routes) only.
