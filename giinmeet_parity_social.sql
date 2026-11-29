-- =====================================================================
-- GiinMeet Wave C (parity build) - Channels, Communities, Status,
-- Voice rooms (New 10, 11, 12, 21)
-- (RUN IN SUPABASE SQL EDITOR, GIIN org project, the giinmeet project)
-- =====================================================================
-- RUN ORDER: deploy the Wave C code FIRST, then run this file once.
-- The new code probe-gates every social read/write, so before this
-- runs each hub says honestly "not set up on the server yet" and
-- works on the on-device copy only, instead of crashing. If this file
-- ran first, the OLD app would simply ignore the new tables (nothing
-- in it reads them).
--
-- WHAT THIS CREATES:
--   * social_channels       - broadcast channels (owner posts, rest read)
--   * channel_follows       - channel_id + user_id, follower counts
--   * channel_posts         - posts in a channel (text, photo, poll)
--   * channel_post_reactions - one reaction per user per post
--   * communities           - a school or organisation shell
--   * community_members     - community_id + user_id + role
--   * community_groups      - groups inside a community (name, team_id)
--   * statuses              - 24-hour updates, expires_at = created + 24h
--   * status_reactions      - one row per reaction on a status
--   * voice_rooms           - drop-in audio rooms, live flag
--   * voice_room_participants - room_id + user_id + role + hand_raised
--
-- SECURITY: RLS is ON on every table with NO client policies at all.
-- Only the service-role key (the app/api routes) can read or write
-- these tables. The anon/authenticated keys get nothing, so a client
-- can never add itself as a channel owner, a community admin, or a
-- voice room host. Every permission check (owner-only post, admin-only
-- announcement, host-only end) also runs again in the route.
-- =====================================================================

-- 1. Channels -----------------------------------------------------------
create table if not exists public.social_channels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  color text not null default '#2563EB',
  picture text,
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_name text not null default '',
  follower_count integer not null default 0,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.channel_follows (
  channel_id uuid not null references public.social_channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamp with time zone default now() not null,
  primary key (channel_id, user_id)
);

create table if not exists public.channel_posts (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.social_channels(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null default '',
  text text not null default '',
  kind text not null default 'text' check (kind in ('text', 'photo', 'poll')),
  image_data text,
  poll_question text,
  poll_options jsonb,
  view_count integer not null default 0,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.channel_post_reactions (
  post_id uuid not null references public.channel_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null,
  created_at timestamp with time zone default now() not null,
  primary key (post_id, user_id)
);

-- 2. Communities --------------------------------------------------------
create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  about text not null default '',
  type text not null default 'Other' check (type in ('School', 'Company', 'Church', 'Other')),
  color text not null default '#059669',
  picture text,
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_name text not null default '',
  invites text[] not null default '{}',
  allow_link_join boolean not null default true,
  members_can_create_groups boolean not null default true,
  announcements_admin_only boolean not null default true,
  announcement text not null default '',
  created_at timestamp with time zone default now() not null
);

create table if not exists public.community_members (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '',
  email text not null default '',
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamp with time zone default now() not null,
  primary key (community_id, user_id)
);

create table if not exists public.community_groups (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  name text not null,
  team_id uuid references public.teams(id) on delete set null,
  created_at timestamp with time zone default now() not null
);

-- 3. Status (24 hours) --------------------------------------------------
create table if not exists public.statuses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_name text not null default '',
  kind text not null default 'text' check (kind in ('text', 'photo', 'clip')),
  text text not null default '',
  caption text not null default '',
  color text not null default '#2563EB',
  image_data text,
  audience text not null default 'contacts' check (audience in ('contacts', 'everyone', 'close')),
  view_count integer not null default 0,
  seen_by text[] not null default '{}',
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone not null
);

create table if not exists public.status_reactions (
  id uuid primary key default gen_random_uuid(),
  status_id uuid not null references public.statuses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null,
  created_at timestamp with time zone default now() not null
);

-- 4. Voice rooms (audio only) -------------------------------------------
create table if not exists public.voice_rooms (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  topic text not null default '',
  rules text not null default '',
  language text not null default 'English',
  host_id uuid not null references auth.users(id) on delete cascade,
  host_name text not null default '',
  live boolean not null default true,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.voice_room_participants (
  room_id uuid not null references public.voice_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '',
  role text not null default 'listener' check (role in ('speaker', 'listener')),
  hand_raised boolean not null default false,
  joined_at timestamp with time zone default now() not null,
  primary key (room_id, user_id)
);

-- 5. Indexes -------------------------------------------------------------
create index if not exists idx_channel_posts_channel on public.channel_posts (channel_id, created_at desc);
create index if not exists idx_channel_follows_user on public.channel_follows (user_id);
create index if not exists idx_community_members_community on public.community_members (community_id);
create index if not exists idx_community_groups_community on public.community_groups (community_id);
create index if not exists idx_statuses_live on public.statuses (expires_at, created_at desc);
create index if not exists idx_voice_room_participants_room on public.voice_room_participants (room_id);

-- 6. RLS on, no client policies ------------------------------------------
-- No policies are created on purpose: the anon and authenticated keys
-- cannot read or write any of these tables directly. Only the
-- service-role key used by the app/api routes can, and the routes
-- verify the caller and the permission on every call.
alter table public.social_channels enable row level security;
alter table public.channel_follows enable row level security;
alter table public.channel_posts enable row level security;
alter table public.channel_post_reactions enable row level security;
alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.community_groups enable row level security;
alter table public.statuses enable row level security;
alter table public.status_reactions enable row level security;
alter table public.voice_rooms enable row level security;
alter table public.voice_room_participants enable row level security;
