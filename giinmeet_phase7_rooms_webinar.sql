-- Phase 7 (E9), webinar mode: a webinar flag on a meeting, plus a
-- registration list for the audience.
--
-- Run once in Supabase, after the earlier phase files. Until it runs,
-- the app keeps working: the webinar checkbox is stored in the browser
-- only, registration answers NOT_CONFIGURED, and the room treats the
-- meeting as a normal meeting (never a fake webinar).
--
-- RLS is ON for the new table and there are NO client policies on it:
-- only the server routes (service role) read and write registrations,
-- the same pattern as meeting_qa_questions and meeting_minutes.

-- 1. Webinar flag on a meeting. False means a normal meeting.
alter table public.meetings
  add column if not exists is_webinar boolean not null default false;

-- 2. Webinar registrations: one row per person per webinar.
--    Registration is public (a guest registers without an account),
--    so the row carries the name and email the guest typed; the host
--    reads the list through the server route only.
create table if not exists public.webinar_registrations (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  name text not null,
  email text not null,
  created_at timestamptz not null default now(),
  unique (meeting_id, email)
);
create index if not exists idx_webinar_registrations_meeting
  on public.webinar_registrations(meeting_id, created_at);

alter table public.webinar_registrations enable row level security;
-- No policies: no client (anon or signed-in) reads or writes this
-- table directly. The server route is the only path in or out.
