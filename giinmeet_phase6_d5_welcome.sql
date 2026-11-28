-- =====================================================================
-- GiinMeet Phase 6 (D5) - Waiting room branding and custom message:
-- per-meeting welcome message
-- (RUN IN SUPABASE SQL EDITOR, GIIN org project, the giinmeet project)
-- =====================================================================
-- RUN ORDER: deploy the Phase 6 D5 code FIRST, then run this file
-- once. The new code probe-gates every welcome-message read and
-- write, so before this runs the app behaves exactly as before, the
-- waiting room shows the agenda and brand without a welcome message,
-- and the schedule form keeps the typed message in localStorage.
-- If this file ran first, the OLD app would simply ignore the new
-- column (nothing in it reads it).
--
-- WHY:
--  1. Until now the waiting room had the host or organisation brand
--     and the agenda, but no words from the host. Every meeting
--     greeted its guests the same generic way.
--  2. meetings.welcome_message holds one short message per meeting
--     (up to 500 characters), written by the host when the meeting
--     is scheduled, and changeable afterwards from the confirmation
--     shown after scheduling. The waiting-room preview returns it
--     with no sign-in, so guests see it before anything else.
--  3. The message is plain text, never HTML, and the server route
--     caps it at 500 characters and only lets the host or a co-host
--     change it. Guests can only read it.
--
-- WHAT THIS CREATES:
--   * meetings.welcome_message - text, nullable, max 500 chars.
--     No row is seeded: meetings scheduled before this runs show no
--     welcome message, exactly as before.
--
-- WHAT STAYS WORKING after this runs:
--   - No existing column, policy or RLS rule is changed.
--   - The waiting-room preview keeps working when the column is
--     missing (best-effort read), and the schedule form keeps the
--     message in localStorage until this runs.
-- =====================================================================

alter table public.meetings
  add column if not exists welcome_message text
    check (welcome_message is null or char_length(welcome_message) <= 500);

-- Verify (run after this file):
--   select column_name, data_type from information_schema.columns
--     where table_schema = 'public' and table_name = 'meetings'
--     and column_name = 'welcome_message';
--     -- expect 1 row: welcome_message, text.
