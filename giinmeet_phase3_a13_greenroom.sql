-- Phase 3 (A13), backstage green room for events.
-- Run once in the Supabase SQL Editor.
--
-- Two flags on the meeting row:
--   green_room_enabled: the host turned the green room on for this
--     event. While it is on and the event is not live yet, the
--     audience waits in the lobby and only speakers and hosts are in
--     the main room.
--   green_room_live: the host pressed Go live. The audience waiting
--     in the lobby is admitted, and the speakers already in the main
--     room keep going without any interruption.
alter table public.meetings
  add column if not exists green_room_enabled boolean not null default false,
  add column if not exists green_room_live boolean not null default false;
