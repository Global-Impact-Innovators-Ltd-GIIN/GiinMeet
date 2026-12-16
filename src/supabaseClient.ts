import { createClient } from '@supabase/supabase-js';
import { meetingCodeForId } from './utils/meetingCode';
import { parseDurationMinutes } from './utils/tiers';
import { saveOfflineNotes } from './utils/offline';

// Supabase configuration. No credentials are hardcoded here: the app fails
// loudly at startup when NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are
// missing, instead of silently pointing at a stale or deleted project.
// NOTE: Next.js only inlines env vars into the browser bundle when they are
// read with STATIC process.env.NEXT_PUBLIC_* access. A dynamic lookup such as
// process.env[key] is NOT inlined, so the browser would see undefined and the
// app would fail to start. VITE_* is kept as a fallback for local tooling.
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    '[GiinMeet] Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (or VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) in .env. ' +
    'The app will not start with missing credentials.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export const isSupabaseConfigured =
  supabaseUrl !== undefined &&
  supabaseAnonKey !== undefined;

export interface GiinUser {
  id: string;
  email: string;
  name: string;
  domain: string;
  workspaceName: string;
  is_premium?: boolean;
  is_superadmin?: boolean;
  avatar_url?: string;
}

// Random 6-character meeting passcode, generated with crypto randomness and
// stored on the meeting row, never derived from the meeting ID, so it cannot
// be guessed by anyone who knows the meeting ID.
export const generateMeetingPasscode = (): string => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
};

// The LiveKit room for a meeting is addressed by a stable slug derived from
// the meeting ID, so no extra column is needed on the meetings table.
export const getMeetingRoomSlug = (meetingId: string): string => `meet-${meetingId}`;

// Find the LiveKit room for a meeting, creating it when it does not exist yet.
// Returns the room row, or null when it cannot be ensured (for example a
// guest with no signed-in session, or the rooms INSERT policy has not been
// applied yet, see rooms_insert_policy_patch.sql). Never throws: callers
// surface the missing room through the token error UI instead.
// Build the shareable invite link for a meeting. The passcode is only
// included when the meeting actually has one - an open meeting (no
// passcode) gets a clean link with no passcode parameter, so guests are
// never asked for a code that does not exist.
// One canonical link per room (Suku, 2026-12-11): a personal room
// session always shows its permanent slug link, the exact link on
// the dashboard, in the room, in share buttons and calendar invites.
// Other meetings show the short abc-defg-hij code link.
export const rememberMeetingSlug = (meetingId: string, slug: string) => {
  try { if (meetingId && slug) localStorage.setItem(`giin_meeting_slug_${meetingId}`, slug); } catch { /* storage unavailable */ }
};
export const meetingSlugFor = (meetingId: string): string | null => {
  try { return localStorage.getItem(`giin_meeting_slug_${meetingId}`); } catch { return null; }
};

export const buildJoinLink = (meetingId: string, passcode?: string | null, personalSlug?: string | null): string => {
  void passcode;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://giinmeet.nimdaukus.com';
  const slug = personalSlug || meetingSlugFor(meetingId);
  if (slug) return `${origin}/${slug}`;
  return `${origin}/${meetingCodeForId(meetingId)}`;
};

