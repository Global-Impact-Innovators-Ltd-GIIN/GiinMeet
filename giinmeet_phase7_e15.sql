-- Phase 7 (E15), organisation integrations: Slack notices, with
-- WhatsApp and Google Drive recorded as not connected until their
-- provider keys exist.
-- Run once in the Supabase SQL Editor.
--
-- organisation_integrations: one row per organisation per kind.
-- kind is 'slack' | 'whatsapp' | 'google_drive'. config holds that
-- integration's own settings as JSON: Slack stores
-- { url, events[] } where url is the organisation's own Slack
-- incoming webhook URL and events is a subset of
-- meeting.created / meeting.started / meeting.ended. Only the
-- server routes read or write this table, so RLS is on with no
-- client policies, and the Slack URL is only ever returned to the
-- organisation's owner or an admin.
--
-- WhatsApp and Google Drive have NO rows that send anything: a
-- WhatsApp row, if one is ever written, only records
-- { status: 'needs_provider_key' } with active false, and a Drive
-- row only { status: 'needs_oauth_keys' } with active false. No
-- WhatsApp number and no Google credential is ever stored here.
-- Moodle and Canvas (LTI) have no table at all: that is follow-up
-- work, not part of this step.
--
-- Until this SQL runs, the Integrations panel reports
-- NOT_CONFIGURED and no Slack notice goes out; meetings still work.
create table if not exists public.organisation_integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  kind text not null check (kind in ('slack', 'whatsapp', 'google_drive')),
  config jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, kind)
);

create index if not exists organisation_integrations_org_idx
  on public.organisation_integrations (org_id, kind);

alter table public.organisation_integrations enable row level security;

-- No client-side policies: this table is read and written only by
-- the server route (/api/organisations/integrations) with the
-- service-role key, which bypasses row level security. The route
-- checks the caller is the organisation's owner or an admin, and
-- the Slack delivery helper (app/api/_lib/phaseD.ts) reads only
-- active Slack rows for the meeting's own organisation.
