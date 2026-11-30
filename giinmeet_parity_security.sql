-- Parity Wave K, Security (New 42 two-step verification with a PIN).
--
-- A PIN second step after sign-in, and the emailed recovery codes
-- that remove a forgotten PIN. Run once in the Supabase SQL Editor.
-- Until it runs, the PIN setup refuses honestly (the server answers
-- NOT_CONFIGURED) and no PIN is ever stored on the device as the only
-- copy. Offline mode needs no new table: the outbox and the cached
-- chats and notes live on the device only, by design.
--
-- Row level security is ON for every table and no client policy is
-- created: only the server routes (service-role key) read and write
-- these tables, the same pattern as the other phase SQL files.
--
-- How the PIN is stored: never plaintext. The server stores a scrypt
-- hash (scrypt$v1$<salt hex>$<hash hex>, random 16-byte salt per user,
-- N=16384, r=8, p=1, 64-byte output) in pin_verification.pin_hash.
-- The PIN itself is never logged, never returned, and never shown
-- back to the user. Recovery codes are stored as SHA-256 hashes,
-- single use, 15 minutes to live.

-- PIN verification: one row per user who turned two-step on.
create table if not exists public.pin_verification (
  user_id uuid primary key,
  pin_hash text not null,
  enabled boolean not null default true,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pin_verification_locked_idx on public.pin_verification (locked_until);
alter table public.pin_verification enable row level security;

-- PIN recovery codes: one row per code sent to the user's email.
-- A code removes the PIN (it never reveals it) and can be used once.
create table if not exists public.pin_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  code_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pin_recovery_codes_user_idx on public.pin_recovery_codes (user_id, created_at desc);
alter table public.pin_recovery_codes enable row level security;