// Personal rooms (Phase 1): one permanent room per user, addressed by a
// stable slug under the user's name, the link never changes, so it can be
// printed on a card, put in an email signature, or shared once in a group.
// The slug is URL-safe, lowercase, and unique across all users.
export const slugifyPersonalRoom = (source: string): string => {
  const slug = (source || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
  return slug || 'room';
};

export const buildPersonalRoomLink = (slug: string): string => {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/#/room/${slug}`;
};

// Phase C1 (25), the short, memorable link: giinmeet.../<handle>.
// It redirects to the room link above, so the same join rules apply.
export const buildShortPersonalRoomLink = (slug: string): string => {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/${slug}`;
};

export interface PersonalRoom {
  id: string;
  user_id: string;
  slug: string;
  title: string;
  passcode?: string | null;
  require_waiting_room?: boolean;
}

// Columns of `meetings` the browser is allowed to read. The `passcode`
// column is deliberately NOT in this list: it is hidden from anon reads
// by giinmeet_passcode_lockdown.sql, so every client-side meetings query
// must use this list instead of select('*'), a select('*') would fail
// once the column is revoked. The passcode is only ever read server-side
// (verify-passcode route, host-only passcode route).
// Round 9 (9C): meeting link expiry. Modes: 'on-end' (the link dies when
// the meeting ends, the default for instant meetings) or '1m' / '2m' /
// '3m' / '6m' / '12m' (the link lives that many months from the
// meeting's scheduled time). The columns only exist once
// giinmeet_link_expiry.sql has been run, the probe below keeps every
// read/write working until then.
export const LINK_EXPIRY_OPTIONS = [
  { mode: 'on-end', label: 'Expires when the meeting ends' },
  { mode: '1m', label: '1 month' },
  { mode: '2m', label: '2 months' },
  { mode: '3m', label: '3 months' },
  { mode: '6m', label: '6 months' },
  { mode: '12m', label: '12 months' },
];

export const computeLinkExpiry = (mode: string, fromTime: string): string | null => {
  if (!mode || mode === 'on-end') return null;
  const months = parseInt(mode, 10) || 1;
  const d = new Date(fromTime);
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
};

export const formatLinkExpiry = (mode?: string | null, expiresAt?: string | null): string => {
  if (!mode || mode === 'on-end') return 'Expires when the meeting ends';
  if (expiresAt) return 'Link expires ' + new Date(expiresAt).toLocaleDateString();
  return 'Link expires in ' + mode;
};

// Probe once per session whether the link-expiry columns exist. A missing
// column errors the select, which is the signal, never a failure.
let linkExpirySupportedCache: boolean | null = null;
export async function probeLinkExpirySupport(): Promise<boolean> {
  if (linkExpirySupportedCache !== null) return linkExpirySupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('link_expires_at').limit(1);
    linkExpirySupportedCache = !error;
  } catch (e) {
    linkExpirySupportedCache = false;
  }
  return linkExpirySupportedCache;
}

// Phase 1, same probe for the reminder columns (giinmeet_phase1.sql):
// reminder_enabled / reminder_minutes_before / reminder_sent_at.
let reminderSupportedCache: boolean | null = null;
export async function probeReminderSupport(): Promise<boolean> {
  if (reminderSupportedCache !== null) return reminderSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('reminder_sent_at').limit(1);
    reminderSupportedCache = !error;
  } catch (e) {
    reminderSupportedCache = false;
  }
  return reminderSupportedCache;
}

// Phase 1, same probe for the recurring-series columns
// (series_id / recurrence_rule / recurrence_count).
let seriesSupportedCache: boolean | null = null;
export async function probeSeriesSupport(): Promise<boolean> {
  if (seriesSupportedCache !== null) return seriesSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('series_id').limit(1);
    seriesSupportedCache = !error;
  } catch (e) {
    seriesSupportedCache = false;
  }
  return seriesSupportedCache;
}

// Phase 3 (Feature 3), team workspaces: same probe for the teams
// tables (giinmeet_phase3_teams.sql) and for the meetings.team_id
// column. A missing table/column is "not set up yet", never a crash ,
// every team read returns an empty list and every team write throws
// an honest error until the SQL runs.
let teamsSupportedCache: boolean | null = null;
export async function probeTeamsSupport(): Promise<boolean> {
  if (teamsSupportedCache !== null) return teamsSupportedCache;
  try {
    const { error } = await supabase.from('teams').select('id').limit(1);
    teamsSupportedCache = !error;
  } catch (e) {
    teamsSupportedCache = false;
  }
  return teamsSupportedCache;
}

let teamMeetingSupportedCache: boolean | null = null;
export async function probeTeamMeetingSupport(): Promise<boolean> {
  if (teamMeetingSupportedCache !== null) return teamMeetingSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('team_id').limit(1);
    teamMeetingSupportedCache = !error;
  } catch (e) {
    teamMeetingSupportedCache = false;
  }
  return teamMeetingSupportedCache;
}

export const TEAMS_NOT_SET_UP_MESSAGE =
  'Team workspaces are not set up yet, run giinmeet_phase3_teams.sql in the Supabase SQL Editor first.';

// Wave C (parity build), same probe for the social tables
// (giinmeet_parity_social.sql): channels, communities, statuses and
// voice rooms. A missing table is "not set up yet", never a crash;
// every social hub falls back to its on-device copy until it runs.
let socialSupportedCache: boolean | null = null;
export async function probeSocialSupport(): Promise<boolean> {
  if (socialSupportedCache !== null) return socialSupportedCache;
  try {
    const { error } = await supabase.from('social_channels').select('id').limit(1);
    socialSupportedCache = !error;
  } catch (e) {
    socialSupportedCache = false;
  }
  return socialSupportedCache;
}

export const SOCIAL_NOT_SET_UP_MESSAGE =
  'Social hubs are not set up yet, run giinmeet_parity_social.sql in the Supabase SQL Editor first.';

// Phase D, same probe for the meetings.e2ee_enabled column
// (giinmeet_phaseD.sql). Until it runs, the encryption toggle is
// hidden and meetings behave exactly as before.
let e2eeSupportedCache: boolean | null = null;
export async function probeE2eeSupport(): Promise<boolean> {
  if (e2eeSupportedCache !== null) return e2eeSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('e2ee_enabled').limit(1);
    e2eeSupportedCache = !error;
  } catch (e) {
    e2eeSupportedCache = false;
  }
  return e2eeSupportedCache;
}

export const PHASED_NOT_SET_UP_MESSAGE =
  'Phase D is not set up yet, run giinmeet_phaseD.sql in the Supabase SQL Editor first.';

// Phase D, same probe for the meetings.organisation_id column.
let organisationSupportedCache: boolean | null = null;
export async function probeOrganisationSupport(): Promise<boolean> {
  if (organisationSupportedCache !== null) return organisationSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('organisation_id').limit(1);
    organisationSupportedCache = !error;
  } catch (e) {
    organisationSupportedCache = false;
  }
  return organisationSupportedCache;
}

// Phase 6 (D5), same probe for the meetings.welcome_message column.
let welcomeMessageSupportedCache: boolean | null = null;
export async function probeWelcomeMessageSupport(): Promise<boolean> {
  if (welcomeMessageSupportedCache !== null) return welcomeMessageSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('welcome_message').limit(1);
    welcomeMessageSupportedCache = !error;
  } catch (e) {
    welcomeMessageSupportedCache = false;
  }
  return welcomeMessageSupportedCache;
}

// Phase 7 (E5), same probe for the meetings price columns
// (price_amount_cents, price_currency, is_paid).
let paidPriceSupportedCache: boolean | null = null;
export async function probePaidPriceSupport(): Promise<boolean> {
  if (paidPriceSupportedCache !== null) return paidPriceSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('price_amount_cents').limit(1);
    paidPriceSupportedCache = !error;
  } catch (e) {
    paidPriceSupportedCache = false;
  }
  return paidPriceSupportedCache;
}

// Phase 7 (E9), same probe for the meetings.is_webinar column.
let webinarSupportedCache: boolean | null = null;
export async function probeWebinarSupport(): Promise<boolean> {
  if (webinarSupportedCache !== null) return webinarSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('is_webinar').limit(1);
    webinarSupportedCache = !error;
  } catch (e) {
    webinarSupportedCache = false;
  }
  return webinarSupportedCache;
}

// Phase 7 (E9), the meeting columns to read, with the webinar flag
// added only when the column exists, so the read never fails before
// giinmeet_phase7_rooms_webinar.sql runs.
export async function meetingColumnsWithWebinar(): Promise<string> {
  return (await probeWebinarSupport())
    ? MEETING_PUBLIC_COLUMNS + ',is_webinar'
    : MEETING_PUBLIC_COLUMNS;
}

// Phase 7 (E10), same probe for the meetings.certificates_enabled column.
let certificatesSupportedCache: boolean | null = null;
export async function probeCertificatesSupport(): Promise<boolean> {
  if (certificatesSupportedCache !== null) return certificatesSupportedCache;
  try {
    const { error } = await supabase.from('meetings').select('certificates_enabled').limit(1);
    certificatesSupportedCache = !error;
  } catch (e) {
    certificatesSupportedCache = false;
  }
  return certificatesSupportedCache;
}

// ---- System settings (Superadmin portal) ---------------------------
// Public read of the system_settings table (giinmeet_superadmin.sql).
// Every field falls back to the built-in default when the table or
// the key is missing, the app then behaves exactly as before, and
// the portal reports "not set up yet" instead of crashing.
export interface SystemSettings {
  guestsCanChat: boolean;
  tierLimits: Record<string, number> | null;
  tierMaxDurationMinutes: Record<string, number> | null;
  defaultAccent: string | null;
  defaultTheme: { ui_style: string; glass_opacity: string } | null;
  defaultFont: { heading: string; body: string } | null;
  banner: { enabled: boolean; message: string } | null;
  defaultMeetingDurationMinutes: number | null;
  defaultRequireWaitingRoom: boolean | null;
}

const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  // Phase 1 (item 5): guests can chat out of the box. The stored
  // system_settings row still wins when present, and the superadmin
  // portal can turn it off again at any time.
  guestsCanChat: true,
  tierLimits: null,
  tierMaxDurationMinutes: null,
  defaultAccent: null,
  defaultTheme: null,
  defaultFont: null,
  banner: null,
  defaultMeetingDurationMinutes: null,
  defaultRequireWaitingRoom: null,
};

let systemSettingsCache: { at: number; value: SystemSettings } | null = null;

export async function getSystemSettings(): Promise<SystemSettings> {
  if (systemSettingsCache && Date.now() - systemSettingsCache.at < 60000) {
    return systemSettingsCache.value;
  }
  const value: SystemSettings = { ...DEFAULT_SYSTEM_SETTINGS };
  try {
    const { data, error } = await supabase.from('system_settings').select('key,value');
    if (!error && data) {
      for (const row of data as any[]) {
        const v = (row as any).value || {};
        if (row.key === 'guests_can_chat') value.guestsCanChat = v.enabled === true;
        else if (row.key === 'tier_limits') value.tierLimits = v;
        else if (row.key === 'tier_max_duration_minutes') value.tierMaxDurationMinutes = v;
        else if (row.key === 'default_accent') value.defaultAccent = typeof v.color === 'string' ? v.color : null;
        else if (row.key === 'default_theme') value.defaultTheme = v;
        else if (row.key === 'default_font') value.defaultFont = v;
        else if (row.key === 'announcement_banner') value.banner = v;
        else if (row.key === 'default_meeting_duration_minutes') value.defaultMeetingDurationMinutes = typeof v.minutes === 'number' ? v.minutes : null;
        else if (row.key === 'default_require_waiting_room') value.defaultRequireWaitingRoom = typeof v.enabled === 'boolean' ? v.enabled : null;
      }
    }
  } catch (e) {
    /* table missing (SQL not run), defaults stand */
  }
  systemSettingsCache = { at: Date.now(), value };
  return value;
}

export function clearSystemSettingsCache(): void {
  systemSettingsCache = null;
}

// Phase 3 (Feature 3), team workspaces. A team has members, its own
// meetings (meetings.team_id), and shared settings. `myRole` is the
// signed-in user's role in that team ('admin' | 'member' | null).
export interface Team {
  id: string;
  name: string;
  created_by: string;
  created_at?: string;
  myRole?: 'admin' | 'member' | null;
  // Phase D (44): team branding and the persistent team room.
  logo_url?: string | null;
  accent_color?: string | null;
  accent_hover?: string | null;
  room_meeting_id?: string | null;
}

export interface TeamMember {
  user_id: string;
  name?: string;
  email?: string;
  role: 'admin' | 'member';
  joined_at?: string;
}

export interface TeamSettings {
  team_id: string;
  who_can_start: 'any_member' | 'admin_only';
  default_require_waiting_room: boolean;
  default_duration: string;
}

// Series columns are part of the public read: the history list needs
// series_id to group a recurring series into one row (without them the
// dashboard could only group via the same-device localStorage
// fallback). They are not sensitive, the meetings RLS still governs
// which rows a caller can see.
export const MEETING_PUBLIC_COLUMNS =
  'id,user_id,title,time,duration,status,host,notes,action_items_count,created_at,admin_id,require_waiting_room,series_id,recurrence_rule,recurrence_count';

// Delete-from-history: the deleted_at column only exists once
// giinmeet_delete_history.sql has run. A query that asks for it
// before then fails with "column meetings.deleted_at does not
// exist", the history readers below catch exactly that and retry
// without the column, so the app keeps working before the SQL runs.
const isMissingDeletedAtColumn = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return /deleted_at/i.test(msg) && (/does not exist/i.test(msg) || /42703/.test(msg));
};

// The delete scope, shared by the history UI and the server route:
// a Completed meeting, or a Scheduled meeting whose start time has
// already passed ("expired"). In Progress and upcoming Scheduled
// meetings are never deletable here, an upcoming meeting is
// cancelled, not deleted.
export const isDeletableFromHistory = (m: { status?: string | null; time?: string | null }): boolean => {
  if (m.status === 'Completed') return true;
  if (m.status !== 'Scheduled') return false;
  if (!m.time) return false;
  return new Date(m.time).getTime() < Date.now();
};

// Build a calendar (.ics) file for a meeting, for download or import into
// Google/Outlook/Apple Calendar. Pure client-side generation, no provider.
export const buildICS = (meeting: { id: string; title: string; time: string; duration?: string | null; passcode?: string | null }, brandName: string = 'GiinMeet'): string => {
  const start = new Date(meeting.time);
  // parseDurationMinutes understands hours ("2 hours" is 120, not 2).
  const mins = parseDurationMinutes(meeting.duration);
  const end = new Date(start.getTime() + mins * 60000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const link = buildJoinLink(meeting.id, meeting.passcode);
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${brandName}//EN`,
    'BEGIN:VEVENT',
    `UID:${meeting.id}@giinmeet`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${esc(meeting.title)}`,
    `DESCRIPTION:${esc(`${brandName} video meeting. Join: ${link}`)}`,
    `LOCATION:${esc(link)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
};

export const downloadICS = (meeting: { id: string; title: string; time: string; duration?: string | null; passcode?: string | null }, brandName?: string) => {
  const blob = new Blob([buildICS(meeting, brandName)], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `giinmeet-${meeting.id.slice(0, 8)}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};

// Phase 2 (#2), WhatsApp / SMS invites. The invite words are built
// once here so the copy button, the mailto: invite, the WhatsApp share
// and the SMS invite all send the same text; only the channel differs.
export const buildInviteText = (meeting: { id: string; title: string; time?: string | null; passcode?: string | null }, link: string, brandName: string = 'GiinMeet'): string => {
  const timeStr = meeting.time ? new Date(meeting.time).toLocaleString() : '';
  return [
    `Please join my ${brandName} video meeting:`,
    `Topic: ${meeting.title}`,
    ...(timeStr ? [`Time: ${timeStr}`] : []),
    `Join link: ${link}`,
    `Meeting ID: ${meeting.id}`,
    `Passcode: ${meeting.passcode || 'none - open link'}`,
    '',
    'Media encrypted in transit (DTLS-SRTP).',
  ].join('\n');
};

// WhatsApp invite: a wa.me / api.whatsapp.com share link, no provider,
// no account, no cost. With a phone number it opens a chat with that
// person; without one it opens WhatsApp's share sheet so the host picks
// the contact there. The number is digits only (country code + number);
// anything else is dropped rather than guessed at.
export const buildWhatsAppInviteUrl = (meeting: { id: string; title: string; time?: string | null; passcode?: string | null }, link: string, phone?: string | null, brandName?: string): string => {
  const text = encodeURIComponent(buildInviteText(meeting, link, brandName));
  const digits = (phone || '').replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}?text=${text}` : `https://api.whatsapp.com/send?text=${text}`;
};

// Phase 2 (#5), Google Calendar booking, no-OAuth path: a
// calendar.google.com template link with the meeting pre-filled
// (title, start/end, join link as details + location). The host or
// guest just saves it in their own Google Calendar, no OAuth client,
// no keys, no account needed. The full two-way sync (creating the
// event in the host's calendar from GiinMeet) still needs a Google
// Cloud OAuth client, see docs/phase2-setup.md.
export const buildGoogleCalendarUrl = (meeting: { id: string; title: string; time: string; duration?: string | null; passcode?: string | null }, brandName: string = 'GiinMeet'): string => {
  const start = new Date(meeting.time);
  // parseDurationMinutes understands hours ("2 hours" is 120, not 2).
  const mins = parseDurationMinutes(meeting.duration);
  const end = new Date(start.getTime() + mins * 60000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const link = buildJoinLink(meeting.id, meeting.passcode);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: meeting.title,
    dates: `${fmt(start)}/${fmt(end)}`,
    details: `${brandName} video meeting. Join: ${link}`,
    location: link,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

// Phase 7 (E11), Add to Outlook, no keys and no OAuth. Outlook on the
// web opens a new event pre-filled with the meeting title, start and
// end, join link and description; the person saves it in their own
// Outlook calendar. Same dates and link as the .ics file and the
// Google link, so all three agree.
export const buildOutlookCalendarUrl = (meeting: { id: string; title: string; time: string; duration?: string | null; passcode?: string | null }, brandName: string = 'GiinMeet'): string => {
  const start = new Date(meeting.time);
  const mins = parseDurationMinutes(meeting.duration);
  const end = new Date(start.getTime() + mins * 60000);
  const fmt = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const link = buildJoinLink(meeting.id, meeting.passcode);
  const params = new URLSearchParams({
    subject: meeting.title,
    startdt: fmt(start),
    enddt: fmt(end),
    body: `${brandName} video meeting. Join: ${link}`,
    location: link,
    path: '/calendar/action/compose',
    rru: 'addevent',
  });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
};
// The CURRENT host is meetings.admin_id (it moves on transfer). The
// creator (user_id) only counts when admin_id was never set (old rows).
// (Fix Round 6 / Phase 6: the old OR meant a transferred-away host
// still counted as host everywhere, so a transfer never really moved
// the host role.)
export const isMeetingHost = (
  meeting: { admin_id?: string | null; user_id?: string | null } | null | undefined,
  userId?: string | null
): boolean => {
  if (!meeting || !userId) return false;
  if (meeting.admin_id) return meeting.admin_id === userId;
  return meeting.user_id === userId;
};

// Host check that survives a split identity: Supabase does not link a
// Google sign-in to an existing email/password user, so the same person
// (same email) can hold TWO auth UUIDs. A meeting created under one UUID
// is then invisible to, and unjoinable as host by, the other, the host
// lands in their own waiting room and the meeting is missing from their
// log (seen live 2026-11-14, meeting af6e9313). The verified account
// email is the same human either way (only the email owner can hold a
// live session for it), so a host match falls back to the meeting
// creator's profile email. Profiles are publicly readable (directory
// discovery). Cached per meeting+user: the join path calls this on
// every hash change and waitroom mount.
const hostEmailMatchCache = new Map<string, boolean>();
export const isMeetingHostForUser = async (
  meeting: { admin_id?: string | null; user_id?: string | null } | null | undefined,
  user: { id?: string | null; email?: string | null } | null | undefined
): Promise<boolean> => {
  if (!meeting || !user?.id) return false;
  if (isMeetingHost(meeting, user.id)) return true;
  const email = (user.email || '').trim().toLowerCase();
  if (!email) return false;
  const creatorId = meeting.admin_id || meeting.user_id;
  if (!creatorId) return false;
  const key = `${creatorId}|${email}`;
  const cached = hostEmailMatchCache.get(key);
  if (cached !== undefined) return cached;
  let match = false;
  try {
    const { data } = await giinApi.getProfile(creatorId);
    match = !!data && String((data as any).email || '').trim().toLowerCase() === email;
  } catch (e) { match = false; }
  hostEmailMatchCache.set(key, match);
  return match;
};

export const ensureMeetingRoom = async (
  meetingId: string,
  roomName: string,
  hostId?: string | null
): Promise<{ id: string; slug: string } | null> => {
  const slug = getMeetingRoomSlug(meetingId);
  try {
    const { data: existing } = await supabase
      .from('rooms')
      .select('id, slug')
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle();
    if (existing) return existing as { id: string; slug: string };
    // Fix Round 6 (Phase 6): never resurrect a room for an ended
    // meeting. After an end, rooms.is_active is false, so this used to
    // INSERT a fresh active room on the next reconnect attempt, the
    // token route still refused (meeting Completed), but the dead
    // meeting's room row came back to life.
    try {
      const { data: mrow } = await supabase
        .from('meetings')
        .select('status')
        .eq('id', meetingId)
        .maybeSingle();
      if ((mrow as any)?.status === 'Completed') {
        console.warn('[GiinMeet] Refusing to create a video room for an ended meeting.');
        return null;
      }
    } catch (e) { /* status check failed: fall through to the insert */ }
    if (!hostId) {
      console.warn('[GiinMeet] Cannot create a video room for a meeting without a signed-in host.');
      return null;
    }
    const { data: created, error } = await supabase
      .from('rooms')
      .insert([{
        room_name: roomName || 'GiinMeet Meeting',
        slug,
        organization_id: hostId,
        host_id: hostId,
        is_active: true,
        max_capacity: 50,
        current_engine: 'LIVEKIT'
      }])
      .select('id, slug')
      .maybeSingle();
    if (error || !created) {
      console.error('[GiinMeet] Could not create the video room for this meeting. Run the rooms INSERT policy patch in the Supabase SQL Editor (rooms_insert_policy_patch.sql).', error?.message);
      return null;
    }
    return created as { id: string; slug: string };
  } catch (err: any) {
    console.error('[GiinMeet] Could not ensure the video room for this meeting:', err?.message);
    return null;
  }
};

// Wrapper object for direct auth and database operations
export const giinApi = {
  // Sign up using email & password
  signUp: async (email: string, password: string, name?: string, customWorkspaceName?: string) => {
    if (!password) throw new Error('A password is required to create an account.');
    const domain = email.split('@')[1] || 'personal';
    const workspaceName = customWorkspaceName?.trim() || (
      !['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'zoho.com', 'mail.com'].includes(domain.toLowerCase())
        ? `${domain.split('.')[0].toUpperCase()} Enterprise Workspace` 
        : 'Personal Workspace'
    );

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          name: name || email.split('@')[0],
          workspace_name: workspaceName,
          domain: domain,
          phone: '',
          is_premium: false
        }
      }
    });

    if (error) throw error;

    const user: GiinUser = {
      id: data.user?.id || '',
      email: data.user?.email || email,
      name: name || email.split('@')[0],
      workspaceName,
      domain,
      is_superadmin: false,
      avatar_url: ''
    };

    return { data: { user }, error: null };
  },

  // Sign in using email & password
  signIn: async (email: string, password: string, customWorkspaceName?: string) => {
    if (!password) throw new Error('A password is required to sign in.');
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    // Fetch profile from public.profiles
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', data.user?.id)
      .maybeSingle();

    const domain = email.split('@')[1] || 'personal';
    const user: GiinUser = {
      id: data.user?.id || '',
      email: data.user?.email || email,
      name: profile?.name || email.split('@')[0].split('.').map((n: string) => n.charAt(0).toUpperCase() + n.slice(1)).join(' '),
      domain: profile?.domain || domain,
      workspaceName: profile?.workspace_name || customWorkspaceName || 'Personal Workspace',
      is_premium: profile?.is_premium || false,
      is_superadmin: profile?.is_superadmin === true,
      avatar_url: profile?.avatar_url || ''
    };

    return { data: { user }, error: null };
  },

  // Passwordless OTP Phone Sign-In, real Supabase SMS OTP only. Phone auth
  // must be enabled in the Supabase dashboard; when it is not, this throws
  // with a clear message instead of pretending a sign-in succeeded.
  signInWithPhone: async (phone: string, customWorkspaceName?: string) => {
    const { error } = await supabase.auth.signInWithOtp({
      phone: phone.replace(/\s+/g, ''),
      options: {
        data: {
          workspace_name: customWorkspaceName || 'Personal Workspace',
          name: `Phone User (${phone})`
        }
      }
    });
    if (error) throw error;
    return { data: { success: true }, error: null };
  },

  // Validate Phone OTP, real Supabase verification only. Any code is never
  // accepted: an invalid or expired code throws and the user stays signed out.
  verifyOTP: async (phone: string, code: string, name?: string, customWorkspaceName?: string) => {
    const { data, error } = await supabase.auth.verifyOtp({
      phone: phone.replace(/\s+/g, ''),
      token: code,
      type: 'sms'
    });

    if (error) throw error;

    // Fetch or insert profile
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', data.user?.id)
      .maybeSingle();

    const user: GiinUser = {
      id: data.user?.id || '',
      email: data.user?.email || `${phone.replace(/\D/g, '')}@phone.giinmeet.com`,
      name: profile?.name || name || `Phone User (${phone})`,
      workspaceName: profile?.workspace_name || customWorkspaceName || 'Personal Workspace',
      domain: profile?.domain || 'phone.giinmeet.com',
      is_premium: profile?.is_premium || false,
      is_superadmin: false,
      avatar_url: profile?.avatar_url || ''
    };

    return { data: { user }, error: null };
  },

  // Passwordless OTP Email Sign-In, real Supabase email OTP only. The code
  // is generated and verified by Supabase and delivered by the project's
  // configured email sender (Resend SMTP once configured in the Supabase
  // dashboard; until then Supabase's built-in mailer). It is never
  // generated here and never shown on screen.
  // shouldCreateUser: false, email codes are a sign-in method for
  // EXISTING accounts only (for example when the password is forgotten).
  // Supabase would otherwise silently create a passwordless account for
  // any email that can receive a code; a new user must register through
  // the normal sign-up flow instead.
  signInWithEmailCode: async (email: string, customWorkspaceName?: string) => {
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        shouldCreateUser: false,
        data: {
          workspace_name: customWorkspaceName || 'Personal Workspace',
        }
      }
    });
    if (error) throw error;
    return { data: { success: true }, error: null };
  },

  // Validate Email OTP, real Supabase verification only. Any code is never
  // accepted: an invalid or expired code throws and the user stays signed out.
  verifyEmailCode: async (email: string, code: string, name?: string, customWorkspaceName?: string) => {
    const { data, error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: code,
      type: 'email'
    });

    if (error) throw error;

    // Fetch or insert profile
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', data.user?.id)
      .maybeSingle();

    const user: GiinUser = {
      id: data.user?.id || '',
      email: data.user?.email || email,
      name: profile?.name || name || email.split('@')[0].split('.').map((n: string) => n.charAt(0).toUpperCase() + n.slice(1)).join(' '),
      workspaceName: profile?.workspace_name || customWorkspaceName || 'Personal Workspace',
      domain: profile?.domain || (email.split('@')[1] || 'personal'),
      is_premium: profile?.is_premium || false,
      is_superadmin: profile?.is_superadmin === true,
      avatar_url: profile?.avatar_url || ''
    };

    return { data: { user }, error: null };
  },

  // Fetch user profile from database
  getProfile: async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    return { data, error };
  },

  // Update profile details
  updateProfile: async (
    userId: string, 
    name: string, 
    email: string, 
    avatarUrl?: string,
    role?: string,
    timezone?: string,
    location?: string,
    skills?: string[],
    phone?: string,
    workspaceName?: string,
    domain?: string,
    socialHandles?: any
  ) => {
    const payload: any = { name, email, updated_at: new Date() };
    if (avatarUrl) {
      if (avatarUrl.startsWith('data:image')) {
        const uploadRes = await giinApi.uploadAvatar(userId, avatarUrl);
        payload.avatar_url = uploadRes.data || avatarUrl;
      } else {
        payload.avatar_url = avatarUrl;
      }
    }
    if (role !== undefined) payload.role = role;
    if (timezone !== undefined) payload.timezone = timezone;
    if (location !== undefined) payload.location = location;
    if (skills !== undefined) payload.skills = skills;
    if (phone !== undefined) payload.phone = phone;
    if (workspaceName !== undefined) payload.workspace_name = workspaceName;
    if (domain !== undefined) payload.domain = domain;
    if (socialHandles !== undefined) payload.social_handles = socialHandles;

    const { data, error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', userId);
    return { data, error };
  },

  // Fetch all meetings linked to user_id. Throws when the database cannot be
  // reached, the caller keeps any previously loaded list and shows the error
  // instead of silently inventing meetings.
  // Round 9 (9B): leave a meeting server-side (marks the row 'Left' and
  // completes the meeting when the last person leaves). Best-effort and
  // never throws, the tab may be closing when this runs.
  leaveMeeting: async (meetingId: string, participantRowId?: string) => {
    try {
      let accessToken: string | undefined;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token;
      } catch (e) { /* guests have no session */ }
      await fetch('/api/meetings/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, participantRowId, accessToken }),
        keepalive: true,
      });
    } catch (e) { /* leaving must never fail loudly */ }
  },

  // Rejoin grace heartbeat: while inside the room, stamp last-seen
  // every minute so a refresh or quick drop inside 3 minutes comes
  // straight back. Server-side it can never grant admission.
  touchMeetingPresence: async (meetingId: string, participantRowId?: string) => {
    try {
      let accessToken: string | undefined;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token;
      } catch (e) { /* guests have no session */ }
      await fetch('/api/meetings/rejoin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, participantRowId, accessToken, heartbeat: true }),
      });
    } catch (e) { /* heartbeat is best-effort */ }
  },

  // Removed participants, so the host can re-invite them. Server
  // registry plus Removed rows, through host controls (the direct
  // table read missed registry-only removals).
  getRemovedParticipants: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      let rowId: string | undefined;
      try { rowId = localStorage.getItem(`giin_participant_row_${meetingId}`) || undefined; } catch (e) { /* none */ }
      const res = await fetch('/api/meetings/host-controls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session?.access_token, participantRowId: rowId, action: 'get' }),
      });
      const data = await res.json().catch(() => ({}));
      return Array.isArray(data?.removed) ? data.removed : [];
    } catch (err: any) {
      return [];
    }
  },

  // Round 9 (9C): a meeting's link expiry, best-effort. Null when the
  // columns do not exist yet (giinmeet_link_expiry.sql not run), the
  // link is then treated as 'on-end' (live until the meeting ends).
  getMeetingLinkExpiry: async (meetingId: string) => {
    try {
      const { data, error } = await supabase
        .from('meetings')
        .select('link_expires_at,link_expiry_mode')
        .eq('id', meetingId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        mode: (data as any).link_expiry_mode || 'on-end',
        expiresAt: (data as any).link_expires_at || null,
      };
    } catch (e) {
      return null;
    }
  },

  // Round 9 (9C): change a meeting's link expiry (host only, RLS
  // requires the caller to own the meeting). Throws when the columns
  // do not exist yet, so the caller can say so honestly.
  updateMeetingExpiry: async (meetingId: string, mode: string, expiresAt: string | null) => {
    const { error } = await supabase
      .from('meetings')
      .update({ link_expiry_mode: mode, link_expires_at: expiresAt })
      .eq('id', meetingId);
    if (error) throw new Error(`Could not save the link expiry: ${error.message}`);
  },

  getMeetings: async (userId: string) => {
    // Read deleted_at when the column exists (giinmeet_delete_history.sql
    // run) so history can hide soft-deleted rows; fall back to the
    // plain columns when it does not exist yet.
    const webinarColumns = await meetingColumnsWithWebinar();
    let { data, error }: any = await supabase
      .from('meetings')
      .select(webinarColumns + ',deleted_at')
      .eq('user_id', userId)
      .order('time', { ascending: false });
    if (error && isMissingDeletedAtColumn(error)) {
      ({ data, error } = await supabase
        .from('meetings')
        .select(MEETING_PUBLIC_COLUMNS)
        .eq('user_id', userId)
        .order('time', { ascending: false }));
    }
    if (error) throw new Error(`Could not load your meetings: ${error.message}`);
    return data || [];
  },

  // Meetings created by ANY auth account sharing one email (see
  // isMeetingHostForUser): profiles are publicly readable, so look up
  // every profile id for the email and fetch those meetings too.
  getMeetingsForEmail: async (email: string) => {
    const clean = (email || '').trim().toLowerCase();
    if (!clean) return [];
    const { data: profiles, error: pErr } = await supabase
      .from('profiles')
      .select('id')
      .ilike('email', clean);
    if (pErr || !profiles || profiles.length === 0) return [];
    const ids = profiles.map((p: any) => p.id);
    const webinarColumns = await meetingColumnsWithWebinar();
    let { data, error }: any = await supabase
      .from('meetings')
      .select(webinarColumns + ',deleted_at')
      .in('user_id', ids)
      .order('time', { ascending: false });
    if (error && isMissingDeletedAtColumn(error)) {
      ({ data, error } = await supabase
        .from('meetings')
        .select(MEETING_PUBLIC_COLUMNS)
        .in('user_id', ids)
        .order('time', { ascending: false }));
    }
    if (error) throw new Error(`Could not load your meetings: ${error.message}`);
    return data || [];
  },

  // History for one human: their own meetings plus any created under a
  // second auth account sharing their email, deduplicated by id.
  getMeetingsForUser: async (userId: string, email?: string | null) => {
    const own = await giinApi.getMeetings(userId);
    if (!email) return own;
    const others = await giinApi.getMeetingsForEmail(email);
    const seen = new Set((own as any[]).map((m: any) => m.id));
    return [...(own as any[]), ...(others as any[]).filter((m: any) => !seen.has(m.id))];
  },

  // Save a new meeting with a random stored passcode, and create the LiveKit
  // room the meeting's video call will use. Throws when the meeting itself
  // cannot be saved, a meeting is never faked locally. The rooms row is
  // best-effort here (it is retried when the meeting is joined); if it
  // fails, a clear warning is logged and the video call will surface the
  // missing room instead of silently dropping to a peer-to-peer call.
  createMeeting: async (meeting: { user_id: string; title: string; time: string; duration: string; status: string; host: string; require_waiting_room?: boolean; passcode?: string | null; link_expiry_mode?: string; link_expires_at?: string | null; reminder_enabled?: boolean; reminder_minutes_before?: number; series_id?: string; recurrence_rule?: string; recurrence_count?: number; team_id?: string | null; e2ee_enabled?: boolean; organisation_id?: string | null; welcome_message?: string | null; price_amount_cents?: number | null; price_currency?: string | null; is_paid?: boolean | null; is_webinar?: boolean; certificates_enabled?: boolean }) => {
    // Generate UUID on the client side to avoid race conditions and mismatches
    const meetingId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Math.random().toString(36).substring(2, 15) + '-' + Math.random().toString(36).substring(2, 15);

    // A passcode is generated by default. Passing passcode: null creates an
    // open meeting with no passcode at all (guests join without a code);
    // passing an explicit code uses it.
    const passcode = meeting.passcode === null ? null : (meeting.passcode || generateMeetingPasscode());
    // System waiting-room default (Superadmin portal): callers that do
    // not say otherwise inherit it; the built-in default is on.
    const requireWaitingRoom = meeting.require_waiting_room ?? (await getSystemSettings()).defaultRequireWaitingRoom ?? true;
    localStorage.setItem(`giin_meeting_settings_${meetingId}`, JSON.stringify({ require_waiting_room: requireWaitingRoom }));

    const payload: any = {
      id: meetingId,
      ...meeting,
      passcode,
      admin_id: meeting.user_id,
      require_waiting_room: requireWaitingRoom
    };

    // Round 9 (9C): link expiry. The spread above may have carried the
    // expiry fields in, strip them, then re-add only when the probe
    // says the columns exist, so the insert never fails on an unknown
    // column. When the columns do not exist yet, the chosen expiry is
    // kept in localStorage so the dashboard can still show it.
    delete payload.link_expiry_mode;
    delete payload.link_expires_at;
    const linkMode = (meeting as any).link_expiry_mode as string | undefined;
    const linkAt = (meeting as any).link_expires_at as string | null | undefined;
    if (linkMode) {
      if (await probeLinkExpirySupport()) {
        payload.link_expiry_mode = linkMode;
        payload.link_expires_at = linkAt || null;
      } else {
        try { localStorage.setItem(`giin_link_expiry_${meetingId}`, JSON.stringify({ mode: linkMode, expiresAt: linkAt || null })); } catch (e) {}
      }
    }

    // Phase 1, meeting reminder (same probe pattern as link expiry):
    // the reminder settings ride in the spread, so strip them and re-add
    // only when the columns exist. Until giinmeet_phase1.sql runs, the
    // choice is kept in localStorage so the dashboard can still show it.
    delete payload.reminder_enabled;
    delete payload.reminder_minutes_before;
    const remEnabled = (meeting as any).reminder_enabled as boolean | undefined;
    const remMinutes = (meeting as any).reminder_minutes_before as number | undefined;
    if (remEnabled !== undefined || remMinutes !== undefined) {
      if (await probeReminderSupport()) {
        payload.reminder_enabled = remEnabled ?? true;
        payload.reminder_minutes_before = remMinutes ?? 15;
      } else {
        try { localStorage.setItem(`giin_reminder_${meetingId}`, JSON.stringify({ enabled: remEnabled ?? true, minutesBefore: remMinutes ?? 15 })); } catch (e) {}
      }
    }

    // Phase 1, recurring series (same probe pattern): the series id,
    // rule and count ride in the spread, so strip them and re-add only
    // when the columns exist. Until giinmeet_phase1.sql runs, the series
    // link is kept in localStorage so the dashboard can still group and
    // cancel the series.
    delete payload.series_id;
    delete payload.recurrence_rule;
    delete payload.recurrence_count;
    const serId = (meeting as any).series_id as string | undefined;
    const serRule = (meeting as any).recurrence_rule as string | undefined;
    const serCount = (meeting as any).recurrence_count as number | undefined;
    if (serId) {
      if (await probeSeriesSupport()) {
        payload.series_id = serId;
        payload.recurrence_rule = serRule || null;
        payload.recurrence_count = serCount ?? null;
      } else {
        try { localStorage.setItem(`giin_series_${meetingId}`, JSON.stringify({ seriesId: serId, rule: serRule || null, count: serCount ?? null })); } catch (e) {}
      }
    }

    // Phase 3 (Feature 3), team meeting (same probe pattern): the
    // team_id rides in the spread, so strip it and re-add only when
    // the column exists. When it does not exist, NEVER silently save
    // the meeting as a personal one, throw honestly instead.
    delete payload.team_id;
    const teamId = (meeting as any).team_id as string | undefined;
    if (teamId) {
      if (await probeTeamMeetingSupport()) {
        payload.team_id = teamId;
      } else {
        throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
      }
    }

    // Phase D (37 + 47), same probe pattern: the encryption flag and
    // the organisation ride in the spread, so strip them and re-add
    // only when the columns exist. Until giinmeet_phaseD.sql runs, an
    // encryption choice is kept in localStorage so the dashboard can
    // still show it, and the meeting is created unencrypted, never
    // pretending otherwise.
    delete payload.e2ee_enabled;
    delete payload.organisation_id;
    const e2eeEnabled = (meeting as any).e2ee_enabled as boolean | undefined;
    if (e2eeEnabled) {
      if (await probeE2eeSupport()) {
        payload.e2ee_enabled = true;
      } else {
        try { localStorage.setItem(`giin_e2ee_${meetingId}`, 'true'); } catch (e) {}
      }
    }
    const organisationId = (meeting as any).organisation_id as string | undefined;
    if (organisationId) {
      if (await probeOrganisationSupport()) {
        payload.organisation_id = organisationId;
      } else {
        throw new Error(PHASED_NOT_SET_UP_MESSAGE);
      }
    }

    // Phase 7 (E10), per-meeting certificates switch (same probe
    // pattern). Certificates are on by default, so only an explicit
    // off rides in the insert; when the column does not exist yet the
    // choice is kept in localStorage so the dashboard panel on this
    // device still honours it until giinmeet_phase7_e10_certificates.sql
    // runs.
    delete payload.certificates_enabled;
    const certEnabled = (meeting as any).certificates_enabled as boolean | undefined;
    if (certEnabled === false) {
      if (await probeCertificatesSupport()) {
        payload.certificates_enabled = false;
      } else {
        try { localStorage.setItem(`giin_cert_${meetingId}`, 'false'); } catch (e) {}
      }
    }

    // Phase 7 (E5), paid meeting price (same probe pattern): the
    // price rides in the spread, so strip it and re-add only when
    // the columns exist. Until giinmeet_phase7_payments.sql runs,
    // the price is kept in localStorage so the dashboard can still
    // show what the host typed, and the meeting is created free,
    // never pretending a price was set.
    delete payload.price_amount_cents;
    delete payload.price_currency;
    delete payload.is_paid;
    const priceCents = (meeting as any).price_amount_cents as number | undefined;
    const priceCurrency = (meeting as any).price_currency as string | undefined;
    if (priceCents !== undefined && priceCents !== null && priceCents > 0) {
      if (await probePaidPriceSupport()) {
        payload.price_amount_cents = Math.floor(priceCents);
        payload.price_currency = (priceCurrency || 'RWF').toUpperCase().slice(0, 3);
        payload.is_paid = true;
      } else {
        try { localStorage.setItem(`giin_price_${meetingId}`, JSON.stringify({ amountCents: Math.floor(priceCents), currency: priceCurrency || 'RWF' })); } catch (e) {}
      }
    }

    // Phase 6 (D5), per-meeting welcome message (same probe pattern):
    // the message rides in the spread, so strip it and re-add only
    // when the column exists. Until giinmeet_phase6_d5_welcome.sql
    // runs, the message is kept in localStorage so the dashboard can
    // still show what the host typed.
    // Phase 7 (E9), webinar flag (same probe pattern): the flag
    // rides in the spread, so strip it and re-add only when the
    // column exists. Until giinmeet_phase7_rooms_webinar.sql runs,
    // the choice is kept in localStorage so the dashboard can still
    // show it, and the meeting is created as a normal meeting, never
    // pretending to be a webinar.
    delete payload.is_webinar;
    const isWebinar = (meeting as any).is_webinar as boolean | undefined;
    if (isWebinar) {
      if (await probeWebinarSupport()) {
        payload.is_webinar = true;
      } else {
        try { localStorage.setItem(`giin_webinar_${meetingId}`, 'true'); } catch (e) {}
      }
    }

    delete payload.welcome_message;
    const welcomeMessage = (meeting as any).welcome_message as string | undefined;
    if (welcomeMessage) {
      const trimmed = welcomeMessage.trim().slice(0, 500);
      if (await probeWelcomeMessageSupport()) {
        payload.welcome_message = trimmed;
      } else {
        try { localStorage.setItem(`giin_welcome_${meetingId}`, trimmed); } catch (e) {}
      }
    }

    const { error } = await supabase
      .from('meetings')
      .insert([payload]);

    if (error) {
      throw new Error(`Could not save the meeting: ${error.message}`);
    }

    // The created row is returned from the local payload, not re-read from
    // the database: the passcode column is hidden from anon reads, so a
    // re-read would come back without it (and the passcode is already
    // known here, it was generated just above).
    const data: any = { ...payload, created_at: new Date().toISOString() };

    // Set fields so the frontend code handles permissions and waitroom checks correctly
    if (!data.passcode) data.passcode = passcode;
    if (!data.admin_id) data.admin_id = meeting.user_id;

    // Create the LiveKit room for this meeting (best-effort: retried on join).
    await ensureMeetingRoom(meetingId, meeting.title, meeting.user_id);

    return data;
  },

  // Sync meeting workspace notes. Never overwrites notes with a canned
  // string: ending a meeting only sets status (see updateMeetingStatus /
  // endMeeting) and leaves notes alone.
  updateMeetingNotes: async (meetingId: string, notes: string, actionItemsCount: number, status?: string) => {
    const updatePayload: any = { notes, action_items_count: actionItemsCount };
    if (status) {
      updatePayload.status = status;
    }
    // No .select() here: the passcode column is hidden from anon reads,
    // so re-reading the row would fail. Callers do not need the row back.
    const { error } = await supabase
      .from('meetings')
      .update(updatePayload)
      .eq('id', meetingId);
    return { data: null, error };
  },

  // Set only the meeting status (e.g. 'Completed'), preserving notes.
  updateMeetingStatus: async (meetingId: string, status: string) => {
    const { error } = await supabase
      .from('meetings')
      .update({ status })
      .eq('id', meetingId);
    return { error };
  },

  // Delete a meeting from Meeting Logs & History (soft delete, owner
  // only, completed/expired only). Server-verified via POST
  // /api/meetings/delete, the route marks the row deleted_at and
  // writes the audit row. Throws with the server's plain message.
  deleteMeetingFromHistory: async (meetingId: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      throw new Error('Sign in again to delete this meeting from your history.');
    }
    const res = await fetch('/api/meetings/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, accessToken: session.access_token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not delete the meeting from your history.');
    }
    return data;
  },

  // Phase 1, cancel a whole recurring series: every still-Scheduled
  // instance in the series becomes Cancelled (past and completed
  // instances are untouched). Returns how many were cancelled. Uses the
  // same "update own meetings" RLS policy as updateMeetingStatus, so
  // only the host's own series can be cancelled. When the series columns
  // do not exist yet (giinmeet_phase1.sql not run) there is no series to
  // find in the database, so the caller falls back to cancelling the
  // instances it knows about one by one.
  cancelSeries: async (seriesId: string) => {
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from('meetings')
      .update({ status: 'Cancelled' })
      .eq('series_id', seriesId)
      .eq('status', 'Scheduled')
      .gt('time', now)
      .select('id');
    if (error) return { count: 0, error };
    return { count: (data || []).length, error: null };
  },

  // End a meeting for everyone, server-side (host only): marks the
  // meeting Completed WITHOUT touching notes, deactivates the video room,
  // deletes the LiveKit room and frees every capacity slot. Returns the
  // server payload ({ ok, livekitRoomDeleted, livekitWarning? }). Throws
  // when the server cannot end it, there is NO client-side fallback
  // that marks the meeting ended, because that was a silent partial end
  // (Fix Round 6 / Phase 6).
  endMeeting: async (meetingId: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      throw new Error('Only the signed-in host can end the meeting for everyone.');
    }
    const res = await fetch('/api/meetings/end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, accessToken: session.access_token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not end the meeting on the server.');
    }
    return data;
  },

  // Phase 1, attendance auto-report: store the local attendance record
  // server-side and queue the report email to the host. The route is
  // host-verified (same check as endMeeting). Never throws, the caller
  // (MeetingRoom end-for-all) is fire-and-forget, so a report failure
  // must never look like an end failure. Returns the route's answer so
  // the caller can log it.
  sendAttendanceReport: async (meetingId: string, rows: { key: string; name: string; joinedAt: number; leftAt: number | null }[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/attendance-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token, rows }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase B (9 + 10), meeting record: transcript save / read and AI
  // summary generation. All three go through the server routes, which
  // verify the caller server-side (host for save/generate; host or an
  // admitted participant for read). Never throws, callers are
  // fire-and-forget at the end of a meeting, so a record failure must
  // never look like an end failure. Returns the route's answer so the
  // caller can log it or show the honest reason (e.g. NO_LLM_KEY).
  saveTranscript: async (meetingId: string, lines: { name: string; text: string; time: string }[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/transcript', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token, lines }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getMeetingRecord: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/meetings/transcript?meetingId=${encodeURIComponent(meetingId)}&accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  generateMeetingSummary: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C1 (23), calendar sync (Google + Outlook, two-way). All calls
  // go through the server routes: the OAuth tokens never reach the
  // browser, and the status answer only says which calendars are
  // connected. Never throws, callers show the honest reason instead.
  getCalendarStatus: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/calendar/status?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  connectCalendar: async (provider: 'google' | 'outlook') => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/calendar/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  disconnectCalendar: async (provider: 'google' | 'outlook') => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/calendar/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Push one meeting to the connected calendars (fire-and-forget from the
  // schedule flow: a calendar failure must never look like a scheduling
  // failure). Returns the per-provider results for the caller to show.
  syncMeetingToCalendar: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/calendar/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token, action: 'push' }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C1 (33), smart scheduling assistant. Suggests times from
  // the host's stated hours plus connected calendars; polls ask
  // attendees to vote. Never throws; callers show the honest reason.
  suggestTimes: async (params: {
    title?: string;
    durationMinutes: number;
    dateFrom?: string;
    dateTo?: string;
    attendeeEmails?: string[];
    hostAvailability?: { day: number; start: string; end: string }[];
  }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/scheduling/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  createSchedulingPoll: async (params: {
    title: string;
    durationMinutes: number;
    slots: string[];
    attendeeEmails?: string[];
  }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/scheduling/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getSchedulingPoll: async (token: string) => {
    try {
      const res = await fetch(`/api/scheduling/poll?token=${encodeURIComponent(token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C1 (34), attendance and engagement insights. The host's
  // browser flushes join/leave/speak events at the end; the read returns
  // the server summary (or NOT_CONFIGURED before the C1 SQL is run).
  recordAttendanceEvents: async (meetingId: string, events: { participantKey: string; name: string; eventType: string; at: string; seconds?: number }[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/attendance-events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, events, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getAttendanceEvents: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const params = new URLSearchParams({ meetingId, accessToken: session.access_token });
      const res = await fetch(`/api/meetings/attendance-events?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C1 (35), action item tracker. Items from a summary stay
  // open until the host marks them done; open items carry into the
  // next meeting. Writes are host-only (enforced server-side).
  getActionItems: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const params = new URLSearchParams({ meetingId, accessToken: session.access_token });
      const res = await fetch(`/api/action-items?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getOpenActionItems: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const params = new URLSearchParams({ open: 'true', accessToken: session.access_token });
      const res = await fetch(`/api/action-items?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  createActionItem: async (params: { meetingId: string; text: string; owner?: string; carriedFromMeetingId?: string }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/action-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  toggleActionItem: async (id: string, done: boolean) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/action-items', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, done, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C1 (36), caption translation (English, French,
  // Kinyarwanda). One language per user, final lines only. Guests are
  // authenticated by their participant row for the meeting.
  translateCaption: async (text: string, sourceLang: string, targetLang: string, meetingId?: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const payload: Record<string, unknown> = { text, sourceLang, targetLang };
      if (session?.access_token) {
        payload.accessToken = session.access_token;
      } else if (meetingId) {
        payload.meetingId = meetingId;
        try {
          payload.participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`) || undefined;
        } catch (e) { /* guests without a stored row cannot translate */ }
      }
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  saveCaptionLanguage: async (language: 'none' | 'en' | 'fr' | 'rw') => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/profile/caption-language', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  pullCalendarEvents: async (fromIso?: string, toIso?: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const params = new URLSearchParams({ accessToken: session.access_token });
      if (fromIso) params.set('from', fromIso);
      if (toIso) params.set('to', toIso);
      const res = await fetch(`/api/calendar/sync?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  applyCalendarChanges: async (updates: { meetingId: string; newTime: string }[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/calendar/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: session.access_token, action: 'pull-apply', updates }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C1 (24), meeting templates. Server-verified, owner-only.
  // Never throws: callers show the honest reason instead.
  getTemplates: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/templates?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  saveTemplate: async (template: { name: string; title: string; durationMinutes: number; requireWaitingRoom: boolean; passcode?: string | null; attendeeEmails?: string[] }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...template, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  deleteTemplate: async (id: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/templates?accessToken=${encodeURIComponent(session.access_token)}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C1 (28), recordings and notes library. Server-verified,
  // host-or-admitted reads; never throws.
  // Phase 4 (B3, B6), saved chat and pinned messages. Server-verified,
  // host-or-admitted reads; pinning is host, co-host, or moderator
  // only. Never throws, callers show the honest reason instead.
  getSavedChat: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/meetings/saved-chat?meetingId=${encodeURIComponent(meetingId)}&accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  saveMeetingChat: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/saved-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase 7 (E9), webinar mode. getWebinarStatus is public (anyone
  // joining needs to know whether the meeting is a webinar); register
  // is public too (a guest registers without an account). set and list
  // are host-only, enforced server-side. Never throws: callers show
  // the honest reason instead.
  getWebinarStatus: async (meetingId: string) => {
    try {
      const res = await fetch('/api/meetings/webinar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get', meetingId }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  setWebinarMode: async (meetingId: string, isWebinar: boolean) => {
    const data = await giinApi.phaseDCall('/api/meetings/webinar', { action: 'set', meetingId, isWebinar });
    return data as { ok: boolean; isWebinar: boolean };
  },

  registerForWebinar: async (meetingId: string, name: string, email: string) => {
    try {
      const res = await fetch('/api/meetings/webinar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'register', meetingId, name, email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || (data as any).error) {
        throw new Error((data as any).message || (data as any).error || 'Registration did not work. Please try again.');
      }
      return data as { ok: boolean; registered: boolean };
    } catch (e: any) {
      throw new Error(e?.message || 'Registration did not work. Please try again.');
    }
  },

  listWebinarRegistrations: async (meetingId: string) => {
    const data = await giinApi.phaseDCall('/api/meetings/webinar', { action: 'list', meetingId });
    return data as { ok: boolean; isWebinar: boolean; registrations: { name: string; email: string; createdAt: string }[] };
  },

  getPinnedMessages: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/meetings/pinned-messages?meetingId=${encodeURIComponent(meetingId)}&accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  pinChatMessage: async (meetingId: string, messageId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/pinned-messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, messageId, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  unpinChatMessage: async (meetingId: string, messageId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/meetings/pinned-messages?meetingId=${encodeURIComponent(meetingId)}&messageId=${encodeURIComponent(messageId)}&accessToken=${encodeURIComponent(session.access_token)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Meeting notes, private and shared. All four calls go through
  // c2bFetch, so they work for signed-in users (session token) and for
  // guests (participant row id from localStorage). The server filters
  // private notes: a private note is returned only to the person who
  // wrote it. Never throws, callers show the honest reason instead.
  getMeetingNotes: async (meetingId: string) => {
    try {
      const result: any = await giinApi.c2bFetch('/api/library/notes', meetingId);
      // Offline reading: notes that loaded while online are saved on
      // this device, so the Offline panel can show them with no
      // connection. A failed load leaves the saved copy untouched.
      if (result?.ok && Array.isArray(result.notes)) {
        const title = typeof result.meetingTitle === 'string' ? result.meetingTitle : '';
        saveOfflineNotes(meetingId, title, result.notes);
      }
      return result;
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  addMeetingNote: async (meetingId: string, body: string, visibility?: 'private' | 'shared') => {
    try {
      return await giinApi.c2bFetch('/api/library/notes', meetingId, {
        method: 'POST',
        body: { body, visibility: visibility || 'shared' },
      });
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  updateMeetingNote: async (meetingId: string, id: string, body: string) => {
    try {
      return await giinApi.c2bFetch('/api/library/notes', meetingId, {
        method: 'PATCH',
        body: { id, body },
      });
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  deleteMeetingNote: async (meetingId: string, id: string) => {
    try {
      return await giinApi.c2bFetch('/api/library/notes', meetingId, {
        method: 'DELETE',
        body: { id },
      });
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Meeting notes email. emailNotesAfterMeeting is the host's
  // fire-and-forget call when the meeting ends: every participant gets
  // their own private notes plus the shared notes. emailMyNotes is the
  // Library fallback: the caller emails their own notes to themselves.
  // A guest supplies the address in toEmail, because no address is on
  // file for guests. Never throws, callers show the honest reason.
  emailNotesAfterMeeting: async (meetingId: string) => {
    try {
      return await giinApi.c2bFetch('/api/meetings/notes-email', meetingId, {
        method: 'POST',
        body: { mode: 'auto' },
      });
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  emailMyNotes: async (meetingId: string, toEmail?: string) => {
    try {
      return await giinApi.c2bFetch('/api/meetings/notes-email', meetingId, {
        method: 'POST',
        body: { mode: 'manual', ...(toEmail ? { toEmail } : {}) },
      });
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getMeetingFiles: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/library/files?meetingId=${encodeURIComponent(meetingId)}&accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  registerMeetingFile: async (meetingId: string, file: { kind?: string; name: string; url?: string | null; sizeBytes?: number | null; durationSeconds?: number | null; recordedAt?: string | null; note?: string | null }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/library/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, ...file, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  deleteMeetingFile: async (meetingId: string, id: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/library/files?meetingId=${encodeURIComponent(meetingId)}&id=${encodeURIComponent(id)}&accessToken=${encodeURIComponent(session.access_token)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  searchLibrary: async (q: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/library/search?q=${encodeURIComponent(q)}&accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C2a (1), short meeting links. Host only, server-verified.
  // Returns the existing link for the meeting, or creates one.
  getOrCreateShortLink: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/short-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C2a (4), saved meeting agenda (host saves, host or admitted
  // participant reads). Never throws, callers show the honest reason.
  getAgenda: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const params = new URLSearchParams({ meetingId, accessToken: session.access_token });
      const res = await fetch(`/api/meetings/agenda?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  saveAgenda: async (meetingId: string, items: { id: string; text: string; startTime?: string; endTime?: string; durationMinutes?: number }[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/agenda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, items, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C2a (5), attendance certificate list for one meeting.
  getCertificateAttendees: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const params = new URLSearchParams({ meetingId, accessToken: session.access_token });
      const res = await fetch(`/api/meetings/certificates?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C2a (5 + 9), register a downloaded certificate in the
  // library so it is downloadable from the library afterwards.
  registerCertificateFile: async (meetingId: string, name: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/library/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, kind: 'certificate', name, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase 7 (E10), host-only switch for one meeting's certificates.
  setCertificatesEnabled: async (meetingId: string, enabled: boolean) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/certificates/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, enabled, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C2a (9), library home lists: certificates and recent files.
  listCertificates: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/library/certificates?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  listRecentLibraryFiles: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/library/recent?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Parity Wave D, Learning (New 32 lessons, New 33 assignments).
  // Server copy when giinmeet_parity_learning.sql has run; until then
  // the caller falls back to the on-device copy and says so. Never
  // throws: the caller shows the honest reason instead.
  listLessons: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/lessons?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  createLesson: async (lesson: any) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/lessons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lesson, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  completeLesson: async (lessonId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/lessons/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lessonId, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  listAssignments: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/assignments?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  createAssignment: async (assignment: any) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignment, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  submitAssignment: async (submission: any) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/assignments/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submission, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  markSubmission: async (submissionId: string, assignmentId: string, scores: { criterionId: string; marks: number }[], feedback: string, total: number) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/assignments/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submissionId, assignmentId, scores, feedback, total, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Parity Wave G, Highlights (New 9) plus share a moment (New 40).
  // Server copy when giinmeet_parity_highlights.sql has run; until then
  // the caller falls back to the on-device copy and says so. Never
  // throws: the caller shows the honest reason instead. A highlight is
  // a marked moment (meeting, time, note), not a video clip.
  listHighlights: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/highlights?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  createHighlight: async (highlight: any) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/highlights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', highlight, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  deleteHighlight: async (highlightId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/highlights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', highlightId, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  recordHighlightShare: async (highlightId: string, destination: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/highlights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'share', highlightId, destination, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase C1 (29), post-meeting follow-up. Host-only, server-sent.
  // Never throws: the caller shows the honest reason instead.
  sendFollowUp: async (meetingId: string, extraEmails?: string[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/follow-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token, extraEmails: extraEmails || [] }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase 6 (D1 + D8), meeting recap and plain minutes. All calls go
  // through the server routes, which verify the caller server-side
  // (host or admitted participant for reads; host only for sends and
  // generation). Never throws, callers show the honest reason instead.
  getMeetingRecap: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/meetings/recap?meetingId=${encodeURIComponent(meetingId)}&accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  sendMeetingRecap: async (meetingId: string, extraEmails?: string[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/recap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token, extraEmails: extraEmails || [] }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getMeetingMinutes: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/meetings/minutes?meetingId=${encodeURIComponent(meetingId)}&accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  generateMeetingMinutes: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/minutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase 6 (D1), save the questions asked in the meeting with the
  // record, so the recap can list them. Host only, server-verified.
  // Never throws: the end-of-meeting caller is fire-and-forget.
  saveQaQuestions: async (meetingId: string, questions: { id: string; text: string; author: string; upvotes: number; answered: boolean; createdAt: number }[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session.access_token, questions }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Phase 7 (E5 + E6 + E7), paid meetings, ticketed events and tips.
  // All calls go through the server routes, which verify the caller
  // server-side. Reserve, register and tip accept guests without a
  // session (the token is sent only when one exists); the host-only
  // calls need a session. Never throws, callers show the honest
  // reason instead. Nothing here charges anyone: no payment provider
  // is connected.
  getPaymentStatus: async () => {
    try {
      const res = await fetch('/api/payments/status');
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getPaidMeeting: async (meetingId: string, email?: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const params = new URLSearchParams({ meetingId });
      if (session?.access_token) params.set('accessToken', session.access_token);
      if (email) params.set('email', email);
      const res = await fetch(`/api/meetings/paid?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  setMeetingPrice: async (meetingId: string, amountCents: number, currency: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set-price', meetingId, accessToken: session.access_token, amountCents, currency }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  reservePaidMeeting: async (meetingId: string, payerName: string, payerEmail: string, paymentMethod: string, participantRowId?: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/meetings/paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reserve', meetingId, accessToken: session?.access_token, payerName, payerEmail, paymentMethod, participantRowId: participantRowId || null }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  grantPaidAccess: async (meetingId: string, payerName: string, payerEmail: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'grant-access', meetingId, accessToken: session.access_token, payerName, payerEmail }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  linkPaidParticipant: async (meetingId: string, participantRowId: string, payerEmail: string) => {
    try {
      const res = await fetch('/api/meetings/paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'link-participant', meetingId, participantRowId, payerEmail }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  refundPaidMeeting: async (meetingId: string, paymentId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/meetings/paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'refund', meetingId, accessToken: session.access_token, paymentId }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getEventTickets: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const params = new URLSearchParams({ meetingId });
      if (session?.access_token) params.set('accessToken', session.access_token);
      const res = await fetch(`/api/events/tickets?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  createTicketType: async (meetingId: string, ticket: { name: string; priceCents: number; currency: string; quantityTotal: number | null }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/events/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create-type', meetingId, accessToken: session.access_token, name: ticket.name, priceCents: ticket.priceCents, currency: ticket.currency, quantityTotal: ticket.quantityTotal }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  registerForEvent: async (meetingId: string, reg: { ticketTypeId: string; registrantName: string; registrantEmail: string; quantity: number; paymentMethod: string }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/events/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'register', meetingId, accessToken: session?.access_token, ...reg }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  checkInRegistration: async (meetingId: string, registrationId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/events/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check-in', meetingId, accessToken: session.access_token, registrationId }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  cancelRegistration: async (meetingId: string, registrationId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/events/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', meetingId, accessToken: session?.access_token, registrationId }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getStreamTips: async (meetingId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const params = new URLSearchParams({ meetingId });
      if (session?.access_token) params.set('accessToken', session.access_token);
      const res = await fetch(`/api/stream/tips?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  sendStreamTip: async (meetingId: string, tip: { tipperName: string; amountCents: number; currency: string; paymentMethod: string; message: string }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/stream/tips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, accessToken: session?.access_token, ...tip }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Parity Wave E (New 35, 36, 37): wallet, payouts, creator
  // subscriptions. Same pattern as the Phase 7 payment calls above:
  // the session token goes in the body, the server checks the caller,
  // and a NOT_CONFIGURED answer means giinmeet_parity_wallet.sql has
  // not run yet, so the panel falls back to its on-device copy.
  getWallet: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const params = new URLSearchParams();
      if (session?.access_token) params.set('accessToken', session.access_token);
      const res = await fetch(`/api/wallet?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  walletAction: async (action: string, body: Record<string, unknown>) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, accessToken: session.access_token, ...body }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getPayouts: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const params = new URLSearchParams();
      if (session?.access_token) params.set('accessToken', session.access_token);
      const res = await fetch(`/api/payouts?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  requestPayout: async (payout: { amountCents: number; currency: string; destination: string; destinationDetail: string }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request-payout', accessToken: session.access_token, ...payout }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getSubscriptions: async (channel: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const params = new URLSearchParams({ channel });
      if (session?.access_token) params.set('accessToken', session.access_token);
      const res = await fetch(`/api/subscriptions?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  subscriptionAction: async (action: string, body: Record<string, unknown>) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, accessToken: session.access_token, ...body }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Transfer the host role, server-verified (Fix Round 6 / Phase 6).
  // POST /api/meetings/transfer-host checks the caller is the current
  // host and the new host is a signed-in participant in the meeting.
  // Throws with the server's honest message on any failure, callers
  // must NOT leave on failure.
  transferHost: async (meetingId: string, newHostUserId: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      throw new Error('Only the signed-in host can transfer the host role.');
    }
    const res = await fetch('/api/meetings/transfer-host', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, newHostUserId, accessToken: session.access_token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not transfer the host role.');
    }
    return data;
  },

  // Room controls, host-verified server-side (Fix Round 7, #1 + #3).
  // POST /api/meetings/control verifies the caller is the host (or a
  // co-host / moderator, for moderation actions) and broadcasts the
  // event with a server marker - receivers ignore these events without
  // it. A guest role-holder proves themselves with their participant
  // row id, like the token route. Throws with the server's honest
  // message on any failure.
  controlMeeting: async (meetingId: string, action: string, opts?: { targetUserId?: string; targetRowId?: string; settings?: Record<string, boolean> }) => {
    const { data: { session } } = await supabase.auth.getSession();
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    if (!session?.access_token && !participantRowId) {
      throw new Error('Only the host, a co-host or a moderator can control the room.');
    }
    // Fix Round 8 (#10): a control call (mute/kick) must never hang
    // forever on a degraded connection, 15 s, then an honest error
    // the button can report instead of a frozen tab.
    const controller = new AbortController();
    const controlTimer = setTimeout(() => controller.abort(), 15000);
    let res: Response;
    try {
      res = await fetch('/api/meetings/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, action, accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined, targetUserId: opts?.targetUserId, targetRowId: opts?.targetRowId, settings: opts?.settings }),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') throw new Error('The room did not answer in time, check your connection and try again.');
      throw e;
    } finally {
      clearTimeout(controlTimer);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not control the room.');
    }
    return data;
  },

  // Breakout-room control, host-verified server-side (Phase 3,
  // Feature 2). POST /api/meetings/breakout verifies the caller is the
  // host, a co-host or a moderator and the SERVER broadcasts the event
  // with a server marker on the meeting-events channel, receivers
  // ignore breakout events without it. Same dual credential and 15 s
  // timeout as controlMeeting. Throws with the server's honest message.
  breakoutControl: async (meetingId: string, event: string, payload?: { assignments?: Record<string, number>; durationSeconds?: number; peerKey?: string; roomNumber?: number | null; message?: string; roomsCount?: number }) => {
    const { data: { session } } = await supabase.auth.getSession();
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    if (!session?.access_token && !participantRowId) {
      throw new Error('Only the host, a co-host or a moderator can manage breakout rooms.');
    }
    const controller = new AbortController();
    const controlTimer = setTimeout(() => controller.abort(), 15000);
    let res: Response;
    try {
      res = await fetch('/api/meetings/breakout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, event, accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined, ...(payload || {}) }),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') throw new Error('The rooms did not answer in time, check your connection and try again.');
      throw e;
    } finally {
      clearTimeout(controlTimer);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not manage the breakout rooms.');
    }
    return data;
  },

  // Phase C2b, one small client for every C2b API route. Same dual
  // credential as the rest of the app (signed-in session token, or
  // the admitted guest's participant row id). GETs return the parsed
  // body even on a NOT_CONFIGURED answer, so the UI can say plainly
  // that the Phase C2b database setup is still needed; POSTs throw
  // with the server's honest message.
  c2bFetch: async (path: string, meetingId: string, init?: { method?: string; body?: Record<string, unknown>; timeoutMs?: number }) => {
    const { data: { session } } = await supabase.auth.getSession();
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    const method = init?.method || 'GET';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init?.timeoutMs || 15000);
    try {
      let url = path;
      let fetchInit: RequestInit = { method, headers: { 'Content-Type': 'application/json' }, signal: controller.signal };
      const creds: Record<string, unknown> = { accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined };
      if (method === 'GET') {
        const qs = new URLSearchParams({ meetingId });
        if (creds.accessToken) qs.set('accessToken', String(creds.accessToken));
        if (creds.participantRowId) qs.set('participantRowId', String(creds.participantRowId));
        url = `${path}?${qs.toString()}`;
      } else {
        fetchInit.body = JSON.stringify({ meetingId, ...creds, ...(init?.body || {}) });
      }
      const res = await fetch(url, fetchInit);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      if (e?.name === 'AbortError') throw new Error('The room did not answer in time, check your connection and try again.');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  },

  // Phase C2b (6), read the live breakout session (refresh restore).
  getBreakoutState: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/breakout', meetingId);
  },

  // Phase C2b (1), remote control grants.
  getRemoteControl: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/remote-control', meetingId);
  },
  remoteControl: async (meetingId: string, action: 'request' | 'grant' | 'deny' | 'revoke', opts?: { sharerKey?: string; controllerKey?: string }) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/remote-control', meetingId, { method: 'POST', body: { action, ...(opts || {}) } });
    if (!data.ok) throw new Error(data.message || 'Remote control did not answer.');
    return data;
  },

  // Phase C2b (2), live notes pad.
  getNotesPad: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/notes-pad', meetingId);
  },
  saveNotesPad: async (meetingId: string, bodyText: string) => {
    return giinApi.c2bFetch('/api/meetings/notes-pad', meetingId, { method: 'POST', body: { body: bodyText } });
  },
  saveNotesToLibrary: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/notes-pad', meetingId, { method: 'POST', body: { action: 'save-to-library' } });
  },

  // Phase C2b (3), interpretation channel.
  getInterpretation: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/interpretation', meetingId);
  },
  setInterpretation: async (meetingId: string, interpreterKey: string, interpreterLang: string) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/interpretation', meetingId, { method: 'POST', body: { action: 'set', interpreterKey, interpreterLang } });
    if (!data.ok) throw new Error(data.message || 'Interpretation did not answer.');
    return data;
  },
  stopInterpretation: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/interpretation', meetingId, { method: 'POST', body: { action: 'stop' } });
  },

  // Phase 7 (E3), interpretation channels, one per language. The
  // old single-channel calls above still work; these are the
  // multi-channel ones. A NOT_CONFIGURED answer means Suku has not
  // run giinmeet_phase7_interpretation.sql yet.
  setInterpretationChannel: async (meetingId: string, interpreterKey: string, interpreterLang: string) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/interpretation', meetingId, { method: 'POST', body: { action: 'set-channel', interpreterKey, interpreterLang } });
    if (!data.ok) throw new Error(data.message || 'Interpretation channel did not answer.');
    return data;
  },
  stopInterpretationChannel: async (meetingId: string, interpreterLang: string) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/interpretation', meetingId, { method: 'POST', body: { action: 'stop-channel', interpreterLang } });
    if (!data.ok) throw new Error(data.message || 'Interpretation channel did not answer.');
    return data;
  },
  stopAllInterpretation: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/interpretation', meetingId, { method: 'POST', body: { action: 'stop-all' } });
  },

  // Phase 7 (E4), sign language interpreter designation. A
  // NOT_CONFIGURED answer means Suku has not run
  // giinmeet_phase7_sign_interpreter.sql yet.
  getSignInterpreter: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/sign-interpreter', meetingId);
  },
  setSignInterpreter: async (meetingId: string, interpreterKey: string) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/sign-interpreter', meetingId, { method: 'POST', body: { action: 'set', interpreterKey } });
    if (!data.ok) throw new Error(data.message || 'Sign interpreter did not answer.');
    return data;
  },
  stopSignInterpreter: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/sign-interpreter', meetingId, { method: 'POST', body: { action: 'stop' } });
  },

  // Phase C2b (8), server-run polls (anonymous polls live here).
  getServerPolls: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/polls', meetingId);
  },
  createServerPoll: async (meetingId: string, question: string, options: string[], isAnonymous: boolean) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/polls', meetingId, { method: 'POST', body: { action: 'create', question, options, isAnonymous } });
    if (!data.ok) throw new Error(data.message || 'The poll could not be created.');
    return data;
  },
  voteServerPoll: async (meetingId: string, pollId: string, optionIndex: number) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/polls', meetingId, { method: 'POST', body: { action: 'vote', pollId, optionIndex } });
    if (!data.ok) throw new Error(data.message || 'Your vote did not go through.');
    return data;
  },
  closeServerPoll: async (meetingId: string, pollId: string) => {
    return giinApi.c2bFetch('/api/meetings/polls', meetingId, { method: 'POST', body: { action: 'close', pollId } });
  },

  // Phase C2b (9), voice notes in chat.
  getVoiceNotes: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/voice-notes', meetingId);
  },
  requestVoiceNoteUpload: async (meetingId: string, fileSize: number, durationSeconds: number) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/voice-notes', meetingId, { method: 'POST', body: { action: 'request-upload', fileSize, durationSeconds } });
    if (!data.ok) throw new Error(data.message || 'Voice notes are not set up yet.');
    return data;
  },
  confirmVoiceNote: async (meetingId: string, storagePath: string, durationSeconds: number) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/voice-notes', meetingId, { method: 'POST', body: { action: 'confirm', storagePath, durationSeconds } });
    if (!data.ok) throw new Error(data.message || 'The voice note could not be saved.');
    return data;
  },

  // Phase C2b (10), private whispers.
  getWhispers: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/whispers', meetingId);
  },
  sendWhisper: async (meetingId: string, recipientKey: string, text: string) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/whispers', meetingId, { method: 'POST', body: { recipientKey, text } });
    if (!data.ok) throw new Error(data.message || 'The whisper did not go through.');
    return data;
  },

  // Phase C2b (7), document viewer.
  getDocViewer: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/doc-viewer', meetingId);
  },
  openDocViewer: async (meetingId: string, storagePath: string, title: string, kind: 'pdf' | 'image', pageCount: number) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/doc-viewer', meetingId, { method: 'POST', body: { action: 'open', storagePath, title, kind, pageCount } });
    if (!data.ok) throw new Error(data.message || 'The document could not be opened.');
    return data;
  },
  setDocPage: async (meetingId: string, page: number) => {
    const data: any = await giinApi.c2bFetch('/api/meetings/doc-viewer', meetingId, { method: 'POST', body: { action: 'page', page } });
    if (!data.ok) throw new Error(data.message || 'The page could not be turned.');
    return data;
  },
  setDocViewerAllowTurn: async (meetingId: string, allowed: boolean) => {
    return giinApi.c2bFetch('/api/meetings/doc-viewer', meetingId, { method: 'POST', body: { action: 'allow-turn', allowed } });
  },
  closeDocViewer: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/doc-viewer', meetingId, { method: 'POST', body: { action: 'close' } });
  },

  // Phase C2b (11), organisation badges for the room.
  getOrganisations: async (meetingId: string) => {
    return giinApi.c2bFetch('/api/meetings/organisations', meetingId);
  },

  // Admit or decline a waiting-room participant, host-verified
  // server-side (Fix Round 7, #4). The route flips the row and
  // broadcasts the decision; the old direct client-side row update is
  // gone. `settings` (the room's current settings) are broadcast with
  // the decision so the new participant syncs immediately.
  admitParticipant: async (meetingId: string, participantId: string, status: 'Admitted' | 'Declined', settings?: Record<string, boolean>) => {
    const { data: { session } } = await supabase.auth.getSession();
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    if (!session?.access_token && !participantRowId) {
      throw new Error('Only the host or a co-host can admit people. Sign in as the host, then tap Admit again.');
    }
    // Fix 2026-12-12: bounded. A hung admit request used to leave
    // the in-flight guard set in MeetingRoom, so every later tap on
    // that guest silently did nothing and the button looked dead.
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
    let res: Response;
    try {
      res = await fetch('/api/meetings/admit', {
        method: 'POST',
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, participantId, status, accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined, settings }),
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        throw new Error('Admitting took too long and was stopped. Check your connection, then tap Admit again.');
      }
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not admit the participant.');
    }
    return data as { ok: boolean; status: string; rowUpdated: boolean };
  },

  // Persist the meeting lock on the meeting row, host-only (Fix Round
  // 7, #6). Throws with the server's honest message - including when
  // the one-time giinmeet_meeting_lock.sql has not been run yet.
  setMeetingLock: async (meetingId: string, locked: boolean) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      throw new Error('Only the signed-in host can lock the meeting.');
    }
    const res = await fetch('/api/meetings/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, locked, accessToken: session.access_token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not change the meeting lock.');
    }
    return data;
  },

  // Read the persisted meeting lock (best-effort). Returns false when
  // the lock column does not exist yet (giinmeet_meeting_lock.sql not
  // run) or the read fails - callers treat that as unlocked.
  getMeetingLock: async (meetingId: string): Promise<boolean> => {
    try {
      const { data, error } = await supabase
        .from('meetings')
        .select('is_locked')
        .eq('id', meetingId)
        .maybeSingle();
      if (error || !data) return false;
      return !!(data as any).is_locked;
    } catch (e) {
      return false;
    }
  },

  // Verify a meeting passcode server-side. Returns { hasPasscode, valid }.
  // The passcode itself is never sent to the browser.
  verifyPasscode: async (meetingId: string, passcode: string) => {
    const res = await fetch('/api/meetings/verify-passcode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, passcode }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not verify the passcode. Please check your connection and try again.');
    }
    return data as { hasPasscode: boolean; valid: boolean };
  },

  // ---- Live Interview Mode -------------------------------------------
  // All interview data lives behind the service-role API routes in
  // app/api/interviews (the interview tables have no public policy),
  // so every call below goes through fetch, never a direct table read.
  // The candidate's invite token is the credential for token calls;
  // signed-in calls carry the Supabase access token.
  interviewPost: async (action: string, payload: Record<string, unknown> = {}) => {
    const res = await fetch('/api/interviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'The interview request failed. Please check your connection and try again.');
    }
    return data;
  },

  interviewSessionToken: async (): Promise<string | undefined> => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      return session?.access_token;
    } catch (e) {
      return undefined;
    }
  },

  // Parity Wave J, New 29: interview slot self-scheduling. Never
  // throws: a missing setup answers NOT_CONFIGURED and the caller
  // falls back to the on-device copy.
  interviewSlotsGet: async (interviewId: string, opts: { token?: string; accessToken?: string } = {}) => {
    try {
      const params = new URLSearchParams({ interviewId });
      if (opts.token) params.set('token', opts.token);
      if (opts.accessToken) params.set('accessToken', opts.accessToken);
      const res = await fetch(`/api/interviews/slots?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  interviewSlotsPost: async (action: string, payload: Record<string, unknown> = {}) => {
    try {
      const res = await fetch('/api/interviews/slots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  verifyInterviewToken: async (interviewId: string, token: string) => {
    const res = await fetch('/api/interviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify-token', interviewId, token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error || !data.ok) {
      throw new Error(data.message || data.error || 'That interview link is not valid.');
    }
    return data as {
      ok: boolean; role: string; name: string; meetingParticipantId: string | null;
      interview: { id: string; meetingId: string; title: string; roleTitle: string; description: string; durationMinutes: number; scheduledAt: string | null; status: string };
      emailConfigured: boolean; identityConfirmed: boolean;
    };
  },

  interviewStatus: async (interviewId: string, token: string) => {
    const res = await fetch('/api/interviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'status', interviewId, token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) return null;
    return data.status as string | null;
  },

  getInterviewEvents: async (interviewId: string, token?: string) => {
    const params = new URLSearchParams({ interviewId });
    const sessionToken = await giinApi.interviewSessionToken();
    if (sessionToken) params.set('accessToken', sessionToken);
    else if (token) params.set('token', token);
    const res = await fetch(`/api/interviews/events?${params.toString()}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not load the interview timeline.');
    }
    return data as { ok: boolean; events: any[]; counts: { byType: Record<string, number>; bySeverity: Record<string, number>; total: number; longestAwaySeconds: number } };
  },

  uploadInterviewRecording: async (interviewId: string, blob: Blob) => {
    const sessionToken = await giinApi.interviewSessionToken();
    if (!sessionToken) throw new Error('Sign in to upload the recording.');
    const form = new FormData();
    form.append('interviewId', interviewId);
    form.append('accessToken', sessionToken);
    form.append('file', blob, 'interview-recording.webm');
    const res = await fetch('/api/interviews/recording', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'The recording could not be uploaded.');
    }
    return data as { ok: boolean; path: string; size: number };
  },

  // Fetch a meeting's passcode, host only, server-verified. Used for the
  // in-room invite panel and the dashboard Copy Link, now that the
  // passcode column is hidden from anon reads.
  getMeetingPasscode: async (meetingId: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return null;
    const res = await fetch('/api/meetings/passcode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, accessToken: session.access_token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) return null;
    return (data.passcode as string | null) ?? null;
  },

  // ---- Phase D --------------------------------------------------------
  // All Phase D calls go through the server routes below, which
  // re-verify the session and the role server-side. A route that
  // answers ok:false with reason NOT_CONFIGURED means
  // giinmeet_phaseD.sql has not run yet, and the caller says so
  // plainly instead of pretending the feature worked.
  phaseDCall: async (path: string, body: Record<string, unknown>) => {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, accessToken: session?.access_token || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'That did not work. Please try again.');
    }
    return data;
  },

  // Parity Wave B (Calls): server calls for history, favourites, call
  // links and voicemail. Unlike phaseDCall these never throw for a
  // missing table: a route that answers ok:false with reason
  // NOT_CONFIGURED means giinmeet_parity_calls.sql has not run yet,
  // and the caller falls back to the on-device record instead.
  // A 401 (no session) also returns ok:false, never a throw.
  callsPost: async (path: string, body: Record<string, unknown>) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, accessToken: session?.access_token || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, reason: res.status === 401 ? 'UNAUTHORIZED' : 'FAILED', message: data.message || data.error || 'That did not work. Please try again.' };
      }
      return data;
    } catch (e: any) {
      return { ok: false, reason: 'FAILED', message: e?.message || 'That did not work. Please try again.' };
    }
  },

  // Call history: record a call starting, finish it with its real
  // status and duration, or list the caller's own rows. Returns null
  // when the server cannot serve it, so the device record stands.
  recordCallHistory: async (entry: { meetingId: string; otherUserId?: string; otherName: string; kind: string; direction: string; status?: string }) => {
    const data = await giinApi.callsPost('/api/calls/history', { action: 'record', ...entry });
    return data?.ok ? (data.entry || null) : null;
  },
  completeCallHistory: async (meetingId: string, status: string, durationSeconds: number) => {
    const data = await giinApi.callsPost('/api/calls/history', { action: 'complete', meetingId, status, durationSeconds });
    return data?.ok ? (data.entry || null) : null;
  },
  listCallHistory: async () => {
    const data = await giinApi.callsPost('/api/calls/history', { action: 'list' });
    if (!data?.ok) return null;
    return (data.entries || []) as any[];
  },

  // Call favourites: list, add one, remove one. Returns null when the
  // server cannot serve it, so the device record stands.
  listCallFavourites: async () => {
    const data = await giinApi.callsPost('/api/calls/favourites', { action: 'list' });
    if (!data?.ok) return null;
    return (data.favourites || []) as any[];
  },
  addCallFavourite: async (contact: { contactUserId?: string; contactName: string; contactPhone?: string }) => {
    const data = await giinApi.callsPost('/api/calls/favourites', { action: 'add', ...contact });
    return data?.ok ? (data.favourite || null) : null;
  },
  removeCallFavourite: async (contact: { contactUserId?: string; contactName?: string }) => {
    const data = await giinApi.callsPost('/api/calls/favourites', { action: 'remove', ...contact });
    return !!data?.ok;
  },

  // Call links: create one for a meeting the caller hosts, list the
  // caller's own, resolve a code (public, no passcodes), or verify a
  // passcode (public, rate limited). The raw route answer is returned
  // so the caller can tell NOT_CONFIGURED from EXPIRED and
  // WRONG_PASSCODE honestly.
  createCallLink: async (input: { meetingId: string; title: string; passcode?: string; expiryHours: number; waitingRoom: boolean }) => {
    return giinApi.callsPost('/api/calls/links', { action: 'create', ...input });
  },
  listCallLinks: async () => {
    const data = await giinApi.callsPost('/api/calls/links', { action: 'list' });
    if (!data?.ok) return null;
    return (data.links || []) as any[];
  },
  resolveCallLink: async (code: string) => {
    return giinApi.callsPost('/api/calls/links', { action: 'resolve', code });
  },
  verifyCallLink: async (code: string, passcode: string) => {
    return giinApi.callsPost('/api/calls/links', { action: 'verify', code, passcode });
  },

  // Voicemail: mint a signed upload URL, confirm the upload landed,
  // list the caller's received voicemails, mark one played. Returns
  // null when the server cannot serve it.
  requestVoicemailUpload: async (receiverId: string, fileSize: number, durationSeconds: number) => {
    const data = await giinApi.callsPost('/api/calls/voicemail', { action: 'request-upload', receiverId, fileSize, durationSeconds });
    return data?.ok ? { uploadUrl: data.uploadUrl as string, storagePath: data.storagePath as string } : null;
  },
  confirmVoicemail: async (input: { storagePath: string; receiverId: string; durationSeconds: number; callId?: string }) => {
    const data = await giinApi.callsPost('/api/calls/voicemail', { action: 'confirm', ...input });
    return data?.ok ? (data.voicemail || null) : null;
  },
  listVoicemails: async () => {
    const data = await giinApi.callsPost('/api/calls/voicemail', { action: 'list' });
    if (!data?.ok) return null;
    return (data.voicemails || []) as any[];
  },
  markVoicemailPlayed: async (voicemailId: string) => {
    const data = await giinApi.callsPost('/api/calls/voicemail', { action: 'played', voicemailId });
    return !!data?.ok;
  },

  // Phase D (37), meeting encryption: read the flag, or set it (host
  // only). participantRowId lets an admitted guest read it too.
  getE2eeStatus: async (meetingId: string) => {
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    const data = await giinApi.phaseDCall('/api/meetings/e2ee', {
      action: 'get', meetingId, participantRowId: participantRowId || undefined,
    });
    return data as { ok: boolean; enabled: boolean; coverage: string };
  },
  setE2eeEnabled: async (meetingId: string, enabled: boolean) => {
    const data = await giinApi.phaseDCall('/api/meetings/e2ee', {
      action: 'set', meetingId, enabled,
    });
    return data as { ok: boolean; enabled: boolean; coverage: string };
  },

  // Phase D (38), waiting room: preview (agenda, countdown source,
  // brand), knock, lobby message, admit-all, regular check.
  getWaitingRoomPreview: async (meetingId: string) => {
    const res = await fetch('/api/meetings/waiting-room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'preview', meetingId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not load the waiting room.');
    }
    return data as {
      ok: boolean; title: string; time: string | null; status: string | null;
      agenda: { id: string; text: string; startTime?: string; endTime?: string; durationMinutes?: number }[];
      welcomeMessage: string | null;
      e2eeEnabled: boolean; requireWaitingRoom: boolean;
      brand: { name: string; logoUrl: string | null; accent: string | null; slogan: string | null } | null;
      greenRoom?: { enabled: boolean; live: boolean; configured: boolean };
    };
  },
  // Phase 6 (D5), per-meeting welcome message: the host sets it
  // when scheduling, or changes it afterwards; the waiting-room
  // preview reads it back for guests. The server route enforces
  // host or co-host only for writes.
  getMeetingWelcomeMessage: async (meetingId: string) => {
    const data = await giinApi.phaseDCall('/api/meetings/waiting-room', {
      action: 'get-welcome', meetingId,
    });
    return ((data as any).welcomeMessage || '') as string;
  },
  setMeetingWelcomeMessage: async (meetingId: string, message: string) => {
    const data = await giinApi.phaseDCall('/api/meetings/waiting-room', {
      action: 'set-welcome', meetingId, message: message.trim().slice(0, 500),
    });
    return ((data as any).welcomeMessage || '') as string;
  },
  knockWaitingRoom: async (meetingId: string, participantRowId: string, message: string) => {
    const res = await fetch('/api/meetings/waiting-room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'knock', meetingId, participantRowId, message }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not send your knock.');
    }
    return data;
  },
  messageLobbyGuest: async (meetingId: string, participantRowId: string, message: string) => {
    return giinApi.phaseDCall('/api/meetings/waiting-room', {
      action: 'message', meetingId, participantRowId, message,
    });
  },
  admitAllWaiting: async (meetingId: string) => {
    const data = await giinApi.phaseDCall('/api/meetings/waiting-room', {
      action: 'admit-all', meetingId,
    });
    return data as { ok: boolean; admitted: number; waitingLeft: number; full: boolean };
  },
  // Phase 3 (A12), live streaming. The stream key is passed through
  // once per start call and is never stored anywhere on the client.
  getStreamStatus: async (meetingId: string, roomSlug: string) => {
    const data = await giinApi.phaseDCall('/api/streaming', {
      action: 'status', meetingId, roomSlug,
    });
    return data as { ok: boolean; streaming: boolean; active: { egressId: string; status?: number; startedAt: string | null }[] };
  },
  startStream: async (meetingId: string, roomSlug: string, platform: string, rtmpUrl: string, streamKey: string) => {
    const data = await giinApi.phaseDCall('/api/streaming', {
      action: 'start', meetingId, roomSlug, platform, rtmpUrl, streamKey,
    });
    return data as { ok: boolean; streaming: boolean; platform: string; egressId: string | null; startedAt: string };
  },
  startStreams: async (meetingId: string, roomSlug: string, destinations: { platform: string; rtmpUrl: string; streamKey: string; shape: 'portrait' | 'landscape' }[]) => {
    const data = await giinApi.phaseDCall('/api/streaming', {
      action: 'start', meetingId, roomSlug, destinations,
    });
    return data as { ok: boolean; streaming: boolean; destinations: { platform: string; shape: string; egressId: string | null; startedAt: string }[]; failed: { platform: string; message: string }[] };
  },
  stopStream: async (meetingId: string, roomSlug: string, egressId?: string) => {
    const data = await giinApi.phaseDCall('/api/streaming', {
      action: 'stop', meetingId, roomSlug, egressId,
    });
    return data as { ok: boolean; streaming: boolean; stopped: number };
  },
  // Phase 3 (A13), backstage green room. get is safe before the SQL
  // file is run (the route reads the flags as off); set and go-live
  // answer GREEN_ROOM_NOT_SET_UP until Suku runs
  // giinmeet_phase3_a13_greenroom.sql once.
  getGreenRoom: async (meetingId: string) => {
    const data = await giinApi.phaseDCall('/api/meetings/green-room', {
      action: 'get', meetingId,
    });
    return data as { ok: boolean; enabled: boolean; live: boolean; configured: boolean };
  },
  setGreenRoomEnabled: async (meetingId: string, enabled: boolean) => {
    const data = await giinApi.phaseDCall('/api/meetings/green-room', {
      action: 'set-enabled', meetingId, enabled,
    });
    return data as { ok: boolean; enabled: boolean; live: boolean };
  },
  goLiveGreenRoom: async (meetingId: string) => {
    const data = await giinApi.phaseDCall('/api/meetings/green-room', {
      action: 'go-live', meetingId,
    });
    return data as { ok: boolean; live: boolean; admitted: number; waitingLeft: number; full: boolean; alreadyLive?: boolean };
  },
  checkRegularBypass: async (meetingId: string) => {
    try {
      const data = await giinApi.phaseDCall('/api/meetings/waiting-room', {
        action: 'check-regular', meetingId,
      });
      return !!(data as any).regular;
    } catch (e) {
      return false;
    }
  },

  // Phase D (38), regulars: the host's own bypass list.
  getRegulars: async () => {
    const data = await giinApi.phaseDCall('/api/meetings/regulars', { action: 'list' });
    return ((data as any).regulars || []) as { id: string; email: string; name: string | null; created_at: string }[];
  },
  addRegular: async (email: string, name?: string) => {
    return giinApi.phaseDCall('/api/meetings/regulars', { action: 'add', email, name });
  },
  removeRegular: async (email: string) => {
    return giinApi.phaseDCall('/api/meetings/regulars', { action: 'remove', email });
  },

  // Phase D (39), blocking: the signed-in user's own block list.
  getBlocks: async () => {
    const data = await giinApi.phaseDCall('/api/meetings/block', { action: 'list' });
    return ((data as any).blocks || []) as { id: string; blocked_user_id: string | null; blocked_email: string | null; reason: string | null; created_at: string }[];
  },
  blockUser: async (email: string, reason?: string) => {
    return giinApi.phaseDCall('/api/meetings/block', { action: 'block', email, reason });
  },
  blockUserById: async (userId: string, reason?: string) => {
    return giinApi.phaseDCall('/api/meetings/block', { action: 'block', userId, reason });
  },
  unblockUser: async (email: string) => {
    return giinApi.phaseDCall('/api/meetings/block', { action: 'unblock', email });
  },

  // Phase D (39), report a meeting to the superadmin.
  reportMeeting: async (meetingId: string, reason: string, detail?: string, reporterEmail?: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch('/api/meetings/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, reason, detail, accessToken: session?.access_token || undefined, reporterEmail }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not send the report.');
    }
    return data;
  },

  // Phase D (46), one-tap feedback after a meeting, and the host
  // summary of a meeting's feedback.
  submitFeedback: async (meetingId: string, rating: number, comment?: string, guestName?: string) => {
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch('/api/meetings/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'submit', meetingId, rating, comment, guestName, accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not save your rating.');
    }
    return data;
  },
  getFeedbackSummary: async (meetingId: string) => {
    const data = await giinApi.phaseDCall('/api/meetings/feedback', { action: 'summary', meetingId });
    return data as { ok: boolean; count: number; average: number | null; distribution: number[]; comments: { comment: string; guestName: string | null; createdAt: string }[] };
  },

  // Phase D (47 + 41), organisations: create, list mine, public
  // brand, update brand, members.
  getMyOrganisations: async () => {
    try {
      const data = await giinApi.phaseDCall('/api/organisations', { action: 'mine' });
      return ((data as any).organisations || []) as { id: string; name: string; slug: string; logoUrl: string | null; accentColor: string | null; accentHover: string | null; slogan: string | null; role: string }[];
    } catch (e) {
      return [];
    }
  },
  createOrganisation: async (name: string, slug: string) => {
    const data = await giinApi.phaseDCall('/api/organisations', { action: 'create', name, slug });
    return (data as any).organisation;
  },
  updateOrganisationBrand: async (orgId: string, brand: { name?: string; logoUrl?: string | null; accentColor?: string; accentHover?: string; slogan?: string | null }) => {
    const data = await giinApi.phaseDCall('/api/organisations', { action: 'update-brand', orgId, ...brand });
    return (data as any).organisation;
  },

  // Phase D (41, 47): organisation members, roles per organisation.
  // Listing and adding are admin-only, enforced server-side.
  getOrganisationMembers: async (orgId: string) => {
    try {
      const data = await giinApi.phaseDCall('/api/organisations', { action: 'members', orgId });
      return ((data as any).members || []) as { userId: string; email: string | null; role: string; joinedAt: string }[];
    } catch (e) {
      return [];
    }
  },
  addOrganisationMember: async (orgId: string, email: string, role: 'admin' | 'member') => {
    await giinApi.phaseDCall('/api/organisations', { action: 'add-member', orgId, email, role });
  },

  // Phase D (44), team room (one-tap persistent room) and team brand.
  getOrCreateTeamRoom: async (teamId: string) => {
    const data = await giinApi.phaseDCall('/api/teams/room', { action: 'get-or-create', teamId });
    return data as { ok: boolean; meetingId: string; title: string; created: boolean };
  },
  updateTeamBrand: async (teamId: string, brand: { logoUrl?: string | null; accentColor?: string; accentHover?: string }) => {
    const data = await giinApi.phaseDCall('/api/teams/room', { action: 'brand', teamId, ...brand });
    return (data as any).team;
  },

  // Phase D (42), API keys and webhooks (Developer panel).
  getApiKeys: async () => {
    const data = await giinApi.phaseDCall('/api/public-api/keys', { action: 'list' });
    return ((data as any).keys || []) as { id: string; name: string; key_prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null }[];
  },
  createApiKey: async (name: string) => {
    const data = await giinApi.phaseDCall('/api/public-api/keys', { action: 'create', name });
    return data as { ok: boolean; key: string; record: { id: string; name: string; key_prefix: string; created_at: string } };
  },
  revokeApiKey: async (keyId: string) => {
    return giinApi.phaseDCall('/api/public-api/keys', { action: 'revoke', keyId });
  },
  getWebhooks: async () => {
    const data = await giinApi.phaseDCall('/api/public-api/webhooks', { action: 'list' });
    return ((data as any).webhooks || []) as { id: string; url: string; events: string[]; active: boolean; created_at: string }[];
  },
  createWebhook: async (url: string, events?: string[]) => {
    const data = await giinApi.phaseDCall('/api/public-api/webhooks', { action: 'create', url, events });
    return data as { ok: boolean; secret: string; webhook: { id: string; url: string; events: string[]; active: boolean; created_at: string } };
  },
  deleteWebhook: async (webhookId: string) => {
    return giinApi.phaseDCall('/api/public-api/webhooks', { action: 'delete', webhookId });
  },
  getWebhookDeliveries: async (webhookId: string) => {
    const data = await giinApi.phaseDCall('/api/public-api/webhooks', { action: 'deliveries', webhookId });
    return ((data as any).deliveries || []) as { id: string; meeting_id: string | null; event: string; status_code: number | null; ok: boolean; attempted_at: string }[];
  },

  // Phase 7 (E15), per-organisation integrations (Slack notices).
  // The list throws the server's NOT_CONFIGURED message when
  // giinmeet_phase7_e15.sql has not run yet, so the panel can say
  // so instead of showing an empty list.
  getOrgIntegrations: async (orgId: string) => {
    const data = await giinApi.phaseDCall('/api/organisations/integrations', { action: 'list', orgId });
    if ((data as any).reason === 'NOT_CONFIGURED') {
      throw new Error((data as any).message || 'Integrations need the Phase 7 database setup first (run giinmeet_phase7_e15.sql).');
    }
    return ((data as any).integrations || []) as { id: string; org_id: string; kind: string; url: string | null; events: string[]; active: boolean; created_at: string }[];
  },
  saveSlackIntegration: async (orgId: string, url: string, events: string[]) => {
    const data = await giinApi.phaseDCall('/api/organisations/integrations', { action: 'save', orgId, url, events });
    if ((data as any).reason === 'NOT_CONFIGURED') {
      throw new Error((data as any).message || 'Integrations need the Phase 7 database setup first (run giinmeet_phase7_e15.sql).');
    }
    return data as { ok: boolean; integration: { id: string; org_id: string; kind: string; url: string | null; events: string[]; active: boolean; created_at: string } };
  },
  deleteSlackIntegration: async (orgId: string) => {
    return giinApi.phaseDCall('/api/organisations/integrations', { action: 'delete', orgId });
  },
  testSlackIntegration: async (orgId: string) => {
    const data = await giinApi.phaseDCall('/api/organisations/integrations', { action: 'test', orgId });
    return data as { ok: boolean; status?: number; reason?: string; message?: string };
  },

  // Send a password-reset email (Supabase). The user gets a link; the
  // reset itself happens on the recovery screen in Auth.tsx. Email
  // delivery depends on Supabase SMTP being configured in the dashboard.
  //
  // redirectTo MUST be the plain site origin, NOT a hash route such as
  // /#/reset-password. Supabase appends the recovery tokens as a hash
  // fragment (#access_token=...&type=recovery); with a hash route in the
  // URL the tokens land after a SECOND '#', and supabase-js parses only
  // the first fragment segment, so access_token is lost, no recovery
  // session is ever established, and setting the new password fails with
  // "Auth session missing!". The app detects recovery from type=recovery
  // in the hash, so no route is needed here (same pattern as Google
  // sign-in, which already uses the plain origin).
  requestPasswordReset: async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
    });
    if (error) throw error;
    return { data: { success: true }, error: null };
  },

  // Set a new password from the recovery flow (user arrives via the email link).
  updatePassword: async (newPassword: string) => {
    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    return { data, error: null };
  },

  // Fetch chat messages with local cache fallback
  getMessages: async (threadId: string) => {
    let localMsgs: any[] = [];
    try {
      const localMsgsRaw = localStorage.getItem(`giin_chat_messages_${threadId}`);
      localMsgs = localMsgsRaw ? JSON.parse(localMsgsRaw) : [];
    } catch (e) {
      console.warn('[Supabase Client] Failed to parse local messages:', e);
    }

    try {
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true });
        
      if (error) {
        console.warn('[Supabase Client] Failed to fetch messages from DB. Using local fallback.', error.message);
        return localMsgs;
      }
      
      // Merge and deduplicate DB messages with local messages
      const dbMsgs = data || [];
      const merged = [...dbMsgs];
      localMsgs.forEach((lm: any) => {
        const isDuplicate = merged.some(dm => 
          dm.id === lm.id || 
          (dm.text === lm.text && dm.sender_name === lm.sender_name && Math.abs(new Date(dm.created_at).getTime() - new Date(lm.created_at).getTime()) < 10000)
        );
        if (!isDuplicate) {
          merged.push(lm);
        }
      });
      
      // Sort by created_at
      merged.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      return merged;
    } catch (err: any) {
      console.warn('[Supabase Client] Exception in getMessages. Using local fallback.', err.message);
      return localMsgs;
    }
  },

  // Send a message. Requires a signed-in user: guests cannot send messages,
  // and a message is never faked locally. Throws when the database insert
  // fails so the UI can show the failure instead of a phantom message.
  sendMessage: async (message: { thread_id: string; sender_name: string; text: string; user_id?: string }) => {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) {
      // Guests may send only when the superadmin flag is on
      // (system_settings.guests_can_chat). Phase 1 (item 5): the
      // default is on, guests can chat out of the box, and the
      // superadmin can still turn it off. The matching RLS policy
      // enforces the same rule in the database.
      const settings = await getSystemSettings();
      if (!settings.guestsCanChat) {
        throw new Error('Sign in to send messages. Guests can read and join, but messaging requires an account.');
      }
    }

    const { data, error } = await supabase
      .from('messages')
      .insert([message])
      .select()
      .single();

    if (error) {
      throw new Error(`Could not send the message: ${error.message}`);
    }
    if (!data) {
      throw new Error('Could not send the message: the database returned no message row.');
    }

    // Keep a local copy as a read cache (it never pretends to be the message itself).
    try {
      const localMsgsRaw = localStorage.getItem(`giin_chat_messages_${message.thread_id}`);
      const localMsgs = localMsgsRaw ? JSON.parse(localMsgsRaw) : [];
      localMsgs.push(data);
      localStorage.setItem(`giin_chat_messages_${message.thread_id}`, JSON.stringify(localMsgs));
    } catch (e) {
      console.warn('[Supabase Client] Failed to cache the sent message locally:', e);
    }
    return data;
  },

  // Guest chat fix (2026-12-11): in-meeting chat goes through the
  // server route, which verifies the admitted participant (guest
  // row id or session) and inserts with the service role. No
  // account, no system_settings flag, no RLS wall for guests.
  sendMeetingChat: async (meetingId: string, text: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    const res = await fetch('/api/meetings/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, text, accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.message || 'Could not send the message.');
    return data.message;
  },

  // Read meeting chat through the verified route: anonymous guests
  // get nothing from the messages SELECT policy or realtime, so
  // this is the read path for everyone in the meeting.
  getMeetingChat: async (meetingId: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    const res = await fetch('/api/meetings/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, action: 'list', accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.message || 'Could not load messages.');
    return data.messages as any[];
  },

  // Guest file share: signed upload URL from the same verified
  // route, so guests share files without storage credentials.
  uploadMeetingChatFile: async (meetingId: string, file: File) => {
    const { data: { session } } = await supabase.auth.getSession();
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    const res = await fetch('/api/meetings/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId, action: 'request-upload', fileName: file.name, fileSize: file.size, accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.message || 'Could not upload the file.');
    const put = await fetch(data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' }, body: file });
    if (!put.ok) throw new Error('Could not upload the file.');
    return { name: data.name as string, path: data.storagePath as string };
  },

  // Phase 4 (B5), delete one meeting chat message for everyone in
  // the room. There is no DELETE policy on the messages table (only
  // authenticated read and insert), so a browser-side delete would
  // fail under RLS. The server route deletes the row with the
  // service-role client after verifying the caller is the host, a
  // co-host or a moderator, then broadcasts the deletion so every
  // client in the room removes the message at once. Throws with the
  // server's honest message.
  deleteChatMessage: async (meetingId: string, messageId: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    let participantRowId: string | null = null;
    try { participantRowId = localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { /* storage unavailable */ }
    if (!session?.access_token && !participantRowId) {
      throw new Error('Only the host, a co-host or a moderator can delete chat messages.');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let res: Response;
    try {
      res = await fetch('/api/meetings/chat', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, messageId, accessToken: session?.access_token || undefined, participantRowId: participantRowId || undefined }),
        signal: controller.signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') throw new Error('The room did not answer in time, check your connection and try again.');
      throw e;
    } finally {
      clearTimeout(timer);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || 'Could not delete the message.');
    }
    return data;
  },

  // Parity Wave H, chat richness. Never throws: when the server has
  // not run giinmeet_parity_chat_richness.sql the route answers
  // NOT_CONFIGURED and the caller keeps the on-device copy, saying so.
  chatRichnessList: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/chat-richness?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  chatRichnessPost: async (payload: any) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/chat-richness', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Fetch directory contacts belonging to the same workspace domain
  getContacts: async (domain: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('domain', domain);
    if (error) {
      console.warn('[Supabase Client] Failed to fetch workspace contacts.', error.message);
      return [];
    }
    return data || [];
  },

  // Fetch meeting details. Unknown or malformed meeting IDs return an error ,
  // never a virtual meeting, so the waitroom and the call can tell the user
  // the meeting does not exist.
  getMeetingDetails: async (meetingId: string) => {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!meetingId || !uuidRegex.test(meetingId)) {
      return { data: null, error: { message: 'This meeting link is not valid. The meeting may have been deleted.' } };
    }

    const { data, error } = await supabase
      .from('meetings')
      .select(MEETING_PUBLIC_COLUMNS)
      .eq('id', meetingId)
      .maybeSingle();

    if (error) {
      return { data: null, error };
    }
    if (!data) {
      return { data: null, error: { message: 'Meeting does not exist or has been deleted.' } };
    }
    // The passcode is never read here any more (hidden from anon reads):
    // callers verify it via giinApi.verifyPasscode (server-side) and the
    // host fetches it via giinApi.getMeetingPasscode. `data.passcode` is
    // therefore always undefined for client callers, never rely on it.
    (data as any).passcode = undefined;

    if (!data.admin_id) {
      data.admin_id = data.user_id; // Default host is the creator
    }
    const localSettingsRaw = localStorage.getItem(`giin_meeting_settings_${meetingId}`);
    if (localSettingsRaw) {
      try {
        data.require_waiting_room = JSON.parse(localSettingsRaw).require_waiting_room;
      } catch (e) { /* keep the database value */ }
    } else {
      data.require_waiting_room = data.require_waiting_room ?? true;
    }
    return { data, error: null };
  },

  // ---- Personal rooms (Phase 1) -------------------------------------------
  // Fetch the signed-in user's personal room row, or null when there is
  // none yet (or when the Phase 1 SQL has not been run, the table simply
  // does not exist, and that is a null, never a crash).
  getMyPersonalRoom: async (): Promise<PersonalRoom | null> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data, error } = await supabase
        .from('personal_rooms')
        .select('id,user_id,slug,title,passcode,require_waiting_room')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error || !data) return null;
      return data as PersonalRoom;
    } catch (e) {
      return null;
    }
  },

  // Create the signed-in user's personal room. The slug comes from their
  // name (email prefix as fallback); on a collision the next free suffix
  // wins (name-2, name-3, ...). Returns the row, or null when it cannot be
  // created, for example the Phase 1 SQL has not been run yet.
  createPersonalRoom: async (): Promise<PersonalRoom | null> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const existing = await giinApi.getMyPersonalRoom();
      if (existing) return existing;
      let displayName: string | undefined = (user.user_metadata as any)?.name;
      try {
        const { data: prof } = await supabase
          .from('profiles')
          .select('name,email')
          .eq('id', user.id)
          .maybeSingle();
        if ((prof as any)?.name) displayName = (prof as any).name;
        else if ((prof as any)?.email) displayName = String((prof as any).email).split('@')[0];
      } catch (e) { /* fall back to the auth record */ }
      if (!displayName) displayName = (user.email || 'room').split('@')[0];
      const base = slugifyPersonalRoom(displayName);
      for (let attempt = 0; attempt < 6; attempt++) {
        const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
        const { data, error } = await supabase
          .from('personal_rooms')
          .insert([{
            user_id: user.id,
            slug,
            title: `${displayName}'s Room`,
            passcode: null,
            require_waiting_room: true,
          }])
          .select('id,user_id,slug,title,passcode,require_waiting_room')
          .maybeSingle();
        if (!error && data) return data as PersonalRoom;
        if (error && !/duplicate|unique/i.test((error as any)?.message || '')) return null;
      }
      return null;
    } catch (e) {
      return null;
    }
  },

  // Phase C1 (25), set or rename the caller's personal-room handle
  // (server-verified, collision-safe). Returns the room row, or an
  // object with `message` when the handle is taken or invalid.
  updatePersonalRoomSlug: async (slug: string): Promise<any> => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/personal-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // New link: server makes a fresh handle for the same room. The old
  // link stops working at once.
  regeneratePersonalRoomLink: async (): Promise<any> => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/personal-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regenerate: true, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Resolve a personal-room slug to the current session meeting. The
  // session row is created server-side (/api/rooms/resolve) for the ROOM'S
  // host, so a guest opening the link first never becomes the host.
  // Returns { meetingId, title, hasPasscode, hostName } or throws with the
  // server's message.
  resolvePersonalRoom: async (slug: string): Promise<{ meetingId: string; title: string; hasPasscode: boolean; hostName: string }> => {
    const res = await fetch('/api/rooms/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data as any).error) {
      throw new Error((data as any).message || 'Could not open this personal room.');
    }
    return data as { meetingId: string; title: string; hasPasscode: boolean; hostName: string };
  },

  // Add a participant to the waiting room. Always writes the real
  // meeting_participants row, guests included (the table allows public
  // inserts), and throws when the write fails, so a join is never faked.
  joinMeetingRoom: async (meetingId: string, name: string, userId?: string, role: string = 'Participant', status?: 'Waiting' | 'Admitted' | 'Declined', organisation?: string) => {
    const finalStatus = status || (role === 'Admin' ? 'Admitted' : 'Waiting');

    // Round 9 (9A): rejoin reactivates the existing row instead of
    // inserting a duplicate. The rejoin route is server-side (the
    // admission lockdown blocks client status writes); it refuses
    // removed participants and only re-admits someone who proves they
    // were in the room before. When the route is unreachable the old
    // insert runs instead, the token route still refuses anyone who
    // is not Admitted, so a removed guest can never get media.
    try {
      const rowId = (() => { try { return localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { return null; } })();
      let accessToken: string | undefined;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        accessToken = session?.access_token;
      } catch (e) { /* guests have no session */ }
      const res = await fetch('/api/meetings/rejoin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, participantRowId: rowId, userId, accessToken, name, role, status: finalStatus, organisation: organisation || undefined }),
      });
      const rej: any = await res.json().catch(() => ({}));
      if (res.status === 403 && rej?.error === 'REMOVED') {
        throw new Error('REMOVED:Removed by host.');
      }
      if (res.ok && rej?.found && rej?.row) {
        return rej.row;
      }
      // found: false (or an unexpected response) -> fall through to insert.
    } catch (e: any) {
      if (String(e?.message || '').startsWith('REMOVED')) throw e;
      console.warn('[Supabase Client] Rejoin check failed, inserting a fresh participant row:', e?.message);
    }

    // Phase C2b (11), organisation badge text. A missing column
    // (Phase C2b SQL not run yet) retries without it, so joining
    // never fails over the badge.
    let insertRow: Record<string, unknown> = {
      meeting_id: meetingId,
      user_id: userId || null,
      name: name,
      status: finalStatus,
      role: role,
      ...(organisation ? { organisation } : {}),
    };
    let { data, error } = await supabase
      .from('meeting_participants')
      .insert([insertRow])
      .select()
      .maybeSingle();

    if (error && organisation) {
      // The organisation column is not set up yet (Phase C2b SQL not
      // run): retry the join without it instead of failing the join.
      const retry = await supabase
        .from('meeting_participants')
        .insert([{ meeting_id: meetingId, user_id: userId || null, name: name, status: finalStatus, role: role }])
        .select()
        .maybeSingle();
      if (!retry.error && retry.data) {
        data = retry.data;
        error = null as any;
      }
    }
    if (error) {
      throw new Error(`Could not join the meeting: ${error.message}`);
    }
    if (!data) {
      throw new Error('Could not join the meeting: the database returned no participant row.');
    }
    return data;
  },

  // Check waiting status for a participant. On any database error the
  // participant stays 'Waiting' (fail closed), never auto-admitted.
  checkParticipantStatus: async (participantId: string, meetingId?: string, guestName?: string) => {
    // Server poll first: the direct anon read below can be refused
    // by row security, which read as Waiting forever even after the
    // host admitted the guest.
    if (meetingId) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;
        const res = await fetch('/api/meetings/waiting-room', {
          method: 'POST',
          cache: 'no-store',
          signal: controller ? controller.signal : undefined,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'status', meetingId, participantRowId: participantId, guestName: guestName || undefined }),
        }).finally(() => { if (timer) clearTimeout(timer); });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && typeof data.status === 'string') return data.status;
      } catch (e) { /* fall through to the direct read */ }
    }
    try {
      const { data, error } = await supabase
        .from('meeting_participants')
        .select('status')
        .eq('id', participantId)
        .maybeSingle();
      if (error) throw error;
      return data?.status || 'Waiting';
    } catch (err: any) {
      console.warn('[Supabase Client] Error checking participant status:', err.message);
      return 'Waiting';
    }
  },

  // Get waiting participants for Host approval
  getWaitingParticipants: async (meetingId: string) => {
    try {
      const { data, error } = await supabase
        .from('meeting_participants')
        .select('*')
        .eq('meeting_id', meetingId)
        .eq('status', 'Waiting')
        // Newest first: dedupe below keeps the first row per person,
        // and that must be the row their device currently holds, not
        // a stale row from an earlier join.
        .order('updated_at', { ascending: false });
      if (error) {
        console.warn('[Supabase Client] Error getting waiting list:', error.message);
        return [];
      }
      // No second request for someone already admitted in this
      // meeting (refresh duplicate), and one waiting row per account.
      const { data: admittedRows } = await supabase
        .from('meeting_participants')
        .select('user_id')
        .eq('meeting_id', meetingId)
        .eq('status', 'Admitted');
      const admittedUsers = new Set((admittedRows || []).map((r: any) => r.user_id).filter(Boolean));
      const seenUsers = new Set<string>();
      const seenGuests = new Set<string>();
      const rows = (data || []).filter((row: any) => {
        if (row.user_id && admittedUsers.has(row.user_id)) return false;
        if (row.user_id) {
          if (seenUsers.has(row.user_id)) return false;
          seenUsers.add(row.user_id);
        } else if (row.name) {
          // One waiting row per guest name: duplicate guest rows from
          // a refresh never show as two requests.
          const key = String(row.name).trim().toLowerCase();
          if (seenGuests.has(key)) return false;
          seenGuests.add(key);
        }
        return true;
      });
      // Expose the row id as participantRowId too: the meeting room
      // keys waiting guests by row id once known, and the broadcast
      // handler can only match a database row if the row carries it.
      return rows.map((row: any) => ({ ...row, participantRowId: row.id }));
    } catch (err: any) {
      console.warn('[Supabase Client] Error getting waiting list:', err.message);
      return [];
    }
  },

  // DEPRECATED (Fix Round 7, #4): admission goes through
  // giinApi.admitParticipant (host-verified server route) now. Kept
  // only so older call sites fail loudly instead of silently - do not
  // call it for admission: the public UPDATE on
  // meeting_participants.status is restricted once
  // giinmeet_admission_lockdown.sql runs.
  updateParticipantStatus: async (participantId: string, status: 'Admitted' | 'Declined') => {
    const { data, error } = await supabase
      .from('meeting_participants')
      .update({ status, updated_at: new Date() })
      .eq('id', participantId);
    return { data, error };
  },

  // Get active admitted participants in the call room
  getAdmittedParticipants: async (meetingId: string) => {
    try {
      const { data, error } = await supabase
        .from('meeting_participants')
        .select('*')
        .eq('meeting_id', meetingId)
        .eq('status', 'Admitted');
      if (error) {
        console.warn('[Supabase Client] Error getting admitted list:', error.message);
        return [];
      }
      // One card per person: stale duplicate rows for the same
      // account collapse to the most recently updated row.
      const byUser = new Map<string, any>();
      const out: any[] = [];
      for (const row of (data || []) as any[]) {
        // Guests have no user_id: stale guest rows from a previous
        // join ghosted as a third card. Dedupe guests by name too,
        // keeping the most recently updated row.
        const dedupeKey = row.user_id || `guest:${String(row.name || '').trim().toLowerCase()}`;
        const prev = byUser.get(dedupeKey);
        if (!prev) { byUser.set(dedupeKey, row); out.push(row); continue; }
        if (String(row.updated_at || '') > String(prev.updated_at || '')) {
          out[out.indexOf(prev)] = row;
          byUser.set(dedupeKey, row);
        }
      }
      return out;
    } catch (err: any) {
      console.warn('[Supabase Client] Error getting admitted list:', err.message);
      return [];
    }
  },

  // Change meeting admin / designate new host
  changeMeetingAdmin: async (meetingId: string, newAdminId: string) => {
    const { data, error } = await supabase
      .from('meetings')
      .update({ admin_id: newAdminId })
      .eq('id', meetingId);
    return { data, error };
  },

  // Remove a participant from the meeting (resilient to database errors).
  // The key may be the meeting_participants row id (this is the only form
  // that works for guests, whose user_id is NULL) or a user id (signed-in
  // participants). Callers should prefer the row id.
  removeParticipant: async (meetingId: string, participantKey: string) => {
    try {
      const { error } = await supabase
        .from('meeting_participants')
        .delete()
        .eq('meeting_id', meetingId)
        .or(`id.eq.${participantKey},user_id.eq.${participantKey}`);
      return { success: !error };
    } catch (err: any) {
      console.warn('[Supabase Client] Failed to delete participant from database:', err.message);
      return { success: false };
    }
  },

  // Mark a participant's LiveKit allocation row LEFT. This is what stops
  // the capacity leak: without it, every drop/rejoin leaves a JOINED row
  // behind and the room fills with ghosts. Uses fetch with keepalive so
  // it can still land when the tab is closing (best-effort).
  markParticipantLeft: async (roomId: string, identity: string) => {
    try {
      const url = `${supabaseUrl}/rest/v1/participants?room_id=eq.${encodeURIComponent(roomId)}&user_id=eq.${encodeURIComponent(identity)}`;
      await fetch(url, {
        method: 'PATCH',
        headers: {
          apikey: supabaseAnonKey || '',
          Authorization: `Bearer ${supabaseAnonKey || ''}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ status: 'LEFT' }),
        keepalive: true,
      });
    } catch (e) {
      console.warn('[Supabase Client] Could not mark participant LEFT:', (e as any)?.message);
    }
  },

  // Grant or revoke a role on a meeting_participants row, host-only,
  // server-side (Phase 3, Feature 2). POST /api/meetings/role verifies
  // the caller is the current host and writes with the service-role
  // key. The old direct client-side update is gone on purpose: the
  // admission-lockdown SQL kept UPDATE (role) granted to anon, so any
  // guest could grant THEMSELVES CoHost and then admit/mute through
  // the server routes. Only 'CoHost' / 'Moderator' / 'Participant'
  // (revoke) are settable here; host transfer stays in transferHost.
  // Returns the { data, error } shape the participants panel checks.
  setParticipantRole: async (meetingId: string, participantRowId: string, role: 'CoHost' | 'Moderator' | 'Participant') => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      return { data: null, error: { message: 'Only the signed-in host can change roles.' } };
    }
    try {
      const res = await fetch('/api/meetings/role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, participantRowId, role, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        return { data: null, error: { message: data.message || data.error || 'Could not change the role.' } };
      }
      return { data, error: null };
    } catch (e: any) {
      return { data: null, error: { message: e?.message || 'Could not change the role.' } };
    }
  },

  // Role-holder rows for a meeting (role 'CoHost' or 'Moderator', any
  // status). The room polls this so a granted role lights up on the
  // holder's own device within seconds, before their next token mint.
  getMeetingRoles: async (meetingId: string) => {
    try {
      const { data, error } = await supabase
        .from('meeting_participants')
        .select('id, user_id, name, role')
        .eq('meeting_id', meetingId)
        .in('role', ['CoHost', 'Moderator']);
      if (error) return [];
      return data || [];
    } catch (e) {
      return [];
    }
  },

  // Co-host rows for a meeting (role 'CoHost', any status).
  getCoHosts: async (meetingId: string) => {
    const rows = await giinApi.getMeetingRoles(meetingId);
    return (rows || []).filter((r: any) => r.role === 'CoHost');
  },

  // Moderator rows for a meeting (role 'Moderator', any status).
  getModerators: async (meetingId: string) => {
    const rows = await giinApi.getMeetingRoles(meetingId);
    return (rows || []).filter((r: any) => r.role === 'Moderator');
  },

  // Upload a file shared in meeting chat. Uses the 'chat-files' storage
  // bucket (public read, authenticated upload). The bucket is created by
  // giinmeet_phase2_chat_files_bucket.sql (run once in the Supabase SQL
  // Editor), until then this throws an honest error and the UI says
  // file sharing is not set up yet instead of faking it.
  uploadChatFile: async (meetingId: string, file: File) => {
    // Executable / script types are never shared in chat, a download
    // link in a meeting must not become a malware drop. (Size is
    // checked by the caller: 25 MB, in handleAttachFile.)
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (['exe', 'bat', 'sh', 'js', 'mjs', 'msi', 'ps1', 'vbs', 'apk', 'dmg', 'cmd', 'com', 'scr', 'jar', 'app', 'deb', 'rpm'].includes(ext)) {
      throw new Error(`Files of type .${ext} cannot be shared in chat.`);
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${meetingId}/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage
      .from('chat-files')
      .upload(filePath, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (error) {
      throw new Error(`Could not upload the file: ${error.message}. The 'chat-files' storage bucket may not be set up yet.`);
    }
    const { data: publicUrlData } = supabase.storage.from('chat-files').getPublicUrl(filePath);
    if (!publicUrlData?.publicUrl) {
      throw new Error('Could not get a shareable link for the uploaded file.');
    }
    return { url: publicUrlData.publicUrl, name: file.name, path: filePath };
  },

  // Public view URL for a chat file stored under <meetingId>/<file>.
  // Viewing only: the app never renders this as a download link, the
  // file opens in the in-app viewer, and the server deletes it when
  // the host ends the meeting.
  getChatFileUrl: (storagePath: string) => {
    const { data } = supabase.storage.from('chat-files').getPublicUrl(storagePath);
    return data?.publicUrl || '';
  },

  // Get all users in the system (for Superadmin)
  getAllProfiles: async () => {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .order('name', { ascending: true });
    return data || [];
  },


  // Delete a user profile/account
  deleteProfile: async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .delete()
      .eq('id', userId);
    return { data, error };
  },

  // Toggle user Pro/Premium plan limits
  toggleProfilePremium: async (userId: string, isPremium: boolean) => {
    const { data, error } = await supabase
      .from('profiles')
      .update({ is_premium: isPremium })
      .eq('id', userId);
    return { data, error };
  },

  // Set a user's plan tier (Superadmin assigns tiers, there is no
  // payment processor yet, so assignment is manual). is_premium is
  // kept in sync: Pro and Enterprise are premium, Free is not, so
  // every older is_premium-only reader keeps agreeing with the tier.
  // Throws when profiles.plan_tier does not exist yet, run
  // giinmeet_plan_tier.sql in Supabase first.
  setProfileTier: async (userId: string, tier: 'free' | 'pro' | 'enterprise') => {
    const { data, error } = await supabase
      .from('profiles')
      .update({ plan_tier: tier, is_premium: tier !== 'free' })
      .eq('id', userId);
    if (error) throw new Error(`Could not set the plan tier: ${error.message}`);
    return { data, error };
  },

  // Get all meetings (for Superadmin stats)
  getAllMeetings: async () => {
    const { data } = await supabase
      .from('meetings')
      .select(MEETING_PUBLIC_COLUMNS);
    return data || [];
  },

  // Search profiles by name, email, or phone number dynamically
  searchProfile: async (query: string) => {
    const cleanQuery = query.trim();
    if (!cleanQuery) return { data: [], error: null };

    const cleanPhone = cleanQuery.replace(/\D/g, '');
    let dbQuery = supabase
      .from('profiles')
      .select('*')
      .or(`email.ilike.%${cleanQuery}%,name.ilike.%${cleanQuery}%,phone.ilike.%${cleanQuery}%`);

    if (cleanPhone) {
      dbQuery = supabase
        .from('profiles')
        .select('*')
        .or(`email.ilike.%${cleanQuery}%,name.ilike.%${cleanQuery}%,phone.ilike.%${cleanQuery}%,phone.ilike.%${cleanPhone}%`);
    }

    const { data, error } = await dbQuery.limit(10);
    return { data: data || [], error };
  },

  // Upload profile photo
  uploadAvatar: async (userId: string, base64Data: string) => {
    try {
      const matches = base64Data.match(/^data:(image\/[a-z]+);base64,(.+)$/);
      if (matches) {
        const mimeType = matches[1];
        const rawData = matches[2];
        const byteCharacters = atob(rawData);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: mimeType });
        
        const filePath = `${userId}/avatar.jpg`;
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(filePath, blob, {
            contentType: mimeType,
            upsert: true
          });
        
        if (!uploadError) {
          const { data: publicUrlData } = supabase.storage
            .from('avatars')
            .getPublicUrl(filePath);
          
          if (publicUrlData?.publicUrl) {
            const { error } = await supabase
              .from('profiles')
              .update({ avatar_url: publicUrlData.publicUrl, updated_at: new Date() })
              .eq('id', userId);
            return { data: publicUrlData.publicUrl, error };
          }
        } else {
          console.warn('[Supabase Client] Storage bucket upload failed, using base64 database fallback.', uploadError.message);
        }
      }
    } catch (err: any) {
      console.warn('[Supabase Client] Storage bucket upload failed, using base64 database fallback.', err.message);
    }

    const { error } = await supabase
      .from('profiles')
      .update({ avatar_url: base64Data, updated_at: new Date() })
      .eq('id', userId);
    return { data: base64Data, error };
  },

  // ---- Team workspaces (Phase 3, Feature 3) ---------------------------
  // A team has members, its own meetings (meetings.team_id) and shared
  // settings. Every method below fails honestly when the teams SQL has
  // not been run yet (probeTeamsSupport / probeTeamMeetingSupport) ,
  // never a silent personal meeting, never a faked team.
  // Membership truth lives in team_members; RLS (see
  // giinmeet_phase3_teams.sql) only lets a team admin add/remove
  // members, so these client-side role checks are for honest error
  // messages, not the security boundary.

  // Signed-in user's own membership row in a team, or null.
  getMyTeamMembership: async (teamId: string): Promise<{ role: 'admin' | 'member' } | null> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data, error } = await supabase
        .from('team_members')
        .select('role')
        .eq('team_id', teamId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (error || !data) return null;
      return { role: (data as any).role as 'admin' | 'member' };
    } catch (e) {
      return null;
    }
  },

  // All teams the signed-in user belongs to, each with their role.
  // Returns [] when the teams SQL has not been run yet.
  getMyTeams: async (): Promise<Team[]> => {
    try {
      if (!(await probeTeamsSupport())) return [];
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const { data: memberships, error: mErr } = await supabase
        .from('team_members')
        .select('team_id,role')
        .eq('user_id', user.id);
      if (mErr || !memberships || memberships.length === 0) return [];
      const roleByTeam = new Map((memberships as any[]).map((m: any) => [m.team_id, m.role]));
      // Phase D (44): team branding columns ride along when
      // giinmeet_phaseD.sql has run; a missing column must never
      // break the whole team list, so fall back to the old columns.
      let { data: teams, error: tErr }: any = await supabase
        .from('teams')
        .select('id,name,created_by,created_at,logo_url,accent_color,accent_hover,room_meeting_id')
        .in('id', [...roleByTeam.keys()])
        .order('created_at', { ascending: true });
      if (tErr) {
        const retry = await supabase
          .from('teams')
          .select('id,name,created_by,created_at')
          .in('id', [...roleByTeam.keys()])
          .order('created_at', { ascending: true });
        teams = retry.data;
        tErr = retry.error;
      }
      if (tErr || !teams) return [];
      return (teams as any[]).map((t: any) => ({ ...t, myRole: roleByTeam.get(t.id) ?? null }));
    } catch (e) {
      return [];
    }
  },

  // Create a team; the creator becomes its admin and gets the default
  // settings row. Throws honestly when the teams SQL has not run.
  createTeam: async (name: string): Promise<Team> => {
    const clean = (name || '').trim();
    if (!clean) throw new Error('Give the team a name first.');
    if (!(await probeTeamsSupport())) throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Sign in to create a team.');
    const { data: team, error } = await supabase
      .from('teams')
      .insert([{ name: clean, created_by: user.id }])
      .select('id,name,created_by,created_at')
      .single();
    if (error || !team) throw new Error(`Could not create the team: ${error?.message || 'the team could not be saved.'}`);
    // Creator is the team's admin. RLS lets the creator insert this
    // row (is_team_admin counts the creator as admin).
    const { error: mErr } = await supabase
      .from('team_members')
      .insert([{ team_id: (team as any).id, user_id: user.id, role: 'admin' }]);
    if (mErr) throw new Error(`The team was created but you could not be made its admin: ${mErr.message}`);
    // Default settings row (best-effort: the team works without it ,
    // getTeamSettings falls back to the same defaults).
    try {
      await supabase.from('team_settings').insert([{ team_id: (team as any).id }]);
    } catch (e) { /* defaults apply from getTeamSettings */ }
    return { ...(team as any), myRole: 'admin' };
  },

  // Delete a team (creator only). Memberships and settings cascade;
  // past meetings keep their rows with team_id cleared (ON DELETE SET
  // NULL), so they become ordinary personal meetings of their hosts.
  deleteTeam: async (teamId: string): Promise<void> => {
    if (!(await probeTeamsSupport())) throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Sign in to delete a team.');
    const { data: team } = await supabase.from('teams').select('created_by').eq('id', teamId).maybeSingle();
    if (!team) throw new Error('That team no longer exists.');
    if ((team as any).created_by !== user.id) throw new Error('Only the team creator can delete the team.');
    const { error } = await supabase.from('teams').delete().eq('id', teamId);
    if (error) throw new Error(`Could not delete the team: ${error.message}`);
  },

  // Members of one team, with names/emails from the public profiles
  // directory. Returns [] when the teams SQL has not been run yet.
  getTeamMembers: async (teamId: string): Promise<TeamMember[]> => {
    try {
      if (!(await probeTeamsSupport())) return [];
      const { data: rows, error } = await supabase
        .from('team_members')
        .select('user_id,role,joined_at')
        .eq('team_id', teamId)
        .order('joined_at', { ascending: true });
      if (error || !rows || rows.length === 0) return [];
      const ids = (rows as any[]).map((r: any) => r.user_id);
      const { data: profiles } = await supabase.from('profiles').select('id,name,email').in('id', ids);
      const byId = new Map(((profiles as any[]) || []).map((p: any) => [p.id, p]));
      return (rows as any[]).map((r: any) => ({
        user_id: r.user_id,
        role: r.role as 'admin' | 'member',
        joined_at: r.joined_at,
        name: (byId.get(r.user_id) as any)?.name,
        email: (byId.get(r.user_id) as any)?.email,
      }));
    } catch (e) {
      return [];
    }
  },

  // Find a GiinMeet account by email (profiles are publicly readable).
  // Returns null when no account uses that email, the caller must say
  // so honestly, never pretend the invite went through.
  findProfileByEmail: async (email: string): Promise<{ id: string; name?: string; email?: string } | null> => {
    const clean = (email || '').trim().toLowerCase();
    if (!clean) return null;
    const { data, error } = await supabase
      .from('profiles')
      .select('id,name,email')
      .ilike('email', clean)
      .maybeSingle();
    if (error || !data) return null;
    return data as any;
  },

  // Add a member by email. The person MUST already have a GiinMeet
  // account, inviting a non-user fails honestly ("no account uses
  // that email yet"), it never silently drops the invite. Only a team
  // admin can add members (checked here for the message, enforced by
  // RLS in giinmeet_phase3_teams.sql).
  addTeamMember: async (teamId: string, email: string): Promise<TeamMember> => {
    if (!(await probeTeamsSupport())) throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
    const me = await giinApi.getMyTeamMembership(teamId);
    if (!me) throw new Error('You are not a member of this team.');
    if (me.role !== 'admin') throw new Error('Only a team admin can add members.');
    const profile = await giinApi.findProfileByEmail(email);
    if (!profile) throw new Error(`No GiinMeet account uses ${email.trim()} yet, ask them to sign up first, then add them.`);
    const existing = await supabase.from('team_members').select('user_id').eq('team_id', teamId).eq('user_id', profile.id).maybeSingle();
    if (existing.data) throw new Error(`${profile.name || profile.email} is already a member of this team.`);
    const { error } = await supabase
      .from('team_members')
      .insert([{ team_id: teamId, user_id: profile.id, role: 'member' }]);
    if (error) throw new Error(`Could not add the member: ${error.message}`);
    return { user_id: profile.id, name: profile.name, email: profile.email, role: 'member' };
  },

  // Remove a member (admin only). The creator cannot be removed and
  // nobody removes themselves this way, leaving is leaveTeam.
  removeTeamMember: async (teamId: string, userId: string): Promise<void> => {
    if (!(await probeTeamsSupport())) throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
    const me = await giinApi.getMyTeamMembership(teamId);
    if (!me) throw new Error('You are not a member of this team.');
    if (me.role !== 'admin') throw new Error('Only a team admin can remove members.');
    const { data: { user } } = await supabase.auth.getUser();
    if (user && user.id === userId) throw new Error('To leave a team yourself, use Leave team instead.');
    const { data: team } = await supabase.from('teams').select('created_by').eq('id', teamId).maybeSingle();
    if (team && (team as any).created_by === userId) throw new Error('The team creator cannot be removed from their own team.');
    const { error } = await supabase.from('team_members').delete().eq('team_id', teamId).eq('user_id', userId);
    if (error) throw new Error(`Could not remove the member: ${error.message}`);
  },

  // Leave a team. The creator cannot leave their own team (they own
  // it, delete it instead); any other member, admin included, can.
  leaveTeam: async (teamId: string): Promise<void> => {
    if (!(await probeTeamsSupport())) throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Sign in to leave a team.');
    const { data: team } = await supabase.from('teams').select('created_by').eq('id', teamId).maybeSingle();
    if (!team) throw new Error('That team no longer exists.');
    if ((team as any).created_by === user.id) throw new Error('The team creator cannot leave the team, delete the team instead.');
    const { error } = await supabase.from('team_members').delete().eq('team_id', teamId).eq('user_id', user.id);
    if (error) throw new Error(`Could not leave the team: ${error.message}`);
  },

  // Shared settings for a team. Falls back to the defaults when no row
  // exists yet (e.g. the team was created before the settings insert
  // landed) or when the teams SQL has not been run.
  getTeamSettings: async (teamId: string): Promise<TeamSettings> => {
    const fallback: TeamSettings = { team_id: teamId, who_can_start: 'any_member', default_require_waiting_room: true, default_duration: '40m limit' };
    try {
      if (!(await probeTeamsSupport())) return fallback;
      const { data, error } = await supabase
        .from('team_settings')
        .select('team_id,who_can_start,default_require_waiting_room,default_duration')
        .eq('team_id', teamId)
        .maybeSingle();
      if (error || !data) return fallback;
      return data as TeamSettings;
    } catch (e) {
      return fallback;
    }
  },

  // Save shared settings (admin only). Upserts so a team created
  // before its settings row existed still saves cleanly.
  updateTeamSettings: async (teamId: string, patch: Partial<Pick<TeamSettings, 'who_can_start' | 'default_require_waiting_room' | 'default_duration'>>): Promise<TeamSettings> => {
    if (!(await probeTeamsSupport())) throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
    const me = await giinApi.getMyTeamMembership(teamId);
    if (!me) throw new Error('You are not a member of this team.');
    if (me.role !== 'admin') throw new Error('Only a team admin can change team settings.');
    const current = await giinApi.getTeamSettings(teamId);
    const next: TeamSettings = { ...current, ...patch, team_id: teamId };
    const { error } = await supabase
      .from('team_settings')
      .upsert([{ team_id: teamId, who_can_start: next.who_can_start, default_require_waiting_room: next.default_require_waiting_room, default_duration: next.default_duration }], { onConflict: 'team_id' });
    if (error) throw new Error(`Could not save the team settings: ${error.message}`);
    return next;
  },

  // Meetings of ONE team, newest first. Only returns rows for teams
  // the signed-in user belongs to, the caller checks membership
  // first, and the list the user sees comes from getMyTeamMeetings.
  getMeetingsForTeam: async (teamId: string): Promise<any[]> => {
    try {
      if (!(await probeTeamMeetingSupport())) return [];
      const me = await giinApi.getMyTeamMembership(teamId);
      if (!me) return [];
      let { data, error } = await supabase
        .from('meetings')
        .select(MEETING_PUBLIC_COLUMNS + ',team_id,deleted_at')
        .eq('team_id', teamId)
        .order('time', { ascending: false });
      if (error && isMissingDeletedAtColumn(error)) {
        ({ data, error } = await supabase
          .from('meetings')
          .select(MEETING_PUBLIC_COLUMNS + ',team_id')
          .eq('team_id', teamId)
          .order('time', { ascending: false }));
      }
      if (error || !data) return [];
      return data;
    } catch (e) {
      return [];
    }
  },

  // Every team meeting the signed-in user may see: meetings whose
  // team_id is one of their teams, including meetings scheduled by
  // other members. Returns [] when the teams SQL has not been run.
  getMyTeamMeetings: async (): Promise<any[]> => {
    try {
      if (!(await probeTeamMeetingSupport())) return [];
      const myTeams = await giinApi.getMyTeams();
      if (myTeams.length === 0) return [];
      const teamIds = myTeams.map((t) => t.id);
      let { data, error } = await supabase
        .from('meetings')
        .select(MEETING_PUBLIC_COLUMNS + ',team_id,deleted_at')
        .in('team_id', teamIds)
        .order('time', { ascending: false });
      if (error && isMissingDeletedAtColumn(error)) {
        ({ data, error } = await supabase
          .from('meetings')
          .select(MEETING_PUBLIC_COLUMNS + ',team_id')
          .in('team_id', teamIds)
          .order('time', { ascending: false }));
      }
      if (error || !data) return [];
      const nameById = new Map(myTeams.map((t) => [t.id, t.name]));
      return (data as any[]).map((m: any) => ({ ...m, team_name: nameById.get(m.team_id) || null }));
    } catch (e) {
      return [];
    }
  },

  // Schedule a meeting inside a team. The team's shared settings
  // apply: who_can_start is enforced (an 'admin_only' team refuses a
  // plain member honestly), and the team's defaults fill in the
  // waiting-room and duration choices the caller did not set. The
  // meeting itself is created by the same createMeeting engine as a
  // personal meeting, same LiveKit room, same passcode rules.
  createTeamMeeting: async (teamId: string, meeting: { user_id: string; title: string; time: string; duration: string; status: string; host: string; require_waiting_room?: boolean; passcode?: string | null; link_expiry_mode?: string; link_expires_at?: string | null; reminder_enabled?: boolean; reminder_minutes_before?: number; series_id?: string; recurrence_rule?: string; recurrence_count?: number }) => {
    if (!(await probeTeamsSupport())) throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
    if (!(await probeTeamMeetingSupport())) throw new Error(TEAMS_NOT_SET_UP_MESSAGE);
    const me = await giinApi.getMyTeamMembership(teamId);
    if (!me) throw new Error('You are not a member of this team, so you cannot schedule its meetings.');
    const settings = await giinApi.getTeamSettings(teamId);
    if (settings.who_can_start === 'admin_only' && me.role !== 'admin') {
      throw new Error('Only a team admin can start meetings in this team.');
    }
    const saved = await giinApi.createMeeting({
      ...meeting,
      duration: meeting.duration || settings.default_duration,
      require_waiting_room: meeting.require_waiting_room ?? settings.default_require_waiting_room,
      team_id: teamId,
    });
    return { ...saved, team_id: teamId };
  },
  // Parity Wave I, chat settings, group settings and member profiles.
  // Server copy when giinmeet_parity_group_settings.sql has run; until
  // then the caller falls back to the on-device copy and says so. Never
  // throws: the caller shows the honest reason instead.
  listChatSettings: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/chat-settings?accessToken=${encodeURIComponent(session.access_token)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  saveChatSettings: async (threadId: string, notifyMode: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/chat-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId, notifyMode, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  getGroupSettings: async (groupId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch(`/api/groups/settings?accessToken=${encodeURIComponent(session.access_token)}&groupId=${encodeURIComponent(groupId)}`);
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  groupSettingsAction: async (groupId: string, action: string, fields: Record<string, unknown> = {}) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/groups/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId, action, ...fields, accessToken: session.access_token }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },

  // Parity Wave K, New 42: two-step verification with a PIN.
  // Server copy when giinmeet_parity_security.sql has run; until
  // then the route answers NOT_CONFIGURED and the setup screen says
  // so. Never throws: the caller shows the honest reason instead.
  // The PIN itself is never stored here and never logged.
  getPinStatus: async () => {
    // Fix 2026-12-12: bounded, like checkParticipantStatus. The
    // unbounded getSession + fetch could hang forever, and because
    // App.tsx gates the whole app on this answer, one hung request
    // locked a signed-in user out completely. Five seconds, then
    // fail open with an honest reason.
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const work = (async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
        const res = await fetch(`/api/security/pin?accessToken=${encodeURIComponent(session.access_token)}`, {
          cache: 'no-store',
          signal: controller ? controller.signal : undefined,
        });
        const data = await res.json().catch(() => ({}));
        return data || { ok: false, reason: 'BAD_RESPONSE' };
      })();
      const timeout = new Promise<{ ok: boolean; reason: string }>((resolve) => {
        timer = setTimeout(() => {
          if (controller) controller.abort();
          resolve({ ok: false, reason: 'TIMEOUT' });
        }, 5000);
      });
      return await Promise.race([work, timeout]);
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  pinAction: async (action: string, fields: Record<string, unknown> = {}) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { ok: false, reason: 'NO_SESSION' };
      const res = await fetch('/api/security/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, accessToken: session.access_token, ...fields }),
      });
      const data = await res.json().catch(() => ({}));
      return data || { ok: false, reason: 'BAD_RESPONSE' };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) };
    }
  },
};

// Helper to remove a white background from an opaque logo and return a transparent base64 URL.
// Images that already carry real transparency (like the new GIIN logo PNG) are returned untouched.
export const getTransparentLogo = (src: string): Promise<string> => {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(src);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(src);
        return;
      }
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imgData.data;
      // If the image already has real transparency, leave it exactly as it is:
      // stripping near-white would punch holes in the new logo's silver highlights.
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 255) {
          resolve(src);
          return;
        }
      }
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i+1];
        const b = data[i+2];
        // If the pixel is white or very close to white (RGB > 240)
        if (r > 240 && g > 240 && b > 240) {
          data[i+3] = 0; // set alpha to 0
        }
      }
      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL());
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
};




