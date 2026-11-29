-- GiinMeet parity build, Wave B (Calls): call history, favourites,
-- call links and voicemail.
-- Run once in the Supabase SQL Editor.
--
-- Until this file runs, the Calls hub still works: recent calls and
-- favourites are kept on the device, and call links fall back to the
-- normal meeting join link with a passcode and an expiry. The server
-- routes answer NOT_CONFIGURED and the app says so plainly instead of
-- pretending the server save worked.
--
-- Tables are read and written only by the server routes
-- (/api/calls/history, /api/calls/favourites, /api/calls/links,
-- /api/calls/voicemail) with the service-role key, which bypasses row
-- level security. The routes check the signed-in caller on every call.
-- No client-side policies, same pattern as the phase SQL files.

create table if not exists public.call_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  other_user_id uuid,
  other_name text not null default '',
  kind text not null default 'video' check (kind in ('voice', 'video', 'group')),
  direction text not null default 'outgoing' check (direction in ('incoming', 'outgoing')),
  status text not null default 'answered' check (status in ('dialing', 'answered', 'missed', 'declined', 'cancelled')),
  meeting_id uuid,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, meeting_id)
);

create index if not exists call_history_user_idx
  on public.call_history (user_id, started_at desc);

create table if not exists public.call_favourites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  contact_user_id uuid,
  contact_name text not null default '',
  contact_phone text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, contact_user_id)
);

create index if not exists call_favourites_user_idx
  on public.call_favourites (user_id, created_at desc);

create table if not exists public.call_links (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  meeting_id uuid references public.meetings(id) on delete cascade,
  host_id uuid not null,
  title text not null default 'Call',
  passcode text,
  expires_at timestamptz,
  waiting_room boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists call_links_code_idx
  on public.call_links (code);

create index if not exists call_links_host_idx
  on public.call_links (host_id, created_at desc);

create table if not exists public.call_voicemails (
  id uuid primary key default gen_random_uuid(),
  receiver_id uuid not null,
  sender_id uuid,
  sender_name text not null default '',
  call_id text not null default '',
  storage_path text not null default '',
  duration_seconds integer not null default 0,
  played boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists call_voicemails_receiver_idx
  on public.call_voicemails (receiver_id, created_at desc);

create table if not exists public.call_recording_consents (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null,
  requester_id uuid,
  requester_name text not null default '',
  target_id uuid,
  target_name text not null default '',
  decision text not null default 'pending' check (decision in ('pending', 'accepted', 'declined')),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists call_recording_consents_meeting_idx
  on public.call_recording_consents (meeting_id, created_at desc);

alter table public.call_history enable row level security;
alter table public.call_favourites enable row level security;
alter table public.call_links enable row level security;
alter table public.call_voicemails enable row level security;
alter table public.call_recording_consents enable row level security;

-- No client-side policies: the server routes above are the only
-- readers and writers, with the service-role key.
