-- GiinMeet Online Tests (parity build, Wave A) — run once in Supabase.
--
-- Tables for tests, questions, attempts, answers (inside the attempt
-- data), integrity flags (inside the attempt data), certificates,
-- invitations and host messages. Every table has RLS enabled with NO
-- client policy: only the service-role client in app/api/tests/route.ts
-- reads or writes them, the same pattern as the interview tables.
-- The client keeps a local copy until this file has been run; the
-- server answers NOT_CONFIGURED until then.
--
-- Paid tests: a payment row is 'reserved' until a provider verifies
-- it. No provider is connected today, so nothing here ever records
-- money as received.

create table if not exists public.giinmeet_tests (
  id text primary key,
  host_id uuid not null,
  status text not null default 'draft',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.giinmeet_test_questions (
  id text primary key,
  test_id text not null references public.giinmeet_tests (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.giinmeet_test_attempts (
  id text primary key,
  test_id text not null references public.giinmeet_tests (id) on delete cascade,
  candidate_email text not null default '',
  status text not null default 'in_progress',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.giinmeet_test_invitations (
  id text primary key,
  test_id text not null references public.giinmeet_tests (id) on delete cascade,
  token text not null unique,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.giinmeet_test_certificates (
  id text primary key,
  test_id text not null references public.giinmeet_tests (id) on delete cascade,
  attempt_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.giinmeet_test_messages (
  id text primary key,
  test_id text not null references public.giinmeet_tests (id) on delete cascade,
  attempt_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists giinmeet_tests_host_idx
  on public.giinmeet_tests (host_id);
create index if not exists giinmeet_test_questions_test_idx
  on public.giinmeet_test_questions (test_id);
create index if not exists giinmeet_test_attempts_test_idx
  on public.giinmeet_test_attempts (test_id);
create index if not exists giinmeet_test_attempts_email_idx
  on public.giinmeet_test_attempts (candidate_email);
create index if not exists giinmeet_test_invitations_test_idx
  on public.giinmeet_test_invitations (test_id);
create index if not exists giinmeet_test_certificates_attempt_idx
  on public.giinmeet_test_certificates (attempt_id);
create index if not exists giinmeet_test_messages_attempt_idx
  on public.giinmeet_test_messages (attempt_id);

alter table public.giinmeet_tests enable row level security;
alter table public.giinmeet_test_questions enable row level security;
alter table public.giinmeet_test_attempts enable row level security;
alter table public.giinmeet_test_invitations enable row level security;
alter table public.giinmeet_test_certificates enable row level security;
alter table public.giinmeet_test_messages enable row level security;
-- No policies on purpose: no client, signed in or not, reads or
-- writes these tables directly. The service-role route is the only
-- access path.
