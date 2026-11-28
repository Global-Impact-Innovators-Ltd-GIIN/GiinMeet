-- Phase 7 (E5 + E6 + E7), paid meetings, ticketed events, tips.
-- Run once in the Supabase SQL Editor.
--
-- PAYMENT RULE (Suku, 28 November 2026, hard limit): payments must
-- be fully inclusive, Mobile Money, bank cards and all other payment
-- methods, not Mobile Money only. NO payment provider has been chosen
-- for GiinMeet and NO keys exist. Nothing in this file, or in the
-- code that reads it, charges anyone: until a provider is connected,
-- every payment is recorded as 'reserved' (E5/E6) or 'pledged' (E7)
-- and the interface says so in plain words. A row only ever becomes
-- 'paid' when a connected provider verifies it, or when the host
-- grants access by hand (method 'host_granted', no money taken).
-- GiinMeet's share is a recorded setting, not a charge: the
-- platform_fee_percent in giinmeet_payment_settings. SUKU / GIIN TO
-- CONFIRM: the share percentage. The default below is 0, meaning no
-- share is taken until Giin sets one; do not read a share into it
-- that Giin has not agreed.
--
-- E5, paid meetings: meetings.price_amount_cents,
-- meetings.price_currency and meetings.is_paid. A meeting with no
-- price, or a price of 0, is free. Join is gated on a 'paid' row in
-- meeting_payments (the LiveKit token route enforces it, the host
-- admits from the waiting room, and the waiting room shows the price
-- before anyone joins).
-- E6, ticketed events: event_ticket_types (one event is one meeting)
-- and event_registrations. A registration starts 'reserved' and
-- only becomes 'paid' on provider verification; the host marks
-- arrivals 'checked_in' at the door. quantity_sold counts paid
-- tickets only, so a reservation never looks like a sale.
-- E7, tips: stream_tips, one row per tip, status 'pledged' until a
-- provider is connected and verifies it. Totals are sums of pledged
-- tips, labelled as pledged, never as money received.
alter table public.meetings
  add column if not exists price_amount_cents integer not null default 0,
  add column if not exists price_currency text not null default 'RWF',
  add column if not exists is_paid boolean not null default false;

create table if not exists public.giinmeet_payment_settings (
  id integer primary key default 1,
  platform_fee_percent numeric(5, 2) not null default 0,
  provider_name text,
  provider_connected boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint giinmeet_payment_settings_single_row check (id = 1),
  constraint giinmeet_payment_settings_fee_range check (platform_fee_percent >= 0 and platform_fee_percent <= 100)
);

insert into public.giinmeet_payment_settings (id, platform_fee_percent, provider_name, provider_connected)
values (1, 0, null, false)
on conflict (id) do nothing;

create table if not exists public.meeting_payments (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  payer_user_id uuid,
  payer_participant_row_id uuid,
  payer_name text not null default '',
  payer_email text not null default '',
  amount_cents integer not null default 0,
  currency text not null default 'RWF',
  payment_method text not null default 'other',
  status text not null default 'reserved',
  provider text,
  provider_reference text,
  platform_fee_cents integer not null default 0,
  host_amount_cents integer not null default 0,
  granted_by uuid,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint meeting_payments_status check (status in ('reserved', 'paid', 'refunded', 'failed')),
  constraint meeting_payments_method check (payment_method in ('mobile_money', 'card', 'bank_transfer', 'other', 'host_granted'))
);

create index if not exists meeting_payments_meeting_idx
  on public.meeting_payments (meeting_id, status, created_at);
create index if not exists meeting_payments_payer_idx
  on public.meeting_payments (meeting_id, payer_user_id, payer_email);

create table if not exists public.event_ticket_types (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  name text not null default 'General',
  price_cents integer not null default 0,
  currency text not null default 'RWF',
  quantity_total integer,
  created_at timestamptz not null default now(),
  constraint event_ticket_types_price check (price_cents >= 0),
  constraint event_ticket_types_quantity check (quantity_total is null or quantity_total > 0)
);

create index if not exists event_ticket_types_meeting_idx
  on public.event_ticket_types (meeting_id, created_at);

create table if not exists public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  ticket_type_id uuid references public.event_ticket_types(id) on delete set null,
  registrant_user_id uuid,
  registrant_name text not null default '',
  registrant_email text not null default '',
  quantity integer not null default 1,
  amount_cents integer not null default 0,
  currency text not null default 'RWF',
  payment_method text not null default 'other',
  status text not null default 'reserved',
  provider_reference text,
  checked_in_at timestamptz,
  created_at timestamptz not null default now(),
  constraint event_registrations_status check (status in ('reserved', 'paid', 'checked_in', 'cancelled')),
  constraint event_registrations_quantity check (quantity > 0)
);

create index if not exists event_registrations_meeting_idx
  on public.event_registrations (meeting_id, status, created_at);

create table if not exists public.stream_tips (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  tipper_user_id uuid,
  tipper_name text not null default 'Anonymous',
  amount_cents integer not null default 0,
  currency text not null default 'RWF',
  payment_method text not null default 'other',
  message text not null default '',
  status text not null default 'pledged',
  provider text,
  provider_reference text,
  created_at timestamptz not null default now(),
  constraint stream_tips_status check (status in ('pledged', 'paid', 'refunded')),
  constraint stream_tips_amount check (amount_cents > 0)
);

create index if not exists stream_tips_meeting_idx
  on public.stream_tips (meeting_id, created_at);

alter table public.giinmeet_payment_settings enable row level security;
alter table public.meeting_payments enable row level security;
alter table public.event_ticket_types enable row level security;
alter table public.event_registrations enable row level security;
alter table public.stream_tips enable row level security;

-- No client-side policies: every table above is read and written
-- only by the server routes (/api/payments/status,
-- /api/meetings/paid, /api/events/tickets, /api/stream/tips and the
-- LiveKit token gate) with the service-role key, which bypasses row
-- level security. The routes check host, paid, or registrant access
-- on every call, and no route ever charges a card or a Mobile Money
-- account: there is no provider to charge through.
