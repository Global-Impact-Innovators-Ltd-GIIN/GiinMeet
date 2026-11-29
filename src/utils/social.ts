// Wave C (Channels, Communities, Status, Voice rooms) - shared types,
// on-device store, server probe and server API helpers.
//
// Honesty rules, same as Teams (Phase 3):
// - Until giinmeet_parity_social.sql runs, every hub says so plainly
//   and works on the on-device copy only. Nothing pretends the server
//   saved it: local-only rows carry savedOnDevice: true and the hub
//   banner names the SQL file.
// - The server routes (app/api/channels, communities, status,
//   voice-rooms) are the only writers once the SQL runs. They verify
//   the caller server-side and answer 401 without a session token.
// - Voice rooms are audio-only by design. The live room uses the
//   device microphone and browser speech recognition for captions.
//   Remote audio needs a LiveKit token, and the token route only mints
//   one for a real meeting row, so a voice room does not mint one yet.

import { supabase } from '../supabaseClient';

export const SOCIAL_NOT_SET_UP_MESSAGE =
  'Social hubs are not set up on the server yet. Run giinmeet_parity_social.sql in the Supabase SQL Editor first. Until then everything here is saved on this device only.';

export interface SocialChannel {
  id: string;
  name: string;
  description: string;
  color: string;
  picture?: string | null;
  visibility: 'public' | 'private';
  ownerId: string;
  ownerName: string;
  followers: number;
  following: boolean;
  muted: boolean;
  createdAt: string;
  savedOnDevice?: boolean;
}

export interface ChannelPost {
  id: string;
  channelId: string;
  authorName: string;
  text: string;
  kind: 'text' | 'photo' | 'poll';
  imageData?: string | null;
  pollQuestion?: string;
  pollOptions?: { label: string; votes: number }[];
  views: number;
  reactions: Record<string, number>;
  myReaction?: string | null;
  createdAt: string;
  savedOnDevice?: boolean;
}

export interface SocialCommunity {
  id: string;
  name: string;
  about: string;
  type: 'School' | 'Company' | 'Church' | 'Other';
  color: string;
  picture?: string | null;
  ownerId: string;
  ownerName: string;
  memberCount: number;
  groups: { name: string; teamId?: string | null }[];
  members: { id: string; name: string; email: string; role: 'admin' | 'member' }[];
  invites: string[];
  allowLinkJoin: boolean;
  membersCanCreateGroups: boolean;
  announcementsAdminOnly: boolean;
  announcement: string;
  createdAt: string;
  savedOnDevice?: boolean;
}

export interface StatusUpdate {
  id: string;
  ownerId: string;
  ownerName: string;
  kind: 'text' | 'photo' | 'clip';
  text: string;
  caption: string;
  color: string;
  imageData?: string | null;
  audience: 'contacts' | 'everyone' | 'close';
  views: number;
  seenBy: string[];
  reactions: Record<string, number>;
  createdAt: string;
  expiresAt: string;
  savedOnDevice?: boolean;
}

export interface VoiceRoom {
  id: string;
  title: string;
  topic: string;
  rules: string;
  language: string;
  hostId: string;
  hostName: string;
  live: boolean;
  listenerCount: number;
  speakers: { id: string; name: string }[];
  listeners: { id: string; name: string }[];
  raisedHands: { id: string; name: string }[];
  createdAt: string;
  savedOnDevice?: boolean;
}

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60 * 1000) return 'just now';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / (60 * 1000))}m ago`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / (60 * 60 * 1000))}h ago`;
  return `${Math.floor(diff / (24 * 60 * 60 * 1000))}d ago`;
}

export function hoursLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const h = Math.floor(ms / (60 * 60 * 1000));
  const m = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000));
  if (h <= 0) return `${m}m left`;
  return `${h}h ${m}m left`;
}

export function loadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the in-memory copy still works for
    // this session, the next reload starts empty.
  }
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

// Probe: do the social tables exist yet? Same pattern as
// probeTeamsSupport in supabaseClient.ts. A missing table is
// "not set up yet", never a crash.
let socialSupportedCache: boolean | null = null;
export async function probeSocialSupport(): Promise<boolean> {
  if (socialSupportedCache !== null) return socialSupportedCache;
  try {
    const { error } = await supabase.from('social_channels').select('id').limit(1);
    socialSupportedCache = !error;
  } catch {
    socialSupportedCache = false;
  }
  return socialSupportedCache;
}

export async function getAccessToken(): Promise<string | null> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token || null;
  } catch {
    return null;
  }
}

export async function socialGet(path: string): Promise<{ ok: boolean; status: number; data: any }> {
  const token = await getAccessToken();
  if (!token) return { ok: false, status: 401, data: null };
  try {
    const res = await fetch(`${path}${path.includes('?') ? '&' : '?'}accessToken=${encodeURIComponent(token)}`);
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export async function socialPost(path: string, body: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  const token = await getAccessToken();
  if (!token) return { ok: false, status: 401, data: null };
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, accessToken: token }),
    });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export const SOCIAL_COLORS = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0891B2'];

export const SOCIAL_REACTIONS = ['❤️', '👍', '👏', '🔥', '🙏'];

export const STATUS_COLORS = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0F766E', '#1E293B'];

export function initials(name: string): string {
  const parts = (name || '?').trim().split(/\s+/);
  return (parts[0]?.[0] || '?').toUpperCase() + (parts[1]?.[0] || '').toUpperCase();
}
