-- GiinMeet, Phase 7 (E3) schema: live interpretation channels, one per language.
--
-- RUN BY SUKU in the Supabase SQL Editor (GIIN org, project giinmeet,
-- ref umeptngfntryekzxifvq) AFTER giinmeet_phase6_d1_d8.sql and
-- giinmeet_phase6_d5_welcome.sql.
-- It only ADDS one table; it changes nothing that already exists, and
-- it is safe to run twice (IF NOT EXISTS / unique index guarded).
-- Until it runs, the app keeps working on the old single channel:
-- the interpretation API falls back to meeting_interpretation
-- (Phase C2b) and the panel says plainly that setup is needed
-- instead of crashing.
--
-- SECURITY (standing rule):
--   * RLS enabled and NO client policies on purpose: only the
--     service role (the Next.js API routes, which re-verify the
--     session token and the DB role/host check server-side) may read
--     or write this table. A direct client query returns nothing.
--   * No secrets in this file.
--
-- WHAT it holds:
--   meeting_interpretation_channels .. one row per live language
--   channel in a meeting (Kinyarwanda, French, English). The host
--   assigns one interpreter per language; each listener picks the
--   language channel they hear. The interpreter speaks on their
--   normal microphone; listeners who pick a channel hear that
--   interpreter only, because the app mutes the other voices for
--   them. Every interpreter always hears the original room.

create table if not exists public.meeting_interpretation_channels (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  interpreter_key text not null,
  interpreter_name text not null default 'Interpreter',
  interpreter_lang text not null default 'rw' check (interpreter_lang in ('en', 'fr', 'rw')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.meeting_interpretation_channels enable row level security;
-- No client policies on purpose: service role (API routes) only.
create unique index if not exists meeting_interpretation_channels_lang_idx
  on public.meeting_interpretation_channels (meeting_id, interpreter_lang);
create index if not exists meeting_interpretation_channels_meeting_idx
  on public.meeting_interpretation_channels (meeting_id);
