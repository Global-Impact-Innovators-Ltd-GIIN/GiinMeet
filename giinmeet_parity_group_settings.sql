-- Parity Wave I, chat settings, group settings and member profiles.
--
-- Per-thread notification settings (mute a thread, mentions only),
-- group photo and description on the groups table, and admin roles on
-- group_members. Run once in the Supabase SQL Editor. Until it runs,
-- the chat settings and group settings screens say so plainly and fall
-- back to the on-device copy, and group renames, photos, member adds,
-- member removals and role changes are saved on this device only.
--
-- Row level security is ON for every table and no client policy is
-- created: only the server routes (service-role key) read and write
-- these tables, the same pattern as the other parity SQL files. The
-- groups and group_members tables keep their existing public policies;
-- this file only adds columns to them, it does not change their RLS.

-- Per-thread chat settings: one row per person per thread, upsert on
-- (user_id, thread_id) so saving twice never duplicates. thread_id is
-- the app thread id (dm_<id>_<id> or group_<uuid>), not a foreign key,
-- because direct threads are not rows in a threads table.
create table if not exists public.chat_thread_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  thread_id text not null,
  notify_mode text not null default 'all' check (notify_mode in ('all', 'mentions', 'muted')),
  updated_at timestamptz not null default now(),
  unique (user_id, thread_id)
);
create index if not exists chat_thread_settings_user_idx on public.chat_thread_settings (user_id);
alter table public.chat_thread_settings enable row level security;

-- Group photo and description. The groups table already exists
-- (schema.sql); a group photo is a URL or a data URL, stored as text.
alter table public.groups add column if not exists photo_url text not null default '';
alter table public.groups add column if not exists description text not null default '';

-- Group member roles. The creator is groups.creator_id; a row role of
-- 'admin' marks a group admin, 'member' is everyone else. The role
-- column is new, so older rows read as members until an admin is made.
alter table public.group_members add column if not exists role text not null default 'member' check (role in ('member', 'admin', 'creator'));
