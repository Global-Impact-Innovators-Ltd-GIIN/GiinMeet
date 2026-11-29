-- Parity Wave E (New 35, 36, 37): in-app wallet, payout dashboard
-- for hosts, creator subscriptions. Run once in the Supabase SQL Editor.
--
-- PAYMENT RULE (Suku, 28 November 2026, hard limit): payments must
-- be fully inclusive, Mobile Money, bank cards and all other payment
-- methods, not Mobile Money only. NO payment provider has been chosen
-- for GiinMeet and NO keys exist. Nothing in this file, or in the
-- code that reads it, charges anyone: until a provider is connected,
-- every wallet top-up and send is recorded 'reserved', every
-- subscription is recorded 'reserved', every tip stays 'pledged',
-- and every payout request is recorded 'requested'. A row only ever
-- becomes 'paid' when a connected provider verifies it. The wallet
-- balance is a pledged balance, never real money received, and the
-- screens say so in plain words.
--
-- Tables: wallet_accounts (one per user, settings live here),
-- wallet_transactions (every top-up, send, ticket, subscription and
-- payout movement, all reserved or pledged until a provider is live),
-- wallet_payment_methods (saved MoMo, card and bank details, last
-- four digits only, never a full number or a PIN), subscription_tiers
-- (a creator's monthly tiers per channel), creator_subscriptions
-- (one row per follower subscription, reserved until verified),
-- payout_requests (a host's request, recorded only, no money moves).
-- Earnings for the payout dashboard are read from the Phase 7 tables
-- (meeting_payments, event_registrations, stream_tips) plus
-- creator_subscriptions here; no earnings table is duplicated.

create table if not exists public.wallet_accounts (
  user_id uuid primary key,
  balance_cents integer not null default 0,
  currency text not null default 'RWF',
  auto_topup_enabled boolean not null default false,
  auto_topup_below_cents integer not null default 1000000,
  daily_limit_cents integer,
  default_method text not null default 'mobile_money',
  display_currency text not null default 'RWF',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wallet_accounts_balance check (balance_cents >= 0),
  constraint wallet_accounts_method check (default_method in ('mobile_money', 'card', 'bank_transfer', 'other'))
);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null default 'top_up',
  direction text not null default 'in',
  label text not null default '',
  detail text not null default '',
  amount_cents integer not null default 0,
  currency text not null default 'RWF',
  status text not null default 'reserved',
  reference text not null default '',
  related_id uuid,
  created_at timestamptz not null default now(),
  constraint wallet_transactions_kind check (kind in ('top_up', 'send', 'receive', 'ticket', 'subscription', 'payout', 'tip')),
  constraint wallet_transactions_direction check (direction in ('in', 'out')),
  constraint wallet_transactions_status check (status in ('reserved', 'pledged', 'paid', 'cancelled')),
  constraint wallet_transactions_amount check (amount_cents > 0)
);

create index if not exists wallet_transactions_user_idx
  on public.wallet_transactions (user_id, created_at desc);
create index if not exists wallet_transactions_reference_idx
  on public.wallet_transactions (reference);

create table if not exists public.wallet_payment_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null default 'mobile_money',
  label text not null default '',
  detail text not null default '',
  last_four text not null default '',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  constraint wallet_payment_methods_kind check (kind in ('mobile_money', 'card', 'bank_transfer', 'other'))
);

create index if not exists wallet_payment_methods_user_idx
  on public.wallet_payment_methods (user_id, created_at);

create table if not exists public.subscription_tiers (
  id uuid primary key default gen_random_uuid(),
  creator_user_id uuid not null,
  channel_slug text not null default 'my-channel',
  channel_title text not null default '',
  name text not null default '',
  price_cents integer not null default 0,
  currency text not null default 'RWF',
  perks text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint subscription_tiers_price check (price_cents >= 0)
);

create index if not exists subscription_tiers_channel_idx
  on public.subscription_tiers (channel_slug, active, created_at);
create index if not exists subscription_tiers_creator_idx
  on public.subscription_tiers (creator_user_id, created_at);

create table if not exists public.creator_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tier_id uuid references public.subscription_tiers(id) on delete set null,
  creator_user_id uuid not null,
  subscriber_user_id uuid,
  subscriber_name text not null default '',
  subscriber_email text not null default '',
  channel_slug text not null default 'my-channel',
  channel_title text not null default '',
  amount_cents integer not null default 0,
  currency text not null default 'RWF',
  payment_method text not null default 'other',
  status text not null default 'reserved',
  reference text not null default '',
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  constraint creator_subscriptions_status check (status in ('reserved', 'active', 'cancelled')),
  constraint creator_subscriptions_amount check (amount_cents >= 0)
);

create index if not exists creator_subscriptions_tier_idx
  on public.creator_subscriptions (tier_id, status, created_at);
create index if not exists creator_subscriptions_subscriber_idx
  on public.creator_subscriptions (subscriber_user_id, status, created_at);
create index if not exists creator_subscriptions_creator_idx
  on public.creator_subscriptions (creator_user_id, status, created_at);

create table if not exists public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  amount_cents integer not null default 0,
  currency text not null default 'RWF',
  destination text not null default 'mobile_money',
  destination_detail text not null default '',
  status text not null default 'requested',
  reference text not null default '',
  created_at timestamptz not null default now(),
  constraint payout_requests_status check (status in ('requested', 'sent', 'cancelled')),
  constraint payout_requests_amount check (amount_cents > 0),
  constraint payout_requests_destination check (destination in ('mobile_money', 'card', 'bank_transfer', 'other'))
);

create index if not exists payout_requests_user_idx
  on public.payout_requests (user_id, created_at desc);

alter table public.wallet_accounts enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.wallet_payment_methods enable row level security;
alter table public.subscription_tiers enable row level security;
alter table public.creator_subscriptions enable row level security;
alter table public.payout_requests enable row level security;

-- No client-side policies: every table above is read and written
-- only by the server routes (/api/wallet, /api/payouts,
-- /api/subscriptions) with the service-role key, which bypasses row
-- level security. The routes check the signed-in caller on every
-- call, and no route ever charges a card or a Mobile Money account:
-- there is no provider to charge through.
