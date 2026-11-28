-- Phase 4 (B3, B6), chat saved with the meeting and pinned messages.
-- Run once in the Supabase SQL Editor.
--
-- B3, meeting_saved_chats: one frozen chat record per meeting. The
-- host saves it when the meeting ends (fire-and-forget, so a missing
-- table never blocks ending the meeting). The live messages table
-- already holds every chat message, so the saved-chat read still
-- works from the messages table when no snapshot exists yet.
-- B6, meeting_pinned_messages: one row per pinned chat message, so
-- every participant in the room sees the same pins. A pin snapshots
-- the sender and the text at pin time, so the pinned area still
-- reads correctly if the message row changes later.
create table if not exists public.meeting_saved_chats (
  meeting_id uuid primary key,
  title text,
  saved_by uuid,
  message_count integer not null default 0,
  chat_text text not null default '',
  messages jsonb not null default '[]'::jsonb,
  saved_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meeting_pinned_messages (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null,
  message_id uuid,
  sender_name text not null default '',
  text text not null default '',
  pinned_by uuid,
  pinned_by_name text,
  pinned_at timestamptz not null default now(),
  unique (meeting_id, message_id)
);

create index if not exists meeting_pinned_messages_meeting_idx
  on public.meeting_pinned_messages (meeting_id, pinned_at);

alter table public.meeting_saved_chats enable row level security;
alter table public.meeting_pinned_messages enable row level security;

-- No client-side policies: both tables are read and written only by
-- the server routes (/api/meetings/saved-chat and
-- /api/meetings/pinned-messages) with the service-role key, which
-- bypasses row level security. The routes check host, co-host,
-- moderator, or admitted-participant access on every call.
