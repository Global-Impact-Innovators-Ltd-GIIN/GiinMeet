-- GiinMeet Phase 1 (item 5): guests can chat out of the box.
--
-- Run once in the Supabase SQL Editor, AFTER giinmeet_superadmin.sql
-- (that file creates the system_settings table and the
-- guest_chat_enabled() function this file updates). Safe to run more
-- than once: the upsert and the function definition are both
-- idempotent, and nothing else in this file touches any other key.
--
-- Why two changes, not one:
--   1. The stored row: giinmeet_superadmin.sql seeded guests_can_chat
--      as {"enabled": false}, and the app reads the stored row first,
--      so flipping only the code default would leave every existing
--      deployment off. This upsert turns the stored row on.
--   2. The function default: guest_chat_enabled() is what the
--      "Guests may send chat when enabled" INSERT policy on
--      public.messages reads. Its fallback was false, so a missing or
--      cleared row meant guests could not send even though the code
--      default said they could. The fallback is now true, matching
--      the code default in src/supabaseClient.ts.
-- The superadmin portal toggle still works exactly as before: it
-- writes the stored row, the app and the policy both read that row,
-- so a superadmin can turn guest chat off again at any time.

insert into public.system_settings (key, value) values
  ('guests_can_chat', '{"enabled": true}'::jsonb)
on conflict (key) do update set
  value = '{"enabled": true}'::jsonb,
  updated_at = now();

create or replace function public.guest_chat_enabled()
returns boolean
language sql
stable
as $$
  select coalesce(
    (select (value ->> 'enabled')::boolean
     from public.system_settings where key = 'guests_can_chat'),
    true
  );
$$;
