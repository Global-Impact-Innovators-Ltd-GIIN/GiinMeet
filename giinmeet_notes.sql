-- Meeting room notes: private and shared notes, email after the meeting.
--
-- What this file does (run once in the Supabase SQL editor):
--   1. Extends the Phase C1 meeting_notes table with private notes:
--      a visibility column ('shared' or 'private'), guest authorship
--      (author_key and author_name, because guests have no auth account),
--      and updated_by_name, so a note can show who edited it last.
--   2. Adds meeting_notes_email_log, so ending a meeting twice never
--      sends the same notes twice, and the Library can say honestly
--      when the notes were last emailed.
--
-- No AI anywhere in this feature: plain database rows, CRUD through the
-- API routes, and Supabase Realtime broadcast for live shared editing.
-- No new table holds a secret, and no row is ever readable from the
-- client directly: RLS is enabled with no client policies on purpose,
-- service role (API routes) only, exactly like Phase C1 and Phase C2b.
-- The routes enforce the privacy rule: a private note is readable only
-- by the person who wrote it; a shared note is readable by the host or
-- an admitted participant of the meeting.
--
-- Safe to run twice: every statement uses IF NOT EXISTS, and the
-- user_id change only drops a NOT NULL constraint, it never deletes a
-- row. Run it once, then the notes panel, the Library notes and the
-- email after the meeting all work.

-- ================================================================ 1. PRIVATE NOTES
-- visibility: 'shared' means everyone in the meeting can read the note
-- and edit it together; 'private' means only the person who wrote it
-- can read it, never the host, never anyone else.
alter table public.meeting_notes
  add column if not exists visibility text not null default 'shared' check (visibility in ('private', 'shared')),
  add column if not exists author_key text,
  add column if not exists author_name text,
  add column if not exists updated_by_name text;

-- Guests have no auth account, so a guest's note stores their
-- participant row id in author_key and leaves user_id empty.
alter table public.meeting_notes alter column user_id drop not null;

create index if not exists meeting_notes_meeting_visibility_idx on public.meeting_notes (meeting_id, visibility);
create index if not exists meeting_notes_meeting_user_idx on public.meeting_notes (meeting_id, user_id);
create index if not exists meeting_notes_meeting_author_key_idx on public.meeting_notes (meeting_id, author_key);

-- RLS stays exactly as Phase C1 set it: enabled, no client policies.
-- The API routes are the only readers and writers.

-- ================================================================ 2. NOTES EMAIL LOG
-- One row per notes email sent. kind is 'auto' (the host ended the
-- meeting) or 'manual' (the Library "Email my notes" button). The
-- partial unique index below is what stops a second automatic send:
-- one automatic email per meeting per address, ever. A manual resend
-- is always allowed, so it is not covered by the index.
create table if not exists public.meeting_notes_email_log (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  recipient_email text not null,
  kind text not null check (kind in ('auto', 'manual')),
  sent_at timestamptz not null default now()
);
alter table public.meeting_notes_email_log enable row level security;
-- No client policies on purpose: service role (API routes) only.
create unique index if not exists meeting_notes_email_log_unique_auto_idx
  on public.meeting_notes_email_log (meeting_id, recipient_email) where kind = 'auto';
create index if not exists meeting_notes_email_log_meeting_idx on public.meeting_notes_email_log (meeting_id);

-- ================================================================ VERIFY (read only)
-- After running this file, these three checks must all pass:
--   select column_name, data_type, is_nullable
--     from information_schema.columns
--     where table_name = 'meeting_notes'
--       and column_name in ('visibility', 'author_key', 'author_name', 'updated_by_name');
--   (expect four rows: visibility text NO, author_key text YES,
--    author_name text YES, updated_by_name text YES)
--   select is_nullable from information_schema.columns
--     where table_name = 'meeting_notes' and column_name = 'user_id';
--   (expect YES: guests can now own a note through author_key)
--   select indexname from pg_indexes
--     where tablename = 'meeting_notes_email_log';
--   (expect meeting_notes_email_log_unique_auto_idx and
--    meeting_notes_email_log_meeting_idx)
