-- Phase 7 (E10), attendance certificates per meeting.
--
-- Adds meetings.certificates_enabled so a host can turn certificates
-- on or off for one meeting. Default true: meetings behave exactly as
-- before (the Phase C2a panel lists every attendee) until a host
-- switches it off. No new table, no RLS change: the meetings row is
-- already host-owned, and the settings route checks the host
-- server-side before updating it. Run once in the Supabase SQL Editor.
alter table if exists public.meetings
  add column if not exists certificates_enabled boolean not null default true;
comment on column public.meetings.certificates_enabled is
  'Phase 7 E10: when false, no attendance certificates are issued for this meeting.';
