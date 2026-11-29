-- Parity Wave H, chat richness and composer flows (reply, forward,
-- pin, star, hide, edit history, scheduled messages, view-once,
-- stickers, tasks from messages, AI helper is key-blocked and needs
-- no table).
--
-- Pins, stars, hides, edit history, scheduled sends, view-once views
-- and tasks from messages. Run once in the Supabase SQL Editor. Until
-- it runs, the Chat Centre says so plainly and keeps its copy in the
-- on-device store (giinmeet_chat_richness_v1).
--
-- Row level security is ON for every table and no client policy is
-- created: only the server route (service-role key) reads and writes
-- these tables, the same pattern as the other parity SQL files.
-- Chat messages themselves stay in the existing messages table; this
-- file adds no duplicate message store.

-- Per-person flags on a message: pin, star or hide. One row per
-- person, message and kind, so toggling twice never duplicates.
create table if not exists public.chat_message_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  thread_id text not null default '',
  message_id text not null,
  kind text not null check (kind in ('pin', 'star', 'hide')),
  snapshot_text text not null default '',
  snapshot_sender text not null default '',
  thread_name text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, message_id, kind)
);
create index if not exists chat_message_flags_user_idx on public.chat_message_flags (user_id, kind, created_at desc);
alter table public.chat_message_flags enable row level security;

-- Edit history: one row per edit, so the full history of a sent
-- message survives even after later edits.
create table if not exists public.chat_message_edits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  thread_id text not null default '',
  message_id text not null,
  previous_text text not null default '',
  new_text text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists chat_message_edits_message_idx on public.chat_message_edits (message_id, created_at asc);
alter table public.chat_message_edits enable row level security;

-- Scheduled messages: written now, sent later by the sender's device
-- when it is open at the send time. The server holds the record; the
-- device does the sending, so a closed device cannot send on time.
create table if not exists public.chat_scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  thread_id text not null default '',
  thread_name text not null default '',
  text text not null default '',
  send_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'cancelled')),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists chat_scheduled_messages_user_idx on public.chat_scheduled_messages (user_id, send_at asc);
alter table public.chat_scheduled_messages enable row level security;

-- View-once views: one row per person per message, so a photo that
-- has been opened once is recorded as viewed.
create table if not exists public.chat_view_once (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  thread_id text not null default '',
  message_id text not null,
  viewed_at timestamptz not null default now(),
  unique (user_id, message_id)
);
create index if not exists chat_view_once_message_idx on public.chat_view_once (message_id);
alter table public.chat_view_once enable row level security;

-- Tasks made from a message, reusing the meeting action-item shape
-- (text, assignee, status open or done) scoped to a chat thread.
create table if not exists public.chat_message_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  thread_id text not null default '',
  thread_name text not null default '',
  source_message_id text not null default '',
  source_text text not null default '',
  source_sender text not null default '',
  title text not null default '',
  assignee_id text not null default '',
  assignee_name text not null default '',
  due_at timestamptz,
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists chat_message_tasks_user_idx on public.chat_message_tasks (user_id, created_at desc);
create index if not exists chat_message_tasks_assignee_idx on public.chat_message_tasks (assignee_id, status);
alter table public.chat_message_tasks enable row level security;
