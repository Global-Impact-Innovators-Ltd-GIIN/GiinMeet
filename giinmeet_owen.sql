-- Owen in GiinMeet Batch0 fix1, draft schema. Flag OFF first: no row enables Owen.
-- Ended and deleted are terminal in owen-core.mjs; routes must go through
-- the core state machine, never update status directly.
-- Apply only after Rocky PASS on the exact package and Suku approval.
-- Existing GiinMeet tables are untouched; Owen tables are additive.

create table if not exists public.giinmeet_owen_settings (
  workspace_id text primary key,
  owen_enabled boolean not null default false,      -- flag OFF first
  kill_switch boolean not null default false,
  retention_days int not null default 30 check (retention_days between 1 and 365),
  is_giin_internal boolean not null default false,  -- free internal pool
  updated_by text, updated_at timestamptz not null default now()
);

create table if not exists public.giinmeet_owen_sessions (
  id uuid primary key default gen_random_uuid(),
  meeting_id text not null,                          -- bound to one meeting
  workspace_id text not null,
  host_id text not null,
  status text not null default 'off'
    check (status in ('off','live','paused','sensitive','ended','deleted')),
  recording boolean not null default false,          -- separate, off by default
  check (not recording or status = 'live'),          -- FLAG1: recording only while live
  read_screen boolean not null default false,
  read_meeting_chat boolean not null default false,
  invitee_ids text[] not null default '{}',
  minutes_noted int not null default 0,
  credits_charged numeric,                           -- null until rate approved
  delete_after date not null default (current_date + 30),
  created_at timestamptz not null default now(),
  unique (meeting_id)
);

create table if not exists public.giinmeet_owen_notes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.giinmeet_owen_sessions(id) on delete cascade,
  kind text not null check (kind in ('decision','action','question','note')),
  speaker text not null, said_at text not null, body text not null,
  owner text, due text,                              -- null means host chooses, never invented
  created_at timestamptz not null default now()
);

-- Append only audit: start, pause, resume, sensitive, recording, sources,
-- approve tasks/email/form, share change, support access, delete, kill.
create table if not exists public.giinmeet_owen_audit (
  id bigint generated always as identity primary key,
  session_id uuid references public.giinmeet_owen_sessions(id) on delete set null,
  event text not null, actor text not null, detail text not null default '',
  prev_hash text not null, hash text not null,
  created_at timestamptz not null default now()
);
revoke update, delete on public.giinmeet_owen_audit from public, anon, authenticated;

-- Row security, wired to the live GiinMeet session model exactly as
-- Phase C1, Phase C2b and meeting notes do it: RLS enabled with no
-- client policies on purpose. No row is readable from the client
-- directly, including by GIIN staff. The service role API route
-- app/api/owen is the only reader and writer, and it enforces host
-- and admitted invitee access from the authenticated session.
-- Support access only with host approval, time boxed, audited.
alter table public.giinmeet_owen_sessions enable row level security;
alter table public.giinmeet_owen_notes enable row level security;
alter table public.giinmeet_owen_settings enable row level security;
alter table public.giinmeet_owen_audit enable row level security;
revoke all on public.giinmeet_owen_sessions from public, anon, authenticated;
revoke all on public.giinmeet_owen_notes from public, anon, authenticated;
revoke all on public.giinmeet_owen_settings from public, anon, authenticated;
revoke all on public.giinmeet_owen_audit from public, anon, authenticated;

-- Retention job intent: daily delete sessions past delete_after, cascading
-- notes and transcript, keeping audit rows. Delete now does the same at once.

-- Integration overlay addition: serialised OwenSession state, written
-- only after the core state machine accepts a transition.
alter table public.giinmeet_owen_sessions
  add column if not exists state jsonb;

-- Optimistic concurrency (Rocky FLAG 8817): every state write is
-- conditional on the version read at request start and increments it,
-- so a stale status poll or ingest can never resurrect a deleted,
-- sensitive or killed session. Read actions never write at all.
alter table public.giinmeet_owen_sessions
  add column if not exists version bigint not null default 0;
