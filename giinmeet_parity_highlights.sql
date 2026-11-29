-- Parity Wave G, Highlights (New 9) plus share a moment (New 40).
--
-- A highlight is a marked moment: the meeting, the time into the
-- meeting, who marked it and a short note. It is NOT a video clip.
-- A web app cannot cut a real video clip from a LiveKit recording by
-- itself, and cloud recording is blocked (LiveKit Ship, about $50 a
-- month, Suku decided not to switch it on), so no clip file, clip
-- URL or recording column is stored here. Highlight shares record
-- which destination a highlight was shared to (WhatsApp link,
-- TikTok caption copy, or copied link). Run once in the Supabase SQL
-- Editor. Until it runs, the Highlights hub says so plainly and
-- falls back to the on-device copy.
--
-- Row level security is ON for every table and no client policy is
-- created: only the server routes (service-role key) read and write
-- these tables, the same pattern as the other phase SQL files.

-- Meeting highlights: one row per marked moment.
create table if not exists public.meeting_highlights (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null,
  meeting_id text not null,
  meeting_title text not null default '',
  note text not null default '',
  marked_by_name text not null default '',
  timestamp_seconds integer not null default 0 check (timestamp_seconds >= 0),
  created_at timestamptz not null default now()
);
create index if not exists meeting_highlights_created_by_idx on public.meeting_highlights (created_by, created_at desc);
create index if not exists meeting_highlights_meeting_idx on public.meeting_highlights (meeting_id, created_at desc);
alter table public.meeting_highlights enable row level security;

-- Highlight shares: one row per share, so the hub can count how a
-- moment travelled. The share itself happens outside GiinMeet
-- (WhatsApp opens in a new tab, TikTok posts from the TikTok app),
-- this row only records that the user chose that destination.
create table if not exists public.highlight_shares (
  id uuid primary key default gen_random_uuid(),
  highlight_id uuid not null references public.meeting_highlights (id) on delete cascade,
  shared_by uuid not null,
  destination text not null check (destination in ('whatsapp', 'tiktok', 'copy-link')),
  created_at timestamptz not null default now()
);
create index if not exists highlight_shares_highlight_idx on public.highlight_shares (highlight_id, created_at desc);
alter table public.highlight_shares enable row level security;
