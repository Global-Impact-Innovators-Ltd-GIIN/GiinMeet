import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Room as LiveKitRoom, RoomEvent, Track, ExternalE2EEKeyProvider } from 'livekit-client';
import { MeetingFeedback } from './MeetingFeedback';
import { ClassroomModePanel } from './ClassroomModePanel';
import { TableDownloadMenu } from './TableDownloadMenu';
import { CameraOffAvatar } from './CameraOffAvatar';
import { attendanceExportData } from '../utils/tableExport';
import { AssignmentsPanel } from './AssignmentsPanel';
import { 
  Mic, MicOff, AudioLines, Video as VideoIcon, VideoOff, Monitor, Users, MessageSquare, PhoneOff,
  Clock, Pin, LayoutGrid, LayoutList, Star, Wifi, WifiOff, Radio, DoorOpen, Clapperboard,
  SendHorizontal, Edit2, ShieldCheck, AlertTriangle, Copy, Check, Settings,
  MoreHorizontal, BarChart3, Volume2, VolumeX, Info, Languages, Sparkles, Sliders, Minimize2, Maximize2, Smile,
  LogOut, UserCheck, User, Keyboard, X, Hand, Paperclip, ListChecks, Plus, Trash2, GripVertical, ExternalLink,
  ChevronUp, ChevronDown, Globe, HelpCircle, Download, Search, GraduationCap, Share2, RotateCcw, Megaphone, PartyPopper, Droplets, Siren, Trophy
} from 'lucide-react';
import { Tooltip } from './Tooltip';
import { ScreenAnnotation } from './ScreenAnnotation';
import { WorkspacePanel } from './WorkspacePanel';
import { DeviceSettingsModal } from './DeviceSettingsModal';
import { getParticipantInitials } from '../utils/getParticipantInitials';
import { fitGrid } from '../utils/gridFit';
import { sortHandRaiseQueue, nextLayoutMode, layoutModeHint } from '../utils/phaseB';
import { downloadSavedChat } from '../utils/savedChat';
import { startBackgroundFx, preloadBackgroundFx, GIIN_BACKDROP_VARIANTS, type BackgroundFxMode, type GiinBackdropVariant } from '../utils/backgroundFx';
import { getLocalBrandName } from '../utils/brand';
import { recordRecentMeeting } from '../utils/recent';
import { countLocalHighlightsForMeeting, formatHighlightClock, markLocalHighlightServerSaved, newHighlightId, saveLocalHighlight, type MeetingHighlight } from '../utils/highlights';
import TranslatedCaption from './TranslatedCaption';
import { DocumentViewerPanel, InterpretationPanel, SignInterpreterPanel, RemoteControlPanel, OrgBadge, VoiceNoteButton, TranslatedChatText, PrivateNote, LANG_LABEL, type InterpretationState, type SignInterpreterState, type RemoteControlStatus } from './C2bTools';
import { MeetingNotesPanel } from './MeetingNotesPanel';
import { MemberProfilePanel } from './MemberProfilePanel';
import { isNoiseSuppressionSupported, loadRnnoiseBinary, readNoiseSuppressionPreference, saveNoiseSuppressionPreference, NOISE_SUPPRESSION_WORKLET_URL, type NoiseSuppressionStatus } from '../utils/noiseSuppression';
import { useInterviewMonitor, type InterviewFlagEvent } from '../hooks/useInterviewMonitor';
import { InterviewPanel } from './InterviewPanel';
import { useScreenshotAttemptDetection } from '../hooks/useScreenshotProtection';
import { ScreenshotShieldPill, ScreenshotBlockedNotice, ScreenshotDemoButton, ScreenshotWarningCard, ScreenshotProtectionSetting, ScreenshotHonestNote } from './ScreenshotProtection';

// GiinMeet background-effects icon: a sharp person in front of a
// dotted, blurred backdrop. This is the proper background blur /
// virtual background mark (Suku, 2026-12-11: not a generic picture
// icon), used on the local tile hover controls and the Background
// panel header so the feature reads the same everywhere.
export const BackgroundFxIcon = ({ size = 15 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    focusable="false"
    className="giin-background-fx-icon"
  >
    <g fill="currentColor">
      <circle cx="4" cy="4" r="1.3" opacity="0.45" />
      <circle cx="8.5" cy="3.4" r="1.1" opacity="0.7" />
      <circle cx="13" cy="4" r="1.3" opacity="0.45" />
      <circle cx="17.5" cy="3.4" r="1.1" opacity="0.7" />
      <circle cx="21" cy="4.4" r="1.2" opacity="0.5" />
      <circle cx="3.4" cy="8.5" r="1.1" opacity="0.7" />
      <circle cx="20.6" cy="8.5" r="1.1" opacity="0.7" />
      <circle cx="3.4" cy="13" r="1.3" opacity="0.45" />
      <circle cx="20.6" cy="13" r="1.3" opacity="0.45" />
      <circle cx="4" cy="17.5" r="1.1" opacity="0.6" />
      <circle cx="20" cy="17.5" r="1.1" opacity="0.6" />
      <circle cx="12" cy="10" r="3.4" />
      <path d="M5.2 20.4c.9-3.6 3.6-5.4 6.8-5.4s5.9 1.8 6.8 5.4z" />
    </g>
  </svg>
);

// Web Audio API Synthesized sound effects
let audioCtx: AudioContext | null = null;
const getAudioCtx = () => {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
};

let ringInterval: any = null;

// Dialing ringing sound (like WhatsApp call)
export const startRingSound = () => {
  if (ringInterval) return;
  try {
    const ctx = getAudioCtx();
    const playRing = () => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(400, ctx.currentTime);
      gain.gain.setValueAtTime(0.015, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.00001, ctx.currentTime + 1.5);
      
      osc.start();
      osc.stop(ctx.currentTime + 1.5);
    };
    playRing();
    ringInterval = setInterval(playRing, 2500);
  } catch (e) {
    console.warn('Audio play blocked:', e);
  }
};

export const stopRingSound = () => {
  if (ringInterval) {
    clearInterval(ringInterval);
    ringInterval = null;
  }
};

// Handshake confirmation chime (silenced)
export const playHandshakeConfirmSound = () => {
  // Permanently silenced to prevent annoying background noise
};

export const playUserJoinSound = () => {
  // Silenced to prevent annoying background chime during reconnects
};

// Role labels shown on tiles / in the participants list. The database
// stores raw values ('HOST', 'GUEST', 'CoHost', 'Participant', ...);
// tiles must show the real role, never a hardcoded one.
export const displayRoleLabel = (role?: string | null): string => {
  const r = (role || '').toLowerCase().replace(/[-_\s]/g, '');
  if (r === 'host' || r === 'admin') return 'Host';
  if (r === 'cohost') return 'Co-host';
  if (r === 'moderator') return 'Moderator';
  if (r === 'guest') return 'Guest';
  if (r === 'speaker') return 'Speaker';
  return 'Participant';
};

// Tile name suffix: only Host (and Co-host, who can moderate) get a role
// shown on their video card. Everyone else is just their name, labelling
// every tile 'Participant' adds nothing.
export const tileRoleSuffix = (role?: string | null): string => {
  const r = (role || '').toLowerCase().replace(/[-_\s]/g, '');
  if (r === 'host' || r === 'admin') return ' (Host)';
  if (r === 'cohost') return ' (Co-host)';
  if (r === 'moderator') return ' (Moderator)';
  return '';
};

// Hand-raise reasons arrive as the menu label ('🙋 Question') or the bare
// word ('Question'). Map either form to its sound key; anything else
// (including "Just Raise Hand") gets the neutral default.
export const handRaiseSoundKey = (reason?: string | null): string => {
  // The reason is the translated menu label, so match the French and
  // Kinyarwanda words too. Before this, only the English words
  // matched, so in Kinyarwanda every reason played the neutral chime.
  // Note: Kinyarwanda uses one word (Igitekerezo) for both Comment
  // and Idea, so those two cannot be told apart by sound there.
  const r = (reason || '').toLowerCase();
  if (r.includes('urgent') || r.includes('byihutirwa')) return 'hand-urgent';
  if (r.includes('question') || r.includes('ikibazo')) return 'hand-question';
  if (r.includes('comment') || r.includes('commentaire')) return 'hand-comment';
  if (r.includes('idea') || r.includes('idee')) return 'hand-idea';
  if (r.includes('igitekerezo')) return 'hand-comment';
  return 'hand-raise';
};

// Fix Round 6 (audio): ONE microphone capture recipe for the whole
// room. Every mic acquisition (first join, device switch, test) must
// request the same processing, echo cancellation, noise suppression,
// automatic gain control, mono voice capture, or a device switch
// silently changes what the other side hears. `ideal` (never `exact`)
// for channelCount, so a mono-only request can never fail a device.
// Feature 17: the browser's noiseSuppression above is the baseline
// and stays requested on every capture. When the RNNoise chain is
// running it takes over the job, so the chain switches the browser
// suppressor off on the live track (applyConstraints), exactly one
// suppressor in the path at a time, and switches it back on when
// the chain stops or cannot start.
export const micAudioConstraints = (deviceId?: string): MediaTrackConstraints => {
  const c: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: { ideal: 1 },
  };
  if (deviceId) c.deviceId = { exact: deviceId };
  return c;
};

export interface ChatMessage {
  id?: string;
  sender: string;
  text: string;
  time: string;
  self: boolean;
  // Set only on a just-sent message rendered optimistically, until the
  // real database row for it shows up.
  pending?: boolean;
}

// Phase 4 (B6), one pinned chat message, shared by the whole room.
// The sender and text are snapshotted at pin time by the server, so
// the pinned area still reads correctly if the message row changes.
export interface PinnedChatMessage {
  id: string;
  messageId: string;
  senderName: string;
  text: string;
  pinnedByName: string | null;
  pinnedAt: string;
}

// Keep a just-sent (optimistic) message visible until the database row
// for it shows up, then let the real row replace it, so the same
// message never appears twice. Used by the chat poll, the post-send
// reload, and the file-share reload alike.
export const mergeChatWithPending = (dbMessages: ChatMessage[], prev: ChatMessage[]): ChatMessage[] => {
  const pending = prev.filter(m => m.pending && typeof m.id === 'string' && (m.id as string).startsWith('local-'));
  const unmatched = pending.filter(t => !dbMessages.some(d => d.sender === t.sender && d.text === t.text));
  return unmatched.length ? [...dbMessages, ...unmatched] : dbMessages;
};

// Phase 4 (B5 + B10): slow mode allows one chat message per
// participant every SLOW_MODE_SECONDS seconds. A file message in the
// meeting chat is the "📎 name, file:path" text, see renderChatText.
const SLOW_MODE_SECONDS = 30;
const FILE_MESSAGE_REGEX = /^📎 (.+), (?:file:)?(\S+)$/;

interface Participant {
  id: string;
  userId?: string;
  name: string;
  avatar: string;
  avatarUrl?: string;
  role: string;
  isMuted: boolean;
  isSpeaking: boolean;
  isVideoOn: boolean;
  avatarBg: string;
}

interface HandRaise {
  userId: string;
  name: string;
  timestamp: number;
  reason?: string;
}

export const getWebRTCScreenshareConstraints = () => {
  // Relax constraints to prevent mobile browsers (iOS/Android) from falling back
  // to the webcam or throwing OverconstrainedError when trying to capture screen display media.
  return {
    video: {
      frameRate: { max: 15 }
    },
    audio: false
  };
};

// Phase A (6): breakout assignment persistence across reloads.
// sessionStorage (per tab) holds one snapshot per meeting: our room,
// when the session ends, how many rooms exist, and the full roster.
// It is the only thing that survives a refresh, the assignments
// otherwise live only in client state and in broadcasts a rejoiner
// has already missed. A snapshot whose time is up is dead and reads
// as "no breakouts", so an old tab never rejoins a finished session.
export interface StoredBreakout {
  room: number | null;
  endsAt: number;
  roomsCount: number;
  assignments: { [peerKey: string]: number };
}
const breakoutStorageKey = (meetingId: string) => `giin_breakout_${meetingId}`;
export const readStoredBreakout = (meetingId: string): StoredBreakout | null => {
  try {
    const raw = sessionStorage.getItem(breakoutStorageKey(meetingId));
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    if (data.room !== null && (!Number.isInteger(data.room) || data.room < 1 || data.room > 5)) return null;
    if (!Number.isFinite(data.endsAt) || data.endsAt <= Date.now()) return null;
    if (!Number.isInteger(data.roomsCount) || data.roomsCount < 1 || data.roomsCount > 5) return null;
    if (!data.assignments || typeof data.assignments !== 'object') return null;
    const assignments: { [peerKey: string]: number } = {};
    Object.entries(data.assignments).forEach(([k, v]) => {
      if (typeof k === 'string' && Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5) assignments[k] = v as number;
    });
    return { room: data.room, endsAt: data.endsAt, roomsCount: data.roomsCount, assignments };
  } catch (e) {
    return null;
  }
};
export const writeStoredBreakout = (meetingId: string, snap: StoredBreakout) => {
  try { sessionStorage.setItem(breakoutStorageKey(meetingId), JSON.stringify(snap)); } catch (e) { /* storage unavailable: restore just won't happen */ }
};
export const clearStoredBreakout = (meetingId: string) => {
  try { sessionStorage.removeItem(breakoutStorageKey(meetingId)); } catch (e) { /* ignore */ }
};

import { giinApi, supabase, ensureMeetingRoom, generateMeetingPasscode, buildJoinLink, rememberMeetingSlug, buildWhatsAppInviteUrl, isMeetingHostForUser, getMeetingRoomSlug } from '../supabaseClient';
import { LiveStreamPanel } from './LiveStreamPanel';
import { TipPanel } from './TipPanel';
import { GreenRoomPanel } from './GreenRoomPanel';
import { ShortLinkBox } from './ShortLinkBox';
import { MeetingCountdownChip } from './MeetingCountdown';
import { BroadcastStage, type StagePerson, type StageScene, type StageOrientation } from './BroadcastStage';
import { VerifiedBadge, WatermarkOverlay, ApplauseMeter, generateBackdropFromPrompt, ImpactHiveExport } from './Batch6Tools';
import { Wave81Tools } from './Wave81Tools';
import HostRolesPanel, { fetchMyPerms } from './HostRolesPanel';
import { parseDurationMinutes } from '../utils/tiers';
import { t, useUiLanguage, LANGUAGES, setUiLanguage } from '../i18n';
import { useClickOutside, useClickOutsideMany } from '../hooks/useClickOutside';

// Helper functions defined outside the component to satisfy purity rules
const generateRandomId = () => {
  return Math.random().toString(36).substr(2, 9);
};

const generateRandomOffset = () => {
  return Math.floor(Math.random() * 30 - 15);
};

// Timed agenda items store wall-clock times as 24h "HH:MM" strings
// (from <input type="time">). Displayed in 12-hour form, e.g. "1:00 PM".
const formatAgendaTime = (hhmm: string): string => {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
};

const agendaTimeToDate = (hhmm: string): Date | null => {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
};

// Phase C2a (4), agenda timer. Each agenda item carries a time: a
// start and end wall-clock time, a duration in minutes, or both. The
// chip below counts down next to the item, ticking once a second on
// its own clock, so the room itself never re-renders for the timer.
const agendaRemaining = (item: { startTime?: string; endTime?: string; durationMinutes?: number }, nowMs: number): { state: 'upcoming' | 'live' | 'done' | 'untimed'; ms: number } => {
  if (item.startTime && item.endTime) {
    const start = agendaTimeToDate(item.startTime);
    const end = agendaTimeToDate(item.endTime);
    if (!start || !end) return { state: 'untimed', ms: 0 };
    if (nowMs >= end.getTime()) return { state: 'done', ms: 0 };
    if (nowMs >= start.getTime()) return { state: 'live', ms: end.getTime() - nowMs };
    return { state: 'upcoming', ms: start.getTime() - nowMs };
  }
  return { state: 'untimed', ms: 0 };
};

const formatCountdown = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
};

const AgendaTimerChip: React.FC<{ item: { startTime?: string; endTime?: string; durationMinutes?: number } }> = ({ item }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { state, ms } = agendaRemaining(item, now);
  if (state === 'done') {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', padding: '0.15rem 0.5rem', borderRadius: '999px', backgroundColor: 'rgba(16,185,129,0.15)', color: '#6EE7B7', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
        {t('agenda.timerDone')}
      </span>
    );
  }
  if (state === 'live') {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.15rem 0.5rem', borderRadius: '999px', backgroundColor: 'rgba(250,189,2,0.2)', color: 'var(--color-accent)', fontSize: '0.7rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
        <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--color-accent)', animation: 'pulse-ring 2s infinite' }} />
        {formatCountdown(ms)} {t('agenda.timerLeft')}
      </span>
    );
  }
  if (state === 'upcoming') {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', padding: '0.15rem 0.5rem', borderRadius: '999px', backgroundColor: 'rgba(255,255,255,0.08)', color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
        {t('agenda.timerStartsIn')} {formatCountdown(ms)}
      </span>
    );
  }
  if (item.durationMinutes) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', padding: '0.15rem 0.5rem', borderRadius: '999px', backgroundColor: 'rgba(255,255,255,0.08)', color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
        {item.durationMinutes} min
      </span>
    );
  }
  return null;
};

// Live state of a timed agenda item, evaluated at render time.
const agendaItemStatus = (item: { startTime?: string; endTime?: string; durationMinutes?: number }): 'upcoming' | 'live' | 'done' => {
  if (!item.startTime || !item.endTime) return 'upcoming';
  const start = agendaTimeToDate(item.startTime);
  const end = agendaTimeToDate(item.endTime);
  if (!start || !end) return 'upcoming';
  const now = Date.now();
  if (now >= end.getTime()) return 'done';
  if (now >= start.getTime()) return 'live';
  return 'upcoming';
};

// Live Interview Mode: the context a room joins with when the meeting
// is an interview. The candidate gets it from their verified invite
// token (App), the host and interviewers from a for-meeting lookup
// (App). token is null for signed-in users, whose API calls use their
// session token instead. candidateRowId is the candidate's
// meeting_participants row id, which is also their LiveKit identity, so
// the lead can find the candidate's remote tracks to record them.
export interface InterviewRoomContext {
  interviewId: string;
  role: 'candidate' | 'interviewer' | 'lead';
  token: string | null;
  candidateName: string;
  candidateRowId: string | null;
  meetingId: string;
}

interface MeetingRoomProps {
  meetingId: string;
  meetingTitle: string;
  onEndMeeting: (skipServerEnd?: boolean) => void;
  onRejoinMeeting?: (meetingId: string) => void;
  onSaveWorkspaceData?: (notes: string, actionItemsCount: number) => void;
  currentUser: { id: string; name: string; email: string; avatar_url?: string } | null;
  // Phase D (37): the meeting passcode the guest typed (or the link
  // carried), passed from the waiting room. It is used ONLY to derive
  // the media encryption key in this browser, never sent anywhere.
  meetingPasscode?: string;
  initialVideoState?: boolean;
  initialMutedState?: boolean;
  isP2PCall?: boolean;
  isHost?: boolean;
  isMinimized?: boolean;
  onMinimizeToggle?: (minimized: boolean) => void;
  // Live Interview Mode: the interview context (absent for a normal
  // meeting). Send-to-waiting is an overlay inside the room, so the
  // room stays mounted and no return-to-waiting-room prop is needed.
  interview?: InterviewRoomContext;
}

export const MeetingRoom: React.FC<MeetingRoomProps> = ({ 
  meetingId, 
  meetingTitle, 
  onEndMeeting, 
  onRejoinMeeting,
  onSaveWorkspaceData, 
  currentUser,
  meetingPasscode,
  initialVideoState = true,
  initialMutedState = false,
  isP2PCall = false,
  isHost = false,
  isMinimized = false,
  onMinimizeToggle,
  interview
}) => {
  // Warm the background model in the background so Blur applies
  // near instantly instead of downloading on click (Suku 2026-12-11).
  useEffect(() => {
    const t = window.setTimeout(() => { void preloadBackgroundFx(); }, 2500);
    return () => window.clearTimeout(t);
  }, []);
  const sigChannelRef = useRef<any>(null);
  // Fix Round 7 (#1): set once our own participant row has been seen
  // in a participants poll - the self-row-gone check only fires after
  // that, so a slow first load never ejects a fresh joiner.
  const seenOwnRowRef = useRef(false);
  // Fix Round 7 (#6): true while a lock persist is in flight, so the
  // meeting-watcher's lock sync cannot undo the host's own toggle.
  const lockWriteInFlightRef = useRef(false);
  const localAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const localVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  // Fix Round 6: the raw mic capture vs the track actually published.
  // When Studio Voice is on, the published track is the WebAudio
  // destination track and the raw capture feeds it, the two are
  // different objects and must never be confused (stopping the raw
  // track silences the enhancement; stopping the destination track
  // leaves the raw capture running with the mic light on).
  const localMicRawTrackRef = useRef<MediaStreamTrack | null>(null);
  const enhancerChainRef = useRef<{
    rawTrack: MediaStreamTrack;
    destTrack: MediaStreamTrack;
    nodes: { source: MediaStreamAudioSourceNode; highpass: BiquadFilterNode; bandpass: BiquadFilterNode; compressor: DynamicsCompressorNode; dest: MediaStreamAudioDestinationNode };
  } | null>(null);
  const isAudioEnhancedRef = useRef(false);
  // Feature 17: the RNNoise chain. The raw capture feeds the worklet;
  // the worklet's destination track is what gets published (or feeds
  // Studio Voice when that is on too). The chain owns its own 48 kHz
  // AudioContext, RNNoise assumes 48 kHz, and its own worklet
  // module + model bytes, both loaded once and cached.
  const noiseSuppressionChainRef = useRef<{
    rawTrack: MediaStreamTrack;
    destTrack: MediaStreamTrack;
    source: MediaStreamAudioSourceNode;
    node: AudioWorkletNode;
    dest: MediaStreamAudioDestinationNode;
  } | null>(null);
  const noiseSuppressionCtxRef = useRef<AudioContext | null>(null);
  const noiseSuppressionWorkletLoadedRef = useRef(false);
  // Set once the model fails to start, so a mic switch does not retry
  // (and re-toast) every time. A manual off/on toggle clears it.
  const noiseSuppressionFailedRef = useRef(false);
  const noiseSuppressionWarnedRef = useRef(false);
  // Builds are async (the model loads once); a newer build makes an
  // older one stale, so it must not publish or touch the chain.
  const noiseSuppressionBuildIdRef = useRef(0);
  // Generation guard for rebuildPublishedMicTrack (see below): a mic
  // switch or toggle that starts a newer rebuild makes an older,
  // still-loading one drop its result instead of publishing over it.
  const micProcessingGenerationRef = useRef(0);
  // Speaking-indicator analysers, one per peer (plus the local mic).
  // A new analyser per ontrack / re-subscribe used to pile up rAF loops
  // that never stopped; the registry dedupes by stream and can stop them.
  const speakingAnalysersRef = useRef<{ [key: string]: { streamId: string; stopped: boolean; raf: number; source: MediaStreamAudioSourceNode; analyser: AnalyserNode; extraNodes: AudioNode[] } }>({});
  // What media engine each peer is on, from their presence broadcasts.
  // Decides whether a P2P link to them is needed at all (see below).
  const peerEnginesRef = useRef<{ [peerKey: string]: string }>({});
  // Warn once per session if the browser reports mic processing off.
  const micProcessingWarnedRef = useRef(false);
  const reconnectTimersRef = useRef<{[key: string]: any}>({});

  // Minimized floating window dragging state
  const [position, setPosition] = useState({ x: window.innerWidth - 350, y: window.innerHeight - 220 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });

  // --- CONSOLIDATED HOOK STATES & REFS BLOCK (Prevents TDZ errors) ---
  const [stream, setStream] = useState<MediaStream | null>(null);
  // Local recording (free tier): records the local camera + mic stream on
  // this device with MediaRecorder and downloads a .webm file on stop.
  // It does not record remote participants (that needs cloud recording).
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  // Parity Wave B (Calls, New 25): recording a 1 to 1 call needs the
  // other person's consent first. Nothing records until they accept.
  // The request and the answer travel on the meeting events channel,
  // which every person in the room is subscribed to.
  const [recConsent, setRecConsent] = useState<'idle' | 'waiting' | 'incoming' | 'declined'>('idle');
  const [recConsentFrom, setRecConsentFrom] = useState<{ id: string; name: string } | null>(null);
  const [consentRecording, setConsentRecording] = useState(false);
  const [pendingConsentRecord, setPendingConsentRecord] = useState(false);
  const recConsentRef = useRef<'idle' | 'waiting' | 'incoming' | 'declined'>('idle');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<any>(null);
  const startRecording = () => {
    if (isRecording) return;
    if (typeof MediaRecorder === 'undefined') {
      triggerToast(t('room.recording_is_not_supported_in'));
      return;
    }
    if (!stream) {
      triggerToast(t('room.turn_your_camera_or_mic'));
      return;
    }
    try {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
      const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2500000 });
      recordedChunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data); };
      rec.onstop = () => {
        try {
          const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'giinmeet-recording-' + meetingId + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.webm';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          triggerToast(t('room.recording_saved_to_your_downloads'));
        } catch (e) {
          triggerToast(t('room.could_not_save_the_recording'));
        }
      };
      rec.start(1000);
      mediaRecorderRef.current = rec;
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
      triggerToast(t('room.recording_started_it_saves_on'));
    } catch (e) {
      triggerToast(t('room.recording_could_not_start_in'));
    }
  };
  const requestRecordingConsent = () => {
    if (!eventsChannelRef.current) {
      triggerToast(t('room.recording_consent_unavailable'));
      return;
    }
    recConsentRef.current = 'waiting';
    setRecConsent('waiting');
    eventsChannelRef.current.send({ type: 'broadcast', event: 'recording-consent-request', payload: { fromId: currentUser?.id || '', fromName: currentUser?.name || 'Someone' } });
  };
  const respondRecordingConsent = (accepted: boolean) => {
    if (recConsentFrom) {
      eventsChannelRef.current?.send({ type: 'broadcast', event: 'recording-consent-response', payload: { accepted, byId: currentUser?.id || '', byName: currentUser?.name || 'Someone' } });
    }
    setRecConsent('idle');
    setRecConsentFrom(null);
    if (!accepted) triggerToast(t('room.recording_consent_declined_note'));
  };
  // The consent answer arrives on a channel subscribed once, so its
  // handler closes over the first render and cannot call
  // startRecording (it would see no camera stream yet). It sets a
  // flag instead, and this effect starts the recording with a fresh
  // closure, only after the other person accepted.
  useEffect(() => {
    if (!pendingConsentRecord) return;
    setPendingConsentRecord(false);
    startRecording();
  }, [pendingConsentRecord]);
  const stopRecording = () => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') mediaRecorderRef.current.stop();
    } catch (e) {}
    if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
    mediaRecorderRef.current = null;
    setIsRecording(false);
  };
  const [isMuted, setIsMuted] = useState(initialMutedState);
  const [isVideoOn, setIsVideoOn] = useState(initialVideoState);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isAnnotating, setIsAnnotating] = useState(false);
  const [activePanel, setActivePanel] = useState<'none' | 'chat' | 'participants' | 'workspace' | 'host-settings' | 'polls' | 'filters' | 'soundboard' | 'info' | 'transcript' | 'interview' | 'stream' | 'greenroom' | 'broadcast'>('none');
  const [studioOpen, setStudioOpen] = useState(false);
  // Click or tap outside closes every side panel and Studio.
  // Inside clicks never close. Toggle buttons keep working: their
  // click handler still sees the open state and toggles correctly.
  useEffect(() => {
    if (activePanel === 'none' && !studioOpen) return;
    const onPointer = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el || typeof el.closest !== 'function') return;
      if (el.closest('.meeting-side-panel') || el.closest('.solid-popover') || el.closest('[aria-label="Studio tools"]')) return;
      setActivePanel('none');
      setStudioOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setActivePanel('none'); setStudioOpen(false); }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [activePanel, studioOpen]);
  const [, setSlugTick] = useState(0);
  useEffect(() => {
    let active = true;
    supabase.from('meetings').select('personal_room_slug').eq('id', meetingId).maybeSingle()
      .then(({ data }: any) => {
        if (active && data?.personal_room_slug) {
          rememberMeetingSlug(meetingId, data.personal_room_slug);
          setSlugTick(v => v + 1);
        }
      }).catch(() => {});
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);
  const [chromeVisible, setChromeVisible] = useState(true);
  const chromeTimerRef = useRef<number | null>(null);
  const isMobileRoom = typeof window !== 'undefined' && (window.innerWidth < 900 || window.matchMedia('(pointer: coarse)').matches);
  const showChrome = () => {
    setChromeVisible(true);
    if (chromeTimerRef.current) window.clearTimeout(chromeTimerRef.current);
    chromeTimerRef.current = window.setTimeout(() => setChromeVisible(false), 4500);
  };
  // Parity Wave I: the participant whose member profile screen is open.
  const [profileParticipant, setProfileParticipant] = useState<Participant | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  // Phase 4 (B10), chat center tabs: Chat, Q and A, Files, Polls.
  // The chat panel and the polls panel share one tab bar, so the
  // side panel is a single chat center instead of separate places.
  // Chat and Files render inside the chat panel; Q and A and Polls
  // switch to the polls panel, which already holds both.
  const [chatCenterTab, setChatCenterTab] = useState<'chat' | 'qa' | 'files' | 'polls'>('chat');
  const chatCenterTabRef = useRef(chatCenterTab);
  // Phase 3 (A12), live streaming: the panel owns the form, the room
  // only needs to know whether a stream is live, for the control bar
  // badge and the live indicator.
  const [isStreaming, setIsStreaming] = useState(false);
  const handleStreamingChange = useCallback((live: boolean, _platform: string | null) => {
    setIsStreaming(live);
  }, []);
  // Phase 3 (A13), backstage green room state, polled so the host's
  // Go live reaches every speaker in the room without a reload.
  // Before the SQL file is run the route reads the flags as off.
  const [greenRoom, setGreenRoom] = useState<{ enabled: boolean; live: boolean; configured: boolean }>({ enabled: false, live: false, configured: false });
  const refreshGreenRoom = useCallback(async () => {
    try {
      const data = await giinApi.getGreenRoom(meetingId);
      setGreenRoom({ enabled: data.enabled, live: data.live, configured: data.configured });
    } catch (e) { /* green room off until the setup runs */ }
  }, [meetingId]);
  useEffect(() => {
    refreshGreenRoom();
    const greenRoomPoll = setInterval(refreshGreenRoom, 15000);
    return () => clearInterval(greenRoomPoll);
  }, [refreshGreenRoom]);
  const handleGreenRoomToggle = useCallback(async (enabled: boolean) => {
    const data = await giinApi.setGreenRoomEnabled(meetingId, enabled);
    setGreenRoom((prev) => ({ ...prev, enabled: data.enabled, live: data.live }));
  }, [meetingId]);
  const handleGreenRoomGoLive = useCallback(async () => {
    const data = await giinApi.goLiveGreenRoom(meetingId);
    setGreenRoom((prev) => ({ ...prev, live: true }));
    return { admitted: data.admitted, waitingLeft: data.waitingLeft };
  }, [meetingId]);
  const [copiedInfo, setCopiedInfo] = useState<'link' | 'details' | null>(null);
  // In-room invite by email: no mail provider is configured, so this
  // opens the user's own mail app with the invitation pre-filled (a real
  // mailto:) and copies the link, it never claims an email was sent.
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [showMeetingInfo, setShowMeetingInfo] = useState(false);

  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);

  // Ref mirrors of local media state. The WebRTC signalling effect
  // re-runs only when [passcode, stream, isMediaInitialized, breakoutRoom]
  // change, so the isScreenSharing / isVideoOn / isMuted values inside
  // its closures are frozen at the last run: every 6s its presence
  // broadcast would otherwise re-send a STALE isScreenSharing=false and
  // flip every receiver's screen-share layout back off, and mute/video
  // toggles would broadcast the same stale flag. Broadcasts read these
  // refs instead.
  const isScreenSharingRef = useRef(false);
  const isVideoOnRef = useRef(initialVideoState);
  const isMutedRef = useRef(initialMutedState);
  // Ref mirror of screenStream: stopScreenShare and initPeerConnection
  // close over stale state where the stream is still null (see below).
  const screenStreamRef = useRef<MediaStream | null>(null);
  useEffect(() => { isScreenSharingRef.current = isScreenSharing; }, [isScreenSharing]);
  useEffect(() => { isVideoOnRef.current = isVideoOn; }, [isVideoOn]);
  useEffect(() => { isMutedRef.current = isMuted; }, [isMuted]);

  const [meetingAdminId, setMeetingAdminId] = useState<string>('');
  const [passcode, setPasscode] = useState<string>(() => generateMeetingPasscode());
  const [isMediaInitialized, setIsMediaInitialized] = useState(false);
  const [waitingList, setWaitingList] = useState<any[]>([]);
  // Auto-admit throttle: a waiting guest re-announces every 2s until
  // their waiting room unmounts, so without this the same guest is
  // auto-admitted (server call + decision broadcast) on every
  // announcement. Keyed by admit key (row id, else signalling key).
  const autoAdmittedAtRef = useRef<Record<string, number>>({});
  // Phase 1 (item 4): one admit/decline tap is one server call. The
  // waiting-list buttons and the auto-admit broadcast path can both
  // fire handleAdmitParticipant for the same guest, and the admit
  // route would then flip the row and broadcast the decision twice.
  const admitInFlightRef = useRef<Set<string>>(new Set());
  const [initialNotes, setInitialNotes] = useState<string>('');
  const [localAdminId, setLocalAdminId] = useState<string>('');
  // Email-fallback host match (see isMeetingHostForUser): set when the
  // meeting row loads, so a host whose meeting was created under their
  // other auth UUID still gets host powers in the room.
  const [hostEmailMatch, setHostEmailMatch] = useState(false);
  // Host truth: the meeting row's admin_id is the current host (it moves
  // on transfer). The isHost prop is only the fallback until the row
  // loads; localAdminId is the live override from host-transfer signals.
  // (Fix Round 6 / Phase 6: the old derivation never consulted the row,
  // so a transferred host gained no powers and the old host kept them.)
  const isAdmin = (meetingAdminId ? meetingAdminId === currentUser?.id : isHost) || (currentUser != null && localAdminId === currentUser.id) || hostEmailMatch;

  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [selectedNewAdminId, setSelectedNewAdminId] = useState<string>('');
  const [leaveOption, setLeaveOption] = useState<'transfer' | 'end' | null>(null);

  // Fix Round 6 (Phase 6), end-for-all state. endedState renders the
  // "meeting ended" screen; endedRef makes entering it idempotent so
  // the broadcast, the Realtime watcher and the poll cannot end the
  // meeting twice or fight the reconnect logic.
  // Round 9 (9A): 'removed' is a kicked participant; durationSeconds /
  // attendeeCount are captured when the room ends, for the ended screen.
  const [endedState, setEndedState] = useState<{ reason: 'host-ended' | 'you-ended' | 'removed' | 'interview-ended'; detail?: string; durationSeconds?: number; attendeeCount?: number } | null>(null);
  const [endError, setEndError] = useState<string>('');
  const [endingInProgress, setEndingInProgress] = useState(false);
  const endedRef = useRef(false);
  const eventsChannelRef = useRef<any>(null);

  // Host Meeting Settings States
  const [isWaitingRoomEnabled, setIsWaitingRoomEnabled] = useState(true);
  const [isChatLocked, setIsChatLocked] = useState(false);
  // Phase 4 (B5), slow mode: when on, each participant can send one
  // chat message every SLOW_MODE_SECONDS seconds. Host, co-hosts and
  // moderators are exempt. The setting travels with the chat lock on
  // the server-verified settings broadcast, so it is broadcast-only
  // state like the lock, no new column needed.
  const [isChatSlowMode, setIsChatSlowMode] = useState(false);
  // Seconds left before this client may send its next message while
  // slow mode is on. Counts down once a second; 0 means free to send.
  const [slowModeWait, setSlowModeWait] = useState(0);
  const lastChatSentAtRef = useRef(0);
  useEffect(() => {
    if (slowModeWait <= 0) return;
    const timer = setTimeout(() => setSlowModeWait(w => Math.max(0, w - 1)), 1000);
    return () => clearTimeout(timer);
  }, [slowModeWait]);
  // Guest chat fix (2026-12-11): everyone admitted to the meeting
  // can chat, guest or signed in. Host lock and slow mode still gate.
  const canSendChat = true;
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [shortcutsExpanded, setShortcutsExpanded] = useState(false);

  // Parity Wave G (New 9): mark a moment. Any participant can mark
  // one: the time into the meeting, a short note and who marked it.
  // The moment is saved on this device first, then to the server
  // when the highlights setup has run; it is a timestamped note,
  // never a video clip, because cloud recording is not switched on.
  const [showHighlightForm, setShowHighlightForm] = useState(false);
  const [highlightNote, setHighlightNote] = useState('');
  const [highlightSaving, setHighlightSaving] = useState(false);
  const [highlightSavedMessage, setHighlightSavedMessage] = useState<string | null>(null);
  const [meetingHighlightCount, setMeetingHighlightCount] = useState(() => countLocalHighlightsForMeeting(meetingId));

  const handleSaveHighlight = async () => {
    const note = highlightNote.trim().slice(0, 500);
    const highlight: MeetingHighlight = {
      id: newHighlightId(),
      meetingId,
      meetingTitle,
      note,
      markedBy: currentUser?.id || 'guest',
      markedByName: currentUser?.name || 'Guest',
      timestampSeconds: elapsedSecondsRef.current,
      createdAt: new Date().toISOString(),
      serverSaved: false,
    };
    setHighlightSaving(true);
    saveLocalHighlight(highlight);
    try {
      const res: any = await giinApi.createHighlight(highlight);
      if (res?.ok) {
        markLocalHighlightServerSaved(highlight.id);
        setHighlightSavedMessage(t('highlights.moment_saved'));
      } else {
        setHighlightSavedMessage(t('highlights.moment_saved_local'));
      }
    } catch (e) {
      setHighlightSavedMessage(t('highlights.moment_saved_local'));
    }
    setHighlightSaving(false);
    setMeetingHighlightCount(countLocalHighlightsForMeeting(meetingId));
    setHighlightNote('');
  };

  // Floating Emoji Reactions State
  const [activeReactions, setActiveReactions] = useState<{ id: string; senderKey: string; emoji: string; offset: number }[]>([]);
  const [showEmojiReactions, setShowEmojiReactions] = useState(false);

  // Q&A Board States
  const [qaQuestions, setQaQuestions] = useState<{ id: string; text: string; author: string; upvotes: number; upvotedBy: string[]; createdAt: number; answered: boolean; pinned?: boolean; anonymous?: boolean }[]>([]);
  const [newQuestionText, setNewQuestionText] = useState('');
  const [qaAnonymous, setQaAnonymous] = useState(false);

  // Broadcast stage for TikTok Live (Suku, 2026-12-11): portrait
  // 9:16 stage, only approved people on stage, panic button cuts to
  // standby, scenes, banner, featured comment, share approval, and
  // host delegation of control tasks to guests. Stage state travels
  // on the signalling channel so co-hosts and delegated moderators
  // control the same stage. The host always keeps full override:
  // panic, mute and remove work no matter what is delegated.
  const [stageOpen, setStageOpen] = useState(false);
  const [stageKeys, setStageKeys] = useState<string[]>([]);
  const [stageScene, setStageScene] = useState<StageScene>('speaker');
  const [stagePanic, setStagePanic] = useState(false);
  const [stageBanner, setStageBanner] = useState('');
  const [stageBannerDraft, setStageBannerDraft] = useState('');
  const [featuredComment, setFeaturedComment] = useState<{ author: string; text: string } | null>(null);
  const [stageShareApproved, setStageShareApproved] = useState(false);
  // Output shape is the host choice (Suku, 2026-12-11): portrait
  // 9:16 stays the TikTok default, landscape 16:9 and automatic are
  // one tap away. The choice travels in the stage broadcast so every
  // stage window follows, and is remembered on this device.
  const [stageOrientation, setStageOrientation] = useState<StageOrientation>(() => {
    try {
      const saved = localStorage.getItem('giin_stage_orientation');
      return saved === 'landscape' || saved === 'auto' ? saved : 'portrait';
    } catch (e) { return 'portrait'; }
  });
  // Feature 68: faint name watermark over stage and shared content.
  const [stageWatermark, setStageWatermark] = useState(false);
  // Feature 60: lucky draw, spun by the host through the current
  // participants, winner announced in the room and on stage.
  const [luckyDraw, setLuckyDraw] = useState<{ spinning: boolean; current: string; winner: string | null }>({ spinning: false, current: '', winner: null });
  const luckyTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Feature 61: applause meter, fed by real reaction events in
  // triggerReaction and decaying on a timer below.
  const [applauseLevel, setApplauseLevel] = useState(0);
  const [rainTrigger, setRainTrigger] = useState(0);
  const applauseLevelRef = useRef(0);
  useEffect(() => {
    const timer = setInterval(() => {
      if (applauseLevelRef.current <= 0) return;
      applauseLevelRef.current = Math.max(0, applauseLevelRef.current * 0.9 - 0.6);
      setApplauseLevel(applauseLevelRef.current);
    }, 600);
    return () => clearInterval(timer);
  }, []);
  const noteReactionForApplause = (emoji: string) => {
    const weight = emoji === '👏' ? 14 : ['❤️', '🔥', '🎉', '😍'].includes(emoji) ? 9 : 6;
    applauseLevelRef.current = Math.min(100, applauseLevelRef.current + weight);
    setApplauseLevel(applauseLevelRef.current);
  };
  // Feature 67: anti-raid. When on, a sudden spike of new joins is
  // held in the waiting room for host approval instead of being
  // auto-admitted. Enforcement runs on the host and co-host clients
  // through the existing waiting room machinery; people already in
  // the meeting stay in.
  const [antiRaidOn, setAntiRaidOn] = useState(false);
  const antiRaidRef = useRef(false);
  useEffect(() => { antiRaidRef.current = antiRaidOn; }, [antiRaidOn]);
  const [antiRaidSpikeUntil, setAntiRaidSpikeUntil] = useState(0);
  const joinAttemptsRef = useRef<Map<string, number>>(new Map());
  const raidSpikeUntilRef = useRef(0);
  const raidToastAtRef = useRef(0);
  // Mixed orientation tiles (Suku, 2026-12-11): each participant
  // tile follows that participant's real video shape. A phone in
  // portrait gets a portrait tile, a laptop gets a landscape tile,
  // in the same grid. The aspect comes from the video element
  // itself (loadedmetadata and resize, so rotating a phone mid
  // meeting adapts the tile smoothly). Tile aspect is capped
  // between 3:4 and 16:9 so the crop stays gentle and faces stay
  // whole; the video fills with cover, face biased, never
  // stretched and never letterboxed.
  const [tileAspects, setTileAspects] = useState<Record<string, number>>({});
  const tileAspectsRef = useRef<Record<string, number>>({});
  const noteTileAspect = (key: string, width: number, height: number) => {
    if (!key || !width || !height) return;
    const aspect = Math.max(0.4, Math.min(2.6, width / height));
    const prev = tileAspectsRef.current[key];
    if (prev && Math.abs(prev - aspect) / prev < 0.03) return;
    tileAspectsRef.current = { ...tileAspectsRef.current, [key]: aspect };
    setTileAspects(tileAspectsRef.current);
  };
  const tileAspectFor = (key: string): number => {
    const aspect = tileAspects[key];
    return aspect ? Math.max(0.75, Math.min(16 / 9, aspect)) : 16 / 9;
  };
  const attachTileVideo = (el: HTMLVideoElement | null, key: string, stream: MediaStream | null | undefined) => {
    if (!el) return;
    if (stream && el.srcObject !== stream) el.srcObject = stream;
    el.dataset.tileKey = key;
    if (!el.dataset.aspectWatch) {
      el.dataset.aspectWatch = '1';
      const report = () => noteTileAspect(el.dataset.tileKey || key, el.videoWidth, el.videoHeight);
      el.addEventListener('loadedmetadata', report);
      el.addEventListener('resize', report);
    }
    if (el.videoWidth) noteTileAspect(key, el.videoWidth, el.videoHeight);
  };
  // Card sizing for a tile of this shape. Flex grow follows the
  // aspect so mixed rows balance to similar heights; portrait
  // tiles take a narrower basis and a narrower cap.
  const tileCardStyle = (key: string, isSpotlight: boolean): React.CSSProperties => {
    const aspect = tileAspectFor(key);
    const portrait = aspect < 0.95;
    if (isSpotlight) {
      return {
        aspectRatio: String(aspect),
        maxWidth: `min(100%, calc((100dvh - 400px) * ${aspect.toFixed(3)}))`,
        ['--tile-aspect' as any]: aspect.toFixed(3),
      };
    }
    if (layoutMode === 'grid') {
      // Fit-to-viewport grid: the grid cell sizes the tile, the
      // tile keeps its own aspect inside the cell.
      return {
        aspectRatio: String(aspect),
        ['--tile-aspect' as any]: aspect.toFixed(3),
      };
    }
    const filmstrip = layoutMode === 'speaker' || layoutMode === 'side';
    const basis = filmstrip ? (portrait ? 112 : 170) : portrait ? 196 : aspect < 1.2 ? 248 : 304;
    return {
      aspectRatio: String(aspect),
      flex: `${aspect.toFixed(2)} 1 ${basis}px`,
      maxWidth: filmstrip ? `${basis + 24}px` : portrait ? '348px' : '560px',
      ['--tile-aspect' as any]: aspect.toFixed(3),
    };
  };
  type Delegation = { qa: boolean; chat: boolean; polls: boolean; reactions: boolean; stage: boolean };
  const [delegations, setDelegations] = useState<Record<string, Delegation>>({});
  const broadcastStageState = (next: Partial<{ stageKeys: string[]; scene: StageScene; panic: boolean; banner: string; featuredComment: { author: string; text: string } | null; shareApproved: boolean; orientation: StageOrientation; watermark: boolean }>) => {
    if (sigChannelRef.current) {
      sigChannelRef.current.send({
        type: 'broadcast',
        event: 'stage-update',
        payload: {
          stageKeys: next.stageKeys ?? stageKeys,
          scene: next.scene ?? stageScene,
          panic: next.panic ?? stagePanic,
          banner: next.banner ?? stageBanner,
          featuredComment: next.featuredComment !== undefined ? next.featuredComment : featuredComment,
          shareApproved: next.shareApproved ?? stageShareApproved,
          orientation: next.orientation ?? stageOrientation,
          watermark: next.watermark ?? stageWatermark,
        },
      });
    }
  };
  const toggleOnStage = (key: string) => {
    const next = stageKeys.includes(key) ? stageKeys.filter(k => k !== key) : [...stageKeys, key];
    setStageKeys(next);
    broadcastStageState({ stageKeys: next });
  };
  const setStageSceneAndBroadcast = (scene: StageScene) => {
    setStageScene(scene);
    setStagePanic(false);
    broadcastStageState({ scene, panic: false });
  };
  const toggleStagePanic = () => {
    const next = !stagePanic;
    setStagePanic(next);
    broadcastStageState({ panic: next });
    triggerToast(next ? 'Panic: standby. Meeting private.' : 'Back live on stage.');
  };
  const setStageOrientationAndBroadcast = (orientation: StageOrientation) => {
    setStageOrientation(orientation);
    try { localStorage.setItem('giin_stage_orientation', orientation); } catch (e) { /* choice still applies live */ }
    broadcastStageState({ orientation });
    triggerToast(orientation === 'portrait' ? 'Stage is portrait 9:16, ready for TikTok.' : orientation === 'landscape' ? 'Stage is landscape 16:9.' : 'Automatic shape.');
  };
  const toggleStageWatermark = () => {
    const next = !stageWatermark;
    setStageWatermark(next);
    broadcastStageState({ watermark: next });
    triggerToast(next ? 'Watermark on.' : 'Watermark off.');
  };
  const toggleAntiRaid = () => {
    const next = !antiRaidOn;
    setAntiRaidOn(next);
    antiRaidRef.current = next;
    if (sigChannelRef.current) {
      sigChannelRef.current.send({ type: 'broadcast', event: 'anti-raid-update', payload: { enabled: next } });
    }
    triggerToast(next ? 'Anti-raid on.' : 'Anti-raid off.');
  };
  // Feature 60: fair random winner from the current participants,
  // picked with crypto randomness before the spin starts, then the
  // names cycle and slow down onto the winner. The spin and the
  // winner broadcast to the whole room and onto the stage.
  const runLuckyDraw = () => {
    const names = participants.map(pp => pp.name).filter(Boolean);
    if (names.length === 0) {
      triggerToast('No participants yet.');
      return;
    }
    luckyTimersRef.current.forEach(clearTimeout);
    luckyTimersRef.current = [];
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const winner = names[buf[0] % names.length];
    const sendDraw = (payload: { spinning: boolean; current: string; winner: string | null }) => {
      if (sigChannelRef.current) sigChannelRef.current.send({ type: 'broadcast', event: 'lucky-draw', payload });
    };
    setLuckyDraw({ spinning: true, current: names[0], winner: null });
    sendDraw({ spinning: true, current: names[0], winner: null });
    const steps = 22;
    let delay = 70;
    let at = 0;
    for (let i = 0; i < steps; i++) {
      at += delay;
      delay = Math.round(delay * 1.16);
      const isLast = i === steps - 1;
      const shown = isLast ? winner : names[(buf[0] + i * 7 + 3) % names.length];
      luckyTimersRef.current.push(setTimeout(() => {
        if (isLast) {
          setLuckyDraw({ spinning: false, current: winner, winner });
          sendDraw({ spinning: false, current: winner, winner });
          triggerToast(`Lucky draw winner: ${winner}`);
        } else {
          setLuckyDraw({ spinning: true, current: shown, winner: null });
        }
      }, at));
    }
  };
  const clearLuckyDraw = () => {
    luckyTimersRef.current.forEach(clearTimeout);
    luckyTimersRef.current = [];
    setLuckyDraw({ spinning: false, current: '', winner: null });
    if (sigChannelRef.current) {
      sigChannelRef.current.send({ type: 'broadcast', event: 'lucky-draw', payload: { spinning: false, current: '', winner: null } });
    }
  };
  const setDelegation = (key: string, field: keyof Delegation, value: boolean) => {
    const next = {
      ...delegations,
      [key]: { qa: false, chat: false, polls: false, reactions: false, stage: false, ...(delegations[key] || {}), [field]: value },
    };
    setDelegations(next);
    if (sigChannelRef.current) {
      sigChannelRef.current.send({ type: 'broadcast', event: 'delegation-update', payload: { delegations: next } });
    }
  };

  // Meeting duration countdown (Suku, 2026-12-11): the host sets how
  // many minutes the meeting should last, everyone sees the countdown
  // in the top bar, the host is alerted at 30, 10 and 5 minutes left,
  // everyone is alerted at 10 and 5, and at zero the meeting ends
  // automatically for everyone. The end time travels on the
  // signalling channel; a late joiner asks and the host answers, the
  // same pattern as the agenda. A meeting scheduled with a duration
  // arms the timer from its scheduled start plus that duration; the
  // host can extend or turn it off from the countdown chip.
  const [countdownEndsAt, setCountdownEndsAt] = useState<number | null>(null);
  const countdownEndsAtRef = useRef<number | null>(null);
  useEffect(() => { countdownEndsAtRef.current = countdownEndsAt; }, [countdownEndsAt]);
  const countdownAlertsFiredRef = useRef<Set<string>>(new Set());
  const countdownEndedRef = useRef(false);
  const applyCountdownEndsAt = (endsAt: number | null) => {
    countdownAlertsFiredRef.current = new Set();
    countdownEndedRef.current = false;
    setCountdownEndsAt(endsAt);
  };
  const broadcastCountdown = (endsAt: number | null) => {
    if (sigChannelRef.current) {
      sigChannelRef.current.send({ type: 'broadcast', event: 'meeting-countdown', payload: { endsAt } });
    }
  };
  const setMeetingDurationMinutes = (minutes: number | null) => {
    const endsAt = minutes ? Date.now() + minutes * 60 * 1000 : null;
    applyCountdownEndsAt(endsAt);
    broadcastCountdown(endsAt);
    try {
      if (endsAt) localStorage.setItem(`giin_countdown_${meetingId}`, String(endsAt));
      else localStorage.removeItem(`giin_countdown_${meetingId}`);
    } catch (e) { /* storage is best effort */ }
    triggerToast(minutes ? `Meeting timer set. This meeting ends in ${minutes} minutes.` : 'Meeting timer turned off.');
  };
  const extendMeetingMinutes = (minutes: number) => {
    const base = countdownEndsAtRef.current && countdownEndsAtRef.current > Date.now() ? countdownEndsAtRef.current : Date.now();
    const endsAt = base + minutes * 60 * 1000;
    applyCountdownEndsAt(endsAt);
    broadcastCountdown(endsAt);
    try { localStorage.setItem(`giin_countdown_${meetingId}`, String(endsAt)); } catch (e) { /* best effort */ }
    triggerToast(`Meeting extended by ${minutes} minutes.`);
  };
  // Arm from the schedule, or restore the host timer after a refresh.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = Number(localStorage.getItem(`giin_countdown_${meetingId}`) || 0);
        if (active && saved > Date.now() && !countdownEndsAtRef.current) {
          applyCountdownEndsAt(saved);
          return;
        }
      } catch (e) { /* best effort */ }
      try {
        const { data } = await giinApi.getMeetingDetails(meetingId);
        if (!active || !data || countdownEndsAtRef.current) return;
        const startMs = data.time ? new Date(data.time).getTime() : NaN;
        const durationMinutes = parseDurationMinutes(data.duration);
        if (Number.isFinite(startMs) && durationMinutes > 0) {
          const endsAt = startMs + durationMinutes * 60 * 1000;
          // Only arm from the schedule while the planned end is still
          // ahead. A meeting already past its planned end is not
          // killed on join; the host can set a fresh timer instead.
          if (endsAt > Date.now()) applyCountdownEndsAt(endsAt);
        }
      } catch (e) { /* a missing schedule never blocks the room */ }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);
  // Alerts and the automatic end. Runs on every client for the
  // alerts; only the host client ends the meeting at zero, and the
  // existing server end flow takes everyone else out.
  useEffect(() => {
    if (!countdownEndsAt) return;
    const check = () => {
      const msLeft = countdownEndsAt - Date.now();
      const fired = countdownAlertsFiredRef.current;
      const alertOnce = (key: string, message: string) => {
        if (fired.has(key)) return;
        fired.add(key);
        triggerToast(message);
      };
      if (msLeft <= 30 * 60 * 1000 && msLeft > 10 * 60 * 1000 && isAdminRef.current) {
        alertOnce('30', '30 minutes left in this meeting.');
      }
      if (msLeft <= 10 * 60 * 1000 && msLeft > 5 * 60 * 1000) {
        alertOnce('10', isAdminRef.current
          ? '10 minutes left. Please let everyone know the meeting ends soon.'
          : 'This meeting ends in 10 minutes.');
      }
      if (msLeft <= 5 * 60 * 1000 && msLeft > 0) {
        alertOnce('5', isAdminRef.current
          ? '5 minutes left. Please wrap up, the meeting ends automatically.'
          : 'This meeting ends in 5 minutes.');
      }
      if (msLeft <= 0 && !countdownEndedRef.current) {
        countdownEndedRef.current = true;
        triggerToast('Meeting time is up. The meeting is ending now.');
        if (isAdminRef.current) {
          try { localStorage.removeItem(`giin_countdown_${meetingId}`); } catch (e) { /* best effort */ }
          onEndMeetingRef.current();
        }
      }
    };
    check();
    const id = setInterval(check, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countdownEndsAt, meetingId]);
  // Host heartbeat so late joiners and rejoins pick the timer up even
  // if they missed the set broadcast.
  useEffect(() => {
    if (!countdownEndsAt) return;
    const id = setInterval(() => {
      if (isAdminRef.current) broadcastCountdown(countdownEndsAtRef.current);
    }, 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countdownEndsAt]);

  // Q&A banner: every new question pops an animated ticker banner for
  // everyone in the room (the sender sees it too), auto-dismissed after
  // 30 seconds, closable, and tappable to open the Q&A Hub. The question
  // itself still lives in the Hub, the banner is only the announcement.
  const [qaBanner, setQaBanner] = useState<{ id: string; text: string; author: string } | null>(null);
  const qaBannerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showQaBanner = (q: { id: string; text: string; author: string }) => {
    setQaBanner({ id: q.id, text: q.text, author: q.author });
    if (qaBannerTimeoutRef.current) clearTimeout(qaBannerTimeoutRef.current);
    qaBannerTimeoutRef.current = setTimeout(() => setQaBanner(null), 30000);
  };
  // Re-announce: tapping a question in the Hub highlights it and shows it
  // again as the banner for everyone, a reminder for unanswered
  // questions. Receivers dedupe by id, so the question is never added
  // twice to anyone's list; the broadcast only re-shows the banner.
  // Phase 1: tapping a question that is already shown hides it for
  // everyone instead (see the toggle at the top of reannounceQuestion).
  const [highlightedQaId, setHighlightedQaId] = useState<string | null>(null);
  const highlightQaTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reannounceQuestion = (q: { id: string; text: string; author: string; upvotes: number; upvotedBy: string[]; createdAt: number; answered: boolean; pinned?: boolean; anonymous?: boolean }) => {
    // Phase 1: tap a question to show it on the meeting screen for
    // everyone, tap it again to hide it for everyone.
    if (highlightedQaId === q.id && qaBanner?.id === q.id) {
      if (sigChannelRef.current) {
        sigChannelRef.current.send({ type: 'broadcast', event: 'hide-question', payload: { id: q.id } });
      }
      if (qaBannerTimeoutRef.current) clearTimeout(qaBannerTimeoutRef.current);
      if (highlightQaTimeoutRef.current) clearTimeout(highlightQaTimeoutRef.current);
      setQaBanner(null);
      setHighlightedQaId(null);
      return;
    }
    if (sigChannelRef.current) {
      sigChannelRef.current.send({ type: 'broadcast', event: 'new-question', payload: q });
    }
    showQaBanner({ id: q.id, text: q.text, author: q.author });
    setHighlightedQaId(q.id);
    if (highlightQaTimeoutRef.current) clearTimeout(highlightQaTimeoutRef.current);
    highlightQaTimeoutRef.current = setTimeout(() => setHighlightedQaId(null), 30000);
  };
  // Meeting agenda (replaces the in-room whiteboard tab): the host sets
  // the agenda in the side panel; every participant receives it as a
  // draggable sticky note. It travels on the signalling channel, so a
  // participant who joins mid-meeting asks for it and the host answers.
  // Timed agenda items: { id, text, startTime?, endTime? }, times are
  // optional 24h "HH:MM" strings set in the Agenda tab. Timed items
  // trigger start/end alerts for the admin only (see the alert effect
  // below); untimed items behave exactly as before.
  const [agendaItems, setAgendaItems] = useState<{ id: string; text: string; startTime?: string; endTime?: string; durationMinutes?: number }[]>([]);
  const agendaItemsRef = useRef<{ id: string; text: string; startTime?: string; endTime?: string; durationMinutes?: number }[]>([]);
  useEffect(() => { agendaItemsRef.current = agendaItems; }, [agendaItems]);
  // Phase C2a (4): load the agenda the host saved for this meeting, so
  // a late joiner and the prep brief see the same agenda the room has.
  // Never clobbers a live agenda that arrived first.
  useEffect(() => {
    let active = true;
    giinApi.getAgenda(meetingId).then((res: any) => {
      if (active && res?.ok && Array.isArray(res.items) && res.items.length > 0 && agendaItemsRef.current.length === 0) {
        setAgendaItems(res.items);
        setAgendaNoteVisible(true);
      }
    }).catch(() => {});
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);
  const isAdminRef = useRef(isAdmin);
  useEffect(() => { isAdminRef.current = isAdmin; }, [isAdmin]);
  const [agendaNoteVisible, setAgendaNoteVisible] = useState(false);
  const [agendaNotePos, setAgendaNotePos] = useState<{ x: number; y: number } | null>(null);
  const agendaDragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [agendaInput, setAgendaInput] = useState('');
  const [newAgendaStart, setNewAgendaStart] = useState('');
  const [newAgendaEnd, setNewAgendaEnd] = useState('');
  const [newAgendaDuration, setNewAgendaDuration] = useState('');
  const [isAgendaTabActive, setIsAgendaTabActive] = useState(false);
  // Timed-agenda end popup (admin only), shown when a timed item ends.
  const [agendaEndPopup, setAgendaEndPopup] = useState<{ id: string; text: string; endLabel: string } | null>(null);
  const agendaAlertsFiredRef = useRef<Set<string>>(new Set());
  const roomJoinedAtRef = useRef<number>(Date.now());
  // No watermark in the video room: nothing covers the video cards
  // or the shared screen.
  const publishAgenda = (items: { id: string; text: string; startTime?: string; endTime?: string; durationMinutes?: number }[]) => {
    setAgendaItems(items);
    // Phase C2a (4): persist the agenda for the prep brief and for
    // late joiners. Fire and forget, the live broadcast is the source
    // of truth in the room and must never wait on the server.
    if (isAdminRef.current) {
      void giinApi.saveAgenda(meetingId, items);
    }
    if (items.length > 0) setAgendaNoteVisible(true);
    if (sigChannelRef.current) {
      sigChannelRef.current.send({ type: 'broadcast', event: 'agenda-update', payload: { items } });
    }
  };
  const handleAddAgendaItem = () => {
    const text = agendaInput.trim();
    if (!text) return;
    const start = newAgendaStart.trim();
    const end = newAgendaEnd.trim();
    // Phase C2a (4): a time per item. Minutes alone set the length;
    // start plus minutes fills in the end time; start plus end still
    // works as before, and the minutes are stored with the item.
    const duration = Math.max(0, Math.min(480, parseInt(newAgendaDuration.trim(), 10) || 0));
    if ((start && !end && !duration) || (!start && end)) {
      triggerToast(t('room.set_a_start_time_and'));
      return;
    }
    if (start && end && end <= start) {
      triggerToast(t('room.the_end_time_must_be'));
      return;
    }
    let finalEnd = end;
    if (start && !finalEnd && duration > 0) {
      const [h, m] = start.split(':').map(Number);
      const total = h * 60 + m + duration;
      finalEnd = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }
    publishAgenda([...agendaItemsRef.current, {
      id: generateRandomId(),
      text,
      ...(start && finalEnd ? { startTime: start, endTime: finalEnd } : {}),
      ...(duration > 0 ? { durationMinutes: duration } : {}),
    }]);
    setAgendaInput('');
    setNewAgendaStart('');
    setNewAgendaEnd('');
    setNewAgendaDuration('');
  };
  const handleRemoveAgendaItem = (id: string) => {
    publishAgenda(agendaItemsRef.current.filter(item => item.id !== id));
  };
  // Drag the agenda sticky note by its header (pointer events: mouse + touch).
  const onAgendaNotePointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const pos = agendaNotePos ?? { x: Math.max(16, window.innerWidth - 340), y: 76 };
    agendaDragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    const move = (ev: PointerEvent) => {
      const w = 320, h = 220;
      setAgendaNotePos({
        x: Math.min(Math.max(8, ev.clientX - (agendaDragRef.current?.dx ?? 0)), window.innerWidth - w),
        y: Math.min(Math.max(8, ev.clientY - (agendaDragRef.current?.dy ?? 0)), window.innerHeight - h)
      });
    };
    const up = () => {
      agendaDragRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const [isQAActive, setIsQAActive] = useState(false);

  // Handraise / Speaker Queue States
  const [handRaises, setHandRaises] = useState<HandRaise[]>([]);
  // Parity Wave D (New 7): classroom mode, host/teacher only. One
  // switch turns the teacher controls, automatic attendance and the
  // hand raise queue into a single mode.
  const [classroomMode, setClassroomMode] = useState(false);
  const [showRoomAssignments, setShowRoomAssignments] = useState(false);
  const [localHandRaised, setLocalHandRaised] = useState(false);
  const [handRaiseReason, setHandRaiseReason] = useState<string | null>(null);
  const [showHandRaiseMenu, setShowHandRaiseMenu] = useState(false);

  // Sound effects (hand-raise chimes + soundboard) on/off for this device.
  // Persisted locally; this is the "mute" for notification sounds, it
  // never touches the microphone or anyone else's audio. The long-lived
  // realtime handlers read it through the ref so they never see a stale
  // value.
  const [soundEffectsEnabled, setSoundEffectsEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('giin_sound_effects') !== 'off'; } catch (e) { return true; }
  });
  const soundEffectsEnabledRef = useRef(soundEffectsEnabled);

  // Round 3: shared sounds. `pendingSoundsRef` holds sounds that
  // arrived while this device's AudioContext was suspended (iOS
  // Safari outside a user gesture), they flush on the next gesture
  // instead of scheduling against a frozen clock and staying silent.
  // `joinSoundSeenRef` + `joinedAtRef` power the shared join sound:
  // only a genuinely new joiner (first presence sight, after our own
  // 15s entry grace) plays it, never the 6s presence heartbeat.
  const pendingSoundsRef = useRef<{ type: string; at: number }[]>([]);
  const joinSoundSeenRef = useRef<Record<string, number>>({});
  const joinedAtRef = useRef<number>(Date.now());
  const toggleSoundEffects = () => {
    const next = !soundEffectsEnabledRef.current;
    soundEffectsEnabledRef.current = next;
    try { localStorage.setItem('giin_sound_effects', next ? 'on' : 'off'); } catch (e) { /* ignore */ }
    setSoundEffectsEnabled(next);
  };

  const [engineType, setEngineType] = useState<'LIVEKIT' | 'P2P'>('LIVEKIT');
  // Ref mirror: the signalling closures were created before the last
  // engine change, so they must read the live value from here.
  const engineTypeRef = useRef<'LIVEKIT' | 'P2P'>('LIVEKIT');
  useEffect(() => { engineTypeRef.current = engineType; }, [engineType]);
  const [livekitToken, setLivekitToken] = useState<string>('');

  // Round 3: participant limit for this meeting's host tier, from the
  // token route (Free 50 / Pro 100 / Enterprise 250). Null until the
  // first token mint, so the count shows plain until the limit is known.
  const [roomCapacity, setRoomCapacity] = useState<number | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  // Bumped to force the LiveKit connect effect to re-run (disconnect +
  // reconnect with a fresh token) when the token nears expiry.
  const [livekitReconnectNonce, setLivekitReconnectNonce] = useState(0);
  // Fix Round 8 (#7/#8): the room's reconnect state, kept quiet. The
  // LiveKit SDK heals transient drops itself, the app must not tear
  // the room down on every wobble (that was the tile flicker AND the
  // "client initiated disconnect" that stranded rooms on P2P). This
  // flag only drives the gentle "Reconnecting..." overlay on the tiles
  // and the toolbar dot; participants never see an error about it.
  const [isLivekitReconnecting, setIsLivekitReconnecting] = useState(false);
  const livekitReconnectTimerRef = useRef<any>(null);
  // Bounded automatic LiveKit recovery while on the P2P fallback:
  // at most 5 silent retries, one a minute, plus one on 'online'.
  const p2pLivekitRetriesRef = useRef(0);
  const [livekitRemoteStreams, setLivekitRemoteStreams] = useState<{ [peerKey: string]: MediaStream }>({});
  // --- Fix Round 5: video stability -------------------------------------
  // LiveKit room membership, tracked SEPARATELY from media tracks. A
  // participant who publishes no tracks (no camera, no mic) never fires
  // TrackSubscribed, so the old code, which treated "has a MediaStream"
  // as "is connected", left their tile on "Connecting..." forever. These
  // are keyed by LiveKit identity (for guests: the meeting_participants
  // row id, see the token route).
  const [livekitParticipantIds, setLivekitParticipantIds] = useState<Set<string>>(new Set<string>());
  // Peers with a published LiveKit CAMERA track (even if it is not
  // subscribed / has no live frames yet). "Connecting..." is only honest
  // while such a publication exists and no live video has arrived.
  const [livekitCameraPubs, setLivekitCameraPubs] = useState<{ [peerKey: string]: boolean }>({});
  // Peers whose LiveKit camera publication is muted at the source.
  const [livekitVideoMuted, setLivekitVideoMuted] = useState<{ [peerKey: string]: boolean }>({});
  // Remote publications by "<peerKey>:<trackSid>", for the watchdog's
  // re-subscribe recovery.
  const livekitPublicationsRef = useRef<{ [key: string]: any }>({});
  // Local camera liveness. `localVideoTrackRef` alone cannot drive the
  // tile: enabling an ENDED track is a no-op, so the tile must know
  // whether the track is actually live.
  const [localCameraLive, setLocalCameraLive] = useState(false);
  const [localCameraRecovering, setLocalCameraRecovering] = useState(false);
  const localCameraRecoverRef = useRef({ inFlight: false, attempts: 0, lastAt: 0 });
  // Background-effect session + the RAW camera track it reads from.
  // Declared here, before publishLiveKitTrack, because publishing the
  // processed track must never stop this raw source track: stopping it
  // starves the segmenter, the watchdog then tears the effect down and
  // the camera is left off (the 2026-12-11 background bug).
  const bgFxSessionRef = useRef<{ track: MediaStreamTrack; previewTrack?: MediaStreamTrack | null; stop: () => void; setBlurStrength?: (px: number) => void; setTouchUp?: (strength: number) => void; setBackdrop?: (variant: GiinBackdropVariant) => void; setBackdropStrength?: (strength: number) => void } | null>(null);
  const bgFxRawTrackRef = useRef<MediaStreamTrack | null>(null);
  const livekitRoomRef = useRef<any>(null);
  // The room slug/id of the LiveKit room we minted for, so the token
  // refresh can re-mint for the same room without re-running the whole
  // connect effect (and so leaving can free our capacity slot).
  const livekitRoomSlugRef = useRef<string | null>(null);
  const livekitRoomIdRef = useRef<string | null>(null);
  // Fix Round 6 (Phase 6), enter the ended state. Disconnects the media
  // (LiveKit room + P2P links) and shows the "meeting ended" screen.
  // Idempotent: the broadcast, the Realtime watcher and the poll can all
  // fire, but the meeting only ends once. Audio capture/publish code is
  // untouched, this only disconnects the room and closes peer links;
  // track stopping happens on unmount as before.
  // Shared media teardown: LiveKit disconnect + every P2P link closed.
  // Used both by the ended screen and the leave-call screen, so a
  // leaver is neither seen nor heard while deciding what to do next.
  const disconnectMedia = useCallback(() => {
    try {
      if (livekitRoomRef.current) livekitRoomRef.current.disconnect();
    } catch (e) { /* already gone */ }
    livekitRoomRef.current = null;
    try {
      Object.keys(pcsRef.current).forEach(peerKey => {
        try { pcsRef.current[peerKey]?.close(); } catch (e) { /* already closed */ }
      });
    } catch (e) { /* already gone */ }
    pcsRef.current = {};
  }, []);

  const enterEndedState = useCallback((reason: 'host-ended' | 'you-ended' | 'removed' | 'interview-ended', detail?: string) => {
    if (endedRef.current) return;
    endedRef.current = true;
    // Round 9 (9A): capture the meeting length and headcount now, the
    // participant list is torn down with the room, so it cannot be read
    // later when the ended screen renders.
    const endedDurationSeconds = elapsedSecondsRef.current;
    const endedAttendeeCount = participantsRef.current.length + 1;
    disconnectMedia();
    setEndedState({ reason, detail, durationSeconds: endedDurationSeconds, attendeeCount: endedAttendeeCount });
  }, [disconnectMedia]);

  // Leave-call screen: leaving a call shows this screen instead of
  // jumping straight to the dashboard, Rejoin, Go to dashboard, or a
  // 10-second countdown that goes to the dashboard on its own.
  const [leftCall, setLeftCall] = useState<{ title: string; durationSeconds: number } | null>(null);
  const [leftCallCountdown, setLeftCallCountdown] = useState(10);
  const onEndMeetingRef = useRef(onEndMeeting);
  useEffect(() => { onEndMeetingRef.current = onEndMeeting; });
  const leaveToLeaveScreen = useCallback(() => {
    disconnectMedia();
    setLeftCall({ title: meetingTitle, durationSeconds: elapsedSecondsRef.current });
    setLeftCallCountdown(10);
  }, [disconnectMedia, meetingTitle]);
  useEffect(() => {
    if (!leftCall) return;
    if (leftCallCountdown <= 0) { onEndMeetingRef.current(); return; }
    const t = setTimeout(() => setLeftCallCountdown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [leftCall, leftCallCountdown]);

  // Our server-derived role for this meeting (HOST / COHOST / MODERATOR
  // / GUEST). Co-hosts get admit + mute / remove / breakout powers;
  // moderators get mute / remove / breakout but cannot admit; the token
  // route is the authority.
  const [livekitRole, setLivekitRole] = useState<'HOST' | 'COHOST' | 'MODERATOR' | 'GUEST'>('GUEST');
  // Poll the role-holder list: the host grants co-host / moderator from
  // the participants panel and the token route confirms it on the next
  // mint. Polling (not just the token) is what lights the role up on the
  // holder's own device within seconds of the grant.
  useEffect(() => {
    let active = true;
    const loadCoHosts = async () => {
      const rows = await giinApi.getMeetingRoles(meetingId);
      if (!active) return;
      const coKeys = new Set<string>();
      const modKeys = new Set<string>();
      rows.forEach((r: any) => {
        const keys = r.role === 'Moderator' ? modKeys : coKeys;
        if (r.user_id) keys.add(r.user_id);
        if (r.id) keys.add(r.id);
      });
      setCoHostKeys(coKeys);
      setModeratorKeys(modKeys);
    };
    loadCoHosts();
    const interval = setInterval(loadCoHosts, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [meetingId]);
  // Mint a fresh LiveKit token for a room slug. Shared by the connect
  // effect and the early token refresh, so both mint identically.
  const fetchLiveKitToken = async (roomSlug: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    // Fix Round 7 (#14): re-read the participant row id on every mint
    // - the mount-time value can go stale if the row was deleted and
    // re-created (kick + re-admit), and a stale id fails the refresh
    // with ADMISSION_REQUIRED.
    let freshRowId: string | undefined;
    try { freshRowId = localStorage.getItem(`giin_participant_row_${meetingId}`) || undefined; } catch (e) { /* storage unavailable */ }
    const res = await fetch('/api/livekit/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomSlug,
        userId: myKey,
        userName: currentUser?.name || 'Guest',
        role: isAdmin ? 'HOST' : 'GUEST',
        accessToken: session?.access_token || undefined,
        participantRowId: freshRowId || myParticipantRowId || undefined,
        meetingId
      })
    });
    return res.json();
  };
  // The LiveKit screen-share publication, so it can be unpublished when
  // sharing stops (and re-published after a token-refresh reconnect).
  const livekitScreenTrackRef = useRef<MediaStreamTrack | null>(null);
  // Guards the token-refresh reconnect so the 1s expiry interval cannot
  // start it twice.
  const tokenRefreshingRef = useRef(false);

  // Phase A (5): automatic quality step-down on a weak network.
  // LiveKit's adaptive streaming already turns REMOTE quality down,
  // but nothing ever turned the LOCAL uplink down, on a weak link
  // the phone kept pushing 720p/1.5 Mbps and the call froze (the
  // 630 ms latency in the 2026-11-13 live test). When the connection
  // stays poor for a while, the watcher below republishes the camera
  // (and any screen share) at a low encoding; it steps back up when
  // the connection recovers. Audio is never touched, voices stay first.
  const videoQualityLevelRef = useRef<'high' | 'low'>('high');

  // Publish (or replace) one local track on the LiveKit room. This is the
  // single place that talks to LiveKit about local tracks: the connect
  // effect, device switches, and screen share all go through here, so a
  // camera/mic/screen change can never silently leave LiveKit serving a
  // stale (stopped) track. Safe to call when LiveKit is not connected ,
  // it simply does nothing.
  const publishLiveKitTrack = async (track: MediaStreamTrack, source: any, attempt = 0) => {
    const room = livekitRoomRef.current;
    if (!room || !track) return;
    try {
      // A camera re-acquired while the room is reconnecting used to be
      // silently dropped (early return, never retried), the remote side
      // then never saw video again until the next toggle. Retry a few
      // times instead: a screen share that never publishes is the
      // same failure, and the sharer cannot see that nobody sees it.
      // Phase A (1): bounded, 5 tries, 2 s apart, then give up so a
      // dead room cannot spin forever.
      if (room.state !== 'connected') {
        if (attempt < 5 && track.readyState === 'live') {
          setTimeout(() => {
            const retryRoom = livekitRoomRef.current;
            if (retryRoom && track.readyState === 'live') {
              void publishLiveKitTrack(track, source, attempt + 1);
            }
          }, 2000);
        }
        return;
      }
      const existing = room.localParticipant.getTrackPublication(source);
      if (existing && existing.track) {
        // An ended track is not "already published": unpublish it so the
        // fresh track below actually replaces it instead of early-returning.
        // existing.track is the LiveKit LocalTrack WRAPPER; the raw
        // MediaStreamTrack lives on .mediaStreamTrack. Comparing the
        // wrapper to the raw track never matched, so every republish
        // of the same track fell through to unpublish + stop() below
        // and killed the very track being republished. That is what
        // killed every screen share about 1.5 s after it started
        // (the share verify loop republishing) and it also broke
        // background effects. Compare raw to raw.
        if (existing.track.mediaStreamTrack === track && track.readyState === 'live') return; // already published
        const oldTrack = existing.track;
        const oldRawTrack = oldTrack.mediaStreamTrack;
        await room.localParticipant.unpublishTrack(oldTrack);
        // The room runs with stopLocalTrackOnUnpublish:false (the Studio
        // Voice enhancer feeds off the raw mic track, so unpublishing it
        // must not stop it, the SDK default would kill the chain).
        // Stop a replaced track explicitly here instead, unless it is
        // a live source another pipeline still reads from: the voice
        // enhancer's raw mic, or the background effect's raw camera.
        // Stopping the background raw camera was the bug where picking
        // blur / GIIN / photo background turned the camera off: the
        // segmenter lost its source, frames stalled, and the fallback
        // had no live camera left to restore.
        // Never stop: the track being (re)published itself, the voice
        // enhancer's raw mic source, or the background effect's raw
        // camera source. All comparisons are raw track to raw track.
        if (oldRawTrack !== track && oldRawTrack !== enhancerChainRef.current?.rawTrack && oldRawTrack !== bgFxRawTrackRef.current) {
          try { oldTrack.stop(); } catch (e) {}
        }
      }
      // Fix Round 8 (#4): on a phone, cap the camera uplink, a phone
      // camera can push 720p+ into a weak mobile connection and
      // saturate it, which reads as "very bad signal" for everyone.
      // Fix Round 8 (#9): publish an explicit 720p encoding with
      // simulcast on every camera uplink. The old code published the
      // raw 640x480 capture with SDK defaults, so on a weak connection
      // the room stayed on the lowest layer and the picture looked
      // dull from both sides. The phone cap stays (a phone camera can
      // saturate a weak link); LiveKit still adapts down gracefully.
      const isPhoneUplink = typeof window !== 'undefined' && window.innerWidth < 768;
      // Phase A (1): a screen share gets an explicit encoding and NO
      // simulcast, with SDK defaults the room could stay on the lowest
      // simulcast layer (or none) and the share looked dead. Screen
      // content is one layer at full quality; the server still adapts
      // it down for weak receivers.
      // Phase A (5): the low level is what the automatic step-down
      // publishes at, a small, steady uplink that keeps the call
      // smooth instead of freezing on a weak network.
      const lowQuality = videoQualityLevelRef.current === 'low';
      const publishOptions: any = source === Track.Source.Camera
        ? lowQuality
          ? { source, videoEncoding: { maxBitrate: 300_000, maxFramerate: 15 }, simulcast: true }
          : isPhoneUplink
            ? { source, videoEncoding: { maxBitrate: 800_000, maxFramerate: 24 }, simulcast: true }
            : { source, videoEncoding: { maxBitrate: 1_500_000, maxFramerate: 30 }, simulcast: true }
        : source === Track.Source.ScreenShare
          ? lowQuality
            ? { source, videoEncoding: { maxBitrate: 1_000_000, maxFramerate: 15 }, simulcast: false }
            : { source, videoEncoding: { maxBitrate: 2_500_000, maxFramerate: 30 }, simulcast: false }
          : { source };
      await room.localParticipant.publishTrack(track, publishOptions);
    } catch (e) {
      // A publish that throws on a connected room (transport hiccup,
      // reconnect race) used to be dropped after one try, and the share
      // verify below then blamed the user. Retry quietly a few times
      // instead, never surfacing it as an error.
      console.warn('[LiveKit] Could not publish track, retrying quietly:', e);
      if (attempt < 3 && track.readyState === 'live') {
        setTimeout(() => {
          const retryRoom = livekitRoomRef.current;
          if (retryRoom && track.readyState === 'live') {
            void publishLiveKitTrack(track, source, attempt + 1);
          }
        }, 2000);
      }
    }
  };

  // Unpublish one local track from the LiveKit room (device switch / stop).
  const unpublishLiveKitTrack = async (source: any) => {
    const room = livekitRoomRef.current;
    if (!room) return;
    try {
      const existing = room.localParticipant.getTrackPublication(source);
      if (existing && existing.track) {
        await room.localParticipant.unpublishTrack(existing.track);
      }
    } catch (e) {
      console.warn('[LiveKit] Could not unpublish track:', e);
    }
  };

  // Phase A (5): re-publish the local tracks at a new quality level.
  // Unpublish first: publishLiveKitTrack early-returns for a track
  // that is already published, so only an unpublish + publish changes
  // the encoding. stopLocalTrackOnUnpublish is false, so the tracks
  // survive the unpublish. Audio is never touched, voices stay first.
  const applyLocalVideoQuality = async (level: 'high' | 'low') => {
    if (videoQualityLevelRef.current === level) return;
    videoQualityLevelRef.current = level;
    // Phase B (21): when the connection forces a step-down, offer
    // low-bandwidth mode, it is the bigger saving (camera off).
    if (level === 'low' && !lowBandwidthRef.current) setShowLowBandwidthSuggestion(true);
    if (level === 'high') setShowLowBandwidthSuggestion(false);
    const room = livekitRoomRef.current;
    if (!room || room.state !== 'connected') return;
    try {
      const cameraTrack = localVideoTrackRef.current;
      if (cameraTrack && cameraTrack.readyState === 'live') {
        try { await room.localParticipant.unpublishTrack(cameraTrack); } catch (e) {}
        await publishLiveKitTrack(cameraTrack, Track.Source.Camera);
      }
      const screenTrack = livekitScreenTrackRef.current;
      if (screenTrack && screenTrack.readyState === 'live') {
        try { await room.localParticipant.unpublishTrack(screenTrack); } catch (e) {}
        await publishLiveKitTrack(screenTrack, Track.Source.ScreenShare);
      }
    } catch (e) {
      console.warn('[LiveKit] Could not change video quality:', e);
    }
    triggerToast(level === 'low'
      ? 'Your connection is weak, so video quality was lowered to keep the call smooth.'
      : 'Your connection is good again, so video quality is back to normal.');
  };

  // Fix Round 6: requesting echo cancellation / noise suppression /
  // gain control is not the same as getting it, a browser may silently
  // ignore the request (notably on phones). Read the CAPTURE track's
  // real settings after every acquisition and say so, once per session,
  // when processing is actually off: the honest fix then is headphones,
  // not another toggle. Only an explicit `false` warns, `undefined`
  // means the browser does not report it, not that it is off.
  const verifyMicProcessing = (track: MediaStreamTrack) => {
    try {
      const s = track.getSettings() as any;
      const missing: string[] = [];
      if (s.echoCancellation === false) missing.push('echo cancellation');
      if (s.noiseSuppression === false) missing.push('noise suppression');
      if (s.autoGainControl === false) missing.push('automatic gain control');
      if (missing.length === 0) return;
      console.warn('[Audio] Browser did not apply mic processing:', missing, s);
      if (!micProcessingWarnedRef.current) {
        micProcessingWarnedRef.current = true;
        triggerToast(t('room.your_browser_could_not_enable', { v1: missing.join(' and ') }));
      }
    } catch (e) { /* settings unreadable, capture itself still works */ }
  };

  // Fix Round 6: publish ONE mic track everywhere it must go (LiveKit
  // + every P2P sender + local stream + speaking detector). The single
  // funnel for mic-track swaps, so a device switch, a Studio Voice
  // toggle and the first acquisition cannot diverge into a different
  // track per engine, which is how the old toggle changed nothing on
  // LiveKit while swapping the P2P senders.
  const publishMicTrack = async (track: MediaStreamTrack) => {
    localAudioTrackRef.current = track;
    track.enabled = !isMutedRef.current;
    setStream(prev => {
      const newStream = prev || new MediaStream();
      newStream.getAudioTracks().forEach(t => newStream.removeTrack(t));
      newStream.addTrack(track);
      return newStream;
    });
    Object.values(pcsRef.current).forEach(pc => {
      const senders = pc.getSenders();
      const audioSender = senders.find(s => s.track && s.track.kind === 'audio');
      if (audioSender) {
        audioSender.replaceTrack(track);
      } else {
        try { pc.addTrack(track, stream || new MediaStream([track])); } catch (e) {}
      }
    });
    setupSpeakingDetection(new MediaStream([track]), myKey, true);
    await publishLiveKitTrack(track, Track.Source.Microphone);
  };

  const [isFullscreen, setIsFullscreen] = useState(false);
  const meetingRoomRef = useRef<HTMLDivElement | null>(null);

  // Phase A (6): restore our breakout room from the per-tab snapshot
  // taken when breakouts started / we were moved. Without this, a
  // refresh always landed the user back in the main room. A snapshot
  // whose time is up reads as null, so nobody rejoins a finished
  // session. `storedBreakout` is read once at mount and drives the
  // initial values below.
  const [storedBreakout] = useState<StoredBreakout | null>(() => readStoredBreakout(meetingId));
  const [breakoutRoom, setBreakoutRoom] = useState<number | null>(() => storedBreakout?.room ?? null);
  // Ref mirror: the WebRTC signalling closures (presence handler) were
  // created before the last room change, so the P2P-mesh guard must read
  // the live value from here, not the frozen state.
  const breakoutRoomRef = useRef<number | null>(null);
  useEffect(() => { breakoutRoomRef.current = breakoutRoom; }, [breakoutRoom]);
  const [breakoutTimeRemaining, setBreakoutTimeRemaining] = useState<number | null>(() =>
    storedBreakout ? Math.max(0, Math.ceil((storedBreakout.endsAt - Date.now()) / 1000)) : null);
  const [breakoutRoomsCount, setBreakoutRoomsCount] = useState(storedBreakout?.roomsCount ?? 2);
  const [breakoutDurationMinutes, setBreakoutDurationMinutes] = useState(5);

  // Phase 3 (Feature 1), host room management. Assignments are the
  // live record of who is in which room (round-robin at start, then
  // updated by every host move, and synced to every moderator's panel
  // by the start / move receivers on the meeting-events channel). They
  // are NOT persisted anywhere: they live in client state and travel
  // over the meeting-events channel, so this feature needs no database
  // change. The roster itself is the admitted-participants list
  // (Supabase, polled) plus these assignments, never LiveKit
  // presence, which only ever sees the room you are in.
  // Phase A (6): the assignments ARE persisted now, in the per-tab
  // snapshot above (readStoredBreakout), so a refresh restores them
  // alongside our own room. Still no database change.
  const [breakoutAssignments, setBreakoutAssignments] = useState<{ [peerKey: string]: number }>(() => storedBreakout?.assignments ?? {});
  // Host broadcast draft + the last broadcast banner every client shows.
  const [breakoutBroadcastDraft, setBreakoutBroadcastDraft] = useState('');
  const [breakoutBroadcast, setBreakoutBroadcast] = useState<{ message: string; from: string } | null>(null);
  // Phase 3 (Feature 2): true while breakouts are active on THIS client.
  // The end-breakout receiver uses it to ignore duplicate end broadcasts
  // (every moderator's countdown timer fires the end at 0:00, so several
  // identical end events can arrive within a second).
  // Phase A (6): true when we restored an active session from storage,
  // so a rejoiner still hears the end-breakout broadcast that brings
  // everyone back to the main room.
  const breakoutActiveRef = useRef(storedBreakout !== null);
  // Phase A (6): ref mirrors of the breakout roster / countdown / room
  // count, so the meeting-events receivers (which close over the mount
  // render) can answer a rejoiner's state request with live values.
  const breakoutAssignmentsRef = useRef(breakoutAssignments);
  useEffect(() => { breakoutAssignmentsRef.current = breakoutAssignments; }, [breakoutAssignments]);
  const breakoutTimeRemainingRef = useRef(breakoutTimeRemaining);
  useEffect(() => { breakoutTimeRemainingRef.current = breakoutTimeRemaining; }, [breakoutTimeRemaining]);
  const breakoutRoomsCountRef = useRef(breakoutRoomsCount);
  useEffect(() => { breakoutRoomsCountRef.current = breakoutRoomsCount; }, [breakoutRoomsCount]);
  // Phase A (6): last time this client answered a breakout-state
  // request, one answer per 10 s, so a roomful of reloads cannot
  // storm the breakout route.
  const lastBreakoutStateAnswerRef = useRef(0);

  // Meeting timer, layout and pinning, unread chat badge.
  const [meetingJoinedAt] = useState(() => Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  // Round 9 (9A): ref mirror of the timer, so enterEndedState (a
  // useCallback with empty deps) can read the meeting length at end.
  const elapsedSecondsRef = useRef(0);
  const [layoutMode, setLayoutMode] = useState<'grid' | 'speaker' | 'side' | 'focus'>('grid');
  // Phase 1 (7): video grid pagination. The stage size is tracked on
  // resize (the room otherwise reads window.innerWidth only at render
  // time), so the page size follows a phone rotation or a window
  // resize instead of freezing at the join-time size.
  const [viewportSize, setViewportSize] = useState(() => ({ width: typeof window !== 'undefined' ? window.innerWidth : 1280, height: typeof window !== 'undefined' ? window.innerHeight : 800 }));
  const [gridPage, setGridPage] = useState(0);
  useEffect(() => {
    const onResize = () => setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // Phase C2a (3): re-render when the UI language changes.
  useUiLanguage();
  // Phase 3 (A10): pin up to three videos. pinnedKeys is the pin list
  // in pin order, at most MAX_PINS entries. pinnedKey (derived, the
  // first pin) keeps the old single-spotlight fallback working: the
  // first pinned video is the speaker-view spotlight when the host
  // has not spotlighted anyone.
  const MAX_PINS = 3;
  const [pinnedKeys, setPinnedKeys] = useState<string[]>([]);
  const pinnedKey = pinnedKeys[0] ?? null;
  // Phase B (14): host spotlight, the person the host spotlights for
  // EVERYONE in the room (synced by broadcast). Local pinning
  // (pinnedKeys) stays local: it only changes what YOU watch. The
  // host spotlight is the way to pin a video for everyone.
  const [spotlightKey, setSpotlightKey] = useState<string | null>(null);
  // Phase 3 (A6): active speaker auto spotlight. On by default, so a
  // speaker layout already followed the speaker; turning it off freezes
  // the big card on the host spotlight, your pin, or the first person.
  // The choice is per user, saved on this device.
  const [autoSpotlight, setAutoSpotlight] = useState<boolean>(() => {
    try { const saved = localStorage.getItem('giin_auto_spotlight'); return saved === null ? true : saved === 'on'; } catch (e) { return true; }
  });
  // The last person heard speaking ('local' or a participant key).
  // When nobody is speaking the big card stays on them instead of
  // jumping back to the first tile.
  const [autoSpotlightKey, setAutoSpotlightKey] = useState<string | null>(null);
  // Phase B (21): low-bandwidth mode, audio-first for weak connections.
  const [lowBandwidth, setLowBandwidth] = useState(false);
  const lowBandwidthRef = useRef(false);
  const lowBandwidthVideoWasOnRef = useRef(true);
  const [showLowBandwidthSuggestion, setShowLowBandwidthSuggestion] = useState(false);
  // Phase B (16): blur / virtual background state.
  const [bgFxMode, setBgFxMode] = useState<BackgroundFxMode>('none');
  // Mirrored local preview while an effect runs, so the self view
  // never flips when blur or a background turns on or off. The
  // published track stays true orientation for everyone else.
  const [bgFxPreviewStream, setBgFxPreviewStream] = useState<MediaStream | null>(null);
  const [bgBlurStrength, setBgBlurStrength] = useState(14);
  const [bgTouchUp, setBgTouchUp] = useState(0);
  const [bgBackdrop, setBgBackdrop] = useState<GiinBackdropVariant>('navy');
  const [bgStrength, setBgStrength] = useState(100);
  const [bgFxStatus, setBgFxStatus] = useState<string | null>(null);
  // Brief gold outline on the Background section when it is opened
  // straight from the hover icon on the local tile, so the eye lands
  // on it immediately instead of hunting through the panel.
  const [bgSectionFlash, setBgSectionFlash] = useState(false);
  // Feature 49: prompt for a backdrop generated on this device.
  const [bgPrompt, setBgPrompt] = useState('');
  // Phase 3 (A4): the user's own photo background, saved on this device
  // as a data URL (giin_background_image) so it survives a rejoin. The
  // ref mirrors the state for the camera-switch restart and the pre-join
  // apply, which run outside a render.
  const [bgFxImage, setBgFxImage] = useState<string | null>(() => {
    try { return localStorage.getItem('giin_background_image'); } catch (e) { return null; }
  });
  const bgFxImageRef = useRef<string | null>(null);
  const bgFxFileInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { bgFxImageRef.current = bgFxImage; }, [bgFxImage]);
  // Every enable / disable of the background effect bumps this, so an
  // effect that finishes loading after the user already turned it off
  // (or switched it) is stopped instead of published.
  const bgFxEnableTokenRef = useRef(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  // A ref mirror of activePanel so realtime handlers (which close over the
  // first render) can tell whether the chat panel is open right now.
  const activePanelRef = useRef(activePanel);
  // Round 9 (9A): participants the host removed, kept so the host can
  // re-invite them. Their meeting_participants row stays with status
  // 'Removed' (the rejoin block), so it is fetched separately from the
  // admitted list.
  const [removedParticipants, setRemovedParticipants] = useState<any[]>([]);
  const loadRemovedParticipants = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const list = await giinApi.getRemovedParticipants(meetingId);
      setRemovedParticipants(list || []);
    } catch (e) { /* best effort */ }
  }, [isAdmin, meetingId]);
  useEffect(() => {
    if (activePanel === 'participants') loadRemovedParticipants();
  }, [activePanel, loadRemovedParticipants]);

  // Parity Wave I: the member profile screen wires the existing admin
  // actions (mute, remove, co-host/moderator promotion); nothing here
  // is rebuilt, the profile only calls the same giinApi paths as the
  // participants list buttons.
  const handleProfileSetRole = async (p: Participant, role: 'CoHost' | 'Moderator' | 'Participant') => {
    setProfileBusy(true);
    try {
      const { error } = await giinApi.setParticipantRole(meetingId, p.id, role);
      if (error) {
        triggerToast(t(role === 'Participant' ? 'room.could_not_remove_s_role' : role === 'CoHost' ? 'room.could_not_make_a_co' : 'room.could_not_make_a_moderator', { v1: p.name }));
        return;
      }
      if (role === 'CoHost') {
        setCoHostKeys(prev => { const next = new Set(prev); next.add(p.id); if (p.userId) next.add(p.userId); return next; });
        triggerToast(t('room.is_now_a_co_host', { v1: p.name }));
      } else if (role === 'Moderator') {
        setModeratorKeys(prev => { const next = new Set(prev); next.add(p.id); if (p.userId) next.add(p.userId); return next; });
        triggerToast(t('room.is_now_a_moderator_and', { v1: p.name }));
      } else {
        setCoHostKeys(prev => { const next = new Set(prev); next.delete(p.id); if (p.userId) next.delete(p.userId); return next; });
        setModeratorKeys(prev => { const next = new Set(prev); next.delete(p.id); if (p.userId) next.delete(p.userId); return next; });
        triggerToast(t('room.is_a_participant_again', { v1: p.name }));
      }
    } finally {
      setProfileBusy(false);
    }
  };

  const handleProfileMute = async (p: Participant) => {
    setProfileBusy(true);
    try {
      await giinApi.controlMeeting(meetingId, 'mute-participant', { targetUserId: p.userId || undefined, targetRowId: p.id });
    } catch (err: any) {
      triggerToast(err?.message || t('room.could_not_mute_please_try', { v1: p.name }));
    } finally {
      setProfileBusy(false);
    }
  };

  const handleProfileRemove = async (p: Participant) => {
    if (busyControlKey) return;
    setBusyControlKey(p.id);
    setProfileBusy(true);
    try {
      cleanupPeer(p.userId || p.id);
      setParticipants(prev => prev.filter(x => x.id !== p.id));
      await giinApi.controlMeeting(meetingId, 'remove-participant', { targetUserId: p.userId || undefined, targetRowId: p.id });
      loadRemovedParticipants();
      setProfileParticipant(null);
    } catch (err: any) {
      triggerToast(err?.message || t('room.could_not_remove_from_the', { v1: p.name }));
    } finally {
      setBusyControlKey(null);
      setProfileBusy(false);
    }
  };
  const [admittedKeys, setAdmittedKeys] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(`admitted_keys_${meetingId}`);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch (e) {
      return new Set();
    }
  });

  const [polls, setPolls] = useState<any[]>([]);
  const [userVotes, setUserVotes] = useState<{ [pollId: string]: number }>({});
  const [newPollQuestion, setNewPollQuestion] = useState('');
  const [newPollOptions, setNewPollOptions] = useState(['', '']);
  // Phase 1, quiz mode: the host marks one option as the correct answer.
  // Scoring is DERIVED from the votes (never stored separately): every
  // client runs the same vote logic, so all clients agree on the
  // leaderboard without a separate broadcast.
  const [newPollIsQuiz, setNewPollIsQuiz] = useState(false);
  const [newPollCorrectOption, setNewPollCorrectOption] = useState<number | null>(null);
  // Phase 6 (D3), quiz timer: the host picks how long each question
  // stays open (30, 60, 90 or 120 seconds, 60 by default). The limit
  // travels on the poll itself (launchedAt + closesAt), so every
  // client counts down the same clock and nobody needs the host's
  // screen to see the time left.
  const [newPollTimeLimit, setNewPollTimeLimit] = useState(60);
  const [quizNowMs, setQuizNowMs] = useState(() => Date.now());
  // Poll ids the host already auto-closed at time-up, so the
  // close broadcast goes out exactly once per quiz.
  const quizAutoClosedRef = useRef<Set<string>>(new Set());
  // Wave F (screenshot protection, D3 quiz mode): on by default, the
  // host changes it from the polls panel. Attempts during an open
  // quiz are recorded in the room session and shown in the polls
  // panel results and integrity section; when the quiz runs inside
  // a live interview they are also posted to the interview timeline.
  const [quizScreenshotOn, setQuizScreenshotOn] = useState(true);
  const [quizScreenshotAcked, setQuizScreenshotAcked] = useState(false);
  const [quizScreenshotAttempts, setQuizScreenshotAttempts] = useState<{ pollId: string; at: string }[]>([]);
  const [quizScreenshotNoticeAt, setQuizScreenshotNoticeAt] = useState<string | null>(null);
  // Phase C2b state. Each feature owns its server route (see
  // app/api/meetings/*); this room only holds what the UI needs.
  // Organisation badges (11), keyed by user id and participant row id.
  const [orgBadges, setOrgBadges] = useState<Record<string, string>>({});
  // Chat auto-translation (4): 'original' means no translation.
  const [chatLang, setChatLang] = useState<'original' | 'en' | 'fr' | 'rw'>('original');
  const [chatTranslationUnavailable, setChatTranslationUnavailable] = useState<string | null>(null);
  // Whispers (10) and voice notes (9), both rendered inside the chat feed.
  const [whispers, setWhispers] = useState<any[]>([]);
  const [whisperRecipient, setWhisperRecipient] = useState<string>('everyone');
  const [voiceNotes, setVoiceNotes] = useState<any[]>([]);
  // Phase 6 (D3), quiz countdown clock: ticks once a second while
  // any quiz is still open, and stops when none is, so the room does
  // not re-render every second for the whole meeting.
  useEffect(() => {
    if (!polls.some((p: any) => p.isQuiz && !p.isClosed && p.closesAt)) return;
    const id = window.setInterval(() => setQuizNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [polls]);

  // Server-run polls (8): anonymous polls live on the server, named
  // polls keep the Phase 1 broadcast flow.
  const [serverPolls, setServerPolls] = useState<any[]>([]);
  const [newPollIsAnonymous, setNewPollIsAnonymous] = useState(false);
  // Interpretation (3): the channel state, and which voice this
  // listener hears. The interpreter always hears the original room.
  const [interpretation, setInterpretation] = useState<InterpretationState | null>(null);
  const [listenMode, setListenMode] = useState<'original' | 'interpretation'>('original');
  // Phase 7 (E3): which language channel I listen to. Saved on this
  // device, so the room opens on the language I picked last time.
  const [listenLang, setListenLang] = useState<string>(() => {
    try { const saved = localStorage.getItem('giin_interpretation_lang'); return saved === 'en' || saved === 'fr' || saved === 'rw' ? saved : 'rw'; } catch (e) { return 'rw'; }
  });
  // Phase 7 (E4): the designated sign language interpreter, shared
  // by the whole room, and my own per-viewer choice to always show
  // them large. The choice is saved on this device only.
  const [signInterpreter, setSignInterpreter] = useState<SignInterpreterState | null>(null);
  const [signSpotlightAlways, setSignSpotlightAlways] = useState<boolean>(() => {
    try { return localStorage.getItem('giin_sign_spotlight') === 'on'; } catch (e) { return false; }
  });
  // Remote control (1): the live grant, the remote pointer, and the
  // click ripple the sharer sees. The grant ref is what the LiveKit
  // data handler trusts, state alone would go stale in its closure.
  const [remoteControlStatus, setRemoteControlStatus] = useState<RemoteControlStatus | null>(null);
  const [remoteCursor, setRemoteCursor] = useState<{ x: number; y: number; name: string } | null>(null);
  const [remoteClick, setRemoteClick] = useState<{ x: number; y: number; id: number } | null>(null);
  const remoteGrantRef = useRef<{ sharerKey: string; controllerKey: string } | null>(null);
  const remotePointerLastSentRef = useRef(0);
  // Shared screen chrome auto-hide (Suku, 2026-12-11): nothing may
  // block reading the shared screen. The sharing label, Stop share
  // and Ask to control show briefly, then fade away completely.
  // Moving the pointer, hovering or tapping the share brings them
  // back for a few seconds.
  const [shareChromeVisible, setShareChromeVisible] = useState(true);
  const shareChromeTimerRef = useRef<number | null>(null);
  const showShareChrome = useCallback(() => {
    setShareChromeVisible(true);
    if (shareChromeTimerRef.current) window.clearTimeout(shareChromeTimerRef.current);
    shareChromeTimerRef.current = window.setTimeout(() => setShareChromeVisible(false), 4000);
  }, []);
  useEffect(() => () => { if (shareChromeTimerRef.current) window.clearTimeout(shareChromeTimerRef.current); }, []);
  // Screen share with sound (5): the sharer's sound toggle.
  const [shareSoundOn, setShareSoundOn] = useState(true);
  const shareSoundOnRef = useRef(true);
  const screenAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  // Live tools tab inside the workspace panel (notes / docs / interpret).
  const [liveToolsTab, setLiveToolsTab] = useState<'notes' | 'docs' | 'interpret'>('notes');
  const [showLiveTools, setShowLiveTools] = useState(false);
  const interpretationRef = useRef<InterpretationState | null>(null);
  const listenModeRef = useRef<'original' | 'interpretation'>('original');
  const listenLangRef = useRef<string>(listenLang);
  useEffect(() => { interpretationRef.current = interpretation; }, [interpretation]);
  useEffect(() => { listenModeRef.current = listenMode; }, [listenMode]);
  useEffect(() => { listenLangRef.current = listenLang; }, [listenLang]);
  useEffect(() => { shareSoundOnRef.current = shareSoundOn; }, [shareSoundOn]);
  // (currentSharerKey and friends live further down, after myKey,
  // peerStates and remoteScreenStreams exist, so no TDZ trap.)
  const [videoFilter, setVideoFilter] = useState('none');

  const [isAudioEnhanced, setIsAudioEnhanced] = useState(false);
  // Ref mirror of the Studio Voice flag: mic swaps close over the flag
  // and must re-apply the chain, not silently drop it.
  useEffect(() => { isAudioEnhancedRef.current = isAudioEnhanced; }, [isAudioEnhanced]);
  // Feature 17: AI noise cleaning (RNNoise), on by default, per
  // participant: each person controls their own mic cleaning, and the
  // choice is remembered in this browser (localStorage, 'on'/'off').
  const [isNoiseSuppressionOn, setIsNoiseSuppressionOn] = useState<boolean>(() => readNoiseSuppressionPreference());
  // Ref mirror of the noise-cleaning flag: mic swaps and the join
  // funnel close over the flag and must re-apply the chain, not
  // silently drop it (same pattern as Studio Voice above).
  const isNoiseSuppressionOnRef = useRef(isNoiseSuppressionOn);
  useEffect(() => { isNoiseSuppressionOnRef.current = isNoiseSuppressionOn; }, [isNoiseSuppressionOn]);
  // idle: off, or on but no mic yet. loading: the model is starting.
  // active: the denoised track is what others hear. unavailable: the
  // model could not start on this device, the normal mic (with the
  // browser's own noise reduction) carries on, and the panel says so.
  const [noiseSuppressionStatus, setNoiseSuppressionStatus] = useState<NoiseSuppressionStatus>('idle');
  const [isStudioLightEnabled, setIsStudioLightEnabled] = useState(false);
  
  const [isMeetingLocked, setIsMeetingLocked] = useState(false);
  // Phase D (37): media end-to-end encryption for this meeting.
  const [e2eeEnabled, setE2eeEnabled] = useState(false);
  const [e2eeActive, setE2eeActive] = useState(false);
  const [e2eeWarning, setE2eeWarning] = useState('');
  // Phase 7 (E12): the in-room encryption banner is dismissible for
  // this session only; turning encryption on again shows it again.
  const [e2eeBannerDismissed, setE2eeBannerDismissed] = useState(false);
  // Phase D (38): regulars who bypass the lobby (host only).
  const [regulars, setRegulars] = useState<{ id: string; email: string; name: string | null }[]>([]);
  const [newRegularEmail, setNewRegularEmail] = useState('');
  const [newRegularName, setNewRegularName] = useState('');
  // Phase D (38): one lobby message draft per waiting guest.
  const [lobbyDrafts, setLobbyDrafts] = useState<Record<string, string>>({});
  // Phase D (46 + 39): report form on the ended screen.
  const [reportOpen, setReportOpen] = useState(false);
  // Click-outside-to-close for the toolbar menus. The meeting-info card
  // has two toggles (desktop header and mobile bar), so its boundary
  // is all three elements; the emoji and hand-raise menus wrap their
  // toggle and menu in one relative container each. The More menu
  // already closes on its own full-screen backdrop, and Live Tools is
  // a docked panel, not a menu, so neither is wired here.
  const emojiMenuRef = useClickOutside<HTMLDivElement>(() => setShowEmojiReactions(false), showEmojiReactions);
  // The Reactions toolbar button, for anchoring the emoji picker
  // above it. The picker falls back to centred when the button is
  // hidden on phones and the picker was opened from the More menu.
  const reactionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const reactionsBtnRect = reactionsBtnRef.current?.getBoundingClientRect();
  const reactionsPickerAnchored = !!reactionsBtnRect && reactionsBtnRect.width > 0;
  const reactionsPickerWidth = 384;
  const reactionsPickerLeft = reactionsBtnRect && reactionsBtnRect.width > 0
    ? Math.min(Math.max(8, reactionsBtnRect.left + reactionsBtnRect.width / 2 - reactionsPickerWidth / 2), Math.max(8, window.innerWidth - reactionsPickerWidth - 8))
    : 0;
  const reactionsPickerBottom = reactionsBtnRect && reactionsBtnRect.width > 0
    ? window.innerHeight - reactionsBtnRect.top + 8
    : 85;
  const handRaiseRef = useClickOutside<HTMLDivElement>(() => setShowHandRaiseMenu(false), showHandRaiseMenu);
  const infoCardRef = useRef<HTMLDivElement | null>(null);
  const infoToggleDesktopRef = useRef<HTMLButtonElement | null>(null);
  useClickOutsideMany([infoCardRef, infoToggleDesktopRef], () => setShowMeetingInfo(false), showMeetingInfo);
  const [reportReason, setReportReason] = useState('spam');
  const [reportDetail, setReportDetail] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [reportError, setReportError] = useState('');
  const [isScreenShareBlockedForGuests, setIsScreenShareBlockedForGuests] = useState(false);
  // Fix Round 8 (#3): screen-share feedback state, a click that opens
  // nothing must never look dead again.
  const [screenShareStarting, setScreenShareStarting] = useState(false);
  // Ref mirror of screenShareStarting: a second tap before the next
  // render must not start a second screen capture.
  const screenShareStartingRef = useRef(false);
  const [screenShareError, setScreenShareError] = useState<string | null>(null);
  // A share can end without the user stopping it: on iPhones the OS ends
  // the capture track when the broadcast is interrupted (app switch,
  // incoming call, screen lock, Control Centre). The track's onended
  // handler must tell that apart from a deliberate stop, or the share
  // silently vanishes. Set true before any deliberate stop.
  const screenShareStoppedByUserRef = useRef(false);
  const [isMuteOnEntryEnabled, setIsMuteOnEntryEnabled] = useState(false);

  const [isCaptionsEnabled, setIsCaptionsEnabled] = useState(false);
  // Phase C1 (36), caption translation: each person chooses ONE
  // caption language (or none), never all three at once. French means
  // speech is recognised in French; English or Kinyarwanda means
  // English recognition, with Kinyarwanda reached by translating the
  // English text (Kinyarwanda speech recognition is weak). Saved in
  // this browser and, for signed-in users, in their profile.
  const [captionLang, setCaptionLang] = useState<'none' | 'en' | 'fr' | 'rw'>(() => {
    try {
      const saved = localStorage.getItem('giin_caption_lang');
      return saved === 'fr' || saved === 'rw' || saved === 'none' ? saved : 'en';
    } catch (e) {
      return 'en';
    }
  });
  const [translationUnavailable, setTranslationUnavailable] = useState(false);
  const handleCaptionLangChange = (lang: 'none' | 'en' | 'fr' | 'rw') => {
    setCaptionLang(lang);
    setIsCaptionsEnabled(lang !== 'none');
    setTranslationUnavailable(false);
    try {
      localStorage.setItem('giin_caption_lang', lang);
    } catch (e) { /* the choice is best-effort in this browser */ }
    void giinApi.saveCaptionLanguage(lang);
  };
  const [transcripts, setTranscripts] = useState<{ name: string; text: string; time: string; at?: string; sourceLang?: 'en' | 'fr' }[]>([]);
  const [activeCaption, setActiveCaption] = useState<{ name: string; text: string } | null>(null);
  // Phase B (9): plain-words notice when captions cannot run in this
  // browser (never a technical error), and a ref mirror of the
  // transcript so the end-of-meeting save reads the latest lines.
  const [captionsUnavailable, setCaptionsUnavailable] = useState<string | null>(null);
  const transcriptsRef = useRef<{ name: string; text: string; time: string; at?: string }[]>([]);
  useEffect(() => { transcriptsRef.current = transcripts; }, [transcripts]);
  // Phase 6 (D1): a ref mirror of the Q and A list, so the
  // end-of-meeting save reads the latest questions.
  // Phase 7 (E9), webinar mode: the flag comes from the server route.
  // Until giinmeet_phase7_rooms_webinar.sql runs the route answers
  // NOT_CONFIGURED and the meeting is a normal meeting, never a fake
  // webinar. Speakers are the host, co-hosts and moderators (the
  // roles the room already has); everyone else is the audience.
  const [isWebinar, setIsWebinar] = useState(false);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data: any = await giinApi.getWebinarStatus(meetingId);
        if (active && data && data.ok && data.isWebinar) setIsWebinar(true);
      } catch (e) { /* normal meeting stands */ }
    })();
    return () => { active = false; };
  }, [meetingId]);

  const qaQuestionsRef = useRef<{ id: string; text: string; author: string; upvotes: number; upvotedBy: string[]; createdAt: number; answered: boolean; pinned?: boolean; anonymous?: boolean }[]>([]);
  useEffect(() => { qaQuestionsRef.current = qaQuestions; }, [qaQuestions]);
  // Phase B (10): AI summary state (generation + stored result).
  const [summaryStatus, setSummaryStatus] = useState<'idle' | 'loading' | 'done' | 'unavailable'>('idle');
  const [summaryDecisions, setSummaryDecisions] = useState<string[]>([]);
  const [summaryActionItems, setSummaryActionItems] = useState<{ text: string; owner: string }[]>([]);
  const [summaryNote, setSummaryNote] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Phase 4 (B6), pinned chat messages, shared by the whole room.
  const [pinnedChat, setPinnedChat] = useState<PinnedChatMessage[]>([]);
  // Phase 4 (B8), chat search: a word or a link, filters the feed.
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [showChatEmoji, setShowChatEmoji] = useState(false);
  const [showChatPlus, setShowChatPlus] = useState(false);
  const [showChatSettings, setShowChatSettings] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [openMsgMenuId, setOpenMsgMenuId] = useState<string | null>(null);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const anchorPopover = (e: React.MouseEvent, width: number, height: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const top = r.bottom + height + 8 <= window.innerHeight ? r.bottom + 6 : Math.max(8, r.top - height - 6);
    setPopoverPos({ top, left });
  };
  const [replyTo, setReplyTo] = useState<{ sender: string; text: string } | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);

  // Guests have no signed-in account, so they get a stable random UUID for
  // this visit. It must be a UUID: the token route registers the participant
  // by user_id, and a non-UUID guest key broke that upsert.
  const [myKey] = useState(() => currentUser?.id || crypto.randomUUID());
  // Our own meeting_participants row id (set when we joined via the
  // waiting room / host creation flow). Guests have user_id NULL in the
  // database, so this row id, not myKey, is the only reliable way to
  // identify our own row (e.g. when the host kicks us).
  const [myParticipantRowId] = useState<string | null>(() => {
    try { return localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { return null; }
  });
  // Canonical key: the ONE identity the server and LiveKit know us by.
  // Signed-in users: their user id. Guests: their participant row id
  // (the token route uses it as the LiveKit identity, and the
  // remote-control routes store it as sharer/controller key). myKey
  // for a guest is a random per-visit UUID that matches NEITHER, so
  // comparing server grant keys against myKey made remote control
  // dead whenever a guest was involved. Use this key for every
  // remote-control comparison and for naming the sharer.
  const myCanonicalKey = currentUser?.id || myParticipantRowId || myKey;
  // Removed screen: host re-invite flips our row back to Admitted.
  const [reinvited, setReinvited] = useState(false);
  useEffect(() => {
    if (endedState?.reason !== 'removed' || !myParticipantRowId) return;
    let alive = true;
    const check = async () => {
      try {
        const status = await giinApi.checkParticipantStatus(myParticipantRowId);
        if (alive && status === 'Admitted') setReinvited(true);
      } catch (e) { /* keep waiting */ }
    };
    check();
    const id = setInterval(check, 3000);
    return () => { alive = false; clearInterval(id); };
  }, [endedState?.reason, myParticipantRowId]);


  // ------------------------------------------------------------------
  // Live Interview Mode (all of this is a no-op when `interview` is
  // absent, so a normal meeting is untouched).
  // ------------------------------------------------------------------
  // The candidate's LiveKit identity is their meeting_participants row
  // id: the token route registers the candidate by that row, and the
  // interview row stores it as candidate_row_id. The lead uses it to
  // find the candidate's remote tracks for recording.
  const interviewCandidateRowId = interview?.candidateRowId || null;
  const interviewRole = interview?.role || null;
  // The LiveKit data handler closes over the first render, so the
  // interview context (which can arrive after the room connects, from
  // the for-meeting lookup) is mirrored into a ref for it to read.
  const interviewRef = useRef<InterviewRoomContext | undefined>(interview);
  useEffect(() => { interviewRef.current = interview; }, [interview]);
  const isInterviewCandidate = interviewRole === 'candidate';
  const isInterviewViewer = interviewRole === 'interviewer' || interviewRole === 'lead';
  const isInterviewLead = interviewRole === 'lead';
  // Session token for interview API calls made from this room: the
  // candidate's invite token, or the signed-in user's session token.
  const interviewSessionTokenRef = useRef<string | null>(interview?.token || null);
  useEffect(() => {
    if (interviewSessionTokenRef.current) return;
    let active = true;
    void giinApi.interviewSessionToken().then((tok) => { if (active && tok) interviewSessionTokenRef.current = tok; });
    return () => { active = false; };
  }, []);
  // Live flags received from the candidate over the LiveKit data
  // channel (and the matching question / code / control messages).
  // The feed shows newest first and is only ever rendered for
  // interviewers, never for the candidate.
  // Live flags, in the hook's shape (clientId / type / occurredAt),
  // which is what the InterviewPanel reads. Live arrivals come over
  // the data channel; the 5 second poll below merges the durable
  // timeline, so a flag is never lost when the data channel drops.
  const [interviewFlags, setInterviewFlags] = useState<InterviewFlagEvent[]>([]);
  // The question the interviewers are currently asking the candidate.
  // The panel's shape (timeLimitSeconds / startedAt): the countdown
  // reads it, the candidate banner reads it, the panel reads it.
  const [interviewCurrentQuestion, setInterviewCurrentQuestion] = useState<{ id: string; text: string; timeLimitSeconds: number | null; startedAt: number } | null>(null);
  // Ticks once a second while a question is live, so the candidate's
  // countdown moves. Pauses when there is no question.
  const [interviewQuestionNow, setInterviewQuestionNow] = useState(Date.now());
  useEffect(() => {
    if (!interviewCurrentQuestion) return;
    const id = window.setInterval(() => setInterviewQuestionNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [interviewCurrentQuestion?.id]);
  // The shared code pad content (interviewers and the candidate see the
  // same text; the candidate can edit it too, it is a shared pad).
  const [interviewCode, setInterviewCode] = useState('');
  const [interviewCodeUpdatedBy, setInterviewCodeUpdatedBy] = useState('');
  // Waiting-room message text the lead typed (shown to the candidate
  // while they wait, after being sent back).
  const [interviewWaitingMessage, setInterviewWaitingMessage] = useState('');
  // Candidate-side overlays: paused by the lead, or sent back to the
  // waiting room. The room stays mounted behind the overlay so the
  // candidate can come straight back.
  const [interviewPaused, setInterviewPaused] = useState(false);
  // How many times the candidate has left full screen (from the
  // monitor). The rejoin notice gets firmer with each exit.
  const [interviewFullscreenExits, setInterviewFullscreenExits] = useState(0);
  // Wave F (screenshot protection): on by default. The lead changes
  // it from the interview panel; the change travels over the LiveKit
  // data channel to the candidate and the other interviewers (see
  // interview-screenshot-protection below). A candidate attempt is
  // flagged through the interview monitor, so it lands in the
  // timeline, the flags feed and the integrity report.
  const [interviewScreenshotOn, setInterviewScreenshotOn] = useState(true);
  const [interviewScreenshotNoticeAt, setInterviewScreenshotNoticeAt] = useState<string | null>(null);
  const [interviewScreenshotAttempts, setInterviewScreenshotAttempts] = useState<string[]>([]);
  const [interviewSentToWaiting, setInterviewSentToWaiting] = useState(false);
  // Feedback the candidate leaves on the ended screen.
  const [interviewFeedbackRating, setInterviewFeedbackRating] = useState<number | null>(null);
  const [interviewFeedbackComment, setInterviewFeedbackComment] = useState('');
  const [interviewFeedbackSent, setInterviewFeedbackSent] = useState(false);
  // Shared code pad: whether it is open on this side, and the last
  // Run output (the output is broadcast so both sides see it).
  const [interviewCodeOpen, setInterviewCodeOpen] = useState(false);
  const [interviewCodeOutput, setInterviewCodeOutput] = useState('');
  // Candidate recording (lead only): the MediaRecorder for the
  // candidate's remote tracks, and the resulting file.
  const interviewRecorderRef = useRef<MediaRecorder | null>(null);
  // The candidate sees a clear Recording indicator while the lead
  // records them (the lead broadcasts interview-recording on the data
  // channel when they start or stop).
  const [interviewBeingRecorded, setInterviewBeingRecorded] = useState(false);
  const interviewRecordingChunksRef = useRef<Blob[]>([]);
  const [interviewRecordingOn, setInterviewRecordingOn] = useState(false);
  // Recording clock for the lead's candidate recording.
  const [interviewRecordingSeconds, setInterviewRecordingSeconds] = useState(0);
  useEffect(() => {
    if (!interviewRecordingOn) return;
    const timer = window.setInterval(() => setInterviewRecordingSeconds((v) => v + 1), 1000);
    return () => window.clearInterval(timer);
  }, [interviewRecordingOn]);
  const [interviewRecordingPath, setInterviewRecordingPath] = useState<string | null>(null);
  const [interviewRecordingError, setInterviewRecordingError] = useState('');
  // One connection drop is one flag, even though LiveKit fires both
  // Disconnected and Reconnecting for the same drop.
  const interviewConnectionLostRef = useRef(false);
  // Candidate joined (once): tells the server the candidate is in the
  // room so interviews.candidate_row_id is set and the lead can record.
  const interviewCandidateJoinedRef = useRef(false);
  useEffect(() => {
    if (!interview || !isInterviewCandidate || interviewCandidateJoinedRef.current) return;
    interviewCandidateJoinedRef.current = true;
    void (async () => {
      try {
        await giinApi.interviewPost('candidate-joined', { interviewId: interview.interviewId, token: interview.token });
      } catch (e) { /* the interview still runs, the lead sees the candidate in the room */ }
    })();
  }, [interview?.interviewId, isInterviewCandidate]);

  // Live Interview Mode: one full screen attempt when the candidate
  // joins. It may fail without a fresh user gesture (the admission tap
  // is already behind us); the rejoin notice below then offers the
  // one-tap button, which always works because the tap is the gesture.
  useEffect(() => {
    if (!interview || interview.role !== 'candidate') return;
    if (document.fullscreenElement) return;
    try {
      const el = meetingRoomRef.current;
      if (el && typeof el.requestFullscreen === 'function') {
        const p: any = el.requestFullscreen();
        if (p && typeof p.catch === 'function') p.catch(() => { /* the notice offers the button instead */ });
      }
    } catch (e) { /* the notice offers the button instead */ }
    // Runs once on mount: the interview context is fixed for this room.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mobile full screen (Suku, 2026-12-11): entering the room on a
  // phone goes immersive like a mobile app. Fullscreen is requested
  // where the browser allows it, retried on the first tap (a real
  // gesture). iPhone Safari restricts element fullscreen, there the
  // fixed 100dvh layout below is the immersive path.
  useEffect(() => {
    if (!isMobileRoom) return;
    showChrome();
    const tryFullscreen = () => {
      const el: any = meetingRoomRef.current;
      if (el && !document.fullscreenElement && typeof el.requestFullscreen === 'function') {
        try { const pr = el.requestFullscreen(); if (pr && pr.catch) pr.catch(() => {}); } catch { /* immersive layout still applies */ }
      }
    };
    tryFullscreen();
    const onTap = () => { tryFullscreen(); window.removeEventListener('pointerdown', onTap); };
    window.addEventListener('pointerdown', onTap);
    return () => {
      window.removeEventListener('pointerdown', onTap);
      if (chromeTimerRef.current) window.clearTimeout(chromeTimerRef.current);
      if (document.fullscreenElement === meetingRoomRef.current) void document.exitFullscreen().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live Interview Mode: the candidate's live monitor. Detection only,
  // never prevention: the browser cannot stop a tab switch, it can only
  // notice it and flag it. Flags go two ways at once: over the LiveKit
  // data channel to the interviewers in this room (fast), and by API
  // post to the timeline log (durable, queued offline with the original
  // times kept). The monitor is a no-op unless this room is an
  // interview and this user is the candidate.
  const interviewPublishLive = useCallback((event: InterviewFlagEvent) => {
    const room = livekitRoomRef.current;
    if (!room) return;
    try {
      const data = new TextEncoder().encode(JSON.stringify({ kind: 'interview-flag', event }));
      room.localParticipant.publishData(data, { reliable: true });
    } catch (e) { /* the API post in the hook is the durable path */ }
  }, []);
  const interviewMonitor = useInterviewMonitor({
    enabled: !!interview && isInterviewCandidate,
    interviewId: interview?.interviewId || null,
    token: interview?.token || null,
    publishLive: interviewPublishLive,
    // Phase 2 (C1): pass the live question in, so every flag the monitor
    // emits while it is live is pinned to it.
    currentQuestion: interviewCurrentQuestion ? { id: interviewCurrentQuestion.id, text: interviewCurrentQuestion.text } : null,
    onFullscreenExit: (count) => {
      // The hook already flagged the exit (live + timeline). The 2nd
      // exit shows a firmer warning on the candidate's screen and the
      // 3rd gives the interviewers a pause/end choice in their panel;
      // the interview is never ended automatically.
      setInterviewFullscreenExits(count);
    },
  });

  // Live Interview Mode: record the CANDIDATE's remote tracks (lead
  // only). This is a local capture in the lead's browser, not cloud
  // recording: there is no LiveKit recording switched on, and GiinMeet
  // does not pay for one. The candidate's LiveKit identity is their
  // participant row id, so their remote stream is
  // livekitRemoteStreams[candidateRowId]. The file is uploaded to the
  // private interview-recordings bucket when the recording stops; if
  // the upload fails, the lead's browser downloads it instead, so the
  // recording is never silently lost.
  const interviewBroadcastRecording = (on: boolean) => {
    const room = livekitRoomRef.current;
    if (!room) return;
    try {
      const data = new TextEncoder().encode(JSON.stringify({ kind: 'interview-recording', on }));
      room.localParticipant.publishData(data, { reliable: true });
    } catch (e) { /* the candidate's indicator is a courtesy, not the record */ }
  };
  const startInterviewRecording = () => {
    if (!interview || !isInterviewLead || interviewRecordingOn) return;
    setInterviewRecordingError('');
    const stream = interviewCandidateRowId ? livekitRemoteStreams[interviewCandidateRowId] : undefined;
    const liveTracks = stream ? stream.getTracks().filter((tr) => tr.readyState === 'live') : [];
    if (!stream || liveTracks.length === 0) {
      setInterviewRecordingError(t('interview.candidate_video_is_not_available_yet'));
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setInterviewRecordingError(t('interview.recording_is_not_supported_in_this_browser'));
      return;
    }
    try {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
      const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1000000 });
      interviewRecordingChunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) interviewRecordingChunksRef.current.push(e.data); };
      rec.onstop = () => {
        void (async () => {
          try {
            const blob = new Blob(interviewRecordingChunksRef.current, { type: 'video/webm' });
            if (blob.size === 0) { setInterviewRecordingError(t('interview.the_recording_is_empty')); return; }
            const uploaded = await giinApi.uploadInterviewRecording(interview.interviewId, blob);
            setInterviewRecordingPath(uploaded.path);
          } catch (e) {
            // Upload failed: save locally so the recording is not lost.
            try {
              const blob = new Blob(interviewRecordingChunksRef.current, { type: 'video/webm' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'interview-recording-' + interview.interviewId + '.webm';
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 5000);
              setInterviewRecordingError(t('interview.could_not_upload_the_recording_so_it_was_saved_to_your_downloads'));
            } catch (e2) {
              setInterviewRecordingError(t('interview.could_not_save_the_recording'));
            }
          }
        })();
      };
      rec.start(1000);
      interviewRecorderRef.current = rec;
      setInterviewRecordingOn(true);
      interviewBroadcastRecording(true);
    } catch (e) {
      setInterviewRecordingError(t('interview.recording_could_not_start'));
    }
  };
  const stopInterviewRecording = () => {
    const rec = interviewRecorderRef.current;
    if (!rec) return;
    try { if (rec.state !== 'inactive') rec.stop(); } catch (e) { /* already stopped */ }
    interviewRecorderRef.current = null;
    setInterviewRecordingOn(false);
    interviewBroadcastRecording(false);
  };

  // Live Interview Mode: timeline poll for interviewers. The live
  // feed arrives over the data channel, but a dropped channel must not
  // lose a flag: every 5 seconds the durable timeline is merged in
  // (deduped by client id, newest first, capped at 200). The candidate
  // never runs this poll and never sees the feed.
  useEffect(() => {
    if (!interview || !isInterviewViewer) return;
    let active = true;
    const poll = async () => {
      try {
        const res = await giinApi.getInterviewEvents(interview.interviewId, interview.token || undefined);
        if (!active || !Array.isArray(res?.events)) return;
        const mapped: InterviewFlagEvent[] = (res.events as any[]).map((e) => ({
          clientId: e.client_id || e.clientId || `api-${e.id || Date.now()}`,
          type: e.event_type || e.type || '',
          detail: e.detail || '',
          severity: e.severity === 'high' || e.severity === 'medium' ? e.severity : 'low',
          occurredAt: e.occurred_at || e.occurredAt || new Date().toISOString(),
          awaySeconds: typeof e.away_seconds === 'number' ? e.away_seconds : (typeof e.awaySeconds === 'number' ? e.awaySeconds : null),
          // Phase 2 (C1): carry the pinned question through, so the panel
          // can show each flag under the question that was live.
          questionId: typeof e.question_id === 'string' ? e.question_id : (typeof e.questionId === 'string' ? e.questionId : null),
          questionText: typeof e.question_text === 'string' ? e.question_text : (typeof e.questionText === 'string' ? e.questionText : null),
        }));
        setInterviewFlags((prev) => {
          const seen = new Set(prev.map((f) => f.clientId));
          const fresh = mapped.filter((f) => !seen.has(f.clientId));
          if (fresh.length === 0) return prev;
          return [...fresh, ...prev].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 200);
        });
      } catch (e) { /* the live feed keeps running; the next poll retries */ }
    };
    void poll();
    const id = window.setInterval(() => { void poll(); }, 5000);
    return () => { active = false; window.clearInterval(id); };
  }, [interview?.interviewId, isInterviewViewer]);

  // Live Interview Mode: the lead's controls, sent to the candidate
  // over the LiveKit data channel and persisted by API where there is
  // a record to keep. The candidate's room reacts in the DataReceived
  // handler above. The token for API calls is the invite token for a
  // guest interviewer, or the signed-in session token for the host.
  // Credentials for interview API calls, each in its own field: the
  // invite token for a guest interviewer, the session token for a
  // signed-in user. The route tries the session first, then the token.
  const interviewApiAuth = useCallback(async (): Promise<{ accessToken?: string; token?: string }> => {
    if (interview?.token) return { token: interview.token };
    if (interviewSessionTokenRef.current) return { accessToken: interviewSessionTokenRef.current };
    const tok = await giinApi.interviewSessionToken();
    if (tok) interviewSessionTokenRef.current = tok;
    return tok ? { accessToken: tok } : {};
  }, [interview?.token]);
  const interviewSendData = useCallback((msg: Record<string, unknown>) => {
    const room = livekitRoomRef.current;
    if (!room) return;
    try {
      room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(msg)), { reliable: true });
    } catch (e) { /* the API call is the durable path where one exists */ }
  }, []);
  // Wave F: a screenshot attempt in the live interview room. The
  // candidate's own attempts (real keys or the demo button) go
  // through the monitor, so they are published live to the
  // interviewers and posted to the durable timeline with the exact
  // time. The notice time is kept here for the blocked notice.
  const handleInterviewScreenshotAttempt = useCallback(() => {
    if (!interviewScreenshotOn) return;
    const at = new Date().toISOString();
    setInterviewScreenshotNoticeAt(at);
    setInterviewScreenshotAttempts((prev) => [at, ...prev].slice(0, 50));
    interviewMonitor.reportScreenshotAttempt();
  }, [interviewScreenshotOn, interviewMonitor]);

  // Wave F: the lead turns screenshot protection on or off. The room
  // state changes at once here and the change is broadcast to the
  // candidate and the other interviewers on the data channel.
  const interviewSetScreenshotProtection = useCallback((on: boolean) => {
    if (!interview || !isInterviewLead) return;
    setInterviewScreenshotOn(on);
    interviewSendData({ kind: 'interview-screenshot-protection', on });
  }, [interview, isInterviewLead, interviewSendData]);

  // Wave F: a screenshot attempt during an open D3 quiz. Recorded in
  // the room session with the exact time and the quiz it happened in,
  // shown in the polls panel results and integrity section. When the
  // quiz runs inside a live interview, the attempt is also posted to
  // the interview timeline, so it lands in the integrity report.
  const handleQuizScreenshotAttempt = useCallback((pollId: string | null) => {
    if (!quizScreenshotOn) return;
    const at = new Date().toISOString();
    setQuizScreenshotNoticeAt(at);
    setQuizScreenshotAttempts((prev) => [{ pollId: pollId || '', at }, ...prev].slice(0, 50));
    if (interview?.interviewId && interview?.token) {
      void fetch('/api/interviews/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          interviewId: interview.interviewId,
          token: interview.token,
          events: [{
            clientId: `quiz-shot-${Date.now()}-${Math.floor(Math.random() * 1000000)}`,
            type: 'screenshot-attempt',
            detail: 'Screenshot attempt blocked during a quiz',
            severity: 'high',
            occurredAt: at,
            awaySeconds: null,
            questionId: null,
          }],
        }),
      }).catch(() => { /* the room session record above still stands */ });
    }
  }, [quizScreenshotOn, interview?.interviewId, interview?.token]);

  // Wave F: the quiz the key watch and the demo button attach to.
  // closesAt is epoch milliseconds on the poll itself, so this
  // matches the quiz timer without touching the helper defined
  // further down this file.
  const openQuizForProtection = polls.find((p: any) => p.isQuiz && !p.isClosed && (!p.closesAt || p.closesAt > quizNowMs));

  // Wave F: key watch, active only while protected. Interview keys
  // are watched for the candidate only; quiz keys are watched for
  // anyone in the room while a quiz is open.
  useScreenshotAttemptDetection(!!interview && isInterviewCandidate && interviewScreenshotOn, handleInterviewScreenshotAttempt);
  useScreenshotAttemptDetection(!!openQuizForProtection && quizScreenshotOn, () => handleQuizScreenshotAttempt(openQuizForProtection ? openQuizForProtection.id : null));

  const interviewPause = (paused: boolean) => {
    if (!interview || !isInterviewLead) return;
    setInterviewPaused(paused);
    interviewSendData({ kind: paused ? 'interview-pause' : 'interview-resume' });
    void (async () => {
      const auth = await interviewApiAuth();
      try { await giinApi.interviewPost('pause', { interviewId: interview.interviewId, paused, ...auth }); } catch (e) { /* the room state already changed; the API retry is the panel's */ }
    })();
  };
  const saveInterviewTranscript = async () => {
    if (!interview) return;
    const lines = transcriptsRef.current;
    if (lines.length === 0) return;
    try {
      const auth = await interviewApiAuth();
      await giinApi.interviewPost('transcript-save', { interviewId: interview.interviewId, lines, ...auth });
    } catch (e) { /* the report still works without a transcript */ }
  };
  const interviewEnd = () => {
    if (!interview || !isInterviewLead) return;
    void saveInterviewTranscript();
    // The candidate is told first (live data channel), then the end is
    // persisted, and only then does the lead leave: leaving unmounts
    // the room, so an un-awaited API call might never land and the
    // interview would stay 'live' in the database.
    interviewSendData({ kind: 'interview-end' });
    void (async () => {
      const auth = await interviewApiAuth();
      try { await giinApi.interviewPost('end', { interviewId: interview.interviewId, ...auth }); } catch (e) { /* the candidate already left; the report still lists the interview */ }
      // The lead leaves too: the interview is over. Ending the meeting
      // for everyone is the host's act and stays with onEndMeeting.
      onEndMeeting();
    })();
  };
  const interviewSendToWaiting = () => {
    if (!interview || !isInterviewLead) return;
    if (interviewSentToWaiting) {
      setInterviewSentToWaiting(false);
      interviewSendData({ kind: 'interview-return-to-room' });
    } else {
      setInterviewSentToWaiting(true);
      interviewSendData({ kind: 'interview-send-to-waiting', message: interviewWaitingMessage || undefined });
    }
  };
  const interviewMuteCandidate = () => {
    if (!interview || !isInterviewLead) return;
    interviewSendData({ kind: 'interview-mute-request' });
  };
  const interviewAskQuestion = (q: { id: string; question_text: string; time_limit_seconds?: number | null }) => {
    if (!interview) return;
    const asked = { id: q.id, text: q.question_text, timeLimitSeconds: q.time_limit_seconds ?? null, startedAt: Date.now() };
    setInterviewCurrentQuestion(asked);
    interviewSendData({ kind: 'interview-question', question: { id: asked.id, text: asked.text, time_limit_seconds: asked.timeLimitSeconds, asked_at: new Date(asked.startedAt).toISOString() } });
    void (async () => {
      const auth = await interviewApiAuth();
      try { await giinApi.interviewPost('ask-question', { interviewId: interview.interviewId, questionId: q.id, ...auth }); } catch (e) { /* the question still shows; the timeline retry is the panel's */ }
    })();
  };
  const interviewCodeChange = (v: string) => {
    setInterviewCode(v);
    interviewSendData({ kind: 'interview-code', code: v, by: currentUser?.name || '' });
  };
  const interviewToggleCode = (open: boolean) => {
    setInterviewCodeOpen(open);
    interviewSendData({ kind: 'interview-code-open', open });
  };
  const interviewRunCode = () => {
    // v1 code pad: run the shared text as JavaScript in this browser
    // and show what it prints. The code is the interviewer's or the
    // candidate's own typing, never a stranger's, and it runs only in
    // this tab, nowhere else. console.log lines and the return value
    // are captured; errors are shown as errors, never swallowed.
    const lines: string[] = [];
    try {
      const log = (...args: unknown[]) => { lines.push(args.map((a) => { try { return typeof a === 'string' ? a : JSON.stringify(a); } catch (e) { return String(a); } }).join(' ')); };
      const fn = new Function('console', `"use strict";
${interviewCode}`);
      const returned = fn({ log });
      if (typeof returned !== 'undefined') lines.push(`=> ${(() => { try { return JSON.stringify(returned); } catch (e) { return String(returned); } })()}`);
      const output = lines.length > 0 ? lines.join('\n') : t('interview.code_ran_with_no_output');
      setInterviewCodeOutput(output);
      interviewSendData({ kind: 'interview-code-output', output });
    } catch (e: any) {
      const output = `Error: ${e?.message || 'The code could not run.'}`;
      setInterviewCodeOutput(output);
      interviewSendData({ kind: 'interview-code-output', output });
    }
  };
  const interviewSendWaitingMessage = (message: string) => {
    setInterviewWaitingMessage(message);
    interviewSendData({ kind: 'interview-waiting-message', message });
  };
  // Co-host / moderator keys (user ids and participant row ids) granted
  // by the host. Derived AFTER myKey/myParticipantRowId exist (TDZ:
  // these consts are read during render, so they must sit below those
  // declarations).
  const [coHostKeys, setCoHostKeys] = useState<Set<string>>(new Set());
  const [moderatorKeys, setModeratorKeys] = useState<Set<string>>(new Set());
  const isCoHost =
    livekitRole === 'COHOST' ||
    coHostKeys.has(myKey) ||
    (myParticipantRowId ? coHostKeys.has(myParticipantRowId) : false);
  const isModerator =
    livekitRole === 'MODERATOR' ||
    moderatorKeys.has(myKey) ||
    (myParticipantRowId ? moderatorKeys.has(myParticipantRowId) : false);
  // Phase 3 (Feature 2), role split:
  //   - canModerate (host, co-host, moderator): mute, remove, manage
  //     breakout rooms, mark Q&A answered.
  //   - canAdmit (host, co-host only): admit / decline from the waiting
  //     room. A moderator cannot admit people, the admit route enforces
  //     it server-side (it matches role 'CoHost' exactly).
  //   - Ending the meeting, locking it, transferring the host role and
  //     changing room settings stay host-only.
  const canModerate = !!isAdmin || isCoHost || isModerator;
  const myDelegation = delegations[myKey] || (myParticipantRowId ? delegations[myParticipantRowId] : undefined);
  // Host permission matrix, live: host toggles apply within 10s.
  const [myPerms, setMyPerms] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    let active = true;
    const load = async () => { const r = await fetchMyPerms(meetingId); if (active && r) setMyPerms(r.myPerms); };
    void load();
    const iv = setInterval(load, 10000);
    return () => { active = false; clearInterval(iv); };
  }, [meetingId]);
  const perm = (key: string, fallback: boolean) => !!isAdmin || (myPerms ? !!myPerms[key] : fallback);
  const canControlStage = perm('bringOnStage', isCoHost) || !!myDelegation?.stage;
  // Phase 7 (E9): the audience is everyone in a webinar who is not a
  // speaker. The audience watches the stage, asks in Q&A and votes in
  // polls (both already in the room); their mic and camera stay off.
  const isAudience = isWebinar && !canModerate && !isHost;
  const isStageRole = (role?: string | null): boolean =>
    ['host', 'admin', 'cohost', 'moderator'].includes((role || '').toLowerCase().replace(/[-_\s]/g, ''));
  const canAdmit = perm('admit', isCoHost || isModerator);
  // Phase 1 (item 4): live mirror of canAdmit for the long-lived
  // signalling effect, which closes over mount-time values (same
  // pattern as isAdminRef above). A co-host granted mid-meeting
  // must start receiving waiting-room announcements at once.
  const canAdmitRef = useRef(canAdmit);
  useEffect(() => { canAdmitRef.current = canAdmit; }, [canAdmit]);
  const pcsRef = useRef<{ [peerKey: string]: RTCPeerConnection }>({});
  const initPeerConnectionRef = useRef<((peerKey: string, forceAudioOnly?: boolean) => void) | null>(null);
  const makingOfferRef = useRef<{ [peerKey: string]: boolean }>({});
  const pcCandidatesRef = useRef<{ [peerKey: string]: any[] }>({});
  const [remoteStreams, setRemoteStreams] = useState<{ [peerKey: string]: MediaStream }>({});
  
  
  const [aiSummary, setAiSummary] = useState<string>('');
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [isSummaryTabActive, setIsSummaryTabActive] = useState(false);

  const [isSpatialAudioEnabled, setIsSpatialAudioEnabled] = useState(() => localStorage.getItem('giin_spatial_audio') === 'true');
  const spatialAudioNodesRef = useRef<{ [peerKey: string]: { source: MediaStreamAudioSourceNode; panner: StereoPannerNode } }>({});
  const spatialAudioCtxRef = useRef<AudioContext | null>(null);

  const [peerStates, setPeerStates] = useState<{ 
    [peerKey: string]: { 
      name: string; 
      isVideoOn: boolean; 
      isMuted: boolean; 
      isScreenSharing: boolean;
      screenTrackId?: string | null;
      isSpeaking: boolean;
      latency?: number; 
      videoFilter?: string;
      isStudioLightEnabled?: boolean;
      isReconnecting?: boolean;
      avatarUrl?: string;
    } 
  }>({});

  // Ref mirrors for the long-lived signalling handlers: ontrack and the
  // media-state / presence handlers close over stale state, so they read
  // peer state and remote streams through these refs instead.
  const peerStatesRef = useRef(peerStates);
  const remoteStreamsRef = useRef(remoteStreams);
  useEffect(() => { peerStatesRef.current = peerStates; }, [peerStates]);
  // Phase 3 (A6): track the active speaker from the audio levels the
  // room already measures (local isSpeaking plus each remote peer's
  // isSpeaking, which the speaking detector sets from mic volume).
  // The last speaker is kept, so silence holds the big card instead of
  // dropping it. A manual pin or host spotlight always wins: this key
  // is only consulted when neither is set (see the spotlight
  // computation in the stage render).
  useEffect(() => {
    const remoteKeys = participants
      .filter(p => (p.userId || p.id) !== myKey)
      .map(p => p.userId || p.id);
    const current: string | null = (isSpeaking && !isMuted)
      ? 'local'
      : (remoteKeys.find(k => peerStates[k]?.isSpeaking && !peerStates[k]?.isMuted) || null);
    if (current) {
      setAutoSpotlightKey(prev => (prev === current ? prev : current));
      return;
    }
    // Nobody speaking: drop a speaker who has left, keep the rest.
    setAutoSpotlightKey(prev => {
      if (!prev) return prev;
      if (prev === 'local') return prev;
      return remoteKeys.includes(prev) ? prev : null;
    });
  }, [isSpeaking, isMuted, peerStates, participants, myKey]);


  // Phase C1 (34), speaking time: who spoke, and who never got a turn.
  // A 1-second tick adds one second for every person whose speaking
  // indicator is on (self + remote peers). Only totals leave the
  // browser: the host flushes them to Supabase when the meeting ends.
  // Muted speakers never count (their indicator is off while muted).
  const speakSecondsRef = useRef<Record<string, { name: string; seconds: number }>>({});
  const isSpeakingRef = useRef(false);
  useEffect(() => { isSpeakingRef.current = isSpeaking; }, [isSpeaking]);
  useEffect(() => {
    const tick = setInterval(() => {
      try {
        if (isSpeakingRef.current && !isMutedRef.current) {
          const k = myKey;
          const cur = speakSecondsRef.current[k] || { name: currentUser?.name || 'You', seconds: 0 };
          speakSecondsRef.current[k] = { name: cur.name, seconds: cur.seconds + 1 };
        }
        Object.entries(peerStatesRef.current).forEach(([key, ps]) => {
          if (ps.isSpeaking && !ps.isMuted) {
            const cur = speakSecondsRef.current[key] || { name: ps.name, seconds: 0 };
            speakSecondsRef.current[key] = { name: ps.name || cur.name, seconds: cur.seconds + 1 };
          }
        });
      } catch (e) { /* speaking time is best-effort */ }
    }, 1000);
    return () => clearInterval(tick);
  }, [myKey]);
  useEffect(() => { remoteStreamsRef.current = remoteStreams; }, [remoteStreams]);

  const [selectedCamera, setSelectedCamera] = useState(() => localStorage.getItem('giin_selected_camera') || '');
  const [selectedMic, setSelectedMic] = useState(() => localStorage.getItem('giin_selected_mic') || '');
  const [selectedSpeaker, setSelectedSpeaker] = useState(() => localStorage.getItem('giin_selected_speaker') || '');
  // Device pickers on the mute / video buttons (Zoom / Meet pattern):
  // which picker is open, and the live device list behind it.
  const [deviceMenu, setDeviceMenu] = useState<'audio' | 'video' | 'speaker' | null>(null);
  // Where the open picker is anchored: the chevron button that opened
  // it, so the menu sits above its own button instead of floating in
  // the middle of the video. Cleared with the menu.
  const [deviceMenuAnchor, setDeviceMenuAnchor] = useState<{ left: number; top: number } | null>(null);
  const [deviceList, setDeviceList] = useState<MediaDeviceInfo[]>([]);

  // A resize (rotation, keyboard, window change) would leave an open
  // picker floating over the wrong place, so close it and let the user
  // reopen it on the button it belongs to. The emoji picker closes
  // with the device pickers.
  useEffect(() => {
    if (!deviceMenu && !showEmojiReactions) return;
    const close = () => { setDeviceMenu(null); setDeviceMenuAnchor(null); setShowEmojiReactions(false); };
    window.addEventListener('resize', close);
    window.addEventListener('orientationchange', close);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('orientationchange', close);
    };
  }, [deviceMenu, showEmojiReactions]);

  // Open the mic / camera / speaker picker anchored to the
  // chevron that was tapped, or close it when it is already open.
  const toggleDeviceMenu = (which: 'audio' | 'video' | 'speaker', e: { currentTarget: HTMLButtonElement }) => {
    if (deviceMenu === which) {
      setDeviceMenu(null);
      setDeviceMenuAnchor(null);
      return;
    }
    void refreshDevices();
    const rect = e.currentTarget.getBoundingClientRect();
    setDeviceMenuAnchor({ left: rect.left, top: rect.top });
    setDeviceMenu(which);
  };
  const refreshDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setDeviceList(devices);
    } catch (e) { /* the device list stays as it was */ }
  }, []);
  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return;
    navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
    return () => navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
  }, [refreshDevices]);
  const [isDeviceModalOpen, setIsDeviceModalOpen] = useState(false);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // Fix Round 8 (#10): a control call (kick) in flight. The button is
  // disabled while its request runs, so a second click cannot stack
  // another request on a degraded connection.
  const [busyControlKey, setBusyControlKey] = useState<string | null>(null);
  // Phase A (3): this notice is ONLY for genuine join failures (room
  // full, not admitted, meeting ended/locked, link expired, breakout
  // join failure). It is never set for a transient drop or a
  // peer-to-peer fallback, reconnects happen quietly in the
  // background, and the only visible sign is the small toolbar dot.
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  // Not admitted yet: waiting screen only, no cards, chat or media,
  // until the host admits and a token is granted (Suku, 2026-12-11).
  const [admissionBlocked, setAdmissionBlocked] = useState(false);
  const [admissionRetry, setAdmissionRetry] = useState(0);
  useEffect(() => {
    if (!admissionBlocked) return;
    const id = window.setInterval(() => setAdmissionRetry(v => v + 1), 4000);
    return () => window.clearInterval(id);
  }, [admissionBlocked]);
  // Last-seen heartbeat for the 3 minute rejoin grace.
  useEffect(() => {
    if (admissionBlocked) return;
    const id = window.setInterval(() => {
      try {
        const rowId = localStorage.getItem(`giin_participant_row_${meetingId}`) || undefined;
        void giinApi.touchMeetingPresence(meetingId, rowId);
      } catch (e) { /* best-effort */ }
    }, 60000);
    return () => window.clearInterval(id);
  }, [admissionBlocked, meetingId]);
  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Timed-agenda start/end alerts, ADMIN ONLY. Every 20s the admin's
  // client checks the timed agenda items: when an item STARTS it shows
  // a small toast (t('room.now_on')); when an item ENDS it shows a toast
  // AND the short end popup ("That part has ended"), so the admin
  // knows to move to the next part. Nobody else sees either one, the
  // check runs only when isAdmin, and the toast/popup are local state.
  // Fired keys include the time, so editing an item's times re-arms
  // it. An item that already ended BEFORE the admin joined this
  // session gets no end alert (it ended before they were here).
  useEffect(() => {
    if (!isAdmin) return;
    const checkAgendaAlerts = () => {
      const now = Date.now();
      for (const item of agendaItemsRef.current) {
        if (!item.startTime || !item.endTime) continue;
        const start = agendaTimeToDate(item.startTime);
        const end = agendaTimeToDate(item.endTime);
        if (!start || !end) continue;
        const range = `${formatAgendaTime(item.startTime)} to ${formatAgendaTime(item.endTime)}`;
        const startKey = `start:${item.id}:${item.startTime}`;
        const endKey = `end:${item.id}:${item.endTime}`;
        if (!agendaAlertsFiredRef.current.has(startKey) && now >= start.getTime() && now < end.getTime()) {
          agendaAlertsFiredRef.current.add(startKey);
          triggerToast(t('room.now_on', { v1: item.text, v2: range }));
        }
        if (!agendaAlertsFiredRef.current.has(endKey) && now >= end.getTime() && end.getTime() >= roomJoinedAtRef.current) {
          agendaAlertsFiredRef.current.add(endKey);
          triggerToast(t('room.has_ended_time_to', { v1: item.text }));
          setAgendaEndPopup({ id: item.id, text: item.text, endLabel: formatAgendaTime(item.endTime) });
        }
      }
    };
    checkAgendaAlerts();
    const timer = setInterval(checkAgendaAlerts, 20000);
    return () => clearInterval(timer);
  }, [isAdmin]);


  const participantsRef = useRef<Participant[]>([]);
  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  // --------------------------------------------------------------------

  const handleMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    setIsDragging(true);
    dragStart.current = { x: e.clientX - position.x, y: e.clientY - position.y };
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      let newX = e.clientX - dragStart.current.x;
      let newY = e.clientY - dragStart.current.y;
      
      newX = Math.max(10, Math.min(window.innerWidth - 340, newX));
      newY = Math.max(10, Math.min(window.innerHeight - 200, newY));
      
      setPosition({ x: newX, y: newY });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // Picture-in-Picture API helper
  const handleTogglePictureInPicture = async () => {
    try {
      const videoEl = document.querySelector('.remote-video-feed') as HTMLVideoElement || document.querySelector('video') as HTMLVideoElement;
      if (!videoEl) {
        alert(t('room.no_active_video_stream_found'));
        return;
      }
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await videoEl.requestPictureInPicture();
      }
    } catch (error) {
      console.warn('Picture-in-Picture API failed:', error);
    }
  };

  // Relocated states to consolidated top block

  // Connect to LiveKit SFU Engine
  // Way back from P2P: once LiveKit fails the session is stuck on the
  // peer-to-peer mesh (the connect effect early-returns unless the engine
  // is LIVEKIT). The join-error card offers this retry; it re-runs the
  // connect effect, which fetches a fresh token, so a fixed server is
  // picked up without rejoining the meeting.
  const handleRetryLiveKit = () => {
    // Fix Round 8 (#8): silent retry, no toast. The toolbar dot
    // shows whether the room is back on the video server.
    setConnectionNotice(null);
    setEngineType('LIVEKIT');
    setLivekitReconnectNonce(n => n + 1);
  };

  // Fix Round 8 (Evidence 1): the P2P fallback is a bridge, not a
  // destination. While the room is on P2P, silently retry LiveKit
  // once a minute (at most 5 times a session) and once when the
  // browser reports it is back online. A retry that lands returns
  // the room to LiveKit with no message; a retry that fails stays
  // on P2P just as quietly.
  useEffect(() => {
    if (engineType !== 'P2P' || endedRef.current) return;
    const tryLiveKitAgain = () => {
      if (endedRef.current) return;
      if (p2pLivekitRetriesRef.current >= 5) return;
      p2pLivekitRetriesRef.current += 1;
      setEngineType('LIVEKIT');
      setLivekitReconnectNonce(n => n + 1);
    };
    const onOnline = () => { tryLiveKitAgain(); };
    window.addEventListener('online', onOnline);
    const timer = setInterval(tryLiveKitAgain, 60000);
    return () => {
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
    };
  }, [engineType]);

  // --- Fix Round 5: video-stability helpers ------------------------------
  // Keep the LiveKit membership set in sync.
  const markLivekitParticipant = (peerKey: string, present: boolean) => {
    setLivekitParticipantIds(prev => {
      const next = new Set(prev);
      if (present) next.add(peerKey); else next.delete(peerKey);
      return next;
    });
  };

  // Record / forget one remote LiveKit publication. Camera publications
  // are what make "Connecting..." honest; anything else is camera-off.
  const noteLivekitPublication = (publication: any, peerKey: string) => {
    if (!publication || !peerKey) return;
    livekitPublicationsRef.current[`${peerKey}:${publication.trackSid}`] = publication;
    if (publication.kind === 'video' && publication.source === Track.Source.Camera) {
      setLivekitCameraPubs(prev => (prev[peerKey] ? prev : { ...prev, [peerKey]: true }));
      if (publication.isMuted) setLivekitVideoMuted(prev => ({ ...prev, [peerKey]: true }));
    }
  };
  const forgetLivekitPublication = (publication: any, peerKey: string) => {
    if (!publication || !peerKey) return;
    delete livekitPublicationsRef.current[`${peerKey}:${publication.trackSid}`];
    if (publication.kind === 'video' && publication.source === Track.Source.Camera) {
      setLivekitCameraPubs(prev => {
        if (!prev[peerKey]) return prev;
        const next = { ...prev };
        delete next[peerKey];
        return next;
      });
      setLivekitVideoMuted(prev => {
        if (!prev[peerKey]) return prev;
        const next = { ...prev };
        delete next[peerKey];
        return next;
      });
    }
  };

  // Drop a LiveKit remote peer's streams entirely (leave / disconnect),
  // so no tile keeps showing a dead or empty stream as video.
  const clearLivekitPeerStreams = (peerKey: string) => {
    setLivekitRemoteStreams(prev => {
      if (!prev[peerKey]) return prev;
      const next = { ...prev };
      delete next[peerKey];
      return next;
    });
    setRemoteScreenStreams(prev => {
      if (!prev[peerKey]) return prev;
      const next = { ...prev };
      delete next[peerKey];
      return next;
    });
  };

  // Resume any <video> element in the room that the browser paused
  // (backgrounded tab, autoplay policy). Harmless on elements already playing.
  const resumeVideoElements = () => {
    try {
      const root = meetingRoomRef.current || document;
      root.querySelectorAll('video').forEach((el: any) => {
        if (el.srcObject && el.paused) el.play().catch(() => {});
      });
    } catch (e) { /* video resume is best-effort */ }
  };

  // Attach the liveness handler to a freshly acquired local camera track.
  // An ended camera used to stay "on" forever (enabling an ended track
  // does nothing), now it triggers a reacquisition instead of a black tile.
  const attachLocalCameraTrack = (track: MediaStreamTrack) => {
    localVideoTrackRef.current = track;
    setLocalCameraLive(track.readyState === 'live');
    track.onended = () => {
      // Only the CURRENT track may trigger a reacquire: stopping a
      // superseded track (camera switch, unmount) must not spin up a
      // new camera.
      if (localVideoTrackRef.current !== track) return;
      setLocalCameraLive(false);
      if (isVideoOnRef.current) void reacquireLocalCamera('track-ended');
    };
  };

  // Re-acquire the local camera after it ended / went missing, with
  // backoff and a hard stop so a dead camera cannot spin getUserMedia
  // forever. On final failure the camera is honestly OFF (avatar + toast),
  // never a black tile.
  const reacquireLocalCamera = async (reason: string) => {
    const guard = localCameraRecoverRef.current;
    if (!isVideoOnRef.current || guard.inFlight) return;
    const now = Date.now();
    if (now - guard.lastAt < 1000) return; // backoff: at most one attempt/sec
    if (guard.attempts >= 3) {
      setIsVideoOn(false);
      setLocalCameraRecovering(false);
      triggerToast(t('room.your_camera_stopped_and_could'));
      return;
    }
    guard.inFlight = true;
    guard.attempts += 1;
    guard.lastAt = now;
    setLocalCameraRecovering(true);
    try {
      const savedCam = localStorage.getItem('giin_selected_camera');
      const videoStream = await navigator.mediaDevices.getUserMedia({
        video: savedCam ? { deviceId: { exact: savedCam }, width: { ideal: 1280 }, height: { ideal: 720 } } : { width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      const videoTrack = videoStream.getVideoTracks()[0];
      if (!videoTrack) throw new Error(t('room.no_video_track_acquired'));
      const oldTrack = localVideoTrackRef.current;
      if (oldTrack && oldTrack !== videoTrack && oldTrack.readyState !== 'live') {
        try { oldTrack.stop(); } catch (e) {}
      }
      videoTrack.enabled = true;
      attachLocalCameraTrack(videoTrack);
      setStream(prev => {
        const newStream = prev || new MediaStream();
        newStream.getVideoTracks().forEach(t => newStream.removeTrack(t));
        newStream.addTrack(videoTrack);
        return newStream;
      });
      Object.values(pcsRef.current).forEach(pc => {
        const videoSender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
        if (videoSender) videoSender.replaceTrack(videoTrack).catch(() => {});
      });
      await publishLiveKitTrack(videoTrack, Track.Source.Camera);
      guard.attempts = 0;
      setLocalCameraRecovering(false);
      resumeVideoElements();
    } catch (err) {
      console.warn('[LiveKit] Camera reacquire failed (' + reason + '):', err);
      setLocalCameraRecovering(false);
      // Next watchdog tick / toggle retries (backed off); after 3
      // attempts the guard above turns the camera honestly off.
    } finally {
      guard.inFlight = false;
    }
  };

  // One honest tile state for a remote peer, used by the grid and the
  // direct-call view alike. A tile shows live video ONLY when a live
  // video track is actually flowing; "Connecting..." ONLY while a camera
  // publication exists but its frames have not arrived yet (or the P2P
  // handshake is still in flight). Everyone else is "Camera Off" ,
  // including a participant who never publishes any track at all.
  const getRemoteTileState = (peerKey: string) => {
    const livekitStream = livekitRemoteStreams[peerKey];
    const p2pStream = remoteStreams[peerKey];
    const activeStreamObj = livekitStream || p2pStream;
    const liveVideoTracks = activeStreamObj
      ? activeStreamObj.getVideoTracks().filter((t: MediaStreamTrack) => t.readyState === 'live')
      : [];
    const hasLiveVideo = liveVideoTracks.length > 0;
    const ps = peerStates[peerKey];
    const peerStateKnown = !!ps;
    const signalledVideoOff = peerStateKnown && ps.isVideoOn === false;
    const videoMuted = !!livekitVideoMuted[peerKey];
    const hasCameraPub = !!livekitCameraPubs[peerKey];
    const isPresent = livekitParticipantIds.has(peerKey) || activePeerKeys.includes(peerKey) || peerStateKnown;
    const p2pConnecting = engineType !== 'LIVEKIT' && activePeerKeys.includes(peerKey) && !activeStreamObj;
    const connecting = (hasCameraPub && !hasLiveVideo) || p2pConnecting;
    const showVideo = hasLiveVideo && !videoMuted && !signalledVideoOff;
    return { activeStreamObj, hasLiveVideo, showVideo, connecting, isPresent, hasCameraPub };
  };

  // Phase 3 (A11): pop-out video window. A separate browser window
  // that shows live meeting video while the user works in other
  // windows. It is NOT a second join: the token route derives the
  // LiveKit identity from the session / participant row, so a second
  // join would take the same identity and push the main window out
  // of the room. Instead the pop-out reuses the MediaStreams this
  // window already receives (remote streams, or the local camera),
  // attached to a <video> element in the pop-out window's document.
  // Same-origin windows can share a MediaStream object, so the
  // video in the pop-out is the live stream, not a screenshot.
  // Audio stays in the main window on purpose (muted in the pop-out),
  // so there is no echo and no double audio. Closing the meeting
  // (or this tab) closes the pop-out too, because the streams live here.
  const popoutWindowRef = useRef<Window | null>(null);
  const popoutVideoRef = useRef<HTMLVideoElement | null>(null);
  const popoutLabelRef = useRef<HTMLDivElement | null>(null);
  const [isPopoutOpen, setIsPopoutOpen] = useState(false);

  const syncPopoutVideo = () => {
    const win = popoutWindowRef.current;
    const videoEl = popoutVideoRef.current;
    if (!win || win.closed || !videoEl) return;
    const remoteKeys = participants
      .filter(p => (p.userId || p.id) !== myKey)
      .map(p => p.userId || p.id);
    const speakingKey = remoteKeys.find(k => peerStates[k]?.isSpeaking && !peerStates[k]?.isMuted && getRemoteTileState(k).showVideo);
    const liveKey = speakingKey || remoteKeys.find(k => getRemoteTileState(k).showVideo) || null;
    let nextStream: MediaStream | null = null;
    let nextName = '';
    if (liveKey) {
      nextStream = getRemoteTileState(liveKey).activeStreamObj || null;
      nextName = peerStates[liveKey]?.name || participants.find(p => (p.userId || p.id) === liveKey)?.name || 'Participant';
    } else if (stream && isVideoOn) {
      nextStream = stream;
      nextName = currentUser?.name || t('room.you');
    }
    if (videoEl.srcObject !== nextStream) {
      videoEl.srcObject = nextStream;
      if (nextStream) videoEl.play().catch(() => { /* autoplay is best effort */ });
    }
    if (popoutLabelRef.current) {
      popoutLabelRef.current.textContent = nextStream ? nextName : t('room.pop_out_no_video');
    }
  };

  const handleTogglePopOutWindow = () => {
    const existing = popoutWindowRef.current;
    if (existing && !existing.closed) {
      existing.close();
      popoutWindowRef.current = null;
      popoutVideoRef.current = null;
      popoutLabelRef.current = null;
      setIsPopoutOpen(false);
      return;
    }
    const win = window.open('', 'giinmeet-popout', 'width=720,height=480,menubar=no,toolbar=no,location=no,status=no,resizable=yes');
    if (!win) {
      triggerToast(t('room.pop_out_blocked'));
      return;
    }
    popoutWindowRef.current = win;
    win.document.title = t('room.pop_out_window_title');
    win.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#07090E;color:#fff;font-family:system-ui,sans-serif} .wrap{display:flex;flex-direction:column;height:100%} video{flex:1;width:100%;min-height:0;background:#111827;object-fit:contain} .bar{display:flex;align-items:center;gap:8px;padding:10px 14px;background:#0B0F19;border-top:1px solid #1E293B;font-size:14px;font-weight:700} .note{padding:8px 14px 12px;font-size:12px;color:#94A3B8;background:#0B0F19}</style></head><body><div class="wrap"><video id="giinmeet-popout-video" autoplay playsinline muted></video><div class="bar" id="giinmeet-popout-label"></div><div class="note" id="giinmeet-popout-note"></div></div></body></html>');
    win.document.close();
    popoutVideoRef.current = win.document.getElementById('giinmeet-popout-video') as HTMLVideoElement | null;
    popoutLabelRef.current = win.document.getElementById('giinmeet-popout-label') as HTMLDivElement | null;
    const noteEl = win.document.getElementById('giinmeet-popout-note');
    if (noteEl) noteEl.textContent = t('room.pop_out_video_only_note');
    setIsPopoutOpen(true);
    syncPopoutVideo();
    const watchClosed = window.setInterval(() => {
      if (win.closed) {
        window.clearInterval(watchClosed);
        popoutWindowRef.current = null;
        popoutVideoRef.current = null;
        popoutLabelRef.current = null;
        setIsPopoutOpen(false);
      }
    }, 1000);
  };

  // Phase 3 (A11): follow the active speaker (or the first live
  // video, or your own camera) into the pop-out window.
  useEffect(() => {
    if (isPopoutOpen) syncPopoutVideo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPopoutOpen, livekitRemoteStreams, remoteStreams, stream, peerStates, participants]);

  // Phase 3 (A11): the pop-out shows streams owned by this tab, so
  // it closes with the meeting instead of playing a dead window.
  useEffect(() => {
    return () => {
      const win = popoutWindowRef.current;
      if (win && !win.closed) win.close();
    };
  }, []);

  useEffect(() => {
    if (!isMediaInitialized || engineType !== 'LIVEKIT') return;

    let active = true;
    const connectToLiveKit = async () => {
      try {
        // Find (or create) the LiveKit room for this meeting, then request a
        // token for that room. The token route looks the room up by its slug ,
        // a meeting ID on its own is not a room.
        let videoRoom = await ensureMeetingRoom(meetingId, meetingTitle, currentUser?.id);
        if (!videoRoom) {
          // Fix Round 7 (#8): a guest can arrive before the host's room
          // row exists, or room creation can fail transiently - retry
          // once before giving up and falling back to peer-to-peer.
          await new Promise(r => setTimeout(r, 1500));
          videoRoom = await ensureMeetingRoom(meetingId, meetingTitle, currentUser?.id);
        }
        if (!videoRoom) {
          throw new Error('ROOM_NOT_FOUND');
        }

        // Server-side authorisation: send the signed-in user's session token
        // (verified server-side) plus the admitted participant row id.
        // LiveKit-native breakouts: a breakout room is its own LiveKit
        // room, `<main-slug>-breakout-<n>`, joined with a token minted for
        // that room, the token route verifies admission against the main
        // meeting and mints for the breakout slug. This effect re-runs on
        // the breakoutRoom change, so entering a breakout disconnects the
        // main room (cleanup below) and joins the breakout room, and
        // returning rejoins the main room. Only one LiveKit room is ever
        // held at a time, so voices and video from other rooms never leak
        // in, and every room's media goes through the LiveKit server.
        const targetSlug = breakoutRoom !== null
          ? `${videoRoom.slug}-breakout-${breakoutRoom}`
          : videoRoom.slug;
        const data = await fetchLiveKitToken(targetSlug);
        if (!active) return;
        livekitRoomSlugRef.current = targetSlug;
        // The room id stays the MAIN room's id: leaving still frees the
        // main-room capacity slot, and breakout tokens allocate nobody.
        livekitRoomIdRef.current = videoRoom.id;
        if (data.error === 'MAX_CAPACITY_REACHED') {
          // Honest stop, NOT a silent P2P downgrade: a full room must not
          // pretend to work as a 5-way peer-to-peer mesh. The user stays
          // out of the media path with a clear message and a retry, the
          // capacity count is live now, so a slot frees as soon as
          // someone really leaves. The limit comes from the server
          // (host tier: Free 50 / Pro 100 / Enterprise 250), never a
          // hardcoded number.
          if (typeof data.maxCapacity === 'number') setRoomCapacity(data.maxCapacity);
          setConnectionNotice(data.message || 'This meeting room is full. You cannot join the video yet, wait for someone to leave, then press "Retry".');

          return;
        }
        if (data.error === 'UNAUTHORIZED' || data.error === 'ADMISSION_REQUIRED') {
          setAdmissionBlocked(true);
          setConnectionNotice('You are not admitted to this meeting yet. Please wait for the host to admit you, then try again.');
          return;
        }
        if (data.error === 'MEETING_ENDED') {
          setConnectionNotice('This meeting has ended. The invite link no longer works.');

          return;
        }
        if (data.error === 'MEETING_LOCKED') {
          // Fix Round 7 (#6): a locked meeting is an honest stop, NOT a
          // silent peer-to-peer downgrade - a locked-out guest must not
          // end up in a P2P mesh with the room.
          setConnectionNotice('This meeting is locked by the host - new participants cannot join right now. Wait for the host to unlock it, then press "Retry".');

          return;
        }
        if (data.error === 'LINK_EXPIRED') {
          // Round 9 (9C): the link's time is up. Plain words, no jargon,
          // no toast, the centred card is the message.
          setConnectionNotice('This meeting link has expired. Ask the host for a new link.');
          return;
        }
        if (data.error || !data.token) {
          throw new Error(data.message || data.error || 'Could not get a video token.');
        }

        setAdmissionBlocked(false);
        setConnectionNotice(null);
        const { token, expiresAt: tokenExpiry, livekitUrl: serverLivekitUrl, role: serverRole, maxCapacity: serverMaxCapacity } = data;
        if (typeof serverMaxCapacity === 'number') setRoomCapacity(serverMaxCapacity);
        setLivekitToken(token);
        setExpiresAt(tokenExpiry);
        if (serverRole === 'HOST' || serverRole === 'COHOST' || serverRole === 'MODERATOR' || serverRole === 'GUEST') {
          setLivekitRole(serverRole);
        }

        // Phase D (37): media end-to-end encryption. When the meeting
        // has it on, the audio and video are encrypted between the
        // participants with a key derived in this browser from the
        // meeting passcode (LiveKit E2EE, PBKDF2). The key is never
        // sent to the server and never stored. When the key cannot be
        // built (no passcode on this device, or the worker fails), the
        // room still joins, on standard transport encryption, and says
        // so plainly instead of pretending to be encrypted.
        let e2eeOptions: { keyProvider: ExternalE2EEKeyProvider; worker: Worker } | undefined;
        if (breakoutRoom === null) {
          try {
            const e2eeStatus = await giinApi.getE2eeStatus(meetingId);
            const enabled = !!e2eeStatus.enabled;
            setE2eeEnabled(enabled);
            if (enabled) {
              let keyPasscode = meetingPasscode || '';
              if (!keyPasscode && isHost) {
                try { keyPasscode = (await giinApi.getMeetingPasscode(meetingId)) || ''; } catch (e) { /* host passcode unavailable */ }
              }
              if (!keyPasscode) {
                setE2eeWarning('Encryption is on for this meeting, but this device has no meeting passcode, so media is using standard transport encryption only. Rejoin with the passcode to encrypt media.');
              } else {
                const keyProvider = new ExternalE2EEKeyProvider();
                await keyProvider.setKey(`giinmeet-e2ee:${meetingId}:${keyPasscode}`);
                const worker = new Worker(new URL('livekit-client/e2ee-worker', import.meta.url));
                e2eeOptions = { keyProvider, worker };
                setE2eeActive(true);
              }
            }
          } catch (e) {
            // The encryption setting is unavailable (Phase D SQL not
            // run yet, or offline): the room joins unencrypted, as
            // before, and nothing pretends otherwise.
            setE2eeEnabled(false);
          }
        }

        // Fix Round 6: stopLocalTrackOnUnpublish:false. The SDK default
        // (true) stops a track the moment it is unpublished, which
        // would stop the raw mic track when Studio Voice publishes its
        // filtered track in its place, silencing the enhancer's own
        // input. Track lifecycle is explicit in this file instead
        // (publishLiveKitTrack stops a replaced track; stopScreenShare
        // and the unmount cleanup stop theirs), so nothing leaks.
        const room = new LiveKitRoom({
          adaptiveStream: true,
          dynacast: true,
          stopLocalTrackOnUnpublish: false,
          ...(e2eeOptions ? { e2ee: e2eeOptions } : {})
        });

        livekitRoomRef.current = room;

        // A dropped LiveKit connection is no longer silent. The SDK
        // auto-reconnects transient drops, but a disconnect it cannot heal
        // (token expiry, server gone) used to leave stale tiles with no
        // message and no retry. Now we say so, re-mint a fresh token and
        // reconnect, the user sees exactly what is happening.
        room.on(RoomEvent.Disconnected, () => {
          if (!active) return;
          // Fix Round 8 (#7/#8): a disconnect is usually transient and
          // the SDK heals it itself, the app must NOT tear the room
          // down here. The old code bumped the reconnect nonce on every
          // wobble, which disconnected the room itself ("client
          // initiated disconnect"), cleared every tile, and looped the
          // room into a permanent P2P fallback. Now: stay quiet, show
          // only the gentle tile overlay, and let the SDK reconnect.
          // Only if the room is STILL down after a few seconds do we
          // force one clean reconnect, and never for an ended meeting.
          void (async () => {
            try {
              const { data } = await giinApi.getMeetingDetails(meetingId);
              if (!active) return;
              if ((data as any)?.status === 'Completed') { enterEndedState('host-ended'); return; }
            } catch (e) { /* status check failed: fall through to quiet retry */ }
            if (!active) return;
            // Live Interview Mode: the drop is flagged with its exact
            // time (the monitor queues it offline if the post fails).
            // The SDK heals the drop itself; the flag is only a record.
            if (interviewRef.current?.role === 'candidate' && !interviewConnectionLostRef.current) {
              interviewConnectionLostRef.current = true;
              interviewMonitor.reportConnectionEvent(true);
            }
            setIsLivekitReconnecting(true);
            if (livekitReconnectTimerRef.current) clearTimeout(livekitReconnectTimerRef.current);
            livekitReconnectTimerRef.current = setTimeout(() => {
              if (!active || endedRef.current) return;
              const r = livekitRoomRef.current;
              if (r && r.state === 'connected') { setIsLivekitReconnecting(false); return; }
              setLivekitReconnectNonce(n => n + 1);
            }, 6000);
          })();
        });

        // Fix Round 8 (#4): live connection quality for the local
        // participant. A weak mobile link used to look like a broken
        // app, now the toolbar shows the signal (excellent / good /
        // poor / lost) so a bad connection is visible, not mysterious.
        room.on(RoomEvent.ConnectionQualityChanged, (quality: any, participant: any) => {
          if (!active) return;
          if (participant && participant.isLocal) setConnectionQuality(String(quality));
        });

        // Fix Round 8 (#7): the SDK tells us when it is healing a drop
        // and when it has healed it. The tile overlay follows these ,
        // never a banner, never a toast.
        room.on(RoomEvent.Reconnecting, () => {
          if (!active) return;
          if (interviewRef.current?.role === 'candidate' && !interviewConnectionLostRef.current) {
            interviewConnectionLostRef.current = true;
            interviewMonitor.reportConnectionEvent(true);
          }
          setIsLivekitReconnecting(true);
        });
        room.on(RoomEvent.Reconnected, () => {
          if (!active) return;
          if (interviewRef.current?.role === 'candidate' && interviewConnectionLostRef.current) {
            interviewConnectionLostRef.current = false;
            interviewMonitor.reportConnectionEvent(false);
          }
          setIsLivekitReconnecting(false);
          if (livekitReconnectTimerRef.current) { clearTimeout(livekitReconnectTimerRef.current); livekitReconnectTimerRef.current = null; }
        });

        // Phase C2b (1), remote control data channel. The controller
        // sends pointer, click and key events; the sharer applies them
        // ONLY while a live server grant names that controller for
        // this sharer, and only while this client is still sharing.
        // A packet from anyone else, or after the grant is revoked,
        // is ignored outright.
        room.on(RoomEvent.DataReceived, (payload: Uint8Array, participant: any) => {
          if (!active) return;
          let msg: any = null;
          try { msg = JSON.parse(new TextDecoder().decode(payload)); } catch (e) { return; }
          if (!msg || typeof msg.kind !== 'string') return;
          // Live Interview Mode: interview messages travel on the same
          // data channel. Flags go candidate -> interviewers, controls
          // and questions go lead -> candidate. A message is only
          // honoured when this room is an interview and the sender is
          // the expected side: flags must come from the candidate's
          // LiveKit identity (their participant row id); controls only
          // from the lead or the host. The context is read from a ref
          // because this handler closes over the first render.
          if (msg.kind.startsWith('interview-')) {
            const iv = interviewRef.current;
            if (!iv) return;
            if (msg.kind === 'interview-flag') {
              const role = iv.role;
              if (role !== 'interviewer' && role !== 'lead') return;
              if (participant?.identity !== iv.candidateRowId) return;
              const ev = msg.event;
              if (!ev || typeof ev.event_type !== 'string') return;
              setInterviewFlags((prev) => {
                const clientId = typeof ev.clientId === 'string' && ev.clientId ? ev.clientId : `live-${Date.now()}`;
                if (prev.some((f) => f.clientId === clientId)) return prev;
                return [{ clientId, type: ev.event_type, detail: typeof ev.detail === 'string' ? ev.detail : '', severity: ev.severity === 'high' || ev.severity === 'medium' ? ev.severity : 'low', occurredAt: ev.occurredAt || new Date().toISOString(), awaySeconds: typeof ev.awaySeconds === 'number' ? ev.awaySeconds : null, questionId: typeof ev.questionId === 'string' ? ev.questionId : null, questionText: typeof ev.questionText === 'string' ? ev.questionText : null }, ...prev].slice(0, 200);
              });
              return;
            }
            // Wave F: the lead's screenshot protection switch. Every
            // side in the room applies it, so the candidate's key
            // watch and every shield pill follow the lead's setting.
            if (msg.kind === 'interview-screenshot-protection') {
              if (typeof msg.on === 'boolean') setInterviewScreenshotOn(msg.on);
              return;
            }
            // Everything below is for the candidate only.
            if (iv.role !== 'candidate') return;
            if (msg.kind === 'interview-question') {
              if (!msg.question || typeof msg.question.text !== 'string') return;
              setInterviewCurrentQuestion({ id: String(msg.question.id || ''), text: msg.question.text, timeLimitSeconds: typeof msg.question.time_limit_seconds === 'number' ? msg.question.time_limit_seconds : null, startedAt: msg.question.asked_at ? new Date(msg.question.asked_at).getTime() : Date.now() });
              return;
            }
            if (msg.kind === 'interview-code') {
              if (typeof msg.code !== 'string') return;
              setInterviewCode(msg.code);
              setInterviewCodeUpdatedBy(typeof msg.by === 'string' ? msg.by : '');
              return;
            }
            if (msg.kind === 'interview-send-to-waiting') {
              setInterviewSentToWaiting(true);
              if (typeof msg.message === 'string') setInterviewWaitingMessage(msg.message);
              return;
            }
            if (msg.kind === 'interview-pause') {
              setInterviewPaused(true);
              return;
            }
            if (msg.kind === 'interview-resume') {
              setInterviewPaused(false);
              return;
            }
            if (msg.kind === 'interview-end') {
              // The lead ended the interview: the room's ended state
              // shows the interview-ended screen with the feedback
              // form (see the ended screen below). Media is
              // disconnected by enterEndedState, as for any end.
              enterEndedState('interview-ended');
              return;
            }
            if (msg.kind === 'interview-mute-request') {
              if (!isMutedRef.current) {
                setIsMuted(true);
                if (localAudioTrackRef.current) localAudioTrackRef.current.enabled = false;
                broadcastMediaState({ isMuted: true });
              }
              return;
            }
            if (msg.kind === 'interview-waiting-message') {
              if (typeof msg.message === 'string') setInterviewWaitingMessage(msg.message);
              return;
            }
            if (msg.kind === 'interview-recording') {
              setInterviewBeingRecorded(msg.on === true);
              return;
            }
            if (msg.kind === 'interview-code-open') {
              setInterviewCodeOpen(msg.open === true);
              return;
            }
            if (msg.kind === 'interview-code-output') {
              if (typeof msg.output === 'string') setInterviewCodeOutput(msg.output);
              return;
            }
            if (msg.kind === 'interview-return-to-room') {
              setInterviewSentToWaiting(false);
              return;
            }
            return;
          }
          const grant = remoteGrantRef.current;
          if (!grant || grant.sharerKey !== myCanonicalKey) return;
          if (!participant || participant.identity !== grant.controllerKey) return;
          if (!livekitScreenTrackRef.current) return;
          if (msg.kind !== 'remote-control') return;
          const controllerName = (participant as any).name || 'Controller';
          if (msg.type === 'pointer' && typeof msg.x === 'number' && typeof msg.y === 'number') {
            setRemoteCursor({ x: Math.min(1, Math.max(0, msg.x)), y: Math.min(1, Math.max(0, msg.y)), name: controllerName });
          } else if (msg.type === 'click' && typeof msg.x === 'number' && typeof msg.y === 'number') {
            const click = { x: Math.min(1, Math.max(0, msg.x)), y: Math.min(1, Math.max(0, msg.y)), id: Date.now() };
            setRemoteClick(click);
            window.setTimeout(() => setRemoteClick((prev) => (prev && prev.id === click.id ? null : prev)), 800);
          } else if (msg.type === 'slide' && (msg.dir === 1 || msg.dir === -1)) {
            // Granted controller pressed a slide key. Turn the page
            // of the document open in the viewer, if one is open.
            // The server re-checks the grant on the page action, and
            // the viewer polls, so everyone sees the same page.
            void (async () => {
              try {
                const doc: any = await giinApi.getDocViewer(meetingId);
                if (!doc?.open) return;
                const next = Math.min(doc.pageCount || 1, Math.max(1, (doc.currentPage || 1) + msg.dir));
                if (next !== doc.currentPage) await giinApi.setDocPage(meetingId, next);
              } catch (e) { /* no document open, or turn refused */ }
            })();
          } else if (msg.type === 'key' && typeof msg.key === 'string') {
            // Type into whatever editable element the sharer has
            // focused (the shared notes pad, normally). A synthetic
            // keyboard event does not type on its own, so the text is
            // inserted explicitly, which also fires the pad's input
            // handling so it syncs to everyone.
            const el = document.activeElement as any;
            if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable)) {
              try {
                if (msg.key === 'Backspace') document.execCommand('delete');
                else if (msg.key === 'Enter') document.execCommand('insertText', false, '\n');
                else if (msg.key.length === 1) document.execCommand('insertText', false, msg.key);
                el.dispatchEvent(new Event('input', { bubbles: true }));
              } catch (e) { /* the focused element refused the edit */ }
            }
          }
        });

        // Fix Round 5: room membership is NOT the same as media tracks.
        // ParticipantConnected/Disconnected tell us who is actually in
        // the room; TrackPublished/Unpublished tell us who HAS a camera
        // (even before it is subscribed); TrackMuted/Unmuted tell us
        // whose camera is muted at the source. Without these, a
        // participant publishing nothing looked identical to one whose
        // video was still on its way, hence the eternal "Connecting...".
        room.on(RoomEvent.ParticipantConnected, (participant: any) => {
          if (!active) return;
          markLivekitParticipant(participant.identity, true);
          participant.trackPublications.forEach((pub: any) => noteLivekitPublication(pub, participant.identity));
        });

        room.on(RoomEvent.ParticipantDisconnected, (participant: any) => {
          if (!active) return;
          markLivekitParticipant(participant.identity, false);
          setLivekitCameraPubs(prev => {
            if (!prev[participant.identity]) return prev;
            const next = { ...prev };
            delete next[participant.identity];
            return next;
          });
          setLivekitVideoMuted(prev => {
            if (!prev[participant.identity]) return prev;
            const next = { ...prev };
            delete next[participant.identity];
            return next;
          });
          Object.keys(livekitPublicationsRef.current).forEach(k => {
            if (k.startsWith(`${participant.identity}:`)) delete livekitPublicationsRef.current[k];
          });
          clearLivekitPeerStreams(participant.identity);
        });

        room.on(RoomEvent.TrackPublished, (publication: any, participant: any) => {
          if (!active) return;
          noteLivekitPublication(publication, participant.identity);
          // A published camera that never got subscribed (adaptive
          // streaming / dynacast stall, or a subscribe that raced the
          // join) leaves the tile waiting forever, ask for it explicitly.
          // Phase A (1): the same stall hits screen shares, and a share
          // that is published but never subscribed is exactly the
          // "screen share is dead" report, subscribe those too.
          if (publication.kind === 'video' && (publication.source === Track.Source.Camera || publication.source === Track.Source.ScreenShare) && !publication.isSubscribed) {
            try { publication.setSubscribed(true); } catch (e) { /* auto-subscribe will retry */ }
          }
        });

        room.on(RoomEvent.TrackUnpublished, (publication: any, participant: any) => {
          if (!active) return;
          forgetLivekitPublication(publication, participant.identity);
        });

        room.on(RoomEvent.TrackMuted, (publication: any, participant: any) => {
          if (!active) return;
          if (publication.source === Track.Source.Camera) {
            setLivekitVideoMuted(prev => ({ ...prev, [participant.identity]: true }));
          }
        });

        room.on(RoomEvent.TrackUnmuted, (publication: any, participant: any) => {
          if (!active) return;
          if (publication.source === Track.Source.Camera) {
            setLivekitVideoMuted(prev => {
              if (!prev[participant.identity]) return prev;
              const next = { ...prev };
              delete next[participant.identity];
              return next;
            });
          }
        });

        room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
          const peerKey = participant.identity;
          if (track.kind !== 'video' && track.kind !== 'audio') return;
          // Record the publication (camera or not) so the tile knows
          // whether video is actually on its way, see noteLivekitPublication.
          noteLivekitPublication(publication, peerKey);
          // A screen-share track is a separate stream from the person's
          // camera. Mixing it into the camera MediaStream would make the
          // video element show one track at random, so screen shares get
          // their own stream map (remoteScreenStreams).
          if (publication.source === Track.Source.ScreenShare) {
            setRemoteScreenStreams(prev => {
              const currentStream = prev[peerKey] || new MediaStream();
              if (!currentStream.getTracks().some(t => t.id === track.mediaStreamTrack.id)) {
                currentStream.addTrack(track.mediaStreamTrack);
              }
              return { ...prev, [peerKey]: currentStream };
            });
            return;
          }
          setLivekitRemoteStreams(prev => {
            const currentStream = prev[peerKey] || new MediaStream();
            if (!currentStream.getTracks().some(t => t.id === track.mediaStreamTrack.id)) {
              currentStream.addTrack(track.mediaStreamTrack);
            }
            return { ...prev, [peerKey]: currentStream };
          });
        });

        room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
          const peerKey = participant.identity;
          if (publication.source === Track.Source.ScreenShare) {
            setRemoteScreenStreams(prev => {
              const currentStream = prev[peerKey];
              if (!currentStream) return prev;
              currentStream.removeTrack(track.mediaStreamTrack);
              // An entry with no tracks left is not a connection: drop
              // it, or the tile keeps a <video> on an empty stream
              // (black) instead of falling back to the avatar.
              if (currentStream.getTracks().length === 0) {
                const next = { ...prev };
                delete next[peerKey];
                return next;
              }
              return { ...prev };
            });
            return;
          }
          setLivekitRemoteStreams(prev => {
            const currentStream = prev[peerKey];
            if (!currentStream) return prev;
            currentStream.removeTrack(track.mediaStreamTrack);
            if (currentStream.getTracks().length === 0) {
              const next = { ...prev };
              delete next[peerKey];
              return next;
            }
            return { ...prev };
          });
        });

        const livekitUrl = serverLivekitUrl;
        if (!livekitUrl) {
          throw new Error(t('room.the_video_server_address_is'));
        }
        await room.connect(livekitUrl, token);
        // Fix Round 8 (#8): a connect that lands is silent. The old
        // toast announced the video engine by name on every reconnect.
        setConnectionNotice(null); // A retry that lands clears the join-error card.
        setIsLivekitReconnecting(false);

        // Seed membership from participants ALREADY in the room:
        // ParticipantConnected only fires for joins after ours, so
        // without this a peer who joined first would never count as
        // present and their trackless tile would say "Connecting..."
        // forever. Publications are seeded too, for the same reason.
        room.remoteParticipants.forEach((p: any) => {
          markLivekitParticipant(p.identity, true);
          p.trackPublications.forEach((pub: any) => {
            noteLivekitPublication(pub, p.identity);
            // Phase A (1): a screen share published BEFORE we joined
            // needs the same explicit subscribe as the camera above ,
            // without it, joining mid-share can leave the share
            // published but never delivered to us.
            if (pub?.kind === 'video' && pub?.source === Track.Source.ScreenShare && !pub.isSubscribed) {
              try { pub.setSubscribed(true); } catch (e) { /* auto-subscribe will retry */ }
            }
          });
        });

        // Publish whatever local tracks we have right now (camera / mic /
        // an in-progress screen share). The helper skips anything already
        // published, so reconnects are safe.
        if (stream) {
          const videoTrack = stream.getVideoTracks()[0];
          const audioTrack = stream.getAudioTracks()[0];
          if (videoTrack) await publishLiveKitTrack(videoTrack, Track.Source.Camera);
          if (audioTrack) await publishLiveKitTrack(audioTrack, Track.Source.Microphone);
        }
        if (livekitScreenTrackRef.current) {
          await publishLiveKitTrack(livekitScreenTrackRef.current, Track.Source.ScreenShare);
        }

      } catch (err: any) {
        // Fix Round 8 (#7/#8 + Evidence 1): a disconnect caused by our
        // own teardown ("Client initiated disconnect") or by an
        // unmounted effect must never flip the room to P2P, that was
        // the silent permanent downgrade. Only a real server failure
        // falls back, quietly: the P2P mesh keeps the call alive, the
        // toolbar dot shows the state, and the room retries LiveKit on
        // its own (see the P2P recovery effect). Participants see no
        // error either way.
        if (!active) return;
        console.warn('[LiveKit Engine] Could not connect to the video server:', err);
        if (String(err?.message || '').includes('Client initiated disconnect')) return;
        if (breakoutRoom !== null) {
          // Breakout rooms are LiveKit-native: there is no P2P mesh to
          // fall back to inside a breakout room, and a silent downgrade
          // would bring back the quality drop this redesign removed.
          // Say so honestly instead, the notice card offers "Retry
          // video server", and the host can end the breakouts to bring
          // everyone back to the main room.
          setConnectionNotice(t('room.could_not_join_breakout_room', { v1: breakoutRoom }));
          return;
        }
        setEngineType('P2P');
      }
    };

    connectToLiveKit();

    return () => {
      active = false;
      if (livekitRoomRef.current) {
        livekitRoomRef.current.disconnect();
        livekitRoomRef.current = null;
      }
      // The room is gone, so its tracks are ended. Clear them now so the
      // tiles fall back to avatars instead of holding a dead track, and so
      // a token-refresh reconnect does not mix ended tracks with fresh ones.
      setLivekitRemoteStreams({});
      setRemoteScreenStreams({});
      setLivekitParticipantIds(new Set<string>());
      setLivekitCameraPubs({});
      setLivekitVideoMuted({});
      livekitPublicationsRef.current = {};
    };
    // NOTE: `stream` is deliberately NOT a dependency. Every stream change
    // used to tear the LiveKit room down and reconnect it. Track changes
    // (device switch, camera on/off, screen share) are now published
    // directly via publishLiveKitTrack instead.
    // `livekitReconnectNonce` IS a dependency: bumping it is how the token
    // refresh forces a clean disconnect + reconnect with a fresh token.
  // Fix Round 8 (#2): depend on the user ID, not the whole user
  // object, the session restore replaces the object identity after
  // mount, and the old dependency tore the LiveKit room down and
  // reconnected it on every reload.
  // `breakoutRoom` IS a dependency: switching rooms is a clean
  // disconnect from one LiveKit room and a reconnect to the other.
  }, [isMediaInitialized, engineType, meetingId, myKey, currentUser?.id, isAdmin, livekitReconnectNonce, breakoutRoom, admissionRetry]);

  // Fix Round 6: when the engine becomes LiveKit, the P2P mesh is
  // redundant, tear it down (see teardownP2PMesh). The mesh rebuilds
  // itself from presence broadcasts if the engine ever falls back to
  // P2P (LiveKit failure in the main room only, never inside a
  // breakout room), so this cannot strand a call.
  useEffect(() => {
    if (engineType !== 'LIVEKIT') return;
    teardownP2PMesh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineType]);

  // Token expiry: refresh EARLY and WITHOUT dropping media. The token now
  // lasts 6 hours, but the refresh still fires at 15 minutes remaining ,
  // not in a 60-second window a backgrounded tab can miss. It uses
  // room.updateToken(), so the call does not disconnect and reconnect (no
  // video/audio drop for anyone near 1h59m). Only if updateToken fails do
  // we fall back to the full reconnect. A `visibilitychange` listener
  // covers the backgrounded-tab case: Chrome throttles timers to ~1/min
  // in background tabs, so on return to the foreground we check the
  // remaining time immediately instead of waiting for the next tick.
  const refreshLiveKitToken = async () => {
    const room = livekitRoomRef.current;
    const slug = livekitRoomSlugRef.current;
    if (!room || !slug || tokenRefreshingRef.current) return;
    if (endedRef.current) return;
    tokenRefreshingRef.current = true;
    try {
      const data = await fetchLiveKitToken(slug);
      if (data.error || !data.token) throw new Error(data.message || data.error || 'Could not refresh the video token.');
      if (typeof data.maxCapacity === 'number') setRoomCapacity(data.maxCapacity);
      await room.updateToken(data.token);
      setExpiresAt(data.expiresAt);
      setLivekitToken(data.token);
    } catch (err: any) {
      console.warn('[LiveKit] Token refresh via updateToken failed, falling back to reconnect:', err);
      setLivekitReconnectNonce(n => n + 1);
    } finally {
      tokenRefreshingRef.current = false;
    }
  };

  useEffect(() => {
    const maybeRefresh = () => {
      if (!expiresAt || engineType !== 'LIVEKIT' || endedRef.current) return;
      const timeDiff = new Date(expiresAt).getTime() - Date.now();
      // 15 minutes remaining: refresh now, while there is still plenty
      // of time to retry if the first attempt fails.
      if (timeDiff <= 15 * 60 * 1000 && timeDiff > 0) {
        void refreshLiveKitToken();
      }
    };
    const interval = setInterval(maybeRefresh, 30000);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      maybeRefresh();
      // A backgrounded tab is exactly when the browser stops camera
      // tracks: re-check liveness on return instead of trusting the
      // tile, and resume any video element the browser paused.
      if (isVideoOnRef.current) {
        const t = localVideoTrackRef.current;
        if (!t || t.readyState === 'ended') {
          setLocalCameraLive(false);
          void reacquireLocalCamera('visibility-return');
        }
      }
      resumeVideoElements();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt, engineType]);

  // Fix Round 5: media health watchdog. Runs every 5s while in the room:
  // (1) a local camera that died without firing onended gets reacquired
  // (backed off inside reacquireLocalCamera); (2) remote LiveKit streams
  // whose tracks all ended are pruned so their tiles fall back to avatars
  // instead of holding a dead stream; (3) camera publications that are
  // published but unsubscribed are re-subscribed; (4) paused <video>
  // elements are resumed. No secrets are logged.
  useEffect(() => {
    if (!isMediaInitialized) return;
    const id = setInterval(() => {
      if (isVideoOnRef.current) {
        const t = localVideoTrackRef.current;
        if (!t || t.readyState === 'ended') {
          setLocalCameraLive(false);
          void reacquireLocalCamera('watchdog');
        }
      }
      setLivekitRemoteStreams(prev => {
        let changed = false;
        const next: { [peerKey: string]: MediaStream } = {};
        Object.entries(prev).forEach(([k, s]) => {
          if (s.getTracks().some(tr => tr.readyState === 'live')) next[k] = s;
          else changed = true;
        });
        return changed ? next : prev;
      });
      Object.values(livekitPublicationsRef.current).forEach((pub: any) => {
        try {
          if (pub && pub.kind === 'video' && pub.source === Track.Source.Camera && pub.isSubscribed === false && typeof pub.setSubscribed === 'function') {
            pub.setSubscribed(true);
          }
        } catch (e) { /* re-subscribe is best-effort; next tick retries */ }
      });
      resumeVideoElements();
    }, 5000);
    return () => clearInterval(id);
  }, [isMediaInitialized]);

  // Phase C1 (26), recent meetings: record this join on this device so
  // the dashboard can offer one-tap rejoin. Local only, no passcode.
  useEffect(() => {
    recordRecentMeeting({
      id: meetingId,
      title: meetingTitle,
      time: new Date().toISOString(),
      host: currentUser?.name || '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  // Attendance: who joined, when, and how long they stayed. Recorded
  // locally in this browser (localStorage, per meeting) from the
  // participant list: a key that appears gets a joinedAt, a key that
  // disappears gets a leftAt. The host can view it from the dashboard
  // after the meeting (same browser). It is a record of this browser's
  // view of the room, not a server log, the labels say so.
  useEffect(() => {
    try {
      const key = `giin_attendance_${meetingId}`;
      const raw = localStorage.getItem(key);
      const map: Record<string, { name: string; joinedAt: number; leftAt: number | null }> = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      const present = new Set<string>();
      participants.forEach((p) => {
        const k = p.userId || p.id;
        present.add(k);
        if (!map[k]) map[k] = { name: p.name, joinedAt: now, leftAt: null };
        else map[k].name = p.name;
      });
      // Round 9 (9D): the host's own attendance, the participants list
      // excludes self, so without this the host never appears in their
      // own attendance report.
      present.add(myKey);
      if (!map[myKey]) map[myKey] = { name: currentUser?.name || 'You', joinedAt: meetingJoinedAt, leftAt: null };
      else map[myKey].name = currentUser?.name || 'You';
      Object.keys(map).forEach((k) => {
        if (!present.has(k) && !map[k].leftAt) map[k].leftAt = now;
      });
      localStorage.setItem(key, JSON.stringify(map));
    } catch (e) { /* attendance is best-effort */ }
  }, [participants, meetingId]);

  // Meeting timer: elapsed time since this client joined the room.
  useEffect(() => {
    const timer = setInterval(() => {
      const secs = Math.floor((Date.now() - meetingJoinedAt) / 1000);
      elapsedSecondsRef.current = secs;
      setElapsedSeconds(secs);
    }, 1000);
    return () => clearInterval(timer);
  }, [meetingJoinedAt]);

  // Sender names get a distinct soft colour per person (sky, teal,
  // violet, mint family; never yellow or red, those mean other
  // things here) so names stand apart from message text.
  const senderColor = (name: string) => {
    const palette = ['#7DD3FC', '#5EEAD4', '#C4B5FD', '#6EE7B7', '#93C5FD', '#F0ABFC', '#67E8F9'];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  };
  const formatElapsedTime = (totalSeconds: number) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${h > 0 ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Keep the activePanel ref in step (realtime handlers close over the
  // first render, so they read the panel state through this ref).
  useEffect(() => {
    activePanelRef.current = activePanel;
  });

  // Phase 4 (B10): same mirror for the chat center tab, so the
  // realtime chat handler knows whether the Chat tab is showing.
  useEffect(() => {
    chatCenterTabRef.current = chatCenterTab;
  });

  // On unmount (leaving the room for good), remove our participant row so
  // we do not linger as 'Admitted' forever, AND mark our LiveKit
  // allocation row LEFT so the room's capacity slot is freed. Without the
  // LEFT mark, every drop/rejoin left a JOINED row behind and the room
  // filled with ghosts (the capacity leak). Best-effort: the tab may be
  // closing, so the request may not complete, the host can still kick a
  // stale row, and the token route now counts live LiveKit participants
  // instead of stale rows. This effect has EMPTY deps on purpose: it runs
  // its cleanup only on unmount. The LiveKit connect effect's cleanup also
  // runs on engine switches and token refreshes, so the row must NOT be
  // removed there, a token refresh is not a leave.
  useEffect(() => {
    const markLeft = () => {
      try {
        const rowId = localStorage.getItem(`giin_participant_row_${meetingId}`);
        // Round 9 (9A/9B): leave server-side, the row becomes 'Left'
        // (it persists for rejoin) and the meeting completes when the
        // last person leaves. The old removeParticipant deleted the row.
        void giinApi.leaveMeeting(meetingId, rowId || undefined);
        // Round 9 (9D): close our own attendance record in this browser.
        try {
          const attKey = `giin_attendance_${meetingId}`;
          const attRaw = localStorage.getItem(attKey);
          if (attRaw) {
            const attMap = JSON.parse(attRaw);
            if (attMap[myKey] && !attMap[myKey].leftAt) {
              attMap[myKey].leftAt = Date.now();
              localStorage.setItem(attKey, JSON.stringify(attMap));
            }
          }
        } catch (e) { /* attendance is best-effort */ }
        const roomId = livekitRoomIdRef.current;
        // Fix Round 7 (#2): mark LEFT with the token identity - the
        // participant row id for guests - not the random per-visit key,
        // which matches no row and left a ghost JOINED row behind.
        if (roomId) void giinApi.markParticipantLeft(roomId, rowId || myParticipantRowId || myKey);
      } catch (e) { /* best effort */ }
    };
    // Tab close / refresh: unmount cleanup may not run, so mark LEFT here too.
    window.addEventListener('pagehide', markLeft);
    return () => {
      window.removeEventListener('pagehide', markLeft);
      markLeft();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard shortcuts. Deliberately no dependency array: the listener is
  // re-registered every render so the handlers always see fresh state
  // (toggleMute/toggleVideo read state directly). 'L' is NOT bound, a
  // stray keypress must never end the meeting; leaving is click-only.
  // Ignored while typing in an input, textarea, select or editable area.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'm') toggleMute();
      else if (k === 'v') toggleVideo();
      else if (k === 's') handleToggleScreenShare();
      else if (k === 'h') toggleHandRaise();
      else if (k === 'c') {
        if (activePanelRef.current === 'chat') {
          setActivePanel('none');
        } else {
          setActivePanel('chat');
          setChatCenterTab('chat');
          setUnreadChatCount(0);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    if (meetingAdminId) {
      setTimeout(() => {
        setLocalAdminId(meetingAdminId);
      }, 0);
    }
  }, [meetingAdminId]);

  // Relocated fullscreen state to top block

  const toggleFullscreen = () => {
    if (!meetingRoomRef.current) return;
    if (!document.fullscreenElement) {
      meetingRoomRef.current.requestFullscreen().catch(err => {
        console.error(`Error entering fullscreen: ${err.message}`);
      });
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Exit Picture-in-Picture and release media hardware on unmount
  useEffect(() => {
    return () => {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(err => console.warn('Failed to exit PiP on unmount:', err));
      }
      // Release camera and microphone hardware
      if (localVideoTrackRef.current) {
        const dyingTrack = localVideoTrackRef.current;
        localVideoTrackRef.current = null;
        dyingTrack.stop();
      }
      // Fix Round 6: when Studio Voice is on, localAudioTrackRef is the
      // filtered destination track, stopping it alone leaves the raw
      // capture feeding the chain with the mic light on. Tear the
      // chain down (stops the destination track) and stop the raw
      // capture too. Also end every speaking-indicator loop.
      teardownEnhancer();
      teardownNoiseSuppression();
      if (localMicRawTrackRef.current) {
        localMicRawTrackRef.current.stop();
        localMicRawTrackRef.current = null;
      }
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.stop();
        localAudioTrackRef.current = null;
      }
      Object.keys(speakingAnalysersRef.current).forEach(stopSpeakingDetection);
    };
  }, []);

  // Relocated states/constants to consolidated top block

  // Round 3: one send path for shared sound/state events. The
  // signalling effect re-subscribes whenever `stream` changes, so the
  // channel ref can be briefly null mid-teardown, retry once instead
  // of silently dropping the event.
  const broadcastEvent = (event: string, payload: any) => {
    if (sigChannelRef.current) {
      sigChannelRef.current.send({ type: 'broadcast', event, payload });
      return;
    }
    setTimeout(() => {
      if (sigChannelRef.current) {
        sigChannelRef.current.send({ type: 'broadcast', event, payload });
      }
    }, 600);
  };

  const toggleHandRaise = (reason?: string) => {
    if (localHandRaised) {
      // Lower hand
      setLocalHandRaised(false);
      setHandRaiseReason(null);
      setHandRaises(prev => prev.filter(hr => hr.userId !== myKey));
      broadcastEvent('lower-hand', { userId: myKey });
    } else {
      // Raise hand
      setLocalHandRaised(true);
      setHandRaiseReason(reason || null);
      const newRaise = {
        userId: myKey,
        name: currentUser?.name || 'You',
        timestamp: Date.now(),
        reason
      };
      setHandRaises(prev => [...prev.filter(hr => hr.userId !== myKey), newRaise]);
      broadcastEvent('hand-raise', newRaise);
      // A broadcast is never echoed back to its sender, so the raiser
      // plays their own reason sound locally; every other participant
      // plays it when the 'hand-raise' event arrives.
      playSynthesizedSound(handRaiseSoundKey(reason));
    }
    setShowHandRaiseMenu(false);
  };

  const lowerHand = (userId: string) => {
    // Only the host (or co-host / moderator, via canModerate) may lower
    // someone else's hand; anyone may lower their own. Without this
    // guard the function itself trusted every caller, only the buttons
    // hid it from non-hosts.
    if (userId !== myKey && !isAdmin && !canModerate) return;
    if (userId === myKey) {
      setLocalHandRaised(false);
      setHandRaiseReason(null);
    }
    setHandRaises(prev => prev.filter(hr => hr.userId !== userId));
    broadcastEvent('lower-hand', { userId });
  };

  const clearAllHands = () => {
    if (!isAdmin && !canModerate) return;
    setLocalHandRaised(false);
    setHandRaiseReason(null);
    setHandRaises([]);
    broadcastEvent('clear-all-hands', {});
  };

  // Phase B (14): host spotlight, one speaker for everyone. The host's
  // choice travels on the same broadcast channel as hand raises, so
  // every client (main room and breakout rooms) sees it.
  const setHostSpotlight = (peerKey: string | null) => {
    if (!isAdmin) return;
    if (peerKey === null) {
      setSpotlightKey(null);
      // Back to the normal layout: clearing the spotlight must not
      // leave the room stuck in speaker view with someone still
      // spotlighted by the fallback.
      setLayoutMode('grid');
      broadcastEvent('spotlight-clear', {});
      return;
    }
    setSpotlightKey(peerKey);
    setLayoutMode('speaker');
    broadcastEvent('spotlight-set', { peerKey });
  };

  // One-tap un-spotlight for the gold SPOTLIGHT chip on a tile: clear
  // the host spotlight (host only) or the viewer's own pin, and return
  // the room to the normal grid layout.
  const clearSpotlight = () => {
    if (spotlightKey) {
      if (isAdmin) {
        setHostSpotlight(null);
        return;
      }
      triggerToast('Only the host can remove the spotlight.');
      return;
    }
    if (pinnedKey) {
      setPinnedKeys([]);
      setLayoutMode('grid');
    }
  };

  // Phase 3 (A10): pin / unpin one video, at most MAX_PINS pins.
  // Unpinning one pin keeps the others. Pinning a fourth shows a
  // plain message instead of silently dropping a pin. Pinning the
  // first video moves the room to speaker view (the old behaviour);
  // later pins just join the pinned row in grid view.
  const togglePin = (key: string) => {
    if (pinnedKeys.includes(key)) {
      setPinnedKeys(pinnedKeys.filter(k => k !== key));
      if (pinnedKeys.length === 1 && !spotlightKey) setLayoutMode('grid');
      return;
    }
    if (pinnedKeys.length >= MAX_PINS) {
      triggerToast(t('room.pin_limit_reached'));
      return;
    }
    setPinnedKeys([...pinnedKeys, key]);
    if (pinnedKeys.length === 0 && !spotlightKey) setLayoutMode('speaker');
  };
  const unpinAllPins = () => {
    setPinnedKeys([]);
    if (!spotlightKey) setLayoutMode('grid');
  };
  const pinLabelFor = (key: string, displayName: string) =>
    pinnedKeys.includes(key) ? t('room.unpin_video', { v1: displayName }) : t('room.pin_video', { v1: displayName });

  // Phase 3 (A10): drop pins for people who left, so a stale pin
  // never holds a slot in the pinned row.
  useEffect(() => {
    setPinnedKeys(prev => {
      const kept = prev.filter(k => k === 'local' || participants.some(p => (p.userId || p.id) === k));
      return kept.length === prev.length ? prev : kept;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participants]);

  // Phase B (12): call on the next person in the hand-raise queue ,
  // oldest raised hand first. Their hand comes down and the host
  // spotlight moves to them, so the room sees who has the floor.
  const callOnNext = () => {
    if (!isAdmin) return;
    const queue = sortHandRaiseQueue(handRaises);
    const next = queue[0];
    if (!next) {
      triggerToast(t('room.nobody_has_their_hand_raised'));
      return;
    }
    lowerHand(next.userId);
    setHostSpotlight(next.userId);
    triggerToast(t('room.has_the_floor', { v1: next.name }));
  };

  // Active peer connection keys state to avoid ref access during render
  const [activePeerKeys, setActivePeerKeys] = useState<string[]>([]);

  // Collaborative Whiteboard States

  // Breakout Rooms States
  // Relocated states to top block

  const getSpatialAudioCtx = () => {
    if (!spatialAudioCtxRef.current) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      spatialAudioCtxRef.current = new AudioCtx();
    }
    if (spatialAudioCtxRef.current.state === 'suspended') {
      spatialAudioCtxRef.current.resume();
    }
    return spatialAudioCtxRef.current;
  };
  // Relocated states/helpers to consolidated top block

  // Apply chosen speaker device to remote audio elements
  useEffect(() => {
    if (selectedSpeaker) {
      const mediaEls = document.querySelectorAll('audio, video.remote-video-feed');
      mediaEls.forEach((el: any) => {
        if (typeof el.setSinkId === 'function') {
          el.setSinkId(selectedSpeaker).catch((err: any) => 
            console.warn('[Speakers] Failed to set sink ID:', err)
          );
        }
      });
    }
    // Fix Round 6: livekitRemoteStreams was missing here, so an audio
    // element mounted for a LiveKit peer never got the chosen speaker
    // (it played on the default device instead).
  }, [selectedSpeaker, remoteStreams, livekitRemoteStreams, activePeerKeys]);

  const changeCamera = async (deviceId: string) => {
    setSelectedCamera(deviceId);
    localStorage.setItem('giin_selected_camera', deviceId);

    if (isVideoOn) {
      try {
        // A background effect reads the OLD camera track: switching
        // cameras without restarting it leaves the effect feeding a
        // stopped track, so the picture freezes for everyone else, and
        // turning the effect off later restores that stale track. Tear
        // the effect down first, switch, then start it again on the new
        // camera. If the restart fails, the new raw camera is already
        // published below, so the video stays normal and only the
        // effect is off.
        const fxMode: Exclude<BackgroundFxMode, 'none'> | null = bgFxSessionRef.current && bgFxMode !== 'none' ? bgFxMode : null;
        if (fxMode) {
          await disableBackgroundFx(true);
          // The effect is off until the restart below succeeds, so the
          // old "Background blur is on" line must not linger.
          setBgFxStatus(null);
        }
        // Acquire the new camera FIRST. Stopping the old track before the
        // new one is acquired leaves the camera dead if getUserMedia fails.
        const videoStream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        });
        const videoTrack = videoStream.getVideoTracks()[0];
        const oldTrack = localVideoTrackRef.current;
        videoTrack.enabled = true;
        // attachLocalCameraTrack sets the ref, the liveness state and
        // the onended handler (a switched-to camera that later dies
        // must reacquire, not go black).
        attachLocalCameraTrack(videoTrack);
        localCameraRecoverRef.current.attempts = 0;
        if (oldTrack && oldTrack !== videoTrack) {
          oldTrack.stop();
        }

        setStream(prev => {
          const newStream = prev || new MediaStream();
          newStream.getVideoTracks().forEach(t => newStream.removeTrack(t));
          newStream.addTrack(videoTrack);
          return newStream;
        });

        Object.values(pcsRef.current).forEach(pc => {
          const videoSender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
          if (videoSender) {
            videoSender.replaceTrack(videoTrack);
          }
        });

        // Publish the new camera to LiveKit as well, otherwise LiveKit
        // viewers keep receiving the old (now stopped) track.
        await publishLiveKitTrack(videoTrack, Track.Source.Camera);
        if (fxMode) await enableBackgroundFx(fxMode);
      } catch (err) {
        console.error('Failed to change camera:', err);
        triggerToast(t('room.could_not_switch_camera_keeping'));
      }
    }
  };

  const changeMicrophone = async (deviceId: string) => {
    setSelectedMic(deviceId);
    localStorage.setItem('giin_selected_mic', deviceId);

    try {
      // Acquire the new microphone FIRST (see changeCamera).
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: micAudioConstraints(deviceId)
      });
      const audioTrack = audioStream.getAudioTracks()[0];
      const oldRaw = localMicRawTrackRef.current;
      const oldPublished = localAudioTrackRef.current;
      // Tear the enhancer down FIRST: its destination track is the
      // published one and its source is the raw capture. Stopping the
      // raw track while the chain is live would silence the new chain,
      // and leaving the old chain up leaks a second live mic.
      teardownEnhancer();
      // Feature 17: same for the noise-cleaning chain, its
      // destination track is the published one when it is running.
      // The old raw track is dying, so no need to hand the browser
      // suppressor back for it (the rebuild below owns the new
      // track's processing).
      teardownNoiseSuppression(false);
      if (oldPublished && oldPublished !== audioTrack) {
        try { oldPublished.stop(); } catch (e) {}
      }
      if (oldRaw && oldRaw !== audioTrack && oldRaw !== oldPublished) {
        try { oldRaw.stop(); } catch (e) {}
      }
      localMicRawTrackRef.current = audioTrack;
      verifyMicProcessing(audioTrack);
      // Studio Voice and Noise Cleaning stay as the user set them: a
      // mic switch must not silently drop either (the old code
      // published the raw track while the toggle still showed ON).
      // One rebuild applies both, in order, RNNoise first, then the
      // Studio Voice filters on the denoised audio.
      await rebuildPublishedMicTrack();
    } catch (err) {
      console.error('Failed to change microphone:', err);
      triggerToast(t('room.could_not_switch_microphone_keeping'));
    }
  };

  const changeSpeaker = (deviceId: string) => {
    setSelectedSpeaker(deviceId);
    localStorage.setItem('giin_selected_speaker', deviceId);
  };

  const screenSendersRef = useRef<{ [peerKey: string]: RTCRtpSender }>({});
  const [remoteScreenStreams, setRemoteScreenStreams] = useState<{ [peerKey: string]: MediaStream }>({});

  // Phase C2b derived values (kept here, after myKey, peerStates and
  // remoteScreenStreams exist).
  // Who is sharing right now (myKey when I share, else their room key).
  const currentSharerKey = isScreenSharing
    ? myCanonicalKey
    : (Object.keys(remoteScreenStreams)[0] || Object.keys(peerStates).find(k => peerStates[k]?.isScreenSharing) || null);
  const currentSharerName = isScreenSharing
    ? (currentUser?.name || 'You')
    : (currentSharerKey ? (peerStates[currentSharerKey]?.name || 'Participant') : '');
  const amRemoteController = !!(remoteControlStatus?.grant && remoteControlStatus.grant.controller_key === myCanonicalKey && remoteControlStatus.grant.sharer_key === currentSharerKey);
  // Show the share chrome briefly whenever a share starts or the
  // sharer changes, then it auto-hides (see showShareChrome).
  useEffect(() => { if (currentSharerKey) showShareChrome(); }, [currentSharerKey, showShareChrome]);
  const remoteControlNeedsAttention = !!((remoteControlStatus?.requests?.length || 0) > 0 || remoteControlStatus?.grant);
  // Interpretation muting: when I listen to the interpreter, every
  // voice except the interpreter's is muted for me only.
  const activeListenChannel = (interpretation?.channels && interpretation.channels.length > 0)
    ? (interpretation.channels.find((c) => c.interpreterLang === listenLang) || null)
    : (interpretation?.active && interpretation.interpreterKey
      ? { interpreterKey: interpretation.interpreterKey, interpreterName: interpretation.interpreterName || '', interpreterLang: interpretation.interpreterLang || 'rw' }
      : null);
  const isInterpretationMutedFor = (peerKey: string) =>
    listenMode === 'interpretation' && !!activeListenChannel && peerKey !== activeListenChannel.interpreterKey && peerKey !== myKey;

  // Phase C2b (3): picking the interpreter also turns spatial audio
  // off for this listener, because spatial audio plays voices through
  // the WebAudio panner, past the muted audio element. Without that,
  // the other voices would still be heard through the panner.
  const changeListenMode = (mode: 'original' | 'interpretation') => {
    setListenMode(mode);
    if (mode === 'interpretation' && isSpatialAudioEnabled) {
      setIsSpatialAudioEnabled(false);
      try { localStorage.setItem('giin_spatial_audio', 'false'); } catch (e) { /* storage unavailable */ }
      triggerToast(t('room.spatial_audio_is_off_while'));
    }
  };

  // Phase 7 (E3): pick the language channel to listen to.
  const changeListenLang = (lang: string) => {
    setListenLang(lang);
    try { localStorage.setItem('giin_interpretation_lang', lang); } catch (e) { /* the choice still applies for this meeting */ }
  };

  // Phase C2b (6): choose my own breakout room. The server verifies
  // the session is live and broadcasts the move, so every roster
  // follows it and a refresh restores it.
  const handleSelfSelectRoom = async (roomNumber: number | null) => {
    try {
      await giinApi.breakoutControl(meetingId, 'self-select', { roomNumber });
    } catch (err: any) {
      triggerToast(err?.message || 'Could not change rooms, please try again.');
    }
  };

  // Fix Round 8 (#4): speaker mute + live connection quality.
  // Speakers muted breaks a feedback loop in one tap (laptop and
  // phone in the same room, both mics live, both speakers on). The
  // effect re-applies whenever the toggle or the remote streams
  // change, so a newcomer starts muted too.
  const [isSpeakersMuted, setIsSpeakersMuted] = useState(false);
  const [connectionQuality, setConnectionQuality] = useState<string>('unknown');
  const connectionQualityRef = useRef('unknown');
  useEffect(() => { connectionQualityRef.current = connectionQuality; }, [connectionQuality]);
  // Phase A (5): watch the connection and step the local video
  // quality down/up automatically. A momentary dip does nothing ,
  // the level only changes after 10 s of sustained poor (or good)
  // quality, checked every 5 s, so it never flaps.
  useEffect(() => {
    const qualityWatch = { poorSince: 0, goodSince: 0 };
    const timer = setInterval(() => {
      const q = connectionQualityRef.current;
      const now = Date.now();
      if (q === 'poor' || q === 'lost') {
        if (!qualityWatch.poorSince) qualityWatch.poorSince = now;
        qualityWatch.goodSince = 0;
        if (now - qualityWatch.poorSince >= 10000) void applyLocalVideoQuality('low');
      } else if (q === 'good' || q === 'excellent') {
        if (!qualityWatch.goodSince) qualityWatch.goodSince = now;
        qualityWatch.poorSince = 0;
        if (now - qualityWatch.goodSince >= 10000) void applyLocalVideoQuality('high');
      } else {
        qualityWatch.poorSince = 0;
        qualityWatch.goodSince = 0;
      }
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const streams: any[] = [...Object.values(livekitRemoteStreams), ...Object.values(remoteStreams), ...Object.values(remoteScreenStreams)];
    streams.forEach((s) => {
      try {
        s?.getAudioTracks?.().forEach((t: MediaStreamTrack) => { t.enabled = !isSpeakersMuted; });
      } catch (e) { /* a stream without audio tracks is fine */ }
    });
  }, [isSpeakersMuted, livekitRemoteStreams, remoteStreams, remoteScreenStreams]);

  // Ref mirror of the remote screen-share map (defined above).
  const remoteScreenStreamsRef = useRef(remoteScreenStreams);
  // Per-peer provenance for received video tracks, and the
  // audio-confirmed camera track id. A screen is captured with
  // audio:false, so a screen track always arrives in a video-only stream;
  // a camera track normally arrives with its mic track (mute only
  // disables it, never removes it) -- except for a peer whose mic
  // acquisition failed, whose camera is video-only too. The sender's
  // screen track id (carried on the media-state / presence broadcasts)
  // is what disambiguates that case.
  const remoteCameraTrackIdsRef = useRef<{ [peerKey: string]: string }>({});
  const remoteVideoMetaRef = useRef<{ [peerKey: string]: { [trackId: string]: { streamHadAudio: boolean } } }>({});
  useEffect(() => { remoteScreenStreamsRef.current = remoteScreenStreams; }, [remoteScreenStreams]);

  // Last time a (re)negotiation offer was actually sent to a peer, per
  // peer. Lets start/stopScreenShare notice when the onnegotiationneeded
  // event never fired (or its handler bailed early while signalling was
  // unstable) and retry explicitly instead of leaving the remote side
  // without the screen track.
  const lastOfferAtRef = useRef<{ [peerKey: string]: number }>({});

  // Send a fresh offer to one peer (explicit renegotiation). Used by the
  // onnegotiationneeded handler and as a safety net after addTrack /
  // removeTrack. No-ops unless the connection is stable and no offer is
  // already in flight, so a double call can never produce a duplicate offer.
  const renegotiatePeer = async (peerKey: string) => {
    const pc = pcsRef.current[peerKey];
    if (!pc || pc.signalingState === 'closed') return;
    if (pc.signalingState !== 'stable' || makingOfferRef.current[peerKey]) return;
    try {
      makingOfferRef.current[peerKey] = true;
      const offer = await pc.createOffer();
      if (pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      lastOfferAtRef.current[peerKey] = Date.now();
      if (sigChannelRef.current) {
        sigChannelRef.current.send({
          type: 'broadcast',
          event: 'signal',
          payload: { type: 'offer', targetKey: peerKey, senderKey: myKey, sdp: pc.localDescription, engine: engineTypeRef.current }
        });
      }
    } catch (err) {
      console.error('[WebRTC] Renegotiation offer error:', err);
    } finally {
      makingOfferRef.current[peerKey] = false;
    }
  };

  // Safety net: a track was just added/removed on this peer. If no offer
  // went out within ~2.5s (missed onnegotiationneeded), renegotiate
  // explicitly. `changedAt` is the time the track change happened.
  // Phase A (1): one shot was not enough, if the connection was
  // mid-negotiation when the screen track was added, the single check
  // found it non-stable and gave up, so the remote side never received
  // the screen. Retry a few times over ~8 s instead.
  const ensureRenegotiation = (peerKey: string, changedAt: number) => {
    [2500, 5000, 8000].forEach(delay => {
      setTimeout(() => {
        const pc = pcsRef.current[peerKey];
        if (!pc || pc.signalingState === 'closed') return;
        if (pc.signalingState !== 'stable') return;
        if ((lastOfferAtRef.current[peerKey] || 0) >= changedAt) return;
        void renegotiatePeer(peerKey);
      }, delay);
    });
  };

  // Broadcast our current media state (mute / video / screen share) to the
  // room, including the screen track id so receivers can recognise the
  // screen track even if it arrives before the announcement. Reads live
  // values from refs -- the signalling effect's closures are stale --
  // with per-call overrides for the value that just changed (the ref
  // only syncs after the next render). Returns false when there is no
  // signalling channel yet; the 6s presence broadcast (also ref-driven)
  // then delivers the true state once the channel exists.
  const broadcastMediaState = (overrides?: { isVideoOn?: boolean; isMuted?: boolean; isScreenSharing?: boolean }) => {
    if (!sigChannelRef.current) return false;
    const sharing = overrides?.isScreenSharing ?? isScreenSharingRef.current;
    sigChannelRef.current.send({
      type: 'broadcast',
      event: 'media-state',
      payload: {
        senderKey: myKey,
        participantRowId: myParticipantRowId || undefined,
        isVideoOn: overrides?.isVideoOn ?? isVideoOnRef.current,
        isMuted: overrides?.isMuted ?? isMutedRef.current,
        isScreenSharing: sharing,
        screenTrackId: sharing ? (screenStreamRef.current?.getVideoTracks()[0]?.id ?? null) : null
      }
    });
    return true;
  };

  // Re-route a peer's video tracks between the camera map and the screen
  // map using the CURRENT sharing flag and screen track id. Fixes tracks
  // that were misclassified because the announcement arrived after the
  // track (or the flag flipped). `sharing` / `screenTrackId` are passed
  // in because the peerStates ref only syncs after the next render.
  const reclassifyScreenTracks = (peerKey: string, sharing: boolean, screenTrackId: string | null) => {
    const camStream = remoteStreamsRef.current[peerKey];
    const screenStreamObj = remoteScreenStreamsRef.current[peerKey];
    const knownCameraId = remoteCameraTrackIdsRef.current[peerKey] || null;
    // 1. Anything in the screen map that is not the known screen track is
    //    a misclassified camera (or an ended track): move live ones back
    //    to the camera map, drop ended ones.
    if (screenStreamObj) {
      const wronglyPlaced = screenStreamObj.getVideoTracks().filter(t => !sharing || (screenTrackId !== null && t.id !== screenTrackId));
      if (wronglyPlaced.length > 0) {
        const target = camStream || new MediaStream();
        wronglyPlaced.forEach(t => {
          screenStreamObj.removeTrack(t);
          if (t.readyState === 'live' && !target.getTracks().some(x => x.id === t.id)) target.addTrack(t);
        });
        const nextCam = { ...remoteStreamsRef.current, [peerKey]: target };
        remoteStreamsRef.current = nextCam;
        setRemoteStreams(nextCam);
        const nextScreen = { ...remoteScreenStreamsRef.current };
        remoteScreenStreamsRef.current = nextScreen;
        setRemoteScreenStreams(nextScreen);
      }
    }
    // 2. Anything in the camera map that is the known screen track -- or
    //    arrived video-only while the peer is sharing and is not the
    //    audio-confirmed camera -- is a misclassified screen: move it over.
    if (sharing) {
      const currentCam = remoteStreamsRef.current[peerKey];
      if (currentCam) {
        const meta = remoteVideoMetaRef.current[peerKey] || {};
        const misplaced = currentCam.getVideoTracks().filter(t =>
          t.readyState === 'live' && (
            (screenTrackId !== null && t.id === screenTrackId) ||
            (screenTrackId === null && meta[t.id]?.streamHadAudio === false && t.id !== knownCameraId)
          )
        );
        if (misplaced.length > 0) {
          const target = remoteScreenStreamsRef.current[peerKey] || new MediaStream();
          misplaced.forEach(t => {
            currentCam.removeTrack(t);
            if (!target.getTracks().some(x => x.id === t.id)) target.addTrack(t);
          });
          const nextCam = { ...remoteStreamsRef.current };
          remoteStreamsRef.current = nextCam;
          setRemoteStreams(nextCam);
          const nextScreen = { ...remoteScreenStreamsRef.current, [peerKey]: target };
          remoteScreenStreamsRef.current = nextScreen;
          setRemoteScreenStreams(nextScreen);
        }
      }
    }
    // 3. Drop ended video tracks lingering in the camera map.
    const cam = remoteStreamsRef.current[peerKey];
    if (cam) {
      const ended = cam.getVideoTracks().filter(t => t.readyState === 'ended');
      if (ended.length > 0) {
        ended.forEach(t => cam.removeTrack(t));
        const nextCam = { ...remoteStreamsRef.current };
        remoteStreamsRef.current = nextCam;
        setRemoteStreams(nextCam);
      }
    }
  };

  // Clean up a single peer connection
  // Phase A (4): total, this runs from broadcast handlers and the
  // kick button, and a throw there used to be able to wedge the room
  // (the 2026-11-13 host-tab crash on kick is unconfirmed, but a
  // peer-cleanup throw is the one place in that path with no guard).
  // Cleaning up a peer must never be able to fail the tab.
  const cleanupPeer = (peerKey: string) => {
    try {
    if (pcsRef.current[peerKey]) {
      pcsRef.current[peerKey].close();
      delete pcsRef.current[peerKey];
    }
    stopSpeakingDetection(peerKey);
    if (screenSendersRef.current[peerKey]) {
      delete screenSendersRef.current[peerKey];
    }
    if (remoteCameraTrackIdsRef.current[peerKey]) {
      delete remoteCameraTrackIdsRef.current[peerKey];
    }
    if (remoteVideoMetaRef.current[peerKey]) {
      delete remoteVideoMetaRef.current[peerKey];
    }
    if (pcCandidatesRef.current[peerKey]) {
      delete pcCandidatesRef.current[peerKey];
    }
    setActivePeerKeys(prev => prev.filter(k => k !== peerKey));
    setRemoteStreams(prev => {
      const copy = { ...prev };
      delete copy[peerKey];
      return copy;
    });
    setRemoteScreenStreams(prev => {
      const copy = { ...prev };
      delete copy[peerKey];
      return copy;
    });
    setPeerStates(prev => {
      const copy = { ...prev };
      delete copy[peerKey];
      return copy;
    });
    setParticipants(prev => prev.filter(p => p.id !== peerKey && p.userId !== peerKey));
    } catch (e) { /* peer cleanup is best-effort: never throw into a caller */ }
  };

  // Fix Round 6: close ONE P2P link without touching the tile. Unlike
  // cleanupPeer (the peer left), the participant is still in the room ,
  // only the redundant transport goes away (their voice stays on
  // LiveKit). A P2P screen track is dropped too, unless it is also a
  // LiveKit screen track: the two must never share one MediaStream, or
  // the tile shows one at random. LiveKit re-delivers its screens on
  // subscribe, so dropping the P2P copy cannot strand a share.
  const closeP2PLink = (peerKey: string) => {
    if (pcsRef.current[peerKey]) {
      try { pcsRef.current[peerKey].close(); } catch (e) {}
      delete pcsRef.current[peerKey];
    }
    if (screenSendersRef.current[peerKey]) delete screenSendersRef.current[peerKey];
    if (remoteCameraTrackIdsRef.current[peerKey]) delete remoteCameraTrackIdsRef.current[peerKey];
    if (remoteVideoMetaRef.current[peerKey]) delete remoteVideoMetaRef.current[peerKey];
    if (pcCandidatesRef.current[peerKey]) delete pcCandidatesRef.current[peerKey];
    stopSpeakingDetection(peerKey);
    setActivePeerKeys(prev => prev.filter(k => k !== peerKey));
    const nextRemoteRef = { ...remoteStreamsRef.current };
    delete nextRemoteRef[peerKey];
    remoteStreamsRef.current = nextRemoteRef;
    setRemoteStreams(prev => {
      if (!prev[peerKey]) return prev;
      const copy = { ...prev };
      delete copy[peerKey];
      return copy;
    });
    setRemoteScreenStreams(prev => {
      const entry = prev[peerKey];
      if (!entry) return prev;
      const livekitScreenTrackIds = new Set<string>();
      Object.entries(livekitPublicationsRef.current).forEach(([k, pub]: [string, any]) => {
        if (!k.startsWith(`${peerKey}:`)) return;
        if (pub?.source !== Track.Source.ScreenShare) return;
        const id = pub?.track?.mediaStreamTrack?.id;
        if (id) livekitScreenTrackIds.add(id);
      });
      const kept = entry.getTracks().filter(t => livekitScreenTrackIds.has(t.id));
      if (kept.length === entry.getTracks().length) return prev;
      if (kept.length === 0) {
        const copy = { ...prev };
        delete copy[peerKey];
        return copy;
      }
      const next = new MediaStream(kept);
      return { ...prev, [peerKey]: next };
    });
  };

  // Fix Round 6: one engine carries each voice. While LiveKit is the
  // engine, a P2P link to the same peer sends that peer's microphone
  // (and camera) a second time, doubling uplink load and jitter on
  // constrained connections, for a stream nobody plays (tiles prefer
  // LiveKit). Close the redundant links. Links to peers whose own
  // engine is P2P are KEPT: they cannot reach the SFU, so the mesh is
  // their only path to us. Peers whose engine is not known yet are
  // treated as LiveKit, their presence broadcast (every 6 s) corrects
  // the record if they are really P2P, and the mesh rebuilds.
  const teardownP2PMesh = () => {
    Object.keys(pcsRef.current).forEach(peerKey => {
      if (peerEnginesRef.current[peerKey] === 'P2P') return;
      closeP2PLink(peerKey);
    });
  };

  // Collaborative Whiteboard Drawing Functions
  // Phase B (10): AI summary, generated from the transcript by the
  // configured LLM (POST /api/meetings/summary). No key configured means
  // no summary is generated and the panel says so plainly; a missing or
  // empty transcript is the same. Never a fake pre-written summary.
  const generateAiSummary = async () => {
    if (isGeneratingSummary) return;
    if (!isAdmin) {
      setSummaryStatus('unavailable');
      setSummaryNote('Only the host can generate the summary.');
      return;
    }
    setIsGeneratingSummary(true);
    setSummaryNote(null);
    try {
      // Save the transcript first so the summary always reads the latest
      // captions, even mid-meeting.
      if (transcriptsRef.current.length > 0) {
        await giinApi.saveTranscript(meetingId, transcriptsRef.current);
      }
      const result: any = await giinApi.generateMeetingSummary(meetingId);
      if (result?.ok) {
        setAiSummary(result.summary || '');
        setSummaryDecisions(Array.isArray(result.decisions) ? result.decisions : []);
        setSummaryActionItems(Array.isArray(result.actionItems) ? result.actionItems : []);
        setSummaryStatus('done');
      } else {
        setSummaryStatus('unavailable');
        setSummaryNote(result?.message || 'AI summaries need setup, no summary provider key is configured.');
      }
    } catch (e: any) {
      setSummaryStatus('unavailable');
      setSummaryNote('The summary could not be generated right now, the transcript is still saved. Try again from the meeting record.');
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  // Q&A Hub Functions
  const submitQuestion = (text: string) => {
    if (!text.trim()) return;
    const questionId = generateRandomId();
    const authorName = qaAnonymous ? 'Anonymous' : (currentUser?.name || 'Guest');
    const newQ = {
      id: questionId,
      text: text,
      author: authorName,
      anonymous: qaAnonymous,
      upvotes: 0,
      upvotedBy: [],
      createdAt: Date.now(),
      answered: false
    };
    
    if (sigChannelRef.current) {
      sigChannelRef.current.send({
        type: 'broadcast',
        event: 'new-question',
        payload: newQ
      });
    }
    
    setQaQuestions(prev => [...prev, newQ]);
    showQaBanner(newQ);
    setNewQuestionText('');
  };

  const upvoteQuestion = (questionId: string) => {
    const userId = currentUser?.id || myKey;
    setQaQuestions(prev => {
      return prev.map(q => {
        if (q.id === questionId) {
          const alreadyUpvoted = q.upvotedBy.includes(userId);
          const upvotedBy = alreadyUpvoted 
            ? q.upvotedBy.filter(id => id !== userId) 
            : [...q.upvotedBy, userId];
          const upvotes = alreadyUpvoted ? q.upvotes - 1 : q.upvotes + 1;
          
          const updatedQ = { ...q, upvotes, upvotedBy };
          
          if (sigChannelRef.current) {
            sigChannelRef.current.send({
              type: 'broadcast',
              event: 'upvote-question',
              payload: { questionId, upvotes, upvotedBy }
            });
          }
          
          return updatedQ;
        }
        return q;
      });
    });
  };

  // Phase 2 (#13), Q&A queue: the host, a co-host or a moderator marks
  // a question answered; it leaves the open queue for the Answered
  // section below and can be reopened. Same broadcast pattern as the
  // polls: one event, every client applies it, no server round-trip.
  const markQuestionAnswered = (questionId: string, answered: boolean) => {
    if (!canModerate) return;
    setQaQuestions(prev => prev.map(q => q.id === questionId ? { ...q, answered } : q));
    if (sigChannelRef.current) {
      sigChannelRef.current.send({
        type: 'broadcast',
        event: 'answer-question',
        payload: { questionId, answered }
      });
    }
  };

  // Host pin: a pinned question stays at the top of the open queue
  // for everyone until it is unpinned or answered.
  const pinQuestion = (questionId: string, pinned: boolean) => {
    if (!canModerate) return;
    setQaQuestions(prev => prev.map(q => q.id === questionId ? { ...q, pinned } : q));
    if (sigChannelRef.current) {
      sigChannelRef.current.send({
        type: 'broadcast',
        event: 'pin-question',
        payload: { questionId, pinned }
      });
    }
  };

  // Download every question asked, open and answered, as PDF, Word or Excel.
  const questionsExportData = () => ({
    title: `Questions, ${meetingTitle}`,
    subtitle: `${new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} · ${qaQuestions.length} questions`,
    headers: ['Question', 'Asked by', 'Upvotes', 'Status'],
    rows: [...qaQuestions]
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
      .map(q => [q.text, q.author, q.upvotes, q.answered ? 'Answered' : 'Open']),
    filenameBase: `giinmeet-questions-${meetingId.slice(0, 8)}`,
  });

  // Emoji Reactions Functions
  const sendReaction = (emoji: string) => {
    broadcastEvent('reaction', {
      senderKey: myKey,
      emoji: emoji
    });
    triggerReaction(myKey, emoji);
    // Reactions are silent (Suku, 2026-12-11): visual only, no sound.
    // Zoom behaviour: the picker STAYS OPEN. Every click sends the
    // reaction again (click ten times, ten reactions float up), and
    // it closes only on an outside click (useClickOutside on
    // emojiMenuRef) or by tapping the Reactions button again.
  };

  const triggerReaction = (senderKey: string, emoji: string) => {
    const id = generateRandomId();
    const offset = generateRandomOffset();
    // Phase 1: every tap appends its own entry (unique id, no dedupe, no
    // cap), so ten taps show ten reactions. Each one stays on screen for
    // 8 seconds, long enough to be seen, then is removed by its own id.
    setActiveReactions(prev => [...prev, { id, senderKey, emoji, offset }]);
    noteReactionForConfetti();
    noteReactionForApplause(emoji);
    setTimeout(() => {
      setActiveReactions(prev => prev.filter(r => r.id !== id));
    }, 8000);
  };

  // Celebration burst: when many reactions land together (8 or more
  // inside 3 seconds, from anyone), confetti falls for everyone.
  const [confettiBurstAt, setConfettiBurstAt] = useState(0);
  const reactionTimesRef = useRef<number[]>([]);
  const confettiCooldownRef = useRef(0);
  const noteReactionForConfetti = () => {
    const now = Date.now();
    reactionTimesRef.current = [...reactionTimesRef.current.filter(ts => now - ts < 3000), now];
    if (reactionTimesRef.current.length >= 8 && now - confettiCooldownRef.current > 8000) {
      confettiCooldownRef.current = now;
      reactionTimesRef.current = [];
      setConfettiBurstAt(now);
      setTimeout(() => setConfettiBurstAt(0), 3500);
    }
  };

  // Yes and No feedback (Suku, 2026-12-11): Slower and Faster are
  // gone. Yes and No behave like emoji reactions: every click sends
  // one, it floats up on the sender's video card for everyone, ten
  // clicks show ten. The live tally shows for the presenter.
  const [quickFeedback, setQuickFeedback] = useState<{ yes: number; no: number; lastAt: number }>({ yes: 0, no: 0, lastAt: 0 });
  const registerQuickFeedback = (kind: 'yes' | 'no') => {
    setQuickFeedback(prev => {
      const fresh = Date.now() - prev.lastAt > 60000;
      const base = fresh ? { yes: 0, no: 0 } : prev;
      return { ...base, [kind]: base[kind] + 1, lastAt: Date.now() };
    });
  };
  const sendQuickFeedback = (kind: 'yes' | 'no') => {
    registerQuickFeedback(kind);
    triggerReaction(myKey, kind === 'yes' ? 'Yes' : 'No');
    if (sigChannelRef.current) {
      sigChannelRef.current.send({ type: 'broadcast', event: 'quick-feedback', payload: { kind, senderKey: myKey } });
    }
  };

  // Breakout Rooms Functions
  // Move into / out of a breakout room. Breakout rooms are LiveKit-native:
  // each one is its own LiveKit room (`<main-slug>-breakout-<n>`), so
  // entering a breakout leaves the main LiveKit room and joins the
  // breakout's LiveKit room with a fresh token minted for it, the LiveKit
  // connect effect below re-runs on the breakoutRoom change and does the
  // switch. The engine NEVER flips to P2P here: breakout media is routed
  // through the LiveKit server exactly like the main meeting, so quality
  // holds with several people in a room. If the main room had fallen back
  // to P2P (LiveKit unreachable), entering a breakout retries LiveKit
  // immediately instead of waiting for the once-a-minute P2P recovery ,
  // a breakout has no P2P mesh to fall back to.
  const enterBreakoutRoom = (roomNumber: number | null) => {
    setBreakoutRoom(roomNumber);
    if (roomNumber !== null && engineTypeRef.current === 'P2P') {
      setEngineType('LIVEKIT');
      setLivekitReconnectNonce(n => n + 1);
    }
  };

  // Phase 3 (Feature 2), breakout control transport. Control must
  // reach EVERY room, but the P2P signalling channel splits per room
  // (`sig-webrtc-<id>-breakout-<n>`), so a host in the main room cannot
  // reach breakout rooms over it (and rooms cannot reach each other).
  // The meeting-events channel (`meeting-events-<id>`) is subscribed by
  // everyone regardless of room or engine, so all breakout control
  // (start / end / move / broadcast) goes over it, via the SERVER route
  // POST /api/meetings/breakout, which verifies the caller is the host,
  // a co-host or a moderator and broadcasts with a `server: true`
  // marker. Receivers ignore breakout events without the marker, so a
  // guest can no longer move everyone between rooms from the browser.
  // (Feature 1 sent these as direct client broadcasts; that transport
  // is gone.) Throws with the server's honest message on failure, so
  // each handler below only updates local state after the server OKs.
  const sendBreakoutControl = async (event: string, payload: any) => {
    await giinApi.breakoutControl(meetingId, event, payload);
  };

  const handleStartBreakouts = async (roomsCount: number, durationMinutes: number) => {
    if (!canModerate) return;
    // The room-count input is free text: clamp it so the assignments and
    // the count every client receives always agree (rooms 1-5).
    roomsCount = Math.min(5, Math.max(1, roomsCount || 2));
    // Phase B (20): pre-assignments the host made before starting win ,
    // only people the host did not place are dealt round-robin.
    const assignments: { [peerKey: string]: number } = {};
    Object.entries(breakoutAssignments).forEach(([peerKey, room]) => {
      if (room >= 1 && room <= roomsCount) assignments[peerKey] = room;
    });
    let roomIdx = 0;
    participants.forEach(p => {
      const peerKey = p.userId || p.id;
      if (peerKey !== myKey && p.role !== 'Admin' && !assignments[peerKey]) {
        assignments[peerKey] = (roomIdx % roomsCount) + 1;
        roomIdx++;
      }
    });

    // Phase 3: keep the host's live record of who is where, so the
    // room-management roster below can show it and moves can update it.
    // The server verifies the caller first, local state only changes
    // after the server OKs, so a rejected start shows nothing.
    try {
      await sendBreakoutControl('start-breakout', {
        assignments,
        durationSeconds: durationMinutes * 60,
        roomsCount
      });
    } catch (err: any) {
      triggerToast(err?.message || 'Could not start the breakout rooms, please try again.');
      return;
    }
    breakoutActiveRef.current = true;
    setBreakoutAssignments(assignments);
    setBreakoutRoomsCount(roomsCount);
    setBreakoutBroadcast(null);
    setBreakoutTimeRemaining(durationMinutes * 60);
    // Phase A (6): snapshot the session, the host stays in the main
    // room (room null) but still needs the roster + timer after their
    // own reload. Every other client snapshots on the start receiver.
    writeStoredBreakout(meetingId, {
      room: null,
      endsAt: Date.now() + durationMinutes * 60 * 1000,
      roomsCount,
      assignments,
    });
    alert(t('room.started_breakout_rooms_for_minutes', { v1: roomsCount, v2: durationMinutes }));
  };

  const handleEndBreakouts = async () => {
    try {
      await sendBreakoutControl('end-breakout', {});
    } catch (err: any) {
      triggerToast(err?.message || 'Could not end the breakout rooms, please try again.');
      return;
    }
    breakoutActiveRef.current = false;
    // Phase A (6): breakouts are over, drop the snapshot so a later
    // refresh does not rejoin a finished session.
    clearStoredBreakout(meetingId);
    setBreakoutAssignments({});
    setBreakoutBroadcast(null);
    enterBreakoutRoom(null);
    setBreakoutTimeRemaining(null);
  };

  // Phase 3 (Feature 1), move one participant to another room (or back
  // to the main room) while breakouts are active. The move travels on
  // the meeting-events channel, so it reaches the participant no matter
  // which room they are in right now; only the named peerKey acts on it.
  // The host's roster is updated optimistically at the same time.
  const handleMoveParticipant = async (peerKey: string, targetRoom: number | null) => {
    if (!canModerate || breakoutTimeRemaining === null) return;
    const currentRoom = breakoutAssignments[peerKey] ?? null;
    if (currentRoom === targetRoom) return;
    try {
      await sendBreakoutControl('move-breakout', {
        peerKey,
        roomNumber: targetRoom,
        durationSeconds: breakoutTimeRemaining
      });
    } catch (err: any) {
      triggerToast(err?.message || 'Could not move that participant, please try again.');
      return;
    }
    setBreakoutAssignments(prev => {
      const next = { ...prev };
      if (targetRoom === null) delete next[peerKey];
      else next[peerKey] = targetRoom;
      return next;
    });
    // Phase A (6): keep the stored roster in step with the move.
    const prevSnap = readStoredBreakout(meetingId);
    if (prevSnap) {
      const nextAssignments = { ...prevSnap.assignments };
      if (targetRoom === null) delete nextAssignments[peerKey];
      else nextAssignments[peerKey] = targetRoom;
      writeStoredBreakout(meetingId, { ...prevSnap, assignments: nextAssignments });
    }
  };

  // Phase 3 (Feature 1), one message the host sends to every room at
  // once (main room included). Same meeting-events channel as moves, so
  // it reaches participants in every breakout room, not just the host's
  // own room. The host sees their own message as a banner too.
  const handleBroadcastToBreakouts = async () => {
    if (!canModerate || breakoutTimeRemaining === null) return;
    const message = breakoutBroadcastDraft.trim();
    if (!message) return;
    // The server stamps the broadcast with the verified caller's name,
    // so `from` is never taken from the request. This local copy is only
    // for the sender's own banner.
    const from = currentUser?.name || (isAdmin ? 'Host' : isCoHost ? 'Co-host' : isModerator ? 'Moderator' : 'Guest');
    try {
      await sendBreakoutControl('breakout-broadcast', { message });
    } catch (err: any) {
      triggerToast(err?.message || 'Could not send the broadcast, please try again.');
      return;
    }
    setBreakoutBroadcast({ message, from });
    setBreakoutBroadcastDraft('');
  };


  // Web Audio speaking volume analyzer (registry version, Fix Round 6).
  // One analyser per peer, deduped by stream: a re-subscribe or a
  // re-negotiation used to pile up a new analyser + rAF loop each time,
  // none of them ever stopped. stopSpeakingDetection ends the loop and
  // disconnects the nodes (peer leave / engine teardown / mic swap).
  // Remote analysers route through a zero-gain node to the destination:
  // that keeps iOS Safari / Chrome from silencing the stream, at gain 0,
  // so it can never double-play the voice.
  const stopSpeakingDetection = (targetKey: string) => {
    const entry = speakingAnalysersRef.current[targetKey];
    if (!entry) return;
    delete speakingAnalysersRef.current[targetKey];
    entry.stopped = true;
    if (entry.raf) cancelAnimationFrame(entry.raf);
    try { entry.source.disconnect(); } catch (e) {}
    try { entry.analyser.disconnect(); } catch (e) {}
    entry.extraNodes.forEach(n => { try { n.disconnect(); } catch (e) {} });
  };

  const setupSpeakingDetection = (mediaStream: MediaStream, targetKey: string, isLocal: boolean) => {
    try {
      if (!mediaStream.getAudioTracks().some(t => t.readyState === 'live')) return;
      const existing = speakingAnalysersRef.current[targetKey];
      if (existing && existing.streamId === mediaStream.id && !existing.stopped) return; // already analysing this stream
      if (existing) stopSpeakingDetection(targetKey);
      const ctx = getAudioCtx();
      const source = ctx.createMediaStreamSource(mediaStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);

      const extraNodes: AudioNode[] = [];
      if (!isLocal) {
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        analyser.connect(silentGain);
        silentGain.connect(ctx.destination);
        extraNodes.push(silentGain);
      }

      const entry = { streamId: mediaStream.id, stopped: false, raf: 0, source, analyser, extraNodes };
      speakingAnalysersRef.current[targetKey] = entry;

      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      let wasSpeaking = false;
      const checkVolume = () => {
        if (entry.stopped) return;
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < bufferLength; i++) {
          sum += dataArray[i];
        }
        const average = sum / bufferLength;
        const speaking = average > 10;

        if (speaking !== wasSpeaking) {
          wasSpeaking = speaking;
          if (isLocal) {
            setIsSpeaking(speaking);
          } else {
            setPeerStates(prev => {
              if (!prev[targetKey]) return prev;
              return {
                ...prev,
                [targetKey]: { ...prev[targetKey], isSpeaking: speaking }
              };
            });
          }
        }
        entry.raf = requestAnimationFrame(checkVolume);
      };
      checkVolume();
    } catch (e) {
      console.warn('Speaking volume detector creation failed:', e);
    }
  };

  // Load meeting details (admin_id and notes). The passcode is NOT read
  // from the meeting row any more, it is hidden from anon reads, so the
  // host fetches it through the host-only server route for the invite
  // panel, and everyone else gets an empty passcode (the panel then shows
  // ',' and the share link carries no code). The old code started with a
  // freshly generated random code as the passcode state, so guests could
  // briefly see a made-up code in the invite panel.
  useEffect(() => {
    const loadDetails = async () => {
      try {
        const { data } = await giinApi.getMeetingDetails(meetingId);
        if (data) {
          setMeetingAdminId(data.admin_id || '');
          // Fix Round 8 (bypass check): the waiting-room toggle used to
          // default to ON for every meeting, so a bypass meeting showed
          // "Waiting Room ON" in Host Controls even though guests
          // auto-join. Initialise it from the meeting row instead.
          setIsWaitingRoomEnabled(data.require_waiting_room ?? true);
          setInitialNotes(data.notes || '');
          // Fix Round 7 (#6): the meeting lock is persisted on the
          // meeting row now - sync the toggle from the server value on
          // entry, so a host who re-opens the room sees the real state.
          void giinApi.getMeetingLock(meetingId).then(locked => setIsMeetingLocked(locked)).catch(() => { /* best-effort: keep the last known value */ });
          const emailHost = await isMeetingHostForUser(data, currentUser);
          if (emailHost) setHostEmailMatch(true);
          const amHost = isHost || emailHost;
          if (amHost) {
            const hostPasscode = await giinApi.getMeetingPasscode(meetingId);
            if (hostPasscode) setPasscode(hostPasscode);
          } else {
            setPasscode('');
          }
        }
      } catch (err) {
        console.error(err);
      }
    };
    loadDetails();
  }, [meetingId]);

  // Fix Round 6 (Phase 6), the end signal must NOT depend on the P2P
  // signalling channel. That channel was gated on `passcode`, and
  // loadDetails sets passcode='' for every non-host, so guests
  // unsubscribed from it and never heard 'end-meeting'. This dedicated
  // channel is subscribed by everyone in the room, on any engine.
  useEffect(() => {
    const ch = supabase.channel(`meeting-events-${meetingId}`, {
      config: { broadcast: { self: false } }
    });
    eventsChannelRef.current = ch;
    ch
      .on('broadcast', { event: 'end-meeting' }, () => { enterEndedState('host-ended'); })
      // Parity Wave B (Calls, New 25): recording consent on a 1 to 1
      // call. A request shows the other person an Accept / Decline
      // card; only an accept starts any recording.
      .on('broadcast', { event: 'recording-consent-request' }, (payload: any) => {
        const fromId = payload?.payload?.fromId;
        const fromName = payload?.payload?.fromName || 'Someone';
        if (!fromId || fromId === currentUser?.id) return;
        setRecConsentFrom({ id: fromId, name: fromName });
        setRecConsent('incoming');
      })
      .on('broadcast', { event: 'recording-consent-response' }, (payload: any) => {
        if (recConsentRef.current !== 'waiting') return;
        const accepted = payload?.payload?.accepted === true;
        if (accepted) {
          recConsentRef.current = 'idle';
          setRecConsent('idle');
          setConsentRecording(true);
          setPendingConsentRecord(true);
        } else {
          recConsentRef.current = 'declined';
          setRecConsent('declined');
          triggerToast(t('room.recording_consent_declined'));
        }
      })
      .on('broadcast', { event: 'designate-admin' }, (payload: any) => {
        const newAdminId = payload?.payload?.newAdminId;
        if (!newAdminId) return;
        setMeetingAdminId(newAdminId);
        setLocalAdminId(newAdminId);
        if (currentUser && newAdminId === currentUser.id) {
          triggerToast(t('room.you_are_now_the_host'));
        }
      })
      // Phase 3 (Feature 1), breakout control lives on this channel, NOT
      // on the P2P signalling channel. That channel splits per room
      // (`sig-webrtc-<id>-breakout-<n>`), so a host in the main room could
      // not reach breakout rooms over it, and rooms could not reach each
      // other. This channel is subscribed by everyone regardless of room
      // or engine (see the Fix Round 6 note above), so start / end / move
      // / broadcast all reach every participant wherever they are.
      .on('broadcast', { event: 'start-breakout' }, (payload: any) => {
        // Phase 3 (Feature 2): only the server may start breakouts, a
        // client-sent event without the server marker is ignored.
        const data = payload.payload;
        if (!data || data.server !== true || !data.assignments) return;
        breakoutActiveRef.current = true;
        // The roster is shared, not host-only: every moderator's "who is
        // where" panel follows these assignments, and the room count the
        // server forwarded tells every panel how many rooms exist (the
        // starter's form value is local to their client otherwise).
        setBreakoutAssignments(data.assignments);
        if (typeof data.roomsCount === 'number' && data.roomsCount >= 1 && data.roomsCount <= 5) {
          setBreakoutRoomsCount(data.roomsCount);
        }
        const myAssignment = data.assignments[myKey];
        // Phase A (6): snapshot the session (our room, end time, room
        // count, full roster) so a refresh lands us back in this room
        // instead of the main room. The host stays in the main room
        // (room null) but still snapshots the roster + timer, so a
        // host reload keeps the breakout controls live.
        writeStoredBreakout(meetingId, {
          room: typeof myAssignment === 'number' ? myAssignment : null,
          endsAt: Date.now() + data.durationSeconds * 1000,
          roomsCount: typeof data.roomsCount === 'number' ? data.roomsCount : Math.max(1, ...(Object.values(data.assignments) as number[])),
          assignments: data.assignments,
        });
        if (myAssignment) {
          enterBreakoutRoom(myAssignment);
          setBreakoutTimeRemaining(data.durationSeconds);
          setBreakoutBroadcast(null);
          alert(t('room.you_are_being_moved_to', { v1: myAssignment }));
        }
      })
      .on('broadcast', { event: 'end-breakout' }, (payload: any) => {
        // Only a server-marked end counts, and only the first one: every
        // moderator's countdown fires at 0:00, so duplicates arrive.
        if (!payload?.payload || payload.payload.server !== true) return;
        if (!breakoutActiveRef.current) return;
        breakoutActiveRef.current = false;
        // Phase A (6): breakouts are over, drop the snapshot so a
        // later refresh does not rejoin a finished session.
        clearStoredBreakout(meetingId);
        enterBreakoutRoom(null);
        setBreakoutTimeRemaining(null);
        setBreakoutAssignments({});
        setBreakoutBroadcast(null);
        alert(t('room.breakout_rooms_have_ended_returning'));
      })
      .on('broadcast', { event: 'move-breakout' }, (payload: any) => {
        const data = payload.payload;
        if (!data || data.server !== true || typeof data.peerKey !== 'string') return;
        // The roster is shared: every moderator's "who is where" follows
        // the move, not just the moved participant's own client.
        const movedTarget = typeof data.roomNumber === 'number' ? data.roomNumber : null;
        setBreakoutAssignments(prev => {
          const next = { ...prev };
          if (movedTarget === null) delete next[data.peerKey];
          else next[data.peerKey] = movedTarget;
          return next;
        });
        // Phase A (6): keep the stored snapshot in step with the move,
        // so a refresh after a move restores the NEW room, not the old
        // one. Everyone's snapshot updates the roster; only the moved
        // participant's own room changes.
        const prevSnap = readStoredBreakout(meetingId);
        if (prevSnap) {
          const nextAssignments = { ...prevSnap.assignments };
          if (movedTarget === null) delete nextAssignments[data.peerKey];
          else nextAssignments[data.peerKey] = movedTarget;
          const nextSnap: StoredBreakout = { ...prevSnap, assignments: nextAssignments };
          if (data.peerKey === myKey) {
            nextSnap.room = movedTarget;
            if (typeof data.durationSeconds === 'number') nextSnap.endsAt = Date.now() + data.durationSeconds * 1000;
          }
          writeStoredBreakout(meetingId, nextSnap);
        }
        if (data.peerKey !== myKey) return;
        const target = movedTarget;
        // Breakouts are still running globally even when this move sends us
        // back to the main room, so the end-breakout event must still reach us.
        breakoutActiveRef.current = true;
        enterBreakoutRoom(target);
        if (target === null) {
          setBreakoutTimeRemaining(null);
          triggerToast(t('room.the_host_moved_you_back'));
        } else {
          // A late joiner moved in mid-session has no timer yet, take
          // the remaining time the host sent with the move.
          setBreakoutTimeRemaining(prev => prev ?? (typeof data.durationSeconds === 'number' ? data.durationSeconds : null));
          triggerToast(t('room.the_host_moved_you_to', { v1: target }));
        }
      })
      .on('broadcast', { event: 'breakout-broadcast' }, (payload: any) => {
        const data = payload.payload;
        if (!data || data.server !== true || typeof data.message !== 'string' || !data.message.trim()) return;
        setBreakoutBroadcast({ message: data.message.trim(), from: data.from || 'Host' });
        triggerToast(`${data.from || 'Host'}: ${data.message.trim()}`);
      })
      // Phase A (6): a rejoiner who restored a breakout room from
      // storage asks for the live state, the host (or any moderator
      // holding the live roster) answers through the server route, so
      // the answer carries the server marker. Rate-limited to one
      // answer per 10 s, so a roomful of reloads cannot storm it.
      .on('broadcast', { event: 'breakout-state-request' }, (payload: any) => {
        if (!breakoutActiveRef.current) return;
        if (Date.now() - (lastBreakoutStateAnswerRef.current || 0) < 10000) return;
        const remaining = breakoutTimeRemainingRef.current;
        if (remaining === null) return;
        lastBreakoutStateAnswerRef.current = Date.now();
        void sendBreakoutControl('breakout-state', {
          assignments: breakoutAssignmentsRef.current,
          durationSeconds: Math.max(0, remaining),
          roomsCount: breakoutRoomsCountRef.current,
        }).catch(() => { /* best-effort: the requester keeps its stored state */ });
      })
      // Phase A (6): the live state, answering a rejoiner's request.
      // Sync the roster / countdown WITHOUT moving anyone who is
      // already where they belong and WITHOUT the start alert, only
      // a rejoiner whose room actually changed moves, with one toast.
      // (A requester whose assignment is gone stays put: the host may
      // have moved them while they were away, and the move broadcast
      // will reach them, bouncing them to the main room on a missing
      // key would be worse.)
      .on('broadcast', { event: 'breakout-state' }, (payload: any) => {
        const data = payload.payload;
        if (!data || data.server !== true || !data.assignments) return;
        breakoutActiveRef.current = true;
        setBreakoutAssignments(data.assignments);
        if (typeof data.roomsCount === 'number' && data.roomsCount >= 1 && data.roomsCount <= 5) {
          setBreakoutRoomsCount(data.roomsCount);
        }
        const remaining = typeof data.durationSeconds === 'number' ? Math.max(0, data.durationSeconds) : null;
        if (remaining !== null) setBreakoutTimeRemaining(remaining);
        const myAssignment = typeof data.assignments[myKey] === 'number'
          ? data.assignments[myKey]
          : (myParticipantRowId && typeof data.assignments[myParticipantRowId] === 'number' ? data.assignments[myParticipantRowId] : null);
        if (remaining !== null) {
          writeStoredBreakout(meetingId, {
            room: myAssignment,
            endsAt: Date.now() + remaining * 1000,
            roomsCount: typeof data.roomsCount === 'number' ? data.roomsCount : breakoutRoomsCountRef.current,
            assignments: data.assignments,
          });
        }
        if (myAssignment !== null && myAssignment !== breakoutRoomRef.current) {
          enterBreakoutRoom(myAssignment);
          triggerToast(t('room.you_are_in_breakout_room', { v1: myAssignment }));
        }
      })
      .subscribe((status: string) => {
        // Phase A (6): if we restored a breakout room from storage,
        // ask the room for the live state once subscribed, the host
        // may have moved us or changed the timer while we were away.
        // No answer is fine: the stored snapshot stands until the
        // timer ends (see the countdown backstop below).
        if (status === 'SUBSCRIBED' && storedBreakout) {
          ch.send({
            type: 'broadcast',
            event: 'breakout-state-request',
            payload: { senderKey: myKey },
          });
        }
      });
    return () => {
      supabase.removeChannel(ch);
      if (eventsChannelRef.current === ch) eventsChannelRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  // Fix Round 6 (Phase 6), server-truth meeting watcher. A missed
  // broadcast must never strand anyone: the meeting row itself says
  // when the meeting ended (status Completed) or who the host is now
  // (admin_id). Realtime first, 5s polling as the backstop.
  useEffect(() => {
    let active = true;
    let lastAdminSeen = '';
    const applyMeetingRow = (row: any) => {
      if (!active || !row || endedRef.current) return;
      if (row.status === 'Completed') { enterEndedState('host-ended'); return; }
      const newAdmin = row.admin_id || '';
      if (newAdmin) {
        const wasAdmin = lastAdminSeen;
        lastAdminSeen = newAdmin;
        setMeetingAdminId(newAdmin);
        setLocalAdminId(newAdmin);
        if (currentUser && newAdmin === currentUser.id && wasAdmin && wasAdmin !== currentUser.id) {
          triggerToast(t('room.you_are_now_the_host'));
        }
      }
    };
    const poll = async () => {
      try {
        const { data } = await giinApi.getMeetingDetails(meetingId);
        if (data) applyMeetingRow(data);
      } catch (e) { /* transient: keep polling */ }
      // Fix Round 7 (#6): the persisted lock is the truth for everyone
      // in the room, even if a settings broadcast was missed. Skipped
      // while the host's own lock write is in flight, so the poll
      // cannot undo the toggle a moment after it was flipped.
      if (!lockWriteInFlightRef.current) {
        try {
          const locked = await giinApi.getMeetingLock(meetingId);
          setIsMeetingLocked(locked);
        } catch (e) { /* best-effort: keep the last known value */ }
      }
    };
    const channel = supabase
      .channel(`meeting-state-${meetingId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'meetings', filter: `id=eq.${meetingId}` }, (payload: any) => {
        applyMeetingRow(payload.new);
      })
      .subscribe();
    void poll();
    const interval = setInterval(poll, 5000);
    return () => {
      active = false;
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  // Poll and subscribe to realtime call chat messages
  useEffect(() => {
    const loadMessages = async () => {
      try {
        const list = await giinApi.getMeetingChat(meetingId);
        if (list) {
          const mapped = list.map((msg: any) => {
            const isSelf = currentUser ? (msg.user_id === currentUser.id) : false;
            return {
              id: msg.id,
              sender: msg.sender_name,
              text: msg.text,
              time: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              self: isSelf
            };
          });
          // Keep any just-sent message that the database list has not
          // caught up with yet (see mergeChatWithPending).
          setMessages(prev => mergeChatWithPending(mapped, prev));
        }
      } catch (err) {
        console.error('Failed to load call messages:', err);
      }
    };

    loadMessages();

    // Phase 4 (B6): pinned messages are shared server-side, poll them
    // on the same rhythm as chat so every participant sees the same pins.
    const loadPins = async () => {
      try {
        const res: any = await giinApi.getPinnedMessages(meetingId);
        if (res?.ok && Array.isArray(res.pins)) setPinnedChat(res.pins);
      } catch (err) { /* pins are best effort, the next poll retries */ }
    };
    loadPins();
    const pinInterval = setInterval(loadPins, 8000);

    // Subscribe to realtime inserts
    const channel = supabase
      .channel(`meeting-chat-${meetingId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload: any) => {
          const msg = payload.new;
          if (msg && msg.thread_id === meetingId) {
            const isSelf = currentUser ? (msg.user_id === currentUser.id) : false;
            const mappedMsg = {
              id: msg.id,
              sender: msg.sender_name,
              text: msg.text,
              time: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              self: isSelf
            };
            setMessages(prev => {
              // Dedup by database row id. The old text+sender key dropped
              // legitimately repeated messages ("ok" twice is two messages).
              if (mappedMsg.id && prev.some(m => (m as any).id === mappedMsg.id)) return prev;
              // A realtime echo of our own just-sent message replaces the
              // optimistic copy instead of duplicating it.
              const pendingIdx = prev.findIndex(m => (m as any).pending && m.self && m.sender === mappedMsg.sender && m.text === mappedMsg.text);
              if (pendingIdx >= 0) {
                const next = [...prev];
                next[pendingIdx] = mappedMsg;
                return next;
              }
              return [...prev, mappedMsg];
            });
            // Unread badge: a message from someone else while the chat
            // panel is closed counts as unread. (Your own messages can't
            // reach here with the panel closed, you send from the panel.)
            if (!isSelf && (activePanelRef.current !== 'chat' || chatCenterTabRef.current !== 'chat')) {
              setUnreadChatCount(c => c + 1);
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'messages' },
        (payload: any) => {
          // Phase 4 (B5): a chat message row was deleted, drop it
          // here too. The 4 s poll would drop it anyway, this is the
          // instant path for clients that miss the broadcast.
          const old = payload.old;
          if (old && old.id) removeChatMessageLocally(old.id);
        }
      )
      .subscribe();

    const interval = setInterval(loadMessages, 4000);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
      clearInterval(pinInterval);
    };
  }, [meetingId, currentUser]);

  // Phase C2b (11), organisation badges, refreshed with the roster.
  useEffect(() => {
    let alive = true;
    const load = () => {
      giinApi.getOrganisations(meetingId).then((res: any) => {
        if (alive && res?.ok && res?.badges) setOrgBadges(res.badges);
      }).catch(() => { /* badges are best effort, a missing badge just hides */ });
    };
    load();
    const interval = setInterval(load, 30000);
    return () => { alive = false; clearInterval(interval); };
  }, [meetingId]);

  // Phase C2b (10 + 9), whispers and voice notes, same 4 s rhythm as chat.
  useEffect(() => {
    let alive = true;
    const load = () => {
      giinApi.getWhispers(meetingId).then((res: any) => {
        if (alive && res?.ok && Array.isArray(res.whispers)) setWhispers(res.whispers);
      }).catch(() => { /* whispers are best effort, the next poll retries */ });
      giinApi.getVoiceNotes(meetingId).then((res: any) => {
        if (alive && res?.ok && Array.isArray(res.notes)) setVoiceNotes(res.notes);
      }).catch(() => { /* same, next poll retries */ });
    };
    load();
    const interval = setInterval(load, 4000);
    return () => { alive = false; clearInterval(interval); };
  }, [meetingId]);

  // Phase C2b (8), server-run polls (anonymous polls live here).
  useEffect(() => {
    let alive = true;
    const load = () => {
      giinApi.getServerPolls(meetingId).then((res: any) => {
        if (alive && res?.ok && Array.isArray(res.polls)) setServerPolls(res.polls);
      }).catch(() => { /* next poll retries */ });
    };
    load();
    const interval = setInterval(load, 5000);
    return () => { alive = false; clearInterval(interval); };
  }, [meetingId]);

  // Phase C2b (3), interpretation channel state. The interpreter
  // always hears the original room, so their listen mode is forced
  // back when they are the interpreter or the channel stops.
  useEffect(() => {
    let alive = true;
    const load = () => {
      giinApi.getInterpretation(meetingId).then((res: any) => {
        if (!alive) return;
        if (res?.ok === false && res?.reason === 'NOT_CONFIGURED') return;
        const channels = Array.isArray(res.channels) && res.channels.length > 0
          ? res.channels
          : (res?.active && res.interpreterKey ? [{ interpreterKey: res.interpreterKey, interpreterName: res.interpreterName, interpreterLang: res.interpreterLang }] : []);
        const next: InterpretationState = res?.active
          ? { active: true, interpreterKey: res.interpreterKey, interpreterName: res.interpreterName, interpreterLang: res.interpreterLang, channels }
          : { active: false, channels: [] };
        setInterpretation(next);
        if (!res?.active && listenModeRef.current === 'interpretation') setListenMode('original');
        if (res?.active && channels.some((c: any) => c.interpreterKey === myKey) && listenModeRef.current === 'interpretation') setListenMode('original');
        if (res?.active && listenModeRef.current === 'interpretation' && !channels.some((c: any) => c.interpreterLang === listenLangRef.current)) setListenMode('original');
      }).catch(() => { /* next poll retries */ });
    };
    load();
    const interval = setInterval(load, 5000);
    return () => { alive = false; clearInterval(interval); };
  }, [meetingId, myKey]);

  // Phase 7 (E4), sign language interpreter designation. Polled
  // with the interpretation state, so a host change reaches every
  // screen within a few seconds.
  useEffect(() => {
    let alive = true;
    const load = () => {
      giinApi.getSignInterpreter(meetingId).then((res: any) => {
        if (!alive) return;
        if (res?.ok === false && res?.reason === 'NOT_CONFIGURED') return;
        setSignInterpreter(res?.active ? { active: true, interpreterKey: res.interpreterKey, interpreterName: res.interpreterName } : { active: false });
      }).catch(() => { /* next poll retries */ });
    };
    load();
    const interval = setInterval(load, 5000);
    return () => { alive = false; clearInterval(interval); };
  }, [meetingId]);

  // Phase C2b (1), remote control grant state, while anyone shares.
  // The grant ref is what the LiveKit data handler trusts.
  const sharingActive = isScreenSharing || Object.keys(peerStates).some(k => peerStates[k]?.isScreenSharing) || Object.keys(remoteScreenStreams).length > 0;
  useEffect(() => {
    if (!sharingActive) {
      setRemoteControlStatus(null);
      remoteGrantRef.current = null;
      setRemoteCursor(null);
      return;
    }
    let alive = true;
    const load = () => {
      giinApi.getRemoteControl(meetingId).then((res: any) => {
        if (!alive || res?.ok === false) return;
        setRemoteControlStatus({ requests: res.requests || [], grant: res.grant || null, declinedAt: res.declinedAt || null });
        remoteGrantRef.current = res.grant
          ? { sharerKey: res.grant.sharer_key, controllerKey: res.grant.controller_key }
          : null;
        if (!res.grant) setRemoteCursor(null);
      }).catch(() => { /* next poll retries */ });
    };
    load();
    const interval = setInterval(load, 3000);
    return () => { alive = false; clearInterval(interval); };
  }, [meetingId, sharingActive]);

  // Phase C2b (6), breakout restore from the server when this tab has
  // no stored snapshot (fresh join mid-session, or a cleared tab).
  // Mirrors the breakout-state receiver below, without its alert.
  useEffect(() => {
    if (storedBreakout) return;
    let alive = true;
    giinApi.getBreakoutState(meetingId).then((res: any) => {
      if (!alive || !res?.ok || !res?.active) return;
      breakoutActiveRef.current = true;
      setBreakoutAssignments(res.assignments || {});
      if (typeof res.roomsCount === 'number') setBreakoutRoomsCount(res.roomsCount);
      const remaining = typeof res.durationSeconds === 'number' ? Math.max(0, res.durationSeconds) : null;
      if (remaining !== null) setBreakoutTimeRemaining(remaining);
      const myRoom = typeof res.myRoom === 'number' ? res.myRoom : null;
      if (remaining !== null) {
        writeStoredBreakout(meetingId, {
          room: myRoom,
          endsAt: Date.now() + remaining * 1000,
          roomsCount: res.roomsCount || 2,
          assignments: res.assignments || {},
        });
      }
      if (myRoom !== null && myRoom !== breakoutRoomRef.current) {
        enterBreakoutRoom(myRoom);
        triggerToast(t('room.you_are_in_breakout_room', { v1: myRoom }));
      }
    }).catch(() => { /* no server state: the stored snapshot stands */ });
    return () => { alive = false; };
  }, [meetingId]);

  // Load admitted participants from database periodically and in realtime
  useEffect(() => {
    const loadParticipants = async () => {
      try {
        const list = await giinApi.getAdmittedParticipants(meetingId);
        if (list) {
          // Fix Round 7 (#1): a kicked guest leaves even if the
          // remove-participant broadcast was missed - their row is
          // gone from this list. Only trust the check once our own row
          // has been seen at least once, so a slow first load never
          // ejects someone who just joined. Hosts never self-eject.
          const ownRowSeen = list.some((p: any) => (myParticipantRowId && p.id === myParticipantRowId) || p.user_id === myKey || p.id === myKey);
          if (ownRowSeen) {
            seenOwnRowRef.current = true;
          } else if (seenOwnRowRef.current && !isAdmin && !endedRef.current) {
            // Round 9 (9A): our row left the admitted list, the host
            // removed us (status 'Removed'). No alert: the removed
            // screen IS the message.
            enterEndedState('removed');
            return;
          }
          // Ghost card fix (Suku, 2026-12-11): participant saw 3
          // cards, host saw 2. Our own previous identity row was
          // not filtered, only currentUser.id was. Exclude every
          // key that is us: account id, per-visit guest key and
          // participant row id, in either column.
          const selfKeys = new Set([currentUser?.id, myKey, myParticipantRowId].filter(Boolean));
          const mapped: Participant[] = list
            .filter((p: any) => !selfKeys.has(p.user_id) && !selfKeys.has(p.id))
            .map((p: any) => {
              const initials = getParticipantInitials(p.name);
              let hash = 0;
              for (let i = 0; i < (p.name || '').length; i++) {
                hash = (p.name || '').charCodeAt(i) + ((hash << 5) - hash);
              }
              const hue = Math.abs(hash % 360);
              const avatarBg = `hsl(${hue}, 60%, 40%)`;

              return {
                id: p.id,
                userId: p.user_id,
                name: p.name || 'Participant',
                avatar: initials,
                role: p.role || 'Participant',
                isMuted: false,
                isSpeaking: false,
                // Unknown until the peer announces (presence) or a live
                // track arrives: assuming video-on made trackless guests
                // look "Connecting..." forever. The tile trusts a live
                // track over this flag anyway.
                isVideoOn: false,
                avatarBg: avatarBg
              };
            });
          setParticipants(prev => {
            // Carry over the live media state we already know for each
            // person. The database rows carry no mute/video state, so a
            // fresh map would otherwise reset everyone to "unmuted, video
            // on" on every poll.
            const merged = mapped.map(m => {
              const existing = prev.find(p => p.id === m.id || (m.userId ? p.userId === m.userId : false));
              if (!existing) return m;
              return { ...m, isMuted: existing.isMuted, isVideoOn: existing.isVideoOn, isSpeaking: existing.isSpeaking };
            });
            prev.forEach(p => {
              // If it's a peer discovered over the signalling channel (not in the database list), preserve it so it is not wiped out by the database sync
              const isDynamic = p.id.startsWith('user-signals-') || !mapped.some(m => m.id === p.id || m.userId === p.userId);
              // A remembered peerState alone is not proof of life:
              // it never expires, so a previous identity ghosted
              // forever. Dynamic peers survive only with a live
              // connection or stream, and never when they are us.
              const isSelf = selfKeys.has(p.id) || (p.userId ? selfKeys.has(p.userId) : false);
              const isStillActive = !isSelf && !!(pcsRef.current[p.id] || pcsRef.current[p.userId || ''] || remoteStreamsRef.current[p.id] || remoteStreamsRef.current[p.userId || '']);
              if (isDynamic && isStillActive) {
                if (!merged.some(m => m.id === p.id || m.userId === p.userId)) {
                  merged.push(p);
                }
              }
            });
            // One card per person, whatever the source rows say.
            const seenKeys = new Set<string>();
            return merged.filter(m => {
              const key = m.userId || m.id;
              if (seenKeys.has(key)) return false;
              seenKeys.add(key);
              return true;
            });
          });
        }
      } catch (err) {
        console.error('Failed to load call participants:', err);
      }
    };

    loadParticipants();

    // Subscribe to participant additions/status changes
    const channel = supabase
      .channel(`meeting-participants-${meetingId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meeting_participants' },
        (payload: any) => {
          const row = payload.new || payload.old;
          if (row && row.meeting_id === meetingId) {
            loadParticipants();
          }
        }
      )
      .subscribe();

    const interval = setInterval(loadParticipants, 5000);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [meetingId, currentUser]);

  // Keep the participants list honest: sync live media state (mute / video /
  // speaking) from the signalling channel into the list. The database rows
  // carry no media state, so without this the list always shows everyone
  // unmuted with video on, and the host mute button always renders.
  useEffect(() => {
    setParticipants(prev => {
      let changed = false;
      const next = prev.map(p => {
        const ps = peerStates[p.userId || ''] || peerStates[p.id || ''];
        if (!ps) return p;
        if (p.isMuted === ps.isMuted && p.isVideoOn === ps.isVideoOn && p.isSpeaking === ps.isSpeaking) return p;
        changed = true;
        return { ...p, isMuted: ps.isMuted, isVideoOn: ps.isVideoOn, isSpeaking: ps.isSpeaking };
      });
      return changed ? next : prev;
    });
  }, [peerStates]);

  // Phase 1 (8): hand-raise queue hygiene. Raises lived only in
  // local state, so a participant who left stayed in the Speaker
  // Queue forever and Call on Next spotlighted someone who was gone.
  // Prune only people this client has actually seen in the room and
  // who are now absent: the roster starts empty while it loads, so
  // pruning against the first empty list would wipe the whole queue.
  const seenParticipantKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const keys = new Set(participants.map(p => p.userId || p.id));
    const seen = seenParticipantKeysRef.current;
    const departed = [...seen].filter(k => !keys.has(k) && k !== myKey);
    keys.forEach(k => seen.add(k));
    if (departed.length === 0) return;
    setHandRaises(prev => prev.filter(hr => !departed.includes(hr.userId)));
  }, [participants, myKey]);
  // A rejoiner (or a remount) loses localHandRaised while everyone
  // else still holds their raise. Adopt the queued entry back instead
  // of showing a lowered hand to the raiser and a raised hand to the
  // room. A full rejoin with a fresh state still needs a new raise;
  // there is no join-time queue sync to recover it from (see report).
  useEffect(() => {
    if (localHandRaised) return;
    const mine = handRaises.find(hr => hr.userId === myKey);
    if (!mine) return;
    setLocalHandRaised(true);
    setHandRaiseReason(mine.reason || null);
  }, [handRaises, localHandRaised, myKey]);

  // WebRTC mesh signaling engine
  useEffect(() => {
    // Fix Round 7 (#1): the channel is NOT gated on the meeting
    // passcode any more. loadDetails sets passcode='' for every
    // non-host, so guests unsubscribed from this channel and never
    // heard mute/kick/settings/hand-raises - and P2P signalling could
    // not reach them at all. The channel name is not a secret; control
    // events are authenticated server-side instead (see
    // /api/meetings/control and the `server` marker checks below).
    if (!isMediaInitialized) return; // wait until media loads

    const channelSuffix = breakoutRoom ? `-breakout-${breakoutRoom}` : '';
    const sigChannel = supabase.channel(`sig-webrtc-${meetingId}${channelSuffix}`, {
      config: {
        broadcast: { self: false }
      }
    });

    sigChannelRef.current = sigChannel;

    const initPeerConnection = (peerKey: string, forceAudioOnly = false) => {
      if (pcsRef.current[peerKey]) {
        pcsRef.current[peerKey].close();
      }

      const config: any = {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' }
        ],
        encodedInsertableStreams: false
      };

      let pc: RTCPeerConnection;
      try {
        pc = new RTCPeerConnection(config);
      } catch (e) {
        pc = new RTCPeerConnection(config);
      }

      pcsRef.current[peerKey] = pc;
      makingOfferRef.current[peerKey] = false;
      setActivePeerKeys(prev => [...new Set([...prev, peerKey])]);

      // Add local media tracks
      if (stream) {
        stream.getTracks().forEach(track => {
          if (forceAudioOnly && track.kind === 'video') {
            return; // Skip adding video tracks under capacity rules
          }
          const sender = pc.addTrack(track, stream);
        });
      }
      // If we are currently screensharing, we must also add the screen track!
      // NOTE: read the ref, not the isScreenSharing/screenStream state --
      // this function closes over the signalling effect's render, so the
      // state here is stale (sharing usually started after the effect last
      // ran) and a peer joining mid-share would otherwise never receive it.
      const liveScreenStream = screenStreamRef.current;
      if (liveScreenStream) {
        const screenTrack = liveScreenStream.getVideoTracks()[0];
        if (screenTrack && screenTrack.readyState === 'live') {
          const sender = pc.addTrack(screenTrack, liveScreenStream);
          screenSendersRef.current[peerKey] = sender;
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && sigChannelRef.current) {
          sigChannelRef.current.send({
            type: 'broadcast',
            event: 'signal',
            payload: {
              type: 'candidate',
              targetKey: peerKey,
              senderKey: myKey,
              candidate: event.candidate
            }
          });
        }
      };

      pc.ontrack = (event) => {
        const remoteStream = event.streams[0] || new MediaStream([event.track]);
        const track = event.track;
        // Record provenance: whether this track arrived in a stream that
        // also carried audio. A screen is captured with audio:false, so a
        // screen track always arrives in a video-only stream; a camera
        // track normally arrives with its mic track (mute only disables
        // it, never removes it) -- except for a peer whose mic acquisition
        // failed, whose camera is video-only too. Provenance plus the
        // sender's screen track id (below) disambiguate that case.
        if (track.kind === 'video') {
          const meta = remoteVideoMetaRef.current[peerKey] || {};
          meta[track.id] = { streamHadAudio: remoteStream.getAudioTracks().length > 0 };
          remoteVideoMetaRef.current[peerKey] = meta;
        }
        if (track.kind === 'video') {
          // Classification. Read peer state through refs: this handler
          // closes over the signalling effect's first render, so the
          // `peerStates` / `remoteStreams` state variables here are stale
          // (sharing flags from before the call) and the old checks could
          // never see a peer start sharing.
          const peerState = peerStatesRef.current[peerKey];
          const peerSharing = !!peerState?.isScreenSharing;
          const screenTrackId = peerState?.screenTrackId || null;
          // An audio-confirmed camera track for this peer (only set when
          // a video track arrived in a stream that also carried audio --
          // a screen never does, so this can never point at one).
          const knownCameraId = remoteCameraTrackIdsRef.current[peerKey] || null;
          const streamHasAudio = remoteStream.getAudioTracks().length > 0;
          // Primary signal: the sender's screen track id, which arrives
          // on the media-state / presence broadcasts (before the offer in
          // the normal case). Fallbacks: a video-only stream from a peer
          // who is sharing, or any further video track once their camera
          // is known. A no-mic peer's video-only CAMERA is only misread
          // while the id is still unknown -- reclassifyScreenTracks sorts
          // it out as soon as the id lands.
          const isScreen =
            (screenTrackId !== null && peerSharing && track.id === screenTrackId) ||
            (peerSharing && !streamHasAudio) ||
            (peerSharing && !!knownCameraId) ||
            (!peerSharing && !streamHasAudio && !!knownCameraId);
          if (isScreen) {
            const storedScreen = remoteScreenStreamsRef.current[peerKey] || new MediaStream();
            if (!storedScreen.getTracks().some(t => t.id === track.id)) storedScreen.addTrack(track);
            const nextScreen = { ...remoteScreenStreamsRef.current, [peerKey]: storedScreen };
            remoteScreenStreamsRef.current = nextScreen;
            setRemoteScreenStreams(nextScreen);
            return;
          }
          if (streamHasAudio) remoteCameraTrackIdsRef.current[peerKey] = track.id;
        }
        // Camera-side tracks (audio, or a video track classified as
        // camera): merge into the stored camera stream, replacing tracks
        // of the same kind(s) the incoming stream carries -- except a
        // video-only track that is not the audio-confirmed camera, which
        // is a screen track that arrived early and was tentatively filed
        // here. Dropping it would lose it for good; reclassify moves it
        // once the announcement lands.
        const incomingKinds = new Set(remoteStream.getTracks().map(t => t.kind));
        const metaForPeer = remoteVideoMetaRef.current[peerKey] || {};
        const knownCameraIdNow = remoteCameraTrackIdsRef.current[peerKey] || null;
        const stored = remoteStreamsRef.current[peerKey] || new MediaStream();
        stored.getTracks().forEach(t => {
          if (!incomingKinds.has(t.kind)) return;
          if (t.kind === 'video' && metaForPeer[t.id]?.streamHadAudio === false && t.id !== knownCameraIdNow) return;
          stored.removeTrack(t);
        });
        remoteStream.getTracks().forEach(t => {
          if (!stored.getTracks().some(x => x.id === t.id)) stored.addTrack(t);
        });
        const nextStreams = { ...remoteStreamsRef.current, [peerKey]: stored };
        remoteStreamsRef.current = nextStreams;
        setRemoteStreams(nextStreams);
        setupSpeakingDetection(stored, peerKey, false);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          if (reconnectTimersRef.current[peerKey]) {
            clearTimeout(reconnectTimersRef.current[peerKey]);
            delete reconnectTimersRef.current[peerKey];
          }
          stopRingSound();
          playHandshakeConfirmSound();
          setPeerStates(prev => ({
            ...prev,
            [peerKey]: {
              ...prev[peerKey],
              isReconnecting: false
            }
          }));
        } else if (pc.connectionState === 'disconnected') {
          setPeerStates(prev => ({
            ...prev,
            [peerKey]: {
              ...prev[peerKey],
              isReconnecting: true
            }
          }));
          
          try {
            pc.restartIce();
          } catch (e) {
            console.warn('ICE restart failed:', e);
          }
          
          const timerId = setTimeout(() => {
            if (pcsRef.current[peerKey] && pcsRef.current[peerKey].connectionState === 'disconnected') {
              cleanupPeer(peerKey);
            }
          }, 10000);
          reconnectTimersRef.current[peerKey] = timerId;
        } else if (pc.connectionState === 'failed') {
          cleanupPeer(peerKey);
        }
      };

      // Renegotiation (e.g. after addTrack/removeTrack for screen share)
      // goes through the shared helper, which records when an offer
      // actually went out so a missed onnegotiationneeded event can be
      // retried explicitly.
      pc.onnegotiationneeded = () => {
        void renegotiatePeer(peerKey);
      };

      return pc;
    };
    initPeerConnectionRef.current = initPeerConnection;

    const handleSignal = async (data: any) => {
      const { type, senderKey, sdp, candidate } = data;

      // Fix Round 6: the mesh is dormant while the SFU carries media ,
      // except for a peer whose own engine is P2P (their LiveKit
      // failed), who can only reach us peer-to-peer. The offer carries
      // the sender's engine so the answerer can tell. Answers and
      // candidates need no gate: they only arrive for a PC this side
      // already created.
      // LiveKit-native breakouts: never answer a mesh offer inside a
      // breakout room, not even from a peer on an older build (or one
      // whose LiveKit failed) offering peer-to-peer. Breakout media
      // goes through the LiveKit server only.
      if (breakoutRoomRef.current !== null && type === 'offer') return;
      if (data.engine) peerEnginesRef.current[senderKey] = data.engine;
      if (type === 'offer' && engineTypeRef.current === 'LIVEKIT' && data.engine !== 'P2P') return;

      if (type === 'offer') {
        let pc = pcsRef.current[senderKey];
        if (!pc || pc.signalingState === 'closed') {
          pc = initPeerConnection(senderKey);
        }

        const polite = myKey < senderKey;
        const offerCollision = makingOfferRef.current[senderKey] || pc.signalingState !== 'stable';
        const ignoreOffer = !polite && offerCollision;

        if (ignoreOffer) {
          console.warn('[WebRTC] Collision detected: ignoring polite offer from', senderKey);
          return;
        }

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (sigChannelRef.current) {
            sigChannelRef.current.send({
              type: 'broadcast',
              event: 'signal',
              payload: {
                type: 'answer',
                targetKey: senderKey,
                senderKey: myKey,
                sdp: pc.localDescription
              }
            });
          }
        } catch (err) {
          console.error('[WebRTC] Error handling offer:', err);
        }

        // Process buffered ICE candidates
        const candidates = pcCandidatesRef.current[senderKey] || [];
        for (const cand of candidates) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } catch (e) {
            console.warn('[WebRTC] Error adding buffered ICE candidate:', e);
          }
        }
        pcCandidatesRef.current[senderKey] = [];

      } else if (type === 'answer') {
        const pc = pcsRef.current[senderKey];
        if (pc && pc.signalingState !== 'closed') {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          } catch (err) {
            console.error('[WebRTC] Error handling answer:', err);
          }

          // Process buffered ICE candidates
          const candidates = pcCandidatesRef.current[senderKey] || [];
          for (const cand of candidates) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch (e) {
              console.warn('[WebRTC] Error adding buffered ICE candidate:', e);
            }
          }
          pcCandidatesRef.current[senderKey] = [];
        }
      } else if (type === 'candidate') {
        const pc = pcsRef.current[senderKey];
        if (pc && pc.remoteDescription && pc.remoteDescription.type && pc.signalingState !== 'closed') {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch (e) {
            console.warn('[WebRTC] Error adding ICE candidate:', e);
          }
        } else {
          if (!pcCandidatesRef.current[senderKey]) {
            pcCandidatesRef.current[senderKey] = [];
          }
          pcCandidatesRef.current[senderKey].push(candidate);
        }
      }
    };

    sigChannel
      .on('broadcast', { event: 'presence' }, (payload: any) => {
        const data = payload.payload;
        const senderKey = data.senderKey;
        
        if (senderKey !== myKey) {
          // Round 3: shared join sound, only a genuinely new joiner.
          // Presence is a 6s heartbeat, so first sight of a senderKey
          // (after our own 15s entry grace, so joining a full room
          // does not fire one chime per person already there) plays
          // one soft tone; a return within 60s stays silent. The old
          // join chime was silenced because it fired on every heartbeat.
          const lastSeen = joinSoundSeenRef.current[senderKey] || 0;
          const nowSeen = Date.now();
          joinSoundSeenRef.current[senderKey] = nowSeen;
          if (nowSeen - lastSeen > 60000 && nowSeen - joinedAtRef.current > 15000) {
            playSynthesizedSound('join');
          }
          // Fix Round 6: remember the peer's engine. A peer on the SFU
          // needs no P2P link, and if we built one while their engine
          // was unknown, close it now that we know.
          if (data.engine) peerEnginesRef.current[senderKey] = data.engine;
          if (data.engine === 'LIVEKIT' && engineTypeRef.current === 'LIVEKIT') closeP2PLink(senderKey);
          // A guest's signalling key is a random per-visit UUID, but
          // tiles are keyed by the meeting_participants row id (which
          // is also the guest's LiveKit identity). The guest sends its
          // row id with presence, so store the state under BOTH keys:
          // the sender key for the P2P mesh, the row id for the tiles.
          // Without this, a guest's "camera off" never reached their
          // tile and it waited forever for video that was never coming.
          const canonicalKey = data.participantRowId || senderKey;
          const peerStateFor = (prev: any) => ({
            name: data.name,
            isVideoOn: data.isVideoOn,
            isMuted: data.isMuted,
            isScreenSharing: data.isScreenSharing,
            screenTrackId: data.screenTrackId !== undefined ? data.screenTrackId : prev[senderKey]?.screenTrackId ?? prev[canonicalKey]?.screenTrackId ?? null,
            avatarUrl: data.avatarUrl || prev[senderKey]?.avatarUrl || prev[canonicalKey]?.avatarUrl || undefined,
            isSpeaking: prev[senderKey]?.isSpeaking || prev[canonicalKey]?.isSpeaking || false
          });
          setPeerStates(prev => {
            const next: { [peerKey: string]: any } = { ...prev, [senderKey]: peerStateFor(prev) };
            if (canonicalKey !== senderKey) next[canonicalKey] = peerStateFor(prev);
            return next;
          });

          // A peer discovered over the signalling channel: add them to the participant list if not present yet.
          // A late screen-share announcement can arrive after the track:
          // move any misclassified track into (or out of) the screen map.
          reclassifyScreenTracks(senderKey, !!data.isScreenSharing, data.screenTrackId ?? null);

          setParticipants(prev => {
            const exists = prev.some(p => p.id === senderKey || p.userId === senderKey || p.id === canonicalKey || p.userId === canonicalKey);
            if (exists) {
              if (!data.avatarUrl) return prev;
              return prev.map(p => (p.id === senderKey || p.userId === senderKey || p.id === canonicalKey || p.userId === canonicalKey) && p.avatarUrl !== data.avatarUrl ? { ...p, avatarUrl: data.avatarUrl } : p);
            }
            
            const initials = getParticipantInitials(data.name);
            let hash = 0;
            for (let i = 0; i < (data.name || '').length; i++) {
              hash = (data.name || '').charCodeAt(i) + ((hash << 5) - hash);
            }
            const hue = Math.abs(hash % 360);
            const avatarBg = `hsl(${hue}, 60%, 40%)`;

            const newDiscoveredParticipant: Participant = {
              id: canonicalKey,
              userId: canonicalKey,
              name: data.name || 'Participant',
              avatar: initials,
              avatarUrl: data.avatarUrl || undefined,
              role: 'Participant',
              isMuted: data.isMuted,
              isSpeaking: false,
              isVideoOn: data.isVideoOn,
              avatarBg: avatarBg
            };
            return [...prev, newDiscoveredParticipant];
          });

          // Lexicographical ordering resolves glare (only smaller key initiates)
          const isInitiator = myKey < senderKey;
          const existingPc = pcsRef.current[senderKey];
          const needsConnection = !existingPc || 
            existingPc.connectionState === 'failed' || 
            existingPc.connectionState === 'closed';

          // Fix Round 6: build the mesh only when it is actually the
          // transport, our engine is P2P (main-room fallback), or the
          // peer's is (their LiveKit failed, so the SFU cannot carry
          // them). Two LiveKit peers never mesh: their voices already
          // meet on the server, and a parallel mesh only doubles the
          // uplink and the jitter.
          // LiveKit-native breakouts: NEVER mesh inside a breakout room,
          // in either direction. Breakout media goes through the LiveKit
          // server; a mesh here would silently bring back peer-to-peer
          // breakout video (and the quality drop with several people).
          // A peer whose LiveKit failed inside a breakout stays without
          // media until their LiveKit retry lands, the honest failure,
          // not a quiet P2P downgrade.
          if (isInitiator && needsConnection && breakoutRoomRef.current === null && (engineTypeRef.current === 'P2P' || data.engine === 'P2P')) {
            initPeerConnection(senderKey);
          }
        }
      })
      .on('broadcast', { event: 'leave' }, (payload: any) => {
        const data = payload.payload;
        cleanupPeer(data.senderKey);
        // Round 3: shared leave sound, one soft tone when someone
        // really leaves (the sender never hears their own: self:false).
        if (data.senderKey !== myKey) playSynthesizedSound('leave');
      })
      .on('broadcast', { event: 'waitroom-request' }, (payload: any) => {
        // Phase 1 (item 4): host or co-host. A co-host gets the same
        // instant announcement, auto-admit and auto-decline as the
        // host; the admit route verifies the co-host server-side.
        if (canAdmitRef.current) {
          const data = payload.payload;
          // Admit by the DATABASE participant row id when the guest has
          // one, the signalling key alone matches no database row, so the
          // old admit updated zero rows and the guest stayed 'Waiting'
          // forever in the database (the 4s poll could never see Admitted).
          const admitKey = data.participantRowId || data.senderKey;
          // Already in the room (refresh rejoin): no second request.
          if (participantsRef.current.some(p => p.id === admitKey || p.id === data.senderKey || p.userId === data.senderKey)) {
            setWaitingList(prev => prev.filter(w => w.id !== admitKey && w.participantRowId !== admitKey && w.id !== data.senderKey));
            return;
          }

          if (isMeetingLocked) {
            handleAdmitParticipant(admitKey, 'Declined');
            return;
          }

          const isPreviouslyAdmitted = admittedKeys.has(data.senderKey) ||
            admittedKeys.has(admitKey) ||
            JSON.parse(localStorage.getItem(`admitted_keys_${meetingId}`) || '[]').includes(data.senderKey);

          // Feature 67, anti-raid: count distinct new joiners in a
          // rolling 30 second window. Five or more is a spike: for
          // the next 60 seconds every new joiner is held in the
          // waiting room for host approval, even when the waiting
          // room is off. Guests re-announce every 2 seconds, so only
          // the first sighting of each guest counts.
          let holdForRaid = false;
          if (antiRaidRef.current) {
            const nowMs = Date.now();
            const attempts = joinAttemptsRef.current;
            attempts.forEach((ts, key) => { if (nowMs - ts > 30000) attempts.delete(key); });
            if (!attempts.has(admitKey)) attempts.set(admitKey, nowMs);
            if (attempts.size >= 5 && raidSpikeUntilRef.current < nowMs) {
              raidSpikeUntilRef.current = nowMs + 60000;
              setAntiRaidSpikeUntil(raidSpikeUntilRef.current);
              if (nowMs - raidToastAtRef.current > 60000) {
                raidToastAtRef.current = nowMs;
                triggerToast('Anti-raid: joins held for approval.');
              }
            }
            holdForRaid = raidSpikeUntilRef.current > nowMs;
          }

          if ((!isWaitingRoomEnabled || isPreviouslyAdmitted) && !holdForRaid) {
            // The guest re-announces every 2s until their waiting room
            // unmounts, so without this guard the same guest is
            // auto-admitted (server call + decision broadcast) on every
            // announcement. Admit once per guest per 10s.
            const now = Date.now();
            if (now - (autoAdmittedAtRef.current[admitKey] || 0) > 10000) {
              autoAdmittedAtRef.current[admitKey] = now;
              handleAdmitParticipant(admitKey, 'Admitted');
            }
            return;
          }

          setWaitingList(prev => {
            // ONE entry per guest, keyed by the database row id once it
            // is known (else the signalling key). The 5s database poll
            // returns rows keyed by row id, so an entry keyed by the
            // signalling key would never match it and the same guest
            // showed twice, once per key. Normalising the id to the
            // row id here (and in the poll merge below) keeps both
            // writers on the same identity.
            const rowId = data.participantRowId;
            const existing = prev.find(p => p.id === data.senderKey || (rowId && (p.participantRowId === rowId || p.id === rowId)));
            if (existing) {
              return prev.map(p => p === existing
                ? { ...p, seenAt: Date.now(), ...(rowId && existing.id !== rowId ? { id: rowId, participantRowId: rowId } : {}) }
                : p);
            }
            return [...prev, { id: rowId || data.senderKey, name: data.name, participantRowId: rowId || undefined, seenAt: Date.now() }];
          });
        }
      })
      .on('broadcast', { event: 'end-meeting' }, () => {
        // Legacy path, the dedicated meeting-events channel is the
        // primary signal now (Phase 6). Kept so a client on the older
        // build still ends this one.
        if (!isAdmin) {
          enterEndedState('host-ended');
        }
      })
      .on('broadcast', { event: 'designate-admin' }, (payload: any) => {
        const data = payload.payload;
        setMeetingAdminId(data.newAdminId);
        setLocalAdminId(data.newAdminId);
        if (currentUser && data.newAdminId === currentUser.id) {
          alert(t('room.you_have_been_designated_as'));
        }
      })
      .on('broadcast', { event: 'settings-update' }, (payload: any) => {
        const data = payload.payload;
        // Fix Round 7 (#3): settings only arrive from the server now
        // (POST /api/meetings/control, host-verified). A broadcast
        // without the server marker is a forgery attempt - ignore it.
        if (data.server !== true) return;
        if (data.isWaitingRoomEnabled !== undefined) {
          setIsWaitingRoomEnabled(data.isWaitingRoomEnabled);
        }
        if (data.isChatLocked !== undefined) {
          setIsChatLocked(data.isChatLocked);
        }
        if (data.isChatSlowMode !== undefined) {
          setIsChatSlowMode(data.isChatSlowMode);
        }
        if (data.isMeetingLocked !== undefined) {
          setIsMeetingLocked(data.isMeetingLocked);
        }
        if (data.isScreenShareBlockedForGuests !== undefined) {
          setIsScreenShareBlockedForGuests(data.isScreenShareBlockedForGuests);
        }
        if (data.isMuteOnEntryEnabled !== undefined) {
          setIsMuteOnEntryEnabled(data.isMuteOnEntryEnabled);
          if (data.isMuteOnEntryEnabled && !isAdmin) {
            setIsMuted(true);
            if (localAudioTrackRef.current) {
              localAudioTrackRef.current.enabled = false;
            }
          }
        }
      })
      .on('broadcast', { event: 'chat-message' }, (payload: any) => {
        // Server broadcast of a new chat message (2026-12-11):
        // realtime postgres_changes never reaches anonymous guests,
        // this does. Dedupe by row id, replace own optimistic copy.
        const data = payload.payload;
        if (!data || data.server !== true || !data.message?.id) return;
        const msg = data.message;
        const mappedMsg = {
          id: msg.id,
          sender: msg.sender_name,
          text: msg.text,
          time: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          self: currentUser ? (msg.user_id === currentUser.id) : false
        };
        setMessages(prev => {
          if (prev.some(m => (m as any).id === mappedMsg.id)) return prev;
          const pendingIdx = prev.findIndex(m => (m as any).pending && m.self && m.sender === mappedMsg.sender && m.text === mappedMsg.text);
          if (pendingIdx >= 0) {
            const next = [...prev];
            next[pendingIdx] = { ...mappedMsg, self: true };
            return next;
          }
          return [...prev, mappedMsg];
        });
        if (!mappedMsg.self && (activePanelRef.current !== 'chat' || chatCenterTabRef.current !== 'chat')) {
          setUnreadChatCount(c => c + 1);
        }
      })
      .on('broadcast', { event: 'chat-message-deleted' }, (payload: any) => {
        // Phase 4 (B5): the server deleted a chat message for the
        // whole room. Only the server may do this, a broadcast
        // without the server marker is a forgery attempt, ignore it.
        const data = payload.payload;
        if (!data || data.server !== true || !data.messageId) return;
        removeChatMessageLocally(data.messageId);
      })
      .on('broadcast', { event: 'mute-all' }, (payload: any) => {
        // Fix Round 7 (#3): only the server may mute everyone.
        if (payload?.payload?.server !== true) return;
        if (!isAdmin) {
          setIsMuted(true);
          if (localAudioTrackRef.current) {
            localAudioTrackRef.current.enabled = false;
          }
          triggerToast(t('room.the_host_has_muted_everyone'));
        }
      })
      .on('broadcast', { event: 'mute-participant' }, (payload: any) => {
        const data = payload.payload;
        // Fix Round 7 (#3): only the server may mute a participant.
        if (data.server !== true) return;
        // Match by signalling key OR our own participant row id
        // (guests have user_id NULL, so a row-id target is the only
        // form that reaches them).
        if ((data.targetUserId === myKey || (data.targetRowId && myParticipantRowId && data.targetRowId === myParticipantRowId)) && !isAdmin) {
          setIsMuted(true);
          if (localAudioTrackRef.current) {
            localAudioTrackRef.current.enabled = false;
          }
          triggerToast(t('room.you_have_been_muted_by'));
        }
      })
      .on('broadcast', { event: 'remove-participant' }, async (payload: any) => {
        const data = payload.payload;
        // Fix Round 7 (#3): only the server may remove a participant.
        if (data.server !== true) return;
        // Match by signalling key OR by our own meeting_participants row id
        // (guests have user_id NULL, so their myKey never matches a user id).
        const isMe = data.targetUserId === myKey || (data.targetRowId && myParticipantRowId && data.targetRowId === myParticipantRowId);
        if (isMe) {
          // Phase A (4): a host can never be removed, the server
          // refuses it, so a matching target on the host's own client
          // is a stale or wrong key, not an ejection. Without this
          // guard the host's tab could end its own meeting on a kick
          // meant for someone else (the unconfirmed 2026-11-13 crash:
          // the host tab died on a kick; this self-eject path is the
          // one place a kick could take the host down with it).
          if (isAdminRef.current) return;
          // Round 9 (9A): the server kept our row as 'Removed' (the
          // rejoin block), do NOT delete it, and do not alert: the
          // removed screen IS the message.
          enterEndedState('removed');
          return;
        }
        // Phase A (4): someone else was kicked, clean them up locally
        // now instead of waiting for the next participants poll, so
        // their tile and peer connection go away at once. Never throws:
        // a broadcast handler must not be able to wedge the room.
        try {
          cleanupPeer(data.targetRowId || data.targetUserId);
        } catch (e) { /* local cleanup is best-effort */ }
      })
      .on('broadcast', { event: 'disable-video-all' }, (payload: any) => {
        // Fix Round 7 (#3): only the server may disable everyone's video.
        if (payload?.payload?.server !== true) return;
        if (!isAdmin) {
          setIsVideoOn(false);
          if (localVideoTrackRef.current) {
            localVideoTrackRef.current.enabled = false;
          }
          triggerToast(t('room.the_host_has_disabled_everyones'));
        }
      })
      .on('broadcast', { event: 'play-sound' }, (payload: any) => {
        const data = payload.payload;
        // Clapping stays silent (Suku, 2026-12-11), even from older clients.
        if (data.soundType === 'applause') return;
        playSynthesizedSound(data.soundType);
      })
      .on('broadcast', { event: 'applause-rain' }, () => { setRainTrigger(Date.now()); })
      .on('broadcast', { event: 'launch-poll' }, (payload: any) => {
        const data = payload.payload;
        setPolls(prev => {
          if (prev.some(p => p.id === data.poll.id)) return prev;
          return [...prev, data.poll];
        });
      })
      .on('broadcast', { event: 'vote-poll' }, (payload: any) => {
        // Every client counts votes itself (with per-voter dedup), so polls
        // work even when no admin is present. A voter changing their mind
        // moves their vote instead of inflating the count.
        const data = payload.payload;
        applyPollVote(data.pollId, data.optionIndex, data.voterId);
      })
      .on('broadcast', { event: 'update-poll-results' }, (payload: any) => {
        const data = payload.payload;
        setPolls(prev => prev.map(p => p.id === data.pollId ? { ...p, votes: data.votes } : p));
      })
      .on('broadcast', { event: 'close-poll' }, (payload: any) => {
        // Phase 1, the host closed a poll: voting stops everywhere at
        // once, results are shown to everyone, and a quiz reveals its
        // correct answer + leaderboard.
        const data = payload.payload;
        if (!data?.pollId) return;
        setPolls(prev => prev.map(p => p.id === data.pollId ? { ...p, isClosed: true } : p));
      })
      .on('broadcast', { event: 'media-filter' }, (payload: any) => {
        const data = payload.payload;
        setPeerStates(prev => {
          if (!prev[data.senderKey]) return prev;
          return {
            ...prev,
            [data.senderKey]: { 
              ...prev[data.senderKey], 
              videoFilter: data.filter,
              isStudioLightEnabled: data.isStudioLightEnabled
            }
          };
        });
      })
      .on('broadcast', { event: 'live-caption' }, (payload: any) => {
        const data = payload.payload;
        setActiveCaption({ name: data.senderName, text: data.text });
        
        if (data.isFinal) {
          const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          setTranscripts(prev => [...prev, { name: data.senderName, text: data.text, time, at: new Date().toISOString(), sourceLang: data.sourceLang === 'fr' ? 'fr' : 'en' }]);
          setTimeout(() => {
            setActiveCaption(null);
          }, 4000);
        }
      })
      .on('broadcast', { event: 'hand-raise' }, (payload: any) => {
        const data = payload.payload;
        // A malformed raise (no user, no name) used to enter the queue
        // as an entry no tile or badge could ever match, and a missing
        // timestamp sorted it to the front of the queue.
        if (!data || typeof data.userId !== 'string' || !data.userId || typeof data.name !== 'string' || !data.name) return;
        const raise = { ...data, timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now() };
        setHandRaises(prev => [...prev.filter(hr => hr.userId !== raise.userId), raise]);
        // The raise itself is the sound trigger: one sound per reason,
        // played for everyone in the room. The raiser is not echoed by
        // the broadcast, so they play their own sound locally in
        // toggleHandRaise; everyone else plays it here.
        if (data.userId !== myKey) playSynthesizedSound(handRaiseSoundKey(data.reason));
      })
      .on('broadcast', { event: 'lower-hand' }, (payload: any) => {
        const data = payload.payload;
        if (!data || typeof data.userId !== 'string' || !data.userId) return;
        if (data.userId === myKey) {
          setLocalHandRaised(false);
          setHandRaiseReason(null);
        }
        setHandRaises(prev => prev.filter(hr => hr.userId !== data.userId));
      })
      .on('broadcast', { event: 'clear-all-hands' }, () => {
        setLocalHandRaised(false);
        setHandRaiseReason(null);
        setHandRaises([]);
      })
      .on('broadcast', { event: 'spotlight-set' }, (payload: any) => {
        const data = payload.payload;
        // Phase B (14): the host's spotlight is for everyone, show it,
        // and switch to speaker view so it is actually visible.
        if (data?.peerKey) {
          setSpotlightKey(data.peerKey);
          setLayoutMode('speaker');
        }
      })
      .on('broadcast', { event: 'spotlight-clear' }, () => {
        setSpotlightKey(null);
      })
      .on('broadcast', { event: 'signal' }, (payload: any) => {
        const data = payload.payload;
        if (data.targetKey === myKey) {
          handleSignal(data);
        }
      })
      .on('broadcast', { event: 'reaction' }, (payload: any) => {
        const data = payload.payload;
        triggerReaction(data.senderKey, data.emoji);
        // Reactions are silent (Suku, 2026-12-11): visual only, no sound.
      })
      .on('broadcast', { event: 'new-question' }, (payload: any) => {
        const data = payload.payload;
        setQaQuestions(prev => {
          if (prev.some(q => q.id === data.id)) return prev;
          return [...prev, { ...data, createdAt: data.createdAt ?? Date.now(), answered: data.answered ?? false }];
        });
        showQaBanner({ id: data.id, text: data.text, author: data.author || 'Guest' });
      })
      .on('broadcast', { event: 'hide-question' }, (payload: any) => {
        const data = payload.payload;
        setQaBanner(prev => (prev && prev.id === data.id ? null : prev));
        setHighlightedQaId(prev => (prev === data.id ? null : prev));
      })
      .on('broadcast', { event: 'upvote-question' }, (payload: any) => {
        const data = payload.payload;
        setQaQuestions(prev => prev.map(q => q.id === data.questionId ? { ...q, upvotes: data.upvotes, upvotedBy: data.upvotedBy } : q));
      })
      .on('broadcast', { event: 'answer-question' }, (payload: any) => {
        const data = payload.payload;
        setQaQuestions(prev => prev.map(q => q.id === data.questionId ? { ...q, answered: !!data.answered } : q));
      })
      .on('broadcast', { event: 'pin-question' }, (payload: any) => {
        const data = payload.payload;
        setQaQuestions(prev => prev.map(q => q.id === data.questionId ? { ...q, pinned: !!data.pinned } : q));
      })
      .on('broadcast', { event: 'stage-update' }, (payload: any) => {
        const data = payload.payload || {};
        if (Array.isArray(data.stageKeys)) setStageKeys(data.stageKeys);
        if (typeof data.scene === 'string') setStageScene(data.scene);
        if (typeof data.panic === 'boolean') setStagePanic(data.panic);
        if (typeof data.banner === 'string') setStageBanner(data.banner);
        if ('featuredComment' in data) setFeaturedComment(data.featuredComment || null);
        if (typeof data.shareApproved === 'boolean') setStageShareApproved(data.shareApproved);
        if (data.orientation === 'portrait' || data.orientation === 'landscape' || data.orientation === 'auto') setStageOrientation(data.orientation);
        if (typeof data.watermark === 'boolean') setStageWatermark(data.watermark);
      })
      .on('broadcast', { event: 'lucky-draw' }, (payload: any) => {
        const data = payload.payload || {};
        setLuckyDraw({
          spinning: !!data.spinning,
          current: typeof data.current === 'string' ? data.current : '',
          winner: typeof data.winner === 'string' && data.winner ? data.winner : null,
        });
        if (!data.spinning && data.winner) triggerToast(`Lucky draw winner: ${data.winner}`);
      })
      .on('broadcast', { event: 'anti-raid-update' }, (payload: any) => {
        const enabled = !!payload.payload?.enabled;
        setAntiRaidOn(enabled);
        antiRaidRef.current = enabled;
      })
      .on('broadcast', { event: 'delegation-update' }, (payload: any) => {
        if (payload.payload?.delegations) setDelegations(payload.payload.delegations);
      })
      .on('broadcast', { event: 'quick-feedback' }, (payload: any) => {
        const kind = payload.payload?.kind;
        if (kind === 'yes' || kind === 'no') {
          registerQuickFeedback(kind);
          const senderKey = payload.payload?.senderKey;
          if (typeof senderKey === 'string' && senderKey) {
            triggerReaction(senderKey, kind === 'yes' ? 'Yes' : 'No');
          }
        }
      })
      .on('broadcast', { event: 'agenda-update' }, (payload: any) => {
        const items = Array.isArray(payload.payload?.items) ? payload.payload.items : [];
        setAgendaItems(items);
        if (items.length > 0) setAgendaNoteVisible(true);
      })
      .on('broadcast', { event: 'agenda-request' }, () => {
        // Only the host answers a joiner's request for the agenda.
        if (isAdminRef.current && agendaItemsRef.current.length > 0 && sigChannelRef.current) {
          sigChannelRef.current.send({ type: 'broadcast', event: 'agenda-update', payload: { items: agendaItemsRef.current } });
        }
      })
      .on('broadcast', { event: 'meeting-countdown' }, (payload: any) => {
        const endsAt = typeof payload.payload?.endsAt === 'number' ? payload.payload.endsAt : null;
        // Ignore heartbeats that repeat the value we already have, so
        // the alert thresholds are not re-armed every 30 seconds.
        if (endsAt === countdownEndsAtRef.current) return;
        applyCountdownEndsAt(endsAt);
      })
      .on('broadcast', { event: 'meeting-countdown-request' }, () => {
        if (isAdminRef.current && countdownEndsAtRef.current && sigChannelRef.current) {
          sigChannelRef.current.send({ type: 'broadcast', event: 'meeting-countdown', payload: { endsAt: countdownEndsAtRef.current } });
        }
      })
      // Phase 3 (Feature 1): start-breakout / end-breakout used to be
      // handled here, but this P2P signalling channel splits per room
      // (-breakout-N), so the host could not reach split rooms over it.
      // Both events now live on the meeting-events channel above, along
      // with move-breakout and breakout-broadcast.
      .on('broadcast', { event: 'media-state' }, (payload: any) => {
        const data = payload.payload;
        if (data.senderKey !== myKey) {
          const mediaCanonicalKey = data.participantRowId || data.senderKey;
          setPeerStates(prev => {
            const current = prev[data.senderKey] || prev[mediaCanonicalKey] || {
              name: 'Participant',
              isSpeaking: false
            };
            const updated = {
              ...current,
              isVideoOn: data.isVideoOn,
              isMuted: data.isMuted,
              isScreenSharing: data.isScreenSharing,
              screenTrackId: data.screenTrackId !== undefined ? data.screenTrackId : (current as any).screenTrackId ?? null
            };
            const next: { [peerKey: string]: any } = { ...prev, [data.senderKey]: updated };
            if (mediaCanonicalKey !== data.senderKey) next[mediaCanonicalKey] = updated;
            return next;
          });
          // The track may have arrived before this announcement: re-route
          // any video track it misclassified, in either direction.
          reclassifyScreenTracks(data.senderKey, !!data.isScreenSharing, data.screenTrackId ?? null);
        }
      })
      .on('broadcast', { event: 'ping' }, (payload: any) => {
        const data = payload.payload;
        if (data.senderKey !== myKey) {
          sigChannel.send({
            type: 'broadcast',
            event: 'pong',
            payload: {
              targetKey: data.senderKey,
              senderKey: myKey,
              timestamp: data.timestamp
            }
          });
        }
      })
      .on('broadcast', { event: 'pong' }, (payload: any) => {
        const data = payload.payload;
        if (data.targetKey === myKey) {
          const rtt = Date.now() - data.timestamp;
          const latency = Math.round(rtt / 2);
          setPeerStates(prev => {
            if (!prev[data.senderKey]) return prev;
            return {
              ...prev,
              [data.senderKey]: { ...prev[data.senderKey], latency }
            };
          });
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          // Announce local user presence
          sigChannel.send({
            type: 'broadcast',
            event: 'presence',
            payload: {
              senderKey: myKey,
              participantRowId: myParticipantRowId || undefined,
              name: currentUser?.name || 'Guest',
          avatarUrl: currentUser?.avatar_url && /^https?:\/\//.test(currentUser.avatar_url) ? currentUser.avatar_url : undefined,
              avatarUrl: currentUser?.avatar_url && /^https?:\/\//.test(currentUser.avatar_url) ? currentUser.avatar_url : undefined,
              // Fix Round 6: peers need to know our engine, a P2P-only
              // peer can only reach us over the mesh, a LiveKit peer
              // must not build one to us.
              engine: engineTypeRef.current,
              // Read live values from refs: this closure is frozen at the
              // signalling effect's last run and would otherwise re-broadcast
              // a stale isScreenSharing=false every 6s.
              isVideoOn: isVideoOnRef.current,
              isMuted: isMutedRef.current,
              isScreenSharing: isScreenSharingRef.current,
              screenTrackId: isScreenSharingRef.current ? (screenStreamRef.current?.getVideoTracks()[0]?.id ?? null) : null
            }
          });

          // A participant who joins mid-meeting asks the host for the
          // current agenda, so it appears as a sticky note on arrival.
          if (!isAdminRef.current) {
            setTimeout(() => {
              if (sigChannelRef.current) {
                sigChannelRef.current.send({ type: 'broadcast', event: 'agenda-request', payload: { senderKey: myKey } });
                sigChannelRef.current.send({ type: 'broadcast', event: 'meeting-countdown-request', payload: { senderKey: myKey } });
              }
            }, 1500);
          }

          // Start calling tone loop until a peer joins (only for P2P calls)
          if (isP2PCall) {
            startRingSound();
          }
        }
      });

    // Check ringing loop: if someone connects, stop ring chimes
    const ringingCheck = setInterval(() => {
      if (Object.keys(pcsRef.current).length > 0) {
        stopRingSound();
      }
    }, 1500);

    // Keep broadcasting presence and latency ping requests
    const intervalPresence = setInterval(() => {
      sigChannel.send({
        type: 'broadcast',
        event: 'presence',
        payload: {
          senderKey: myKey,
          participantRowId: myParticipantRowId || undefined,
          name: currentUser?.name || 'Guest',
          avatarUrl: currentUser?.avatar_url && /^https?:\/\//.test(currentUser.avatar_url) ? currentUser.avatar_url : undefined,
          engine: engineTypeRef.current,
          // Live values from refs -- see the SUBSCRIBED announce above.
          isVideoOn: isVideoOnRef.current,
          isMuted: isMutedRef.current,
          isScreenSharing: isScreenSharingRef.current,
          screenTrackId: isScreenSharingRef.current ? (screenStreamRef.current?.getVideoTracks()[0]?.id ?? null) : null
        }
      });
    }, 6000);

    const intervalPing = setInterval(() => {
      sigChannel.send({
        type: 'broadcast',
        event: 'ping',
        payload: {
          senderKey: myKey,
          timestamp: Date.now()
        }
      });
    }, 8000);

    return () => {
      // Broadcast instant leave message
      if (sigChannelRef.current) {
        sigChannelRef.current.send({
          type: 'broadcast',
          event: 'leave',
          payload: {
            senderKey: myKey
          }
        });
      }

      sigChannel.unsubscribe();
      stopRingSound();
      clearInterval(ringingCheck);
      clearInterval(intervalPresence);
      clearInterval(intervalPing);
      // Close all connections
      Object.keys(pcsRef.current).forEach(cleanupPeer);
    };
  }, [stream, isMediaInitialized, breakoutRoom]);

  // Breakout Countdown Timer Effect
  useEffect(() => {
    if (breakoutTimeRemaining === null) return;
    if (breakoutTimeRemaining <= 0) {
      if (canModerate) {
        handleEndBreakouts();
      } else {
        // Phase A (6) backstop: the host's end-breakout broadcast is
        // the normal way back, but a rejoiner who missed it must not
        // sit alone in a dead breakout room once the time is up.
        clearStoredBreakout(meetingId);
        breakoutActiveRef.current = false;
        enterBreakoutRoom(null);
        setBreakoutTimeRemaining(null);
      }
      return;
    }
    const timer = setTimeout(() => {
      setBreakoutTimeRemaining(prev => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [breakoutTimeRemaining, canModerate]);

  // Screen sharing track feed replacement injector (User gesture compliant)
  const startScreenShare = async (): Promise<boolean> => {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      triggerToast(t('room.screen_sharing_is_not_supported'));
      return false;
    }
    setScreenShareError(null);
    setScreenShareStarting(true);
    screenShareStartingRef.current = true;
    try {
      const constraints = getWebRTCScreenshareConstraints();
      // audio: true asks the browser for system audio with the share
      // (Chrome/Edge: pick a tab or window, "Share audio", to include
      // the sound of a video you play). Not every choice provides audio:
      // sharing a whole screen often has no audio track, and Firefox does
      // not support it at all, when no audio track arrives we say so
      // plainly instead of pretending the share has sound.
      // Fix Round 8 (#3): getDisplayMedia can hang forever without
      // opening a picker (notably in automated/headless browsers, and
      // when the browser's picker is blocked), the old code awaited it
      // with no timeout, so the click looked dead with no error at all.
      // Race it against a 25 s timeout and say so honestly.
      const displayStream = await Promise.race([
        navigator.mediaDevices.getDisplayMedia({
          video: constraints.video,
          audio: true
        }),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(Object.assign(new Error('Screen picker timed out'), { name: 'PickerTimeoutError' })), 25000)),
      ]);
      setScreenShareStarting(false);
      screenShareStartingRef.current = false;

      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        displayStream.getTracks().forEach(t => t.stop());
        setScreenShareStarting(false);
        triggerToast(t('room.screen_sharing_started_but_no'));
        return false;
      }
      const screenAudioTrack = displayStream.getAudioTracks()[0] || null;
      // Phase C2b (5): keep the audio track so the sound toggle can
      // silence and resume it while sharing. The track starts in the
      // state of the toggle.
      screenAudioTrackRef.current = screenAudioTrack;
      if (screenAudioTrack) screenAudioTrack.enabled = shareSoundOnRef.current;

      setScreenStream(displayStream);
      screenStreamRef.current = displayStream;

      const video = document.createElement('video');
      video.srcObject = displayStream;
      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;

      video.onloadedmetadata = () => {
        video.play();
        screenVideoRef.current = video;
      };

      // Swap webcam video tracks with screen share tracks in all active peer connections
      livekitScreenTrackRef.current = screenTrack;

      screenSendersRef.current = {};
      const addedAt = Date.now();
      Object.keys(pcsRef.current).forEach(peerKey => {
        const pc = pcsRef.current[peerKey];
        const sender = pc.addTrack(screenTrack, displayStream);
        screenSendersRef.current[peerKey] = sender;
        // addTrack must renegotiate the connection or remotes never receive
        // the track. onnegotiationneeded normally does this; the safety net
        // retries explicitly if it never fires.
        ensureRenegotiation(peerKey, addedAt);
      });

      // Publish the screen to LiveKit too, so participants connected over
      // the LiveKit engine see it -- not just the peer-to-peer ones.
      await publishLiveKitTrack(screenTrack, Track.Source.ScreenShare);
      // Phase A (1): verify the share actually reached the video
      // server, but ONLY while the room is on the video server. When
      // the room fell back to a direct connection, or is still
      // reconnecting, there is no publication to verify and the direct
      // senders above already carry the share. The old check ran
      // whenever the room object existed, so on a direct connection it
      // always failed and showed "Your screen could not be shared"
      // for a share that was working. A failed verify is never shown
      // to the user any more: the publish is retried quietly in the
      // background and the share stays up.
      const livekitRoom = livekitRoomRef.current;
      if (livekitRoom && livekitRoom.state === 'connected') {
        let screenPublished = false;
        for (let attempt = 0; attempt < 8 && !screenPublished; attempt++) {
          try {
            const pub = livekitRoom.localParticipant.getTrackPublication(Track.Source.ScreenShare);
            // pub.track is the LiveKit wrapper; readyState lives on
            // the raw track. Checking the wrapper always read
            // undefined, so this loop always "retried" by
            // republishing, which used to stop the live share.
            screenPublished = !!pub?.track && pub.track.mediaStreamTrack.readyState === 'live';
          } catch (e) { /* publication unreadable: retry below */ }
          if (screenPublished) break;
          if (attempt < 7) {
            await new Promise(r => setTimeout(r, 1500));
            if (livekitScreenTrackRef.current?.readyState === 'live') {
              await publishLiveKitTrack(livekitScreenTrackRef.current, Track.Source.ScreenShare);
            }
          }
        }
        if (!screenPublished) {
          // Quiet background retry only: the share stays up (the direct
          // path may still carry it) and no error is shown to anyone.
          console.warn('[Screen Share] Screen track is not confirmed on the video server yet, retrying quietly in the background.');
          void (async () => {
            for (let attempt = 0; attempt < 5; attempt++) {
              await new Promise(r => setTimeout(r, 4000));
              const track = livekitScreenTrackRef.current;
              const room = livekitRoomRef.current;
              if (!track || track.readyState !== 'live' || !room || room.state !== 'connected') return;
              try {
                const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
                if (pub?.track && pub.track.mediaStreamTrack.readyState === 'live') return;
              } catch (e) { /* retry below */ }
              await publishLiveKitTrack(track, Track.Source.ScreenShare);
            }
          })();
        }
      }
      // System audio, when the browser provided it: published as the
      // screen-share audio source on LiveKit and added to every P2P peer
      // connection, so remotes hear the shared video's sound.
      if (screenAudioTrack) {
        await publishLiveKitTrack(screenAudioTrack, Track.Source.ScreenShareAudio);
        Object.keys(pcsRef.current).forEach(peerKey => {
          const pc = pcsRef.current[peerKey];
          try { pc.addTrack(screenAudioTrack, displayStream); } catch (e) {}
        });
      }

      // Broadcast screenshare media state changes (with the screen track
      // id so receivers can recognise the track even if it arrives first).
      broadcastMediaState({ isScreenSharing: true });

      // A fresh capture: any later `ended` event is unexpected until the
      // user stops the share from our own button.
      screenShareStoppedByUserRef.current = false;

      screenTrack.onended = () => {
        if (screenShareStoppedByUserRef.current) {
          // Deliberate stop (our Stop button, or the room unmounting).
          stopScreenShare();
          setIsScreenSharing(false);
          return;
        }
        // Unexpected end: iOS / the browser ended the capture (app switch,
        // call, screen lock, Control Centre). The track is dead and cannot
        // be restarted, and re-acquiring needs a real user tap
        // (getDisplayMedia without one is rejected), so tear the dead
        // track down but do NOT silently drop the share: show a notice
        // with a one-tap restart instead.
        screenShareStoppedByUserRef.current = true; // silence the re-entrant onended from stopScreenShare()
        stopScreenShare();
        setIsScreenSharing(false);
        const msg = 'Your screen share ended by itself, your phone stopped the capture (switching apps, a call, or the screen locking can do this). Tap Try again to share again.';
        setScreenShareError(msg);
        triggerToast(msg);
      };

      setIsScreenSharing(true);
      triggerToast(screenAudioTrack
        ? 'Sharing with sound.'
        : 'Sharing without sound. Pick a tab, tick Share audio.');
      return true;
    } catch (err: any) {
      console.warn('[Screen Share] Permission denied or failed.', err);
      if (screenStreamRef.current) {
        screenShareStoppedByUserRef.current = true;
        stopScreenShare();
      }
      screenVideoRef.current = null;
      setScreenShareStarting(false);
      screenShareStartingRef.current = false;
      setIsScreenSharing(false);
      // Every failure path tells the user why -- a silent no-op here is
      // what made sharing look broken when the picker was cancelled or
      // permission was denied.
      const reason = err?.name === 'NotAllowedError'
        ? 'Screen sharing was blocked -- allow screen sharing in your browser and try again.'
        : err?.name === 'NotFoundError'
        ? 'No screen or window was available to share -- try again and pick a screen or window.'
        : err?.name === 'NotReadableError'
        ? 'Your screen could not be captured right now -- another app may be using it. Try again.'
        : err?.name === 'AbortError'
        ? 'Screen sharing was cancelled before it started.'
        : err?.name === 'OverconstrainedError'
        ? 'Your browser refused the screen capture settings -- try again.'
        : err?.name === 'PickerTimeoutError'
        ? 'The screen picker did not open, check that screen sharing is allowed for this browser, then try again.'
        : t('room.screen_sharing_could_not_start', { v1: err?.message || 'unknown error' });
      triggerToast(reason);
      setScreenShareError(reason);
      return false;
    }
  };

  const handleToggleScreenShare = async () => {
    // A second tap while the picker is still opening must not start a
    // second capture: the first tap already owns the picker.
    if (screenShareStarting || screenShareStartingRef.current) return;
    // Live Interview Mode: the candidate cannot share their screen, in
    // an interview the interviewer shares and the candidate watches.
    // The attempt is flagged (the monitor's reportScreenShareAttempt)
    // instead of opening the picker.
    if (isInterviewCandidate) {
      interviewMonitor.reportScreenShareAttempt();
      return;
    }
    if (isScreenShareBlockedForGuests && !isAdmin) {
      alert(t('room.screen_sharing_is_blocked_by'));
      return;
    }
    const nextVal = !isScreenSharing;
    if (nextVal) {
      const success = await startScreenShare();
      if (success) {
        setIsScreenSharing(true);
      }
    } else {
      screenShareStoppedByUserRef.current = true;
      stopScreenShare();
      setIsScreenSharing(false);
    }
  };

  useEffect(() => {
    return () => {
      screenShareStoppedByUserRef.current = true;
      stopScreenShare();
    };
  }, []);

  // Phase C2b (1), send one remote control event to the sharer over
  // the LiveKit data channel. Only the granted controller sends, and
  // only to the sharer named in the live grant.
  const sendRemoteControlData = (msg: Record<string, unknown>) => {
    const room = livekitRoomRef.current;
    const grant = remoteGrantRef.current;
    if (!room || !grant || grant.controllerKey !== myCanonicalKey) return;
    try {
      const data = new TextEncoder().encode(JSON.stringify({ kind: 'remote-control', ...msg }));
      room.localParticipant.publishData(data, { reliable: true, destinationIdentities: [grant.sharerKey] });
    } catch (e) { /* data channel down: the control just does not move */ }
  };
  // Pointer over the shared screen frame: position is relative
  // (0..1), so it lands in the same place on any screen size.
  // Moves are throttled to about 30 per second.
  const handleSharePointer = (e: React.PointerEvent, type: 'move' | 'down') => {
    if (!amRemoteController || !currentSharerKey) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (type === 'move') {
      const now = Date.now();
      if (now - remotePointerLastSentRef.current < 33) return;
      remotePointerLastSentRef.current = now;
    }
    sendRemoteControlData({ type: type === 'move' ? 'pointer' : 'click', x, y });
  };
  // Keys go to the sharer while controlling, unless the controller is
  // typing in their own input (chat, notes), which stays theirs.
  useEffect(() => {
    if (!amRemoteController) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      // Slide keys first: next, next, next. These turn the pages of
      // a document open in GiinMeet's document viewer on the
      // sharer's side (handled there). A browser cannot press keys
      // inside PowerPoint or any other app on the sharer's computer,
      // so OS-level slide control is not something this can do; the
      // document viewer is the real in-app slide path.
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        sendRemoteControlData({ type: 'slide', dir: 1 });
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        sendRemoteControlData({ type: 'slide', dir: -1 });
      } else if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter') {
        sendRemoteControlData({ type: 'key', key: e.key });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amRemoteController]);

  // Phase C2b (5), screen share sound toggle. The audio track is
  // captured with the share and silenced with enabled=false, so the
  // toggle works on both the LiveKit and the peer-to-peer path, and
  // turning it back on resumes the same track. Sound shares only
  // while the sharer has it on.
  const setShareSound = (on: boolean) => {
    setShareSoundOn(on);
    const track = screenAudioTrackRef.current;
    if (track) {
      track.enabled = on;
      triggerToast(on
        ? 'Screen sound on.'
        : 'Screen sound off.');
    } else if (isScreenSharing) {
      triggerToast(on
        ? 'No audio track. Reshare for sound.'
        : 'Screen sound is off for the next share.');
    }
  };

  const stopScreenShare = () => {
    // Stop via the ref mirror: this is also called from the track's
    // onended handler and the unmount cleanup, both of which close over
    // stale state where `screenStream` is still null -- using the ref is
    // what actually stops the capture.
    const liveScreenStream = screenStreamRef.current || screenStream;
    if (liveScreenStream) {
      liveScreenStream.getTracks().forEach(track => track.stop());
      setScreenStream(null);
      screenStreamRef.current = null;
    }
    screenVideoRef.current = null;
    // Unpublish from LiveKit so remote tiles stop showing the screen.
    livekitScreenTrackRef.current = null;
    screenAudioTrackRef.current = null;
    unpublishLiveKitTrack(Track.Source.ScreenShare);
    unpublishLiveKitTrack(Track.Source.ScreenShareAudio);

    // Remove screenshare track senders from all peer connections
    const removedAt = Date.now();
    Object.keys(screenSendersRef.current).forEach(peerKey => {
      const sender = screenSendersRef.current[peerKey];
      const pc = pcsRef.current[peerKey];
      if (pc && sender) {
        try {
          pc.removeTrack(sender);
          // Removing a track also needs renegotiation or remotes keep a
          // dead track.
          ensureRenegotiation(peerKey, removedAt);
        } catch (e) {
          console.warn(e);
        }
      }
    });
    screenSendersRef.current = {};

    // Broadcast screenshare media state changes
    broadcastMediaState({ isScreenSharing: false });
  };

  // Phase D (37): load the encryption flag on mount, so Host
  // Controls shows the real setting even before the video connects.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await giinApi.getE2eeStatus(meetingId);
        if (active) setE2eeEnabled(!!status.enabled);
      } catch (e) { /* unencrypted until proven otherwise */ }
    })();
    return () => { active = false; };
  }, [meetingId]);

  // Hosts and co-hosts check for waiting participants via realtime and fallback polling
  useEffect(() => {
    if (!canAdmit) return;
    const checkWaitroom = async () => {
      try {
        const list = await giinApi.getWaitingParticipants(meetingId);
        // The database is the truth for anyone with a row: an entry
        // whose row is no longer Waiting (admitted, declined, left)
        // drops out on this poll, never lingers as a stale request.
        // The old merge kept every previous entry forever, so an
        // admitted person still showed Admit or Decline. Only a
        // broadcast-only guest (no row id yet, announced in the last
        // few seconds, re-announces every 2s) is carried over, so
        // they do not flicker before their row is visible.
        // Anyone already in the room never shows as waiting.
        const inRoom = new Set<string>();
        participantsRef.current.forEach((p: any) => {
          if (p.id) inRoom.add(p.id);
          if (p.userId) inRoom.add(p.userId);
        });
        setWaitingList(prev => {
          const now = Date.now();
          const dbEntries = list
            .map((row: any) => ({ ...row, participantRowId: row.id }))
            .filter((e: any) => !inRoom.has(e.id) && !(e.user_id && inRoom.has(e.user_id)));
          const dbKeys = new Set<string>();
          dbEntries.forEach((e: any) => { dbKeys.add(e.id); if (e.user_id) dbKeys.add(e.user_id); });
          const broadcastOnly = prev.filter((e: any) =>
            !e.participantRowId &&
            e.seenAt && now - e.seenAt < 12000 &&
            !inRoom.has(e.id) && !dbKeys.has(e.id));
          return [...dbEntries, ...broadcastOnly];
        });
      } catch (err) {
        console.error(err);
      }
    };
    checkWaitroom();

    // Subscribe to host waitroom additions
    const channel = supabase
      .channel(`host-waitroom-${meetingId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meeting_participants' },
        (payload: any) => {
          const row = payload.new || payload.old;
          if (row && row.meeting_id === meetingId) {
            checkWaitroom();
          }
        }
      )
      .subscribe();

    const interval = setInterval(checkWaitroom, 5000);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [meetingId, canAdmit]);

  // Handle host admission action - host-verified, server-side.
  // Fix Round 7 (#4): the route flips the row and broadcasts the
  // decision with a server marker. The old direct client-side row
  // update (under a public UPDATE policy) let anyone admit themselves,
  // and the decision broadcast had no sender check.
  const handleAdmitParticipant = async (participantId: string, status: 'Admitted' | 'Declined') => {
    // Phase 1 (item 4): a repeat tap while this admit/decline is in
    // flight sends no second request to the admit route.
    const admitKey = participantId + ':' + status;
    if (admitInFlightRef.current.has(admitKey)) return;
    admitInFlightRef.current.add(admitKey);
    try {
      const result = await giinApi.admitParticipant(meetingId, participantId, status, {
        isWaitingRoomEnabled,
        isChatLocked,
        isMeetingLocked,
        isScreenShareBlockedForGuests,
        isMuteOnEntryEnabled
      });
      if (!result.rowUpdated) {
        triggerToast(t('room.that_guest_is_no_longer'));
      }
    } catch (err: any) {
      admitInFlightRef.current.delete(admitKey);
      triggerToast(err?.message || 'Could not admit the participant - please try again.');
      return;
    }
    try {
      
      if (status === 'Admitted') {
        setAdmittedKeys(prev => {
          const next = new Set(prev);
          next.add(participantId);
          try {
            localStorage.setItem(`admitted_keys_${meetingId}`, JSON.stringify([...next]));
          } catch (e) {}
          return next;
        });
      }

      // Clear every entry for this person at once: row id, signalling
      // key, and any duplicate row for the same account. One decision,
      // no stale request left showing Admit or Decline.
      setWaitingList(prev => {
        const target = prev.find(p => p.id === participantId || p.participantRowId === participantId);
        const userId = target?.user_id;
        return prev.filter(p =>
          p.id !== participantId &&
          p.participantRowId !== participantId &&
          !(userId && p.user_id === userId));
      });
    } catch (err) {
      console.error(err);
    }
    // Phase 1 (item 4): the call has settled, so the same guest
    // can be admitted again later if they leave and rejoin.
    admitInFlightRef.current.delete(admitKey);
  };

  // Phase D (38): admit everyone waiting, up to the tier capacity.
  const handleAdmitAll = async () => {
    try {
      const result = await giinApi.admitAllWaiting(meetingId);
      // Clear now; the 5s poll refills only anyone still waiting.
      if (result.admitted > 0) setWaitingList([]);
      triggerToast(
        result.admitted > 0
          ? t('room.admitted_result', { v1: result.admitted, v2: result.admitted === 1 ? t('room.person') : t('room.people'), v3: result.waitingLeft > 0 ? t('room.still_waiting', { v1: result.waitingLeft, v2: result.full ? t('room.room_full_for_plan') : '' }) : '' })
          : t('room.nobody_admitted'),
      );
    } catch (err: any) {
      triggerToast(err?.message || t('room.could_not_admit_everyone'));
    }
  };

  // Phase D (38): one line from the host to a waiting guest.
  const handleSendLobbyMessage = async (participantRowId: string) => {
    const message = (lobbyDrafts[participantRowId] || '').trim();
    if (!message) return;
    try {
      await giinApi.messageLobbyGuest(meetingId, participantRowId, message);
      setLobbyDrafts((prev) => ({ ...prev, [participantRowId]: '' }));
      triggerToast(t('room.message_sent_to_the_waiting'));
    } catch (err: any) {
      triggerToast(err?.message || 'Could not send the message.');
    }
  };

  // Phase D (38): the host's regulars (lobby bypass list).
  const loadRegulars = async () => {
    try {
      setRegulars(await giinApi.getRegulars());
    } catch (e: any) {
      triggerToast(e?.message || 'Could not load regulars.');
    }
  };

  const handleAddRegular = async () => {
    const email = newRegularEmail.trim().toLowerCase();
    if (!email) return;
    try {
      await giinApi.addRegular(email, newRegularName.trim() || undefined);
      setNewRegularEmail('');
      setNewRegularName('');
      await loadRegulars();
      triggerToast(t('room.will_bypass_the_lobby_from', { v1: email }));
    } catch (err: any) {
      triggerToast(err?.message || 'Could not add the regular.');
    }
  };

  // Phase D (37): the host's encryption toggle, in Host Controls.
  const handleToggleE2ee = async (enabled: boolean) => {
    try {
      const result = await giinApi.setE2eeEnabled(meetingId, enabled);
      setE2eeEnabled(result.enabled);
      if (result.enabled) setE2eeBannerDismissed(false);
      if (result.enabled) {
        triggerToast(t('room.encryption_is_on_for_this'));
      } else {
        triggerToast(t('room.encryption_is_off_for_this'));
      }
    } catch (err: any) {
      triggerToast(err?.message || 'Could not change the encryption setting.');
    }
  };

  // Phase D (39): block a participant by account, host only. The
  // block is server-enforced: they get no new token and cannot
  // rejoin by refreshing.
  const handleBlockParticipant = async (participant: any) => {
    const userId = participant.userId || participant.user_id;
    const name = participant.name || 'This person';
    if (!userId) {
      triggerToast(t('room.guests_without_an_account_cannot'));
      return;
    }
    if (!confirm(t('room.block_they_will_not_be', { v1: name }))) return;
    try {
      await giinApi.blockUserById(userId);
      triggerToast(t('room.is_blocked_from_your_meetings', { v1: name }));
    } catch (err: any) {
      triggerToast(err?.message || 'Could not block this person.');
    }
  };

  // Delegate admin host rights to another user (server-verified, Phase 6).
  const handleDesignateAdmin = async (targetUserId: string) => {
    if (!confirm(t('room.are_you_sure_you_want'))) return;
    try {
      await giinApi.transferHost(meetingId, targetUserId);
      setMeetingAdminId(targetUserId);
      setLocalAdminId(targetUserId);
      alert(t('room.meeting_administrator_transferred_succes'));
    } catch (err: any) {
      console.error(err);
      alert(err?.message || 'Could not transfer the host role. Please try again.');
    }
  };


  
  
  // Camera video ref
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Set srcObject for local video element when stream changes
  useEffect(() => {
    if (videoRef.current && stream) {
      if (videoRef.current.srcObject !== stream) {
        videoRef.current.srcObject = stream;
      }
    }
  }, [stream]);

  // Spatial Audio change listener
  useEffect(() => {
    const handleSpatialChange = () => {
      setIsSpatialAudioEnabled(localStorage.getItem('giin_spatial_audio') === 'true');
    };
    window.addEventListener('giin_spatial_audio_changed', handleSpatialChange);
    return () => {
      window.removeEventListener('giin_spatial_audio_changed', handleSpatialChange);
    };
  }, []);

  // Spatial Audio Panning effect
  useEffect(() => {
    if (!isSpatialAudioEnabled) {
      Object.keys(spatialAudioNodesRef.current).forEach(peerKey => {
        const nodes = spatialAudioNodesRef.current[peerKey];
        if (nodes) {
          try {
            nodes.source.disconnect();
            nodes.panner.disconnect();
          } catch (e) {}
        }
      });
      spatialAudioNodesRef.current = {};
      return;
    }

    // Build active streams map based on current active engines (LiveKit or P2P fallback)
    const activeStreams: { [peerKey: string]: MediaStream } = {};
    participantsRef.current.forEach(p => {
      const peerKey = p.userId || p.id;
      if (peerKey === myKey) return;
      const livekitStream = livekitRemoteStreams[peerKey];
      const p2pStream = remoteStreams[peerKey];
      const activeStream = livekitStream || p2pStream;
      if (activeStream) {
        activeStreams[peerKey] = activeStream;
      }
    });

    const remoteKeys = Object.keys(activeStreams);
    const N = remoteKeys.length;
    
    remoteKeys.forEach((peerKey, idx) => {
      const streamObj = activeStreams[peerKey];
      if (!streamObj || streamObj.getAudioTracks().length === 0) return;

      try {
        const ctx = getSpatialAudioCtx();
        let nodes = spatialAudioNodesRef.current[peerKey];
        
        if (nodes) {
          // If the stream reference changed, disconnect the old source node first
          if ((nodes as any).streamId !== streamObj.id) {
            try {
              nodes.source.disconnect();
            } catch (e) {}
            const source = ctx.createMediaStreamSource(streamObj);
            source.connect(nodes.panner);
            nodes.source = source;
            (nodes as any).streamId = streamObj.id;
          }
        } else {
          const source = ctx.createMediaStreamSource(streamObj);
          const panner = ctx.createStereoPanner();
          source.connect(panner);
          panner.connect(ctx.destination);
          nodes = { source, panner };
          (nodes as any).streamId = streamObj.id;
          spatialAudioNodesRef.current[peerKey] = nodes;
        }

        // Calculate horizontal panning value based on grid position (-0.7 to 0.7)
        const panValue = N <= 1 ? 0 : -0.7 + (1.4 * (idx / (N - 1)));
        nodes.panner.pan.setValueAtTime(panValue, ctx.currentTime);
      } catch (err) {
        console.warn('Error setting up spatial audio panning for', peerKey, err);
      }
    });

    // Cleanup nodes of peers that left
    Object.keys(spatialAudioNodesRef.current).forEach(peerKey => {
      if (!activeStreams[peerKey]) {
        const nodes = spatialAudioNodesRef.current[peerKey];
        if (nodes) {
          try {
            nodes.source.disconnect();
            nodes.panner.disconnect();
          } catch (e) {}
          delete spatialAudioNodesRef.current[peerKey];
        }
      }
    });
  }, [remoteStreams, livekitRemoteStreams, isSpatialAudioEnabled]);

  // Fix Round 6: speaking detection for LiveKit peers. It used to come
  // only from the P2P mesh's ontrack, so with the mesh gated off in
  // LiveKit mode, remote speaking rings would go dead. Analyse the
  // LiveKit stream directly (deduped by the registry, so a peer with
  // both engines never gets two analysers), and stop analysers for
  // peers with no live audio on either engine.
  useEffect(() => {
    if (engineType !== 'LIVEKIT') return;
    Object.keys(livekitRemoteStreams).forEach(peerKey => {
      const s = livekitRemoteStreams[peerKey];
      if (s && s.getAudioTracks().some(t => t.readyState === 'live')) {
        setupSpeakingDetection(s, peerKey, false);
      }
    });
    Object.keys(speakingAnalysersRef.current).forEach(peerKey => {
      if (peerKey === myKey) return;
      const lk = livekitRemoteStreams[peerKey];
      const p2p = remoteStreams[peerKey];
      const hasLive =
        (lk && lk.getAudioTracks().some(t => t.readyState === 'live')) ||
        (p2p && p2p.getAudioTracks().some(t => t.readyState === 'live'));
      if (!hasLive) stopSpeakingDetection(peerKey);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livekitRemoteStreams, remoteStreams, engineType]);

  // All-browsers + camera/mic-on-at-join (Round 4): media error kinds.
  // 'denied' = the browser/site is blocking the device, retrying would
  // just re-prompt and fail the same way. 'not-found' = no such device
  // (or the browser cannot reach media devices at all). 'busy' = another
  // app holds the device. 'transient' = anything that can clear on its
  // own, e.g. the camera still releasing after the pre-join preview
  // stopped. Only 'busy'/'transient' get one automatic retry.
  const mediaErrorKind = (err: any): 'denied' | 'not-found' | 'busy' | 'transient' => {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
    if (name === 'NotFoundError' || name === 'NotSupportedError') return 'not-found';
    if (name === 'NotReadableError' || name === 'TrackStartError') return 'busy';
    return 'transient';
  };
  // True when the user joined with everything off on purpose ("Join
  // without camera / microphone", or both lobby toggles off): the room
  // must NOT acquire any device at join, no permission prompt, no
  // capture. Devices are acquired lazily the first time the user turns
  // one on (see toggleMute / the video effect).
  const joinedWithoutDevices = initialMutedState && !initialVideoState;
  // One automatic join-time retry per device, so a transient failure
  // never leaves the user silently off. Reset on every fresh
  // user-initiated acquisition (join, or toggling a device back on).
  const micJoinRetryRef = useRef(false);
  const micAcquiringRef = useRef(false);
  const videoJoinRetryRef = useRef(false);
  // Mount guard for the delayed mic retry: if the user leaves within
  // the 1.5 s wait, the retry must not acquire a mic into a dead room.
  const roomMountedRef = useRef(true);
  useEffect(() => () => { roomMountedRef.current = false; }, []);

  // Phase A (2): release the camera and mic when the page unloads.
  // A reload used to leave the old page holding the devices, so the
  // new page's getUserMedia failed or hung ("camera in use by another
  // app") and media init stalled, LiveKit and signalling never
  // started, and the controls did nothing until something else shook
  // the state loose. Stopping the tracks here hands the devices back
  // before the new page asks for them.
  useEffect(() => {
    const releaseDevices = () => {
      [localMicRawTrackRef.current, localAudioTrackRef.current, localVideoTrackRef.current].forEach(t => {
        try { if (t && t.readyState === 'live') t.stop(); } catch (e) { /* already stopped */ }
      });
      try { screenStreamRef.current?.getTracks().forEach(t => t.stop()); } catch (e) { /* already stopped */ }
    };
    window.addEventListener('beforeunload', releaseDevices);
    return () => window.removeEventListener('beforeunload', releaseDevices);
  }, []);

  // One mic acquisition funnel for join + unmute (see toggleMute): the
  // same constraints, the same plain-language errors, one automatic
  // retry for transient failures, and a retry without the saved device
  // when a deviceId saved on another machine makes this one refuse
  // (OverconstrainedError / NotFoundError). Returns true when a live
  // mic track is published.
  const acquireMicTrack = async (): Promise<boolean> => {
    if (micAcquiringRef.current) return false;
    const live = localMicRawTrackRef.current;
    if (live && live.readyState === 'live') return true;
    micAcquiringRef.current = true;
    micJoinRetryRef.current = false;
    const savedMic = (() => { try { return localStorage.getItem('giin_selected_mic') || ''; } catch (e) { return ''; } })();
    const toastMicError = (err: any) => {
      const reason = !navigator.mediaDevices?.getUserMedia
        ? 'This browser cannot access a microphone on this page, check the browser site permissions, or try a different browser.'
        : err?.name === 'NotAllowedError'
        ? 'Microphone blocked, allow the microphone in the browser address bar, then turn your mic on again. Others cannot hear you until then.'
        : err?.name === 'NotFoundError'
        ? 'No microphone was found on this device, plug one in, then turn your mic on again.'
        : err?.name === 'NotReadableError'
        ? 'Your microphone is in use by another app, close that app, then turn your mic on again.'
        : t('room.your_microphone_could_not_be', { v1: err?.message || 'unknown error' });
      triggerToast(reason);
    };
    const tryOnce = async (withSaved: boolean): Promise<MediaStreamTrack> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        const e: any = new Error('mediaDevices unavailable');
        e.name = 'NotSupportedError';
        throw e;
      }
      // Phase A (2): getUserMedia can hang indefinitely after a reload
      // (the device is still held by the page being replaced), which
      // used to stall the whole join with no error. Fail fast after
      // 15 s instead, the caller retries once, and the mic toggle can
      // acquire lazily afterwards.
      const s = await Promise.race([
        navigator.mediaDevices.getUserMedia({ audio: micAudioConstraints(withSaved && savedMic ? savedMic : undefined) }),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(Object.assign(new Error('Microphone timed out'), { name: 'TimeoutError' })), 15000)),
      ]);
      const track = s.getAudioTracks()[0];
      if (!track) throw new Error(t('room.no_audio_track_acquired'));
      return track;
    };
    const publish = async (audioTrack: MediaStreamTrack): Promise<boolean> => {
      if (!roomMountedRef.current) { try { audioTrack.stop(); } catch (e) {} micAcquiringRef.current = false; return false; }
      localMicRawTrackRef.current = audioTrack;
      verifyMicProcessing(audioTrack);
      // One funnel (see publishMicTrack): local stream, P2P senders,
      // LiveKit publication and speaking detector all get this track.
      await publishMicTrack(audioTrack);
      // Feature 17: the user is audible at once on the plain capture;
      // the denoised track replaces it in the background once the
      // (small, cached) RNNoise model loads, no join delay, and a
      // model that cannot load changes nothing here (the plain mic
      // carries on with the browser's own noise reduction).
      void rebuildPublishedMicTrack();
      micAcquiringRef.current = false;
      return true;
    };
    let track: MediaStreamTrack | null = null;
    let lastErr: any = null;
    try {
      track = await tryOnce(!!savedMic);
    } catch (err: any) {
      lastErr = err;
      // A deviceId saved on another machine can make this device refuse.
      if (savedMic && (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError')) {
        try { track = await tryOnce(false); } catch (err2: any) { lastErr = err2; }
      }
    }
    if (!track && lastErr) {
      const kind = mediaErrorKind(lastErr);
      if ((kind === 'busy' || kind === 'transient') && !micJoinRetryRef.current) {
        micJoinRetryRef.current = true;
        await new Promise(r => setTimeout(r, 1500));
        if (roomMountedRef.current) {
          try { track = await tryOnce(false); } catch (err2: any) { lastErr = err2; }
        }
      }
    }
    if (!track) {
      console.error('Error acquiring audio:', lastErr);
      toastMicError(lastErr);
      micAcquiringRef.current = false;
      return false;
    }
    return publish(track);
  };

  // Initialize audio track (kept alive throughout the meeting)
  useEffect(() => {
    // A user who joined with everything off on purpose gets no mic
    // prompt and no capture at join, the mic is acquired lazily the
    // first time they unmute (see toggleMute).
    if (joinedWithoutDevices) return;
    void acquireMicTrack();
    return () => {
      // Fix Round 6: stop the raw capture too, not just the published
      // track (when Studio Voice is on they are different objects).
      teardownEnhancer();
      teardownNoiseSuppression();
      if (localMicRawTrackRef.current) {
        localMicRawTrackRef.current.stop();
      }
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.stop();
      }
    };
  }, []);

  // Initialize/toggle video track (dynamic camera access)
  useEffect(() => {
    let active = true;
    async function syncVideo() {
      if (isVideoOn) {
        const current = localVideoTrackRef.current;
        if (!current || current.readyState === 'ended') {
          // No usable track, acquire a fresh one. (The old code only
          // re-enabled an existing track, so an ended track stayed
          // "on" with a black tile; enabling an ended track is a no-op.)
          if (current && current.readyState === 'ended') localVideoTrackRef.current = null;
          // Round 4: one acquisition funnel with retries. A camera id
          // saved on another machine can make this device refuse outright
          // (retry once with the default camera); a transient failure ,
          // the camera still releasing after the pre-join preview
          // stopped, or a hiccup, gets one automatic retry after a
          // short delay instead of leaving the user camera-off. A
          // denied permission or a missing camera never retries.
          videoJoinRetryRef.current = false;
          const attemptVideo = async (withSaved: boolean): Promise<MediaStreamTrack> => {
            if (!navigator.mediaDevices?.getUserMedia) {
              const e: any = new Error('mediaDevices unavailable');
              e.name = 'NotSupportedError';
              throw e;
            }
            const savedCam = withSaved ? localStorage.getItem('giin_selected_camera') : null;
            // Phase A (2): same hang guard as the mic, a camera held
            // by the pre-reload page can make getUserMedia hang with no
            // error. Fail fast after 15 s so the retry (and the
            // isMediaInitialized fallback below) can run.
            const videoStream = await Promise.race([
              navigator.mediaDevices.getUserMedia({
                video: savedCam ? {
                  deviceId: { exact: savedCam },
                  width: { ideal: 1280 },
                  height: { ideal: 720 }
                } : {
                  width: { ideal: 1280 },
                  height: { ideal: 720 }
                }
              }),
              new Promise<never>((_, reject) =>
                window.setTimeout(() => reject(Object.assign(new Error('Camera timed out'), { name: 'TimeoutError' })), 15000)),
            ]);
            if (!active) {
              videoStream.getTracks().forEach(t => t.stop());
              throw new Error(t('room.component_unmounted'));
            }
            const track = videoStream.getVideoTracks()[0];
            if (!track) throw new Error(t('room.no_video_track_acquired'));
            return track;
          };
          const attachAcquiredVideo = (videoTrack: MediaStreamTrack) => {
            videoTrack.enabled = true;
            attachLocalCameraTrack(videoTrack);
            localCameraRecoverRef.current.attempts = 0;
            setStream(prev => {
              const newStream = prev || new MediaStream();
              newStream.getVideoTracks().forEach(t => newStream.removeTrack(t));
              newStream.addTrack(videoTrack);
              return newStream;
            });
            // Replace track in all active peer connections
            Object.values(pcsRef.current).forEach(pc => {
              const senders = pc.getSenders();
              const videoSender = senders.find(s => s.track && s.track.kind === 'video');
              if (videoSender) {
                videoSender.replaceTrack(videoTrack);
              } else {
                const sender = pc.addTrack(videoTrack, stream || new MediaStream([videoTrack]));
              }
            });
            // And publish it to LiveKit (the connect effect does not re-run
            // when the camera is switched on mid-call).
            publishLiveKitTrack(videoTrack, Track.Source.Camera);
          };
          let videoTrack: MediaStreamTrack | null = null;
          let lastVideoErr: any = null;
          try {
            videoTrack = await attemptVideo(true);
          } catch (err: any) {
            lastVideoErr = err;
            // A camera id saved on another machine can make this device refuse.
            const savedCam = localStorage.getItem('giin_selected_camera');
            if (savedCam && (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError')) {
              try { videoTrack = await attemptVideo(false); } catch (err2: any) { lastVideoErr = err2; }
            }
          }
          if (!videoTrack && lastVideoErr && lastVideoErr.message !== 'Component unmounted') {
            const kind = mediaErrorKind(lastVideoErr);
            if ((kind === 'busy' || kind === 'transient') && !videoJoinRetryRef.current) {
              videoJoinRetryRef.current = true;
              await new Promise(r => setTimeout(r, 1500));
              if (active) {
                try { videoTrack = await attemptVideo(false); } catch (err2: any) { lastVideoErr = err2; }
              }
            }
          }
          if (videoTrack) {
            attachAcquiredVideo(videoTrack);
          } else if (lastVideoErr && lastVideoErr.message !== 'Component unmounted') {
            console.warn('Error acquiring video:', lastVideoErr);
            const reason = !navigator.mediaDevices?.getUserMedia
              ? 'This browser cannot access a camera on this page, check the browser site permissions, or try a different browser.'
              : lastVideoErr?.name === 'NotAllowedError'
              ? 'Camera blocked, allow the camera in the browser address bar, then turn your camera on again. Others see your avatar until then.'
              : lastVideoErr?.name === 'NotFoundError'
              ? 'No camera was found on this device, you are joining with the camera off.'
              : lastVideoErr?.name === 'NotReadableError'
              ? 'Your camera is in use by another app, close that app, then turn your camera on again.'
              : t('room.your_camera_could_not_be', { v1: lastVideoErr?.message || 'unknown error' });
            triggerToast(reason);
            setLocalCameraLive(false);
            setIsVideoOn(false);
          }
        } else {
          // Track is live: re-enable it AND make sure LiveKit is still
          // serving it, a publication lost during a reconnect is
          // otherwise never repaired, and remotes keep a black tile.
          current.enabled = true;
          // If a background effect is on, `current` is the processed
          // track; its raw camera source must be re-enabled too, or
          // the segmenter keeps reading black frames.
          if (bgFxRawTrackRef.current && bgFxRawTrackRef.current !== current) {
            bgFxRawTrackRef.current.enabled = true;
          }
          setLocalCameraLive(true);
          publishLiveKitTrack(current, Track.Source.Camera);
        }
      } else {
        // Instead of stopping the track and destroying it (which causes long hardware boot delays),
        // we keep the track alive but set enabled = false, so turning the
        // camera back on is instant. We ALSO unpublish it from LiveKit:
        // a live-but-disabled track streams black frames to remotes,
        // so without this they see a black tile instead of "Camera Off".
        if (localVideoTrackRef.current) {
          localVideoTrackRef.current.enabled = false;
        }
        // Camera off must really stop capture even with a background
        // effect on: disable the raw source too, not only the
        // processed track, so the camera light goes out.
        if (bgFxRawTrackRef.current) {
          bgFxRawTrackRef.current.enabled = false;
        }
        setLocalCameraLive(false);
        unpublishLiveKitTrack(Track.Source.Camera);
      }
      setIsMediaInitialized(true);
    }
    // Phase A (2): init must complete even if acquisition throws ,
    // otherwise isMediaInitialized stays false, the LiveKit connect
    // and signalling effects never start, and the room never joins.
    // (A hang is covered by the 10 s fallback below.)
    syncVideo().catch(() => {}).finally(() => setIsMediaInitialized(true));
    return () => {
      active = false;
    };
  }, [isVideoOn]);

  // Phase A (2): media init must never gate the room forever. If
  // device acquisition hangs despite the timeouts above, the LiveKit
  // connect and signalling effects wait on isMediaInitialized and
  // never start, the room looks joined but nothing works, and the
  // controls do nothing. After 10 s, declare init done anyway:
  // devices are acquired lazily by the toggles, and a late camera
  // still attaches through the video effect above.
  useEffect(() => {
    const t = setTimeout(() => setIsMediaInitialized(true), 10000);
    return () => clearTimeout(t);
  }, []);

  // Speech Recognition Live Captions Effect
  useEffect(() => {
    let rec: any = null;
    if (isCaptionsEnabled) {
      setCaptionsUnavailable(null);
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        rec = new SpeechRecognition();
        rec.continuous = true;
        rec.interimResults = true;
        // Phase C1 (36), recognise in the speaker's chosen language:
        // French when they chose French, English otherwise (Kinyarwanda
        // captions are English text translated, not Kinyarwanda speech).
        rec.lang = captionLang === 'fr' ? 'fr-FR' : 'en-US';

        rec.onresult = (event: any) => {
          let interimTranscript = '';
          let finalTranscript = '';

          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              finalTranscript += event.results[i][0].transcript;
            } else {
              interimTranscript += event.results[i][0].transcript;
            }
          }

          const currentText = finalTranscript || interimTranscript;
          if (currentText.trim()) {
            setActiveCaption({ name: 'You', text: currentText });
            
            if (sigChannelRef.current) {
              sigChannelRef.current.send({
                type: 'broadcast',
                event: 'live-caption',
                payload: {
                  senderName: currentUser?.name || 'You',
                  text: currentText,
                  isFinal: !!finalTranscript,
                  // Phase C1 (36), the speaker's language, so each
                  // viewer can translate the line into their own one.
                  sourceLang: captionLang === 'fr' ? 'fr' : 'en'
                }
              });
            }

            if (finalTranscript) {
              const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              setTranscripts(prev => [...prev, { name: currentUser?.name || 'You', text: finalTranscript, time, at: new Date().toISOString(), sourceLang: captionLang === 'fr' ? 'fr' : 'en' }]);
              setTimeout(() => {
                setActiveCaption(null);
              }, 4000);
            }
          }
        };

        rec.onerror = (e: any) => {
          console.warn('Speech recognition error:', e);
        };

        rec.onend = () => {
          if (isCaptionsEnabled && rec) {
            try { rec.start(); } catch (err) {}
          }
        };

        try {
          rec.start();
        } catch (err) {
          console.error(err);
        }
      } else {
        // Phase B (9): no technical error, no alert, a plain message in
        // the transcript panel, and captions switch back off.
        setCaptionsUnavailable('Live captions need setup, this browser does not support on-device speech recognition. Try Chrome or Edge for live captions.');
        setTimeout(() => {
          setIsCaptionsEnabled(false);
        }, 0);
      }
    }

    return () => {
      if (rec) {
        rec.stop();
      }
    };
  }, [isCaptionsEnabled, captionLang]);

  // Toggle buttons
  const toggleMute = () => {
    // Phase 7 (E9): the audience has no mic in a webinar.
    if (isAudience) return;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (nextMuted) {
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.enabled = false;
      }
    } else {
      // Unmuting with no live mic (the join acquisition failed, or the
      // user joined without devices): acquire one now. A mute toggle
      // must never be a dead end, before this fix, unmuting did
      // nothing at all when no track existed, and only a reload could
      // bring the mic back.
      const raw = localMicRawTrackRef.current;
      if (!raw || raw.readyState !== 'live') {
        void acquireMicTrack().then(ok => {
          if (!ok) {
            // Stay honestly muted, acquireMicTrack already explained why.
            setIsMuted(true);
            broadcastMediaState({ isMuted: true });
          }
        });
      } else if (localAudioTrackRef.current) {
        localAudioTrackRef.current.enabled = true;
      }
      // If the host muted us at the LiveKit server, unmute the
      // publication too, or the mic stays silent for everyone even
      // though our own tile shows unmuted. Unmuting is our choice.
      try {
        const room = livekitRoomRef.current;
        const pubs = room?.localParticipant?.trackPublications;
        if (pubs) {
          pubs.forEach((pub: any) => {
            if (pub?.kind === 'audio' && pub?.track && typeof pub.track.unmute === 'function') {
              void pub.track.unmute().catch(() => null);
            }
          });
        }
      } catch (e) { /* local unmute above still stands */ }
    }

    // Broadcast audio state change (through the helper: it reads the live
    // screen-share flag from a ref, so toggling mute mid-share cannot
    // overwrite receivers with a stale isScreenSharing=false).
    broadcastMediaState({ isMuted: nextMuted });
  };

  const toggleVideo = () => {
    // Phase 7 (E9): the audience has no camera in a webinar.
    if (isAudience) return;
    const nextVideoOn = !isVideoOn;
    setIsVideoOn(nextVideoOn);

    // Broadcast video state change (through the helper -- see toggleMute).
    broadcastMediaState({ isVideoOn: nextVideoOn });
  };

  // Phase B (21): low-bandwidth mode, audio-first for weak connections.
  // Your camera goes off, the uplink steps down to the low encoding
  // (screen share included), and background effects switch off. Your
  // audio is never touched. Turning it off brings your camera back (if
  // it was on) and restores full quality, the Phase A watcher steps
  // down again if the connection is still poor.
  const setLowBandwidthMode = async (on: boolean) => {
    if (on === lowBandwidthRef.current) return;
    lowBandwidthRef.current = on;
    setLowBandwidth(on);
    setShowLowBandwidthSuggestion(false);
    if (on) {
      lowBandwidthVideoWasOnRef.current = isVideoOnRef.current;
      await disableBackgroundFx(true);
      setBgFxStatus('Background effects are off in low-bandwidth mode.');
      if (isVideoOnRef.current) {
        setIsVideoOn(false);
        if (localVideoTrackRef.current) localVideoTrackRef.current.enabled = false;
        broadcastMediaState({ isVideoOn: false });
      }
      await applyLocalVideoQuality('low');
      triggerToast(t('room.low_bandwidth_mode_is_on'));
    } else {
      setBgFxStatus(null);
      if (lowBandwidthVideoWasOnRef.current) {
        if (localVideoTrackRef.current) localVideoTrackRef.current.enabled = true;
        setIsVideoOn(true);
        broadcastMediaState({ isVideoOn: true });
      }
      await applyLocalVideoQuality('high');
      triggerToast(t('room.low_bandwidth_mode_is_off'));
    }
  };

  const handleLeaveOrEnd = () => {
    // Fix Round 6 (Phase 6): the host is ALWAYS asked to choose ,
    // transfer host or end for everyone. The old code skipped the
    // choice (and the broadcast) whenever the participant list looked
    // empty, and that list is database-derived and can lag behind the
    // people actually connected. A minimised room un-minimises first
    // so the choice is visible.
    if (isAdmin) {
      setEndError('');
      if (isMinimized) onMinimizeToggle?.(false);
      setShowLeaveModal(true);
    } else {
      leaveToLeaveScreen();
    }
  };

  // Fix Round 6 (Phase 6), end for everyone, for real. Order matters:
  // (1) the SERVER ends it first (meeting Completed + LiveKit room
  // deleted) so the link is dead even if every broadcast is missed;
  // (2) the end is broadcast on both channels, awaited with a timeout,
  // so the signal is not lost to the unmount that follows; (3) only
  // then does this client show its own ended screen. The old code did
  // it backwards, fire-and-forget broadcast, then immediate unmount ,
  // and the LiveKit room was never torn down at all, so everyone else
  // kept talking. If the server end fails, NOBODY is ended and the
  // host gets the honest error instead of a silent partial end.
  const sendEndBroadcast = async (ch: any) => {
    if (!ch) return;
    try {
      await Promise.race([
        ch.send({ type: 'broadcast', event: 'end-meeting', payload: { meetingId, endedAt: new Date().toISOString() } }),
        new Promise(resolve => setTimeout(resolve, 2000)),
      ]);
    } catch (e) { /* broadcast is best-effort: server state + polling cover it */ }
  };

  // Phase 1, attendance auto-report: after the meeting ends for everyone,
  // Phase C1 (34), flush attendance + speaking time to Supabase when
  // the host ends the meeting (host only, fire-and-forget). Builds
  // join/leave events from the local attendance record and speak events
  // from the speaking-time accumulator. The server replaces the
  // meeting's events, so a retry never double-counts anyone.
  const flushAttendanceEvents = async () => {
    if (!isAdminRef.current) return;
    try {
      const raw = localStorage.getItem(`giin_attendance_${meetingId}`);
      if (!raw) return;
      const map = JSON.parse(raw) as Record<string, { name: string; joinedAt: number; leftAt: number | null }>;
      const events: { participantKey: string; name: string; eventType: string; at: string; seconds?: number }[] = [];
      Object.entries(map).forEach(([key, v]) => {
        events.push({ participantKey: key, name: v.name, eventType: 'join', at: new Date(v.joinedAt).toISOString() });
        if (v.leftAt) events.push({ participantKey: key, name: v.name, eventType: 'leave', at: new Date(v.leftAt).toISOString() });
      });
      Object.entries(speakSecondsRef.current).forEach(([key, v]) => {
        if (v.seconds > 0) {
          // The attendance record holds the authoritative name for this
          // key; the accumulator's copy is only a fallback.
          events.push({ participantKey: key, name: map[key]?.name || v.name, eventType: 'speak', at: new Date().toISOString(), seconds: v.seconds });
        }
      });
      if (events.length === 0) return;
      const result: any = await giinApi.recordAttendanceEvents(meetingId, events);
      if (result && result.ok === false) {
        console.warn('[GiinMeet] Attendance events were not saved:', result.reason || result.message || 'unknown');
      }
    } catch (e) { /* best-effort: the meeting is already ended */ }
  };

  // send the local attendance record (localStorage, per meeting) to the
  // host's email via the server route (host-verified, stored + queued).
  // Fire-and-forget: the end never waits for it and never fails because
  // of it. Until the Resend API key is configured the email waits in the
  // outbox and the report stays viewable in the dashboard.
  const sendAttendanceReport = async () => {
    try {
      const raw = localStorage.getItem(`giin_attendance_${meetingId}`);
      if (!raw) return;
      const map = JSON.parse(raw) as Record<string, { name: string; joinedAt: number; leftAt: number | null }>;
      const rows = Object.entries(map).map(([key, v]) => ({ key, name: v.name, joinedAt: v.joinedAt, leftAt: v.leftAt }));
      if (rows.length === 0) return;
      const result = await giinApi.sendAttendanceReport(meetingId, rows);
      if (result && (result as any).ok === false) {
        console.warn('[GiinMeet] Attendance report was not queued:', (result as any).reason || (result as any).message || 'unknown');
      }
    } catch (e) { /* the report is best-effort; the meeting is already ended */ }
  };

  // Parity Wave D (New 7): classroom mode reads the same local
  // attendance record the attendance report already sends. The record
  // is keyed by participant key with joinedAt/leftAt, so the panel
  // shows who is present right now without a second tracker.
  const readClassroomAttendance = (): { key: string; name: string; joinedAt: number; leftAt: number | null }[] => {
    try {
      const raw = localStorage.getItem(`giin_attendance_${meetingId}`);
      if (!raw) return [];
      const map = JSON.parse(raw) as Record<string, { name: string; joinedAt: number; leftAt: number | null }>;
      return Object.entries(map).map(([key, v]) => ({ key, name: v.name, joinedAt: v.joinedAt, leftAt: v.leftAt }));
    } catch (e) {
      return [];
    }
  };

  // Phase B (9 + 10): when the host ends the meeting, save the merged
  // transcript to the meeting record, then generate the AI summary from
  // it. Fire-and-forget, the end never waits for it and never fails
  // because of it. The summary send hooks into Phase C (feature 29).
  const saveTranscriptAndSummary = async () => {
    if (!isAdmin) return;
    const lines = transcriptsRef.current;
    if (lines.length === 0) return;
    try {
      const saved: any = await giinApi.saveTranscript(meetingId, lines);
      if (saved && saved.ok === false) {
        console.warn('[GiinMeet] Transcript was not saved:', saved.reason || saved.message || 'unknown');
        return;
      }
      // Phase 6 (D8): plain minutes from the saved transcript, no AI.
      // Fire-and-forget like the summary above, and independent of it:
      // minutes are built even when no AI key is configured.
      try {
        const minutes: any = await giinApi.generateMeetingMinutes(meetingId);
        if (minutes && minutes.ok === false) {
          console.warn('[GiinMeet] Minutes were not generated:', minutes.reason || minutes.message || 'unknown');
        }
      } catch (e) { /* best-effort: the meeting is already ended */ }
      const summary: any = await giinApi.generateMeetingSummary(meetingId);
      if (summary && summary.ok === false) {
        console.warn('[GiinMeet] Summary was not generated:', summary.reason || summary.message || 'unknown');
      }
      // Phase C1 (29), post-meeting follow-up, automatic: the summary,
      // decisions and action items go to the attendees by email. Only
      // when a summary was actually generated; fire-and-forget, like the
      // transcript save above.
      if (summary && summary.ok !== false) {
        try {
          const sent: any = await giinApi.sendFollowUp(meetingId);
          if (sent && sent.ok === false) {
            console.warn('[GiinMeet] Follow-up was not sent:', sent.reason || sent.message || 'unknown');
          }
        } catch (e) { /* best-effort: the meeting is already ended */ }
      }
    } catch (e) { /* best-effort: the meeting is already ended */ }
  };

  const handleEndForAll = async () => {
    if (endingInProgress || endedRef.current) return;
    setEndingInProgress(true);
    setEndError('');
    try {
      const result = await giinApi.endMeeting(meetingId);
      await sendEndBroadcast(eventsChannelRef.current);
      await sendEndBroadcast(sigChannelRef.current);
      setShowLeaveModal(false);
      setLeaveOption(null);
      setSelectedNewAdminId('');
      enterEndedState('you-ended', (result as any)?.livekitWarning);
      // Phase 1, attendance auto-report (fire-and-forget).
      void sendAttendanceReport();
      // Phase C1 (34), attendance + speaking time to Supabase (fire-and-forget).
      void flushAttendanceEvents();
      // Phase C2b (2), the shared notes pad is saved to the library
      // when the meeting ends, so it lives on next to the other notes.
      void giinApi.saveNotesToLibrary(meetingId).catch(() => { /* empty pad or setup pending: nothing to save */ });
      // Meeting notes: email each participant their private notes plus
      // the shared notes, right after the meeting ends
      // (fire-and-forget). A missing mail service, no notes, or no
      // address on file never blocks ending the meeting: the Library
      // keeps the notes, and the "Email my notes" button sends them later.
      void giinApi.emailNotesAfterMeeting(meetingId).catch(() => { /* best effort: the meeting is already ended */ });
      // Phase 4 (B3): freeze the chat with the meeting record, so it
      // stays readable and downloadable after the meeting ends.
      if (isAdmin) void giinApi.saveMeetingChat(meetingId).catch(() => { /* a missing table never blocks ending the meeting */ });
      // Phase 6 (D1): save the questions asked with the meeting record,
      // so the recap can list them after the meeting ends.
      if (isAdmin) void giinApi.saveQaQuestions(meetingId, qaQuestionsRef.current).catch(() => { /* a missing table never blocks ending the meeting */ });
      // Phase B (9 + 10), transcript save + AI summary (fire-and-forget).
      void saveTranscriptAndSummary();
      // Phase 5 (C8): the same lines go to the interview record, so
      // the integrity report can mark each flag on the transcript.
      if (interview) void saveInterviewTranscript();
    } catch (err: any) {
      console.error('[GiinMeet] End for everyone failed:', err);
      setEndError(err?.message || 'Could not end the meeting. Nobody was removed, please try again.');
    } finally {
      setEndingInProgress(false);
    }
  };

  // Fix Round 6 (Phase 6), transfer host, for real. The transfer is
  // a server-verified act now (POST /api/meetings/transfer-host): the
  // caller must be the current host, and the new host must be a
  // signed-in participant actually in the meeting, a guest (no auth
  // account) can never hold the host role, so guests are not offered
  // in the picker. The old code broadcast the designation BEFORE the
  // database write and ignored the write's error entirely, so a failed
  // transfer still left the host gone and everyone confused. Now the
  // database move happens first; only then is it broadcast, and only
  // then does the old host leave. A failure leaves the host in the
  // meeting with an honest error.
  const handleTransferAndLeave = async () => {
    if (!selectedNewAdminId || endingInProgress) return;
    setEndingInProgress(true);
    setEndError('');
    try {
      await giinApi.transferHost(meetingId, selectedNewAdminId);
      const payload = { newAdminId: selectedNewAdminId };
      const sendDesignate = async (ch: any) => {
        if (!ch) return;
        try {
          await Promise.race([
            ch.send({ type: 'broadcast', event: 'designate-admin', payload }),
            new Promise(resolve => setTimeout(resolve, 2000)),
          ]);
        } catch (e) { /* best-effort: the meeting watcher is the truth */ }
      };
      await sendDesignate(eventsChannelRef.current);
      await sendDesignate(sigChannelRef.current);
      setMeetingAdminId(selectedNewAdminId);
      setShowLeaveModal(false);
      setLeaveOption(null);
      setSelectedNewAdminId('');
      leaveToLeaveScreen();
    } catch (err: any) {
      console.error('[GiinMeet] Failed to transfer host role:', err);
      setEndError(err?.message || 'Could not transfer the host role. You are still the host, please try again.');
    } finally {
      setEndingInProgress(false);
    }
  };

  const handleToggleWaitingRoom = (enabled: boolean) => {
    setIsWaitingRoomEnabled(enabled);
    broadcastSettingsUpdate({
      isWaitingRoomEnabled: enabled,
      isChatLocked,
      isMeetingLocked,
      isScreenShareBlockedForGuests,
      isMuteOnEntryEnabled
    });
  };

  // Phase 4 (B5): drop one chat message from this client's view and
  // from its local read cache, so a deleted message never comes back
  // through the getMessages local merge. Called by the delete
  // broadcast, the realtime DELETE handler, and the deleter's own
  // optimistic update. A function declaration, so the realtime
  // effects defined earlier in this component can call it.
  function removeChatMessageLocally(messageId: string) {
    setMessages(prev => prev.filter(m => m.id !== messageId));
    try {
      const key = `giin_chat_messages_${meetingId}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const cached = JSON.parse(raw);
        if (Array.isArray(cached)) {
          localStorage.setItem(key, JSON.stringify(cached.filter((c: any) => c.id !== messageId)));
        }
      }
    } catch (e) { /* the cache is best-effort, the database row is gone */ }
  }

  // Phase 4 (B5): chat toggles go through the moderator-safe
  // 'chat-settings' control action, so the host, a co-host or a
  // moderator can switch them. The server broadcasts them as a
  // settings-update with a server marker, the same shape the
  // receivers already handle for the chat lock. Other settings keep
  // the host-only path (broadcastSettingsUpdate).
  const broadcastChatSettingsUpdate = async (settings: {
    isChatLocked?: boolean;
    isChatSlowMode?: boolean;
  }) => {
    try {
      await giinApi.controlMeeting(meetingId, 'chat-settings', { settings });
    } catch (err: any) {
      triggerToast(err?.message || t('room.could_not_change_chat_settings'));
    }
  };

  const handleToggleChatLock = (locked: boolean) => {
    setIsChatLocked(locked);
    broadcastChatSettingsUpdate({ isChatLocked: locked });
  };

  const handleToggleSlowMode = (enabled: boolean) => {
    setIsChatSlowMode(enabled);
    broadcastChatSettingsUpdate({ isChatSlowMode: enabled });
  };

  // Phase 4 (B5): delete any chat message, for everyone in the room.
  // Only the host, a co-host or a moderator sees the button, and the
  // server verifies the role again before it deletes the row.
  const handleDeleteChatMessage = async (messageId: string | undefined) => {
    if (!canModerate || !messageId) return;
    if (!window.confirm(t('room.delete_message_confirm'))) return;
    removeChatMessageLocally(messageId);
    try {
      await giinApi.deleteChatMessage(meetingId, messageId);
      triggerToast(t('room.message_deleted'));
    } catch (err: any) {
      // The message may already be gone, or the delete may have
      // failed. Reload so the list shows the truth either way.
      triggerToast(err?.message || t('room.could_not_delete_message'));
      try {
        const list = await giinApi.getMeetingChat(meetingId);
        if (list) {
          setMessages(prev => mergeChatWithPending(list.map((msg: { id?: string; user_id: string; sender_name: string; text: string; created_at: string }) => ({
            id: msg.id,
            sender: msg.sender_name,
            text: msg.text,
            time: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            self: currentUser ? (msg.user_id === currentUser.id) : false
          })), prev));
        }
      } catch (e) { /* the list stays as it is, the next poll retries */ }
    }
  };

  // Phase 4 (B10), chat center tabs. One tab bar shared by the chat
  // panel and the polls panel, so Chat, Q and A, Files and Polls live
  // in a single side panel. Chat and Files render inside the chat
  // panel; Q and A and Polls switch to the polls panel, which already
  // holds both, with the right half selected. The Q and A Hub button
  // on the control bar keeps working unchanged, it opens the polls
  // panel with Q and A selected.
  const openChatCenterTab = (tab: 'chat' | 'qa' | 'files' | 'polls') => {
    setChatCenterTab(tab);
    if (tab === 'qa') { setActivePanel('polls'); setIsQAActive(true); }
    else if (tab === 'polls') { setActivePanel('polls'); setIsQAActive(false); }
    else {
      setActivePanel('chat');
      if (tab === 'chat') setUnreadChatCount(0);
    }
  };
  const renderChatCenterTabs = (active: 'chat' | 'qa' | 'files' | 'polls') => {
    const fileCount = messages.filter(m => FILE_MESSAGE_REGEX.test(m.text)).length;
    const openQuestions = qaQuestions.filter(q => !q.answered).length;
    const tabs: { id: 'chat' | 'qa' | 'files' | 'polls'; label: string; badge?: number }[] = [
      { id: 'chat', label: t('room.chat') },
      { id: 'qa', label: t('room.tab_qa'), badge: openQuestions || undefined },
      { id: 'files', label: t('room.tab_files'), badge: fileCount || undefined },
      { id: 'polls', label: t('room.tab_polls') },
    ];
    return (
      <>
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active === tab.id}
            onClick={() => openChatCenterTab(tab.id)}
            style={{
              flex: 1,
              minWidth: 0,
              padding: '0.75rem 0.25rem',
              background: active === tab.id ? 'rgba(255,255,255,0.05)' : 'none',
              border: 'none',
              borderBottom: active === tab.id ? '2px solid var(--color-accent)' : '2px solid transparent',
              color: active === tab.id ? 'var(--color-accent)' : 'white',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.8rem'
            }}
          >
            {tab.label}{tab.badge ? ` (${tab.badge})` : ''}
          </button>
        ))}
      </>
    );
  };

  const handleToggleMeetingLock = async (locked: boolean) => {
    setIsMeetingLocked(locked);
    // Fix Round 7 (#6): the lock is persisted on the meeting row now
    // (POST /api/meetings/lock, host-verified). If the persist fails -
    // e.g. the one-time giinmeet_meeting_lock.sql has not been run yet
    // - the toggle must not pretend the meeting is locked.
    lockWriteInFlightRef.current = true;
    try {
      await giinApi.setMeetingLock(meetingId, locked);
    } catch (err: any) {
      setIsMeetingLocked(!locked);
      triggerToast(err?.message || 'Could not change the meeting lock - please try again.');
      return;
    } finally {
      lockWriteInFlightRef.current = false;
    }
    broadcastSettingsUpdate({
      isWaitingRoomEnabled,
      isChatLocked,
      isMeetingLocked: locked,
      isScreenShareBlockedForGuests,
      isMuteOnEntryEnabled
    });
  };

  const handleToggleScreenShareBlock = (blocked: boolean) => {
    setIsScreenShareBlockedForGuests(blocked);
    broadcastSettingsUpdate({
      isWaitingRoomEnabled,
      isChatLocked,
      isMeetingLocked,
      isScreenShareBlockedForGuests: blocked,
      isMuteOnEntryEnabled
    });
  };

  const handleToggleMuteOnEntry = (enabled: boolean) => {
    setIsMuteOnEntryEnabled(enabled);
    broadcastSettingsUpdate({
      isWaitingRoomEnabled,
      isChatLocked,
      isMeetingLocked,
      isScreenShareBlockedForGuests,
      isMuteOnEntryEnabled: enabled
    });
  };

  // Fix Round 7 (#3): settings go through the host-verified server
  // route, which broadcasts them with a server marker - receivers
  // ignore settings-update broadcasts that did not come from the
  // server, so a participant can no longer push fake settings to the
  // room. Never throws: a failed sync is toasted honestly instead.
  const broadcastSettingsUpdate = async (settings: {
    isWaitingRoomEnabled: boolean;
    isChatLocked: boolean;
    isMeetingLocked: boolean;
    isScreenShareBlockedForGuests: boolean;
    isMuteOnEntryEnabled: boolean;
  }) => {
    try {
      await giinApi.controlMeeting(meetingId, 'settings-update', { settings });
    } catch (err: any) {
      triggerToast(err?.message || 'Could not sync the new settings to the room - guests may not see this change. Please try again.');
    }
  };

  const handleMuteAll = async () => {
    // Fix Round 7 (#3): mute-all goes through the host-verified server
    // route - the server broadcasts it with a server marker.
    try {
      await giinApi.controlMeeting(meetingId, 'mute-all');
      alert(t('room.mute_all_request_sent'));
    } catch (err: any) {
      triggerToast(err?.message || 'Could not mute everyone - please try again.');
    }
  };


  const handleDisableVideoAll = async () => {
    // Fix Round 7 (#3): disable-video-all goes through the host-verified
    // server route - the server broadcasts it with a server marker.
    try {
      await giinApi.controlMeeting(meetingId, 'disable-video-all');
      alert(t('room.disable_video_request_sent'));
    } catch (err: any) {
      triggerToast(err?.message || "Could not disable everyone's video - please try again.");
    }
  };

  // Fix Round 6: Studio Voice, rebuilt. The old toggle re-acquired the
  // microphone on every flip (without the selected device, so it
  // silently switched mics), never stopped the previous track, never
  // published anything to LiveKit (only the P2P senders changed, so on
  // the LiveKit engine the toggle changed nothing anyone heard), and
  // never tore the old filter chain down. The chain is now built from
  // the CURRENT capture and tracked in enhancerChainRef, so it can be
  // torn down exactly once, and the raw track stays alive as the
  // chain's input until the chain is gone.
  const buildEnhancedTrack = (rawTrack: MediaStreamTrack): MediaStreamTrack => {
    try {
      const ctx = getAudioCtx();
      const rawStream = new MediaStream([rawTrack]);
      const source = ctx.createMediaStreamSource(rawStream);

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1650;
      bandpass.Q.value = 0.5;

      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 150;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 30;
      compressor.ratio.value = 12;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.25;

      const dest = ctx.createMediaStreamDestination();

      source.connect(highpass);
      highpass.connect(bandpass);
      bandpass.connect(compressor);
      compressor.connect(dest);

      const destTrack = dest.stream.getAudioTracks()[0];
      enhancerChainRef.current = { rawTrack, destTrack, nodes: { source, highpass, bandpass, compressor, dest } };
      return destTrack;
    } catch (e) {
      console.warn('Failed to initialize Audio Enhancer:', e);
      return rawTrack;
    }
  };

  const teardownEnhancer = () => {
    const chain = enhancerChainRef.current;
    if (!chain) return;
    enhancerChainRef.current = null;
    try { chain.nodes.source.disconnect(); } catch (e) {}
    try { chain.nodes.highpass.disconnect(); } catch (e) {}
    try { chain.nodes.bandpass.disconnect(); } catch (e) {}
    try { chain.nodes.compressor.disconnect(); } catch (e) {}
    try { chain.nodes.dest.disconnect(); } catch (e) {}
    try { chain.destTrack.stop(); } catch (e) {}
  };

  // Feature 17: AI noise cleaning (RNNoise), free, on-device, no
  // server. The chain is raw mic -> RNNoise AudioWorklet (48 kHz) ->
  // MediaStreamDestination, and the destination track is what gets
  // published (or feeds Studio Voice when that is on too, so the
  // order is always: clean the noise first, then shape the voice).
  // It composes with the existing pipeline by design:
  //  - Phase A (5) quality step-down only republishes VIDEO tracks;
  //    audio is never touched, so cleaning survives a step-down.
  //  - Phase B (21) low-bandwidth mode is audio-first (camera off,
  //    video encoding down); the cleaning chain is audio-only and
  //    stays live, that is exactly when people are on weak
  //    connections in noisy places.
  //  - Exactly one suppressor at a time: while this chain runs, the
  //    browser's own noiseSuppression is switched off on the live
  //    capture; when the chain stops or cannot start, it is switched
  //    back on. A browser that refuses applyConstraints just keeps
  //    both on, slightly heavier processing, never a broken call.
  const getNoiseSuppressionCtx = (): AudioContext | null => {
    try {
      if (noiseSuppressionCtxRef.current) {
        if (noiseSuppressionCtxRef.current.state === 'suspended') {
          void noiseSuppressionCtxRef.current.resume();
        }
        return noiseSuppressionCtxRef.current;
      }
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return null;
      const ctx: AudioContext = new Ctx({ sampleRate: 48000 });
      // RNNoise assumes 48 kHz. If this device cannot run a 48 kHz
      // context (some Bluetooth headsets force another rate), the
      // model would hear the wrong pitch, treat it as unavailable
      // instead of shipping garbled audio.
      if (ctx.sampleRate !== 48000) {
        try { void ctx.close(); } catch (e) {}
        return null;
      }
      noiseSuppressionCtxRef.current = ctx;
      return ctx;
    } catch (e) {
      return null;
    }
  };

  // Build the cleaning chain for the CURRENT capture and return the
  // track to publish. On ANY failure returns the raw track (and
  // hands the browser suppressor back), marks the feature
  // unavailable for this session, and says so once in plain words ,
  // the call itself never breaks.
  const buildNoiseSuppressionTrack = async (rawTrack: MediaStreamTrack): Promise<MediaStreamTrack> => {
    const buildId = ++noiseSuppressionBuildIdRef.current;
    const giveBrowserSuppressorBack = async () => {
      if (rawTrack.readyState !== 'live') return;
      try { await rawTrack.applyConstraints({ noiseSuppression: true }); } catch (e) { /* best effort */ }
    };
    try {
      if (!isNoiseSuppressionSupported()) throw new Error('unsupported');
      if (noiseSuppressionFailedRef.current) {
        await giveBrowserSuppressorBack();
        return rawTrack;
      }
      const ctx = getNoiseSuppressionCtx();
      if (!ctx) throw new Error('no-48khz-context');
      if (ctx.state === 'suspended') {
        try { await ctx.resume(); } catch (e) { /* resume is best effort */ }
      }
      if (!noiseSuppressionWorkletLoadedRef.current) {
        await ctx.audioWorklet.addModule(NOISE_SUPPRESSION_WORKLET_URL);
        noiseSuppressionWorkletLoadedRef.current = true;
      }
      const wasmBinary = await loadRnnoiseBinary();
      // A newer build (mic switch, toggle) took over while the model
      // loaded: this build must not create or publish anything.
      if (buildId !== noiseSuppressionBuildIdRef.current) throw new Error('superseded');
      const { RnnoiseWorkletNode } = await import('@sapphi-red/web-noise-suppressor');
      const source = ctx.createMediaStreamSource(new MediaStream([rawTrack]));
      const node = new RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary });
      const dest = ctx.createMediaStreamDestination();
      source.connect(node);
      node.connect(dest);
      const destTrack = dest.stream.getAudioTracks()[0];
      if (!destTrack) throw new Error('no-dest-track');
      // One suppressor at a time: RNNoise owns the job now, so the
      // browser's own suppressor steps aside on this capture.
      try { await rawTrack.applyConstraints({ noiseSuppression: false }); } catch (e) {
        console.warn('[Noise] Could not switch off the browser suppressor, both stay on:', e);
      }
      noiseSuppressionChainRef.current = { rawTrack, destTrack, source, node, dest };
      setNoiseSuppressionStatus('active');
      return destTrack;
    } catch (e: any) {
      if (e?.message === 'superseded') return rawTrack;
      console.warn('[Noise] Noise cleaning could not start:', e);
      noiseSuppressionFailedRef.current = true;
      setNoiseSuppressionStatus('unavailable');
      await giveBrowserSuppressorBack();
      if (!noiseSuppressionWarnedRef.current) {
        noiseSuppressionWarnedRef.current = true;
        triggerToast(t('room.noise_cleaning_could_not_start'));
      }
      return rawTrack;
    }
  };

  // Tear the cleaning chain down. restoreBrowserSuppressor=false is
  // for rebuilds, where a new chain is about to take over the same
  // capture (handing the browser suppressor back first would flap
  // it off-on-off). Stopping the destination track is safe even when
  // it is the published one, the caller republishes right after.
  const teardownNoiseSuppression = (restoreBrowserSuppressor = true) => {
    // Invalidate any build still loading the model.
    noiseSuppressionBuildIdRef.current++;
    const chain = noiseSuppressionChainRef.current;
    noiseSuppressionChainRef.current = null;
    if (!chain) return;
    try { chain.source.disconnect(); } catch (e) {}
    try { chain.node.disconnect(); } catch (e) {}
    try { (chain.node as any).destroy?.(); } catch (e) {}
    try { chain.dest.disconnect(); } catch (e) {}
    try { chain.destTrack.stop(); } catch (e) {}
    if (restoreBrowserSuppressor && chain.rawTrack.readyState === 'live') {
      try { void chain.rawTrack.applyConstraints({ noiseSuppression: true }); } catch (e) {}
    }
  };

  // One rebuild for every mic change: tear both processors down and
  // rebuild from the CURRENT raw capture, RNNoise first, then Studio
  // Voice on the denoised audio, then publish through the one funnel
  // (publishMicTrack: LiveKit + P2P senders + speaking detector).
  // Generation-guarded: a mic switch or toggle that starts a newer
  // rebuild makes this one drop its result instead of publishing
  // over the top of it. Never throws, a failed step falls back to
  // the raw capture, so the mic stays live.
  const rebuildPublishedMicTrack = async (): Promise<void> => {
    const generation = ++micProcessingGenerationRef.current;
    const rawTrack = localMicRawTrackRef.current;
    if (!rawTrack || rawTrack.readyState !== 'live') return;
    if (!roomMountedRef.current) return;
    teardownEnhancer();
    // Hand the browser suppressor back when cleaning is OFF, the
    // rebuild below will not build a chain to take its place. When
    // cleaning is ON the new chain takes over (or, if it fails,
    // hands the suppressor back itself), so no flap off-on-off.
    teardownNoiseSuppression(!isNoiseSuppressionOnRef.current);
    let trackToPublish: MediaStreamTrack = rawTrack;
    if (isNoiseSuppressionOnRef.current) {
      trackToPublish = await buildNoiseSuppressionTrack(rawTrack);
      if (generation !== micProcessingGenerationRef.current) return;
      if (!roomMountedRef.current) return;
    }
    if (isAudioEnhancedRef.current) {
      trackToPublish = buildEnhancedTrack(trackToPublish);
    }
    if (generation !== micProcessingGenerationRef.current) return;
    await publishMicTrack(trackToPublish);
  };

  // Feature 17 toggle. The preference is remembered in this browser
  // (on by default); with no live mic yet it just saves, and the
  // chain applies when the mic is acquired. Turning it back on after
  // a failure retries the model once.
  const toggleNoiseSuppression = async () => {
    const nextVal = !isNoiseSuppressionOn;
    setIsNoiseSuppressionOn(nextVal);
    isNoiseSuppressionOnRef.current = nextVal;
    saveNoiseSuppressionPreference(nextVal);
    const rawTrack = localMicRawTrackRef.current;
    if (!rawTrack || rawTrack.readyState !== 'live') {
      if (nextVal) noiseSuppressionFailedRef.current = false;
      return;
    }
    if (nextVal) {
      noiseSuppressionFailedRef.current = false;
      noiseSuppressionWarnedRef.current = false;
      setNoiseSuppressionStatus('loading');
    }
    await rebuildPublishedMicTrack();
    if (!nextVal) {
      setNoiseSuppressionStatus('idle');
    } else if (noiseSuppressionChainRef.current) {
      triggerToast(t('room.noise_cleaning_is_on_background'));
    }
  };

  const toggleAudioEnhancement = async () => {
    const nextVal = !isAudioEnhanced;
    setIsAudioEnhanced(nextVal);
    isAudioEnhancedRef.current = nextVal;
    const rawTrack = localMicRawTrackRef.current;
    if (!rawTrack || rawTrack.readyState !== 'live') {
      setIsAudioEnhanced(false);
      isAudioEnhancedRef.current = false;
      triggerToast(t('room.microphone_is_not_ready_yet'));
      return;
    }
    // No re-acquisition: the toggle re-routes the CURRENT capture, so it
    // can never silently switch microphones. Echo cancellation and gain
    // control are already on for the capture (see micAudioConstraints);
    // noise is handled by Noise Cleaning (Feature 17). One rebuild
    // applies both, RNNoise first, then the Studio Voice filter chain
    // on the denoised audio, and the result is published to LiveKit
    // AND the P2P mesh alike through the one funnel (publishMicTrack).
    try {
      await rebuildPublishedMicTrack();
    } catch (err) {
      console.error('Failed to toggle audio enhancement:', err);
      triggerToast(t('room.could_not_change_studio_voice'));
    }
  };

  const toggleStudioLight = () => {
    const nextVal = !isStudioLightEnabled;
    setIsStudioLightEnabled(nextVal);
    broadcastVideoFilter(videoFilter, nextVal);
  };

  const changeVideoFilter = (filter: string) => {
    setVideoFilter(filter);
    broadcastVideoFilter(filter, isStudioLightEnabled);
  };

  // Phase B (16): blur / GIIN virtual background. The raw camera track
  // is kept in bgFxRawTrackRef; the processed track replaces it as the
  // published camera track (LiveKit) and on the P2P senders, and the
  // local preview stream shows the processed picture. Anything that
  // fails falls back to the normal camera with a plain message, the
  // effect never breaks the call.
  const replaceLocalVideoTrack = async (track: MediaStreamTrack) => {
    localVideoTrackRef.current = track;
    setStream(prev => {
      const next = prev || new MediaStream();
      next.getVideoTracks().forEach(t => next.removeTrack(t));
      next.addTrack(track);
      return next;
    });
    Object.values(pcsRef.current).forEach(pc => {
      const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
      if (sender) sender.replaceTrack(track).catch(() => {});
    });
    await publishLiveKitTrack(track, Track.Source.Camera);
    resumeVideoElements();
  };

  // Phase 3 (A4): load a saved photo (data URL) into an image the
  // segmenter can draw. Rejects when the file is not a readable image.
  const loadBackgroundImageElement = (dataUrl: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('That photo could not be read, try another one.'));
      img.src = dataUrl;
    });
  };

  // Phase 3 (A4): shrink a big upload to at most 1280 px wide (JPEG,
  // quality 0.85) before it is saved, so a phone photo cannot blow the
  // roughly 5 MB localStorage limit. Falls back to the original file
  // when the shrink itself fails.
  const downscaleBackgroundImage = async (dataUrl: string): Promise<string> => {
    try {
      const img = await loadBackgroundImageElement(dataUrl);
      const maxWidth = 1280;
      if (img.naturalWidth <= maxWidth) return dataUrl;
      const canvas = document.createElement('canvas');
      canvas.width = maxWidth;
      canvas.height = Math.max(1, Math.round(img.naturalHeight * maxWidth / img.naturalWidth));
      const ctx = canvas.getContext('2d');
      if (!ctx) return dataUrl;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.85);
    } catch (e) {
      return dataUrl;
    }
  };

  // Phase 3 (A4): take an uploaded file, check it, save it on this
  // device, and turn it on as the background. Type and size are checked
  // before anything is read: JPG, PNG or WebP, at most 2 MB.
  // Feature 49: generate a backdrop on this device from the prompt
  // words and apply it through the same photo background path. The
  // image is drawn locally on a canvas, no external AI service.
  const handleGenerateBackground = async () => {
    const prompt = bgPrompt.trim();
    if (!prompt) {
      triggerToast('Describe it first.');
      return;
    }
    const dataUrl = generateBackdropFromPrompt(prompt);
    if (!dataUrl) {
      triggerToast('The backdrop could not be generated on this device.');
      return;
    }
    setBgFxImage(dataUrl);
    bgFxImageRef.current = dataUrl;
    try { localStorage.setItem('giin_background_image', dataUrl); } catch (e) { /* works for this meeting */ }
    setBgFxStatus(`Backdrop generated on this device from: ${prompt}`);
    await enableBackgroundFx('image', dataUrl);
  };

  const handleCustomBackgroundFile = async (file: File) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      triggerToast(t('room.custom_background_wrong_type'));
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      triggerToast(t('room.custom_background_too_large'));
      return;
    }
    let dataUrl: string;
    try {
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('read failed'));
        reader.readAsDataURL(file);
      });
    } catch (e) {
      triggerToast(t('room.custom_background_could_not_read'));
      return;
    }
    const savedUrl = await downscaleBackgroundImage(dataUrl);
    setBgFxImage(savedUrl);
    bgFxImageRef.current = savedUrl;
    try {
      localStorage.setItem('giin_background_image', savedUrl);
    } catch (e) {
      // Quota or private mode: the photo still works for this meeting,
      // it just will not be there next time. Say so plainly.
      triggerToast(t('room.custom_background_not_saved'));
    }
    await enableBackgroundFx('image', savedUrl);
  };

  // Phase 3 (A4): forget the saved photo. If it is the background right
  // now, the video goes back to normal first.
  const removeCustomBackgroundImage = async () => {
    try { localStorage.removeItem('giin_background_image'); } catch (e) { /* already gone */ }
    setBgFxImage(null);
    bgFxImageRef.current = null;
    if (bgFxMode === 'image') await disableBackgroundFx();
  };

  const enableBackgroundFx = async (mode: Exclude<BackgroundFxMode, 'none'>, imageDataUrl?: string, backdropOverride?: GiinBackdropVariant) => {
    if (lowBandwidthRef.current) {
      triggerToast(t('room.background_effects_are_off_in'));
      return;
    }
    if (!isVideoOnRef.current) {
      triggerToast(t('room.turn_your_camera_on_first'));
      return;
    }
    // Phase 3 (A4): an image mode needs the photo. With no photo saved
    // yet, open the picker instead of failing: the user picked My photo
    // to choose one. The pre-join apply never calls this without a
    // saved photo, so this path is only a user tap.
    let imageElement: HTMLImageElement | null = null;
    if (mode === 'image') {
      let savedImage: string | null = imageDataUrl || bgFxImageRef.current || bgFxImage;
      if (!savedImage) {
        try { savedImage = localStorage.getItem('giin_background_image'); } catch (e) { savedImage = null; }
      }
      if (!savedImage) {
        bgFxFileInputRef.current?.click();
        return;
      }
      try {
        imageElement = await loadBackgroundImageElement(savedImage);
      } catch (e) {
        triggerToast(t('room.custom_background_could_not_read'));
        return;
      }
    }
    const raw = bgFxSessionRef.current ? bgFxRawTrackRef.current : localVideoTrackRef.current;
    if (!raw || raw.readyState !== 'live') {
      triggerToast(t('room.turn_your_camera_on_first'));
      return;
    }
    let token = 0;
    setBgFxStatus('Loading background effect…');
    try {
      await disableBackgroundFx(true);
      // If the user turns the effect off (or switches it) while the
      // model is still loading, the late session must be stopped, not
      // published: the first-frame gate can take seconds, and without
      // this the room would end up with an effect the user cancelled.
      token = ++bgFxEnableTokenRef.current;
      const session = await startBackgroundFx(raw, mode, () => {
        // The model failed mid-call: fall back to the normal camera.
        void disableBackgroundFx();
        triggerToast(t('room.the_background_effect_stopped_your'));
      }, { image: imageElement, blurStrength: bgBlurStrength, touchUp: bgTouchUp, backdrop: backdropOverride || bgBackdrop, backdropStrength: bgStrength / 100 });
      if (token !== bgFxEnableTokenRef.current) {
        try { session.stop(); } catch (e) { /* ignore */ }
        return;
      }
      bgFxSessionRef.current = session;
      bgFxRawTrackRef.current = raw;
      setBgFxPreviewStream(session.previewTrack ? new MediaStream([session.previewTrack]) : null);
      setBgFxMode(mode);
      // Phase 3 (A4): the choice is per user, saved on this device, so
      // the pre-join check can apply it again next time.
      try { localStorage.setItem('giin_background_fx', mode); } catch (e) { /* the effect still applies for this meeting */ }
      setBgFxStatus(mode === 'blur' ? 'Background blur is on.' : mode === 'giin' ? 'GIIN background is on.' : t('room.custom_background_on'));
      await replaceLocalVideoTrack(session.track);
    } catch (e: any) {
      setBgFxStatus(null);
      setBgFxMode('none');
      setBgFxPreviewStream(null);
      // A load cancelled by the user (token moved on) is not an error
      // worth a toast: the video is already normal.
      if (token === bgFxEnableTokenRef.current) {
        triggerToast(e?.message || 'Background effects are not available right now, your video stays normal.');
      }
    }
  };

  const disableBackgroundFx = async (silent = false) => {
    // Any effect still loading is cancelled by this (see the token
    // check in enableBackgroundFx).
    bgFxEnableTokenRef.current += 1;
    const session = bgFxSessionRef.current;
    const raw = bgFxRawTrackRef.current;
    bgFxSessionRef.current = null;
    bgFxRawTrackRef.current = null;
    setBgFxPreviewStream(null);
    if (session) {
      try { session.stop(); } catch (e) { /* ignore */ }
    }
    if (session && raw && raw.readyState === 'live') {
      setBgFxMode('none');
      if (!silent) {
        setBgFxStatus(null);
        try { localStorage.setItem('giin_background_fx', 'none'); } catch (e) { /* best effort */ }
      }
      // The raw camera may have been disabled while the effect was on
      // (camera toggled off and on); restore it in step with the
      // camera toggle so the tile never shows black with video on.
      raw.enabled = isVideoOnRef.current;
      await replaceLocalVideoTrack(raw);
    } else if (session && isVideoOnRef.current) {
      // Safety net: the raw camera is gone (ended under the effect).
      // Never leave the stopped processed track in the tile, that is
      // the "camera went off" failure. Re-acquire a real camera.
      setBgFxMode('none');
      if (!silent) {
        setBgFxStatus(null);
        try { localStorage.setItem('giin_background_fx', 'none'); } catch (e) { /* best effort */ }
      }
      setLocalCameraLive(false);
      void reacquireLocalCamera('background-fx-restore');
    } else {
      setBgFxMode('none');
      if (!silent) {
        setBgFxStatus(null);
        try { localStorage.setItem('giin_background_fx', 'none'); } catch (e) { /* best effort */ }
      }
    }
  };

  // Phase 3 (A6): flip auto spotlight. Turning it on while the room is
  // in grid view moves to speaker view, so the big card the toggle
  // promises is actually visible. Turning it off leaves the layout
  // alone, the big card just stops following the speaker.
  const toggleAutoSpotlight = () => {
    const next = !autoSpotlight;
    setAutoSpotlight(next);
    try { localStorage.setItem('giin_auto_spotlight', next ? 'on' : 'off'); } catch (e) { /* the toggle still applies for this meeting */ }
    if (next && layoutMode === 'grid') setLayoutMode('speaker');
    triggerToast(next ? t('room.auto_spotlight_on') : t('room.auto_spotlight_off'));
  };

  // Phase 7 (E4): always show the sign interpreter large, on MY
  // screen only. Turning it on while the room is in grid view moves
  // to speaker view, so the big card the toggle promises is actually
  // visible. With no sign interpreter designated, it says so instead
  // of pretending to work.
  const toggleSignSpotlight = () => {
    if (!signInterpreter?.active) { triggerToast(t('room.no_sign_interpreter_to_show')); return; }
    const next = !signSpotlightAlways;
    setSignSpotlightAlways(next);
    try { localStorage.setItem('giin_sign_spotlight', next ? 'on' : 'off'); } catch (e) { /* the toggle still applies for this meeting */ }
    if (next && layoutMode === 'grid') setLayoutMode('speaker');
    triggerToast(next ? t('room.sign_interpreter_spotlight_on') : t('room.sign_interpreter_spotlight_off'));
  };

  // Pre-join background choice: apply the choice saved in PreJoinCheck
  // once the camera is live. One shot per mount, with a few short
  // retries while the camera is still starting, then it gives up
  // quietly and the room keeps the normal camera.
  const bgFxPrejoinAppliedRef = useRef(false);
  useEffect(() => {
    if (!isMediaInitialized || bgFxPrejoinAppliedRef.current) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem('giin_background_fx'); } catch (e) { /* no saved choice */ }
    if (saved !== 'blur' && saved !== 'giin' && saved !== 'image') return;
    // A saved photo choice with no photo saved (it was removed) means
    // nothing to apply: stay on the normal camera, quietly.
    if (saved === 'image') {
      let hasImage: string | null = null;
      try { hasImage = localStorage.getItem('giin_background_image'); } catch (e) { hasImage = null; }
      if (!hasImage) return;
    }
    const mode = saved as Exclude<BackgroundFxMode, 'none'>;
    let tries = 0;
    let cancelled = false;
    const attempt = () => {
      if (cancelled || bgFxPrejoinAppliedRef.current) return;
      tries += 1;
      if (isVideoOnRef.current && localVideoTrackRef.current?.readyState === 'live') {
        bgFxPrejoinAppliedRef.current = true;
        void enableBackgroundFx(mode);
        return;
      }
      if (tries < 4) window.setTimeout(attempt, 1000);
    };
    attempt();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMediaInitialized]);

  // Open the Background setup straight from the local tile. The
  // background controls live in the AV enhancements (filters) panel,
  // below noise cleaning, studio voice and camera filters, which made
  // them hard to locate. This opens that panel, scrolls the
  // Background section into view and flashes a gold outline on it.
  const openBackgroundPanel = () => {
    setActivePanel('filters');
    setBgSectionFlash(true);
    window.setTimeout(() => {
      try {
        document.getElementById('giin-background-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) { /* panel still open, section reachable by scroll */ }
    }, 80);
    window.setTimeout(() => setBgSectionFlash(false), 2200);
  };

  // Zoom-style hover controls for the local tile: mute/unmute plus a
  // background icon that jumps straight to background setup. Shown on
  // hover and keyboard focus (CSS .tile-hover-controls), always shown
  // on touch screens where there is no hover. Remote tiles already
  // have the host mute pill on hover (.tile-mute-btn).
  const renderLocalTileHoverControls = () => (
    <div className="tile-hover-controls" style={{
      position: 'absolute',
      top: '10px',
      left: '10px',
      display: 'flex',
      gap: '6px',
      zIndex: 12
    }}>
      <button
        type="button"
        className="tile-hover-btn"
        onClick={(e) => { e.stopPropagation(); toggleMute(); }}
        title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
        aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
        aria-pressed={isMuted}
      >
        {isMuted ? <MicOff size={15} /> : <Mic size={15} />}
      </button>
      <button
        type="button"
        className="tile-hover-btn"
        onClick={(e) => { e.stopPropagation(); openBackgroundPanel(); }}
        title="Background"
        aria-label="Background"
        aria-pressed={bgFxMode !== 'none'}
        style={bgFxMode !== 'none' ? { backgroundColor: 'var(--color-accent)', color: 'black' } : undefined}
      >
        <BackgroundFxIcon size={15} />
      </button>
    </div>
  );

  const broadcastVideoFilter = (filter: string, studioLight: boolean) => {
    if (sigChannelRef.current) {
      sigChannelRef.current.send({
        type: 'broadcast',
        event: 'media-filter',
        payload: {
          senderKey: myKey,
          filter,
          isStudioLightEnabled: studioLight
        }
      });
    }
  };

  // ONE shared sound engine for hand-raise chimes AND the soundboard.
  // Every sound is built from shaped WebAudio tones / filtered noise with
  // a real attack/decay envelope (never a bare oscillator switched on at
  // full gain, that clicks). Peaks stay low (<= 0.12) and sawtooth
  // voices run through a lowpass, so nothing blasts or screeches.
  // Delivery reuses the single Supabase Realtime signalling channel
  // (sigChannelRef): hand-raises ride their existing 'hand-raise' event
  // (the reason is already in the payload) and soundboard sounds ride
  // 'play-sound'. No second channel. The sender plays locally because a
  // broadcast is never echoed back to its sender.
  const playSynthesizedSound = (type: string) => {
    try {
      // The sound-effects mute (soundboard panel toggle). This never
      // touches the microphone or anyone else's audio.
      if (!soundEffectsEnabledRef.current) return;
      const ctx = getAudioCtx();
      // Round 3: a suspended AudioContext (iOS Safari outside a user
      // gesture) schedules tones against a frozen clock, they never
      // sound. That is why a hand-raise chime was only heard by the
      // raiser (who had just tapped): everyone else's context was
      // suspended. Queue the sound instead and flush it on the next
      // gesture / foreground return (see the unlock effect below);
      // stale entries (>15s) are dropped so nothing fires minutes late.
      if (ctx.state !== 'running') {
        void ctx.resume().catch(() => {});
        if (ctx.state !== 'running') {
          const queuedAt = Date.now();
          pendingSoundsRef.current = pendingSoundsRef.current.filter(p => queuedAt - p.at < 15000);
          if (!pendingSoundsRef.current.some(p => p.type === type)) {
            pendingSoundsRef.current.push({ type, at: queuedAt });
          }
          return;
        }
      }
      const now = ctx.currentTime;

      // Click-free tone: ramp up from silence over `attack`, then decay
      // exponentially to silence. `freqEnd` slides the pitch (omit it
      // for a fixed pitch); `lowpass` tames buzzy waves.
      const tone = (opts: { wave: OscillatorType; freq: number; freqEnd?: number; at: number; dur: number; peak: number; attack?: number; lowpass?: number }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + opts.at;
        const attack = opts.attack ?? 0.008;
        osc.type = opts.wave;
        osc.frequency.setValueAtTime(opts.freq, t0);
        if (opts.freqEnd) osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, t0 + opts.dur);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(opts.peak, t0 + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
        osc.connect(gain);
        if (opts.lowpass) {
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = opts.lowpass;
          gain.connect(lp);
          lp.connect(ctx.destination);
        } else {
          gain.connect(ctx.destination);
        }
        osc.start(t0);
        osc.stop(t0 + opts.dur + 0.05);
      };

      // Shaped filtered-noise burst (claps, breath, shimmer).
      const noiseBurst = (opts: { at: number; dur: number; peak: number; filterType: BiquadFilterType; freq: number; q?: number }) => {
        const len = Math.max(1, Math.floor(ctx.sampleRate * opts.dur));
        const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = opts.filterType;
        filter.frequency.value = opts.freq;
        filter.Q.value = opts.q ?? 1;
        const gain = ctx.createGain();
        const t0 = now + opts.at;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(opts.peak, t0 + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(t0);
        src.stop(t0 + opts.dur + 0.05);
      };

      if (type === 'bell') {
        // Struck bell: inharmonic partials, long natural decay.
        tone({ wave: 'sine', freq: 1046.5, at: 0, dur: 1.6, peak: 0.12 });
        tone({ wave: 'sine', freq: 1568, at: 0, dur: 1.1, peak: 0.06 });
        tone({ wave: 'sine', freq: 2093, at: 0, dur: 0.6, peak: 0.03 });
        tone({ wave: 'triangle', freq: 523.25, at: 0, dur: 0.9, peak: 0.03 });
      } else if (type === 'applause') {
        // A small crowd: a swell of band-passed noise plus a run of
        // individual claps (short high-passed bursts) over ~1.4 s.
        noiseBurst({ at: 0, dur: 1.4, peak: 0.10, filterType: 'bandpass', freq: 1200, q: 0.8 });
        noiseBurst({ at: 0.05, dur: 1.2, peak: 0.05, filterType: 'highpass', freq: 2500 });
        [0, 0.09, 0.17, 0.28, 0.36, 0.47, 0.55, 0.68, 0.79, 0.9, 1.02, 1.15].forEach((at, i) => {
          noiseBurst({ at, dur: 0.06, peak: 0.05 + (i % 3) * 0.015, filterType: 'highpass', freq: 1800 });
        });
      } else if (type === 'horn') {
        // Party horn: a bright two-note "toot" (rising slide) with a
        // breathy blow underneath, lowpassed, no raw sawtooth blast.
        tone({ wave: 'sawtooth', freq: 392, freqEnd: 523.25, at: 0, dur: 0.32, peak: 0.05, attack: 0.02, lowpass: 1600 });
        tone({ wave: 'sawtooth', freq: 392, freqEnd: 659.25, at: 0.32, dur: 0.5, peak: 0.06, attack: 0.02, lowpass: 1600 });
        tone({ wave: 'triangle', freq: 784, freqEnd: 1046.5, at: 0.32, dur: 0.5, peak: 0.05, attack: 0.02 });
        noiseBurst({ at: 0, dur: 0.8, peak: 0.02, filterType: 'bandpass', freq: 900, q: 1.5 });
      } else if (type === 'alert') {
        // Warning: two soft alternating tones (triangle, not square),
        // smooth steps so it alerts without screeching.
        tone({ wave: 'triangle', freq: 659.25, at: 0, dur: 0.22, peak: 0.09 });
        tone({ wave: 'triangle', freq: 523.25, at: 0.24, dur: 0.22, peak: 0.09 });
        tone({ wave: 'triangle', freq: 659.25, at: 0.48, dur: 0.22, peak: 0.09 });
        tone({ wave: 'sine', freq: 1318.5, at: 0, dur: 0.15, peak: 0.02 });
      } else if (type === 'hand-question') {
        // Question: warm two-note chime, rising (E5 -> A5).
        tone({ wave: 'sine', freq: 659.25, at: 0, dur: 0.55, peak: 0.11 });
        tone({ wave: 'sine', freq: 880, at: 0.14, dur: 0.7, peak: 0.11 });
        tone({ wave: 'triangle', freq: 1760, at: 0.14, dur: 0.4, peak: 0.02 });
      } else if (type === 'hand-comment') {
        // Comment: one soft low "plip", calm, unobtrusive.
        tone({ wave: 'sine', freq: 523.25, at: 0, dur: 0.45, peak: 0.10 });
        tone({ wave: 'triangle', freq: 1046.5, at: 0, dur: 0.25, peak: 0.02 });
      } else if (type === 'hand-idea') {
        // Idea: bright ascending arpeggio (C5 -> E5 -> G5), a little sparkle.
        tone({ wave: 'sine', freq: 523.25, at: 0, dur: 0.35, peak: 0.10 });
        tone({ wave: 'sine', freq: 659.25, at: 0.11, dur: 0.35, peak: 0.10 });
        tone({ wave: 'sine', freq: 783.99, at: 0.22, dur: 0.55, peak: 0.11 });
        tone({ wave: 'triangle', freq: 1567.98, at: 0.22, dur: 0.3, peak: 0.02 });
      } else if (type === 'hand-urgent') {
        // Urgent: two crisp attention pings over a soft low pulse ,
        // distinct from every other chime, still not a siren.
        tone({ wave: 'triangle', freq: 1174.66, at: 0, dur: 0.28, peak: 0.12 });
        tone({ wave: 'triangle', freq: 1174.66, at: 0.3, dur: 0.35, peak: 0.12 });
        tone({ wave: 'sine', freq: 196, at: 0, dur: 0.65, peak: 0.06 });
      } else if (type === 'join') {
        // Round 3: join, soft rising two-note blip, a new person arrived.
        tone({ wave: 'sine', freq: 587.33, at: 0, dur: 0.35, peak: 0.07 });
        tone({ wave: 'sine', freq: 880, at: 0.1, dur: 0.45, peak: 0.07 });
      } else if (type === 'leave') {
        // Round 3: leave, soft falling tone, someone left.
        tone({ wave: 'sine', freq: 440, at: 0, dur: 0.4, peak: 0.06 });
        tone({ wave: 'sine', freq: 329.63, at: 0.12, dur: 0.4, peak: 0.05 });
      } else if (type === 'admit-request') {
        // Someone is waiting to be admitted, a "knock on the door"
        // followed by a bright rising chime. The two low knocks make
        // it unmistakable on first hearing: nothing else in the app
        // knocks. Distinct from hand-question (E5->A5 sine),
        // hand-idea (C-E-G arpeggio), join (D5->A5) and leave
        // (falling A4->E4), different rhythm, timbre and contour.
        tone({ wave: 'triangle', freq: 392, at: 0, dur: 0.12, peak: 0.11 });
        tone({ wave: 'triangle', freq: 392, at: 0.16, dur: 0.12, peak: 0.11 });
        tone({ wave: 'sine', freq: 987.77, at: 0.34, dur: 0.3, peak: 0.11 });
        tone({ wave: 'sine', freq: 1318.5, at: 0.48, dur: 0.55, peak: 0.11 });
        tone({ wave: 'triangle', freq: 2637, at: 0.48, dur: 0.3, peak: 0.02 });
      } else {
        // Neutral default ("Just Raise Hand" and anything unknown):
        // a single soft chime.
        tone({ wave: 'sine', freq: 783.99, at: 0, dur: 0.5, peak: 0.10 });
        tone({ wave: 'sine', freq: 1046.5, at: 0.08, dur: 0.45, peak: 0.05 });
      }
      // Flush anything queued while the context was suspended, a
      // remote chime that arrived before this client ever tapped.
      if (pendingSoundsRef.current.length > 0) {
        const queued = pendingSoundsRef.current;
        pendingSoundsRef.current = [];
        queued.forEach(q => { if (q.type !== type) playSynthesizedSound(q.type); });
      }
    } catch (e) {
      console.warn(e);
    }
  };

  const triggerSoundboard = (soundType: string) => {
    if (soundType === 'applause') return;
    playSynthesizedSound(soundType);
    broadcastEvent('play-sound', { soundType });
  };

  // Round 3: WebAudio unlock. iOS Safari keeps the shared
  // AudioContext suspended until a user gesture, so shared sounds
  // that arrive over the network (hand-raise chimes, soundboard,
  // join/leave) stay silent until the user taps something. Resume on
  // every gesture and on return to the foreground, and flush any
  // sounds queued while suspended.
  useEffect(() => {
    const unlock = () => {
      try {
        const ctx = getAudioCtx();
        const flush = () => {
          if (pendingSoundsRef.current.length === 0) return;
          const queued = pendingSoundsRef.current;
          pendingSoundsRef.current = [];
          queued.forEach(q => playSynthesizedSound(q.type));
        };
        if (ctx.state === 'suspended') {
          void ctx.resume().then(() => { if (ctx.state === 'running') flush(); }).catch(() => {});
        } else if (ctx.state === 'running') {
          flush();
        }
      } catch (e) { /* audio unavailable on this device */ }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') unlock(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Waiting-room request chime: one unique sound per newly-waiting
  // guest. The guest re-announces every 2s and the list is re-polled
  // every 5s, so the chime is keyed on guest identity (row id, else
  // signalling key), never on the list changing. Guests already
  // waiting when the host joins chime once on first sight; a guest
  // who leaves and returns chimes again (their keys are forgotten
  // once they leave the list). playSynthesizedSound already queues
  // the sound when the AudioContext is suspended (iOS) and flushes
  // it on the next gesture, so the chime waits for a tap instead of
  // being silently dropped.
  const waitingChimedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const seen = waitingChimedRef.current;
    const currentKeys = new Set<string>();
    let isNewGuest = false;
    for (const w of waitingList) {
      const keys = [w.participantRowId, w.id].filter(Boolean) as string[];
      keys.forEach(k => currentKeys.add(k));
      if (keys.length > 0 && !keys.some(k => seen.has(k))) {
        isNewGuest = true;
      }
      keys.forEach(k => seen.add(k));
    }
    // Forget guests who left, so a return chimes again.
    [...seen].forEach(k => { if (!currentKeys.has(k)) seen.delete(k); });
    if (isNewGuest) playSynthesizedSound('admit-request');
  }, [waitingList]);

  const handleCreatePoll = async () => {
    if (!newPollQuestion.trim()) return;
    const cleanOptions = newPollOptions.filter(o => o.trim() !== '');
    if (cleanOptions.length < 2) return;
    // Quiz mode needs a correct answer picked before launch. The answer is
    // matched by its TEXT, not its row number, empty options are filtered
    // out of cleanOptions, which would shift the indices.
    const correctText = newPollIsQuiz && newPollCorrectOption !== null
      ? (newPollOptions[newPollCorrectOption] || '').trim()
      : '';
    const correctIndex = correctText ? cleanOptions.indexOf(correctText) : -1;
    if (newPollIsQuiz && correctIndex < 0) return;

    // Phase C2b (8): an anonymous poll runs on the server, never on
    // the broadcast channel, so no voter identity is ever sent or
    // stored where a client could read it back. A quiz cannot be
    // anonymous: it needs to know who got it right.
    if (newPollIsAnonymous) {
      if (newPollIsQuiz) {
        triggerToast(t('room.a_quiz_cannot_be_anonymous'));
        return;
      }
      try {
        const res: any = await giinApi.createServerPoll(meetingId, newPollQuestion.trim(), cleanOptions, true);
        if (res?.poll) setServerPolls(prev => [...prev.filter(p => p.id !== res.poll.id), res.poll]);
        setNewPollQuestion('');
        setNewPollOptions(['', '']);
        setNewPollIsAnonymous(false);
        triggerToast(t('room.anonymous_poll_launched_nobody_sees'));
      } catch (err: any) {
        triggerToast(err?.message || 'The anonymous poll could not be launched.');
      }
      return;
    }

    // Phase 6 (D3), quiz timer: the clock starts at launch, so the
    // question stays open for exactly the chosen time on every screen.
    const launchedAt = Date.now();
    const newPoll = {
      id: 'poll-' + Math.random().toString(36).substring(2, 9),
      question: newPollQuestion,
      options: cleanOptions,
      votes: cleanOptions.map(() => 0),
      creatorId: currentUser?.id || myKey,
      // Phase 1, quiz mode + closed state. isClosed freezes voting and
      // reveals results to everyone; correctOption is only revealed once
      // the poll is closed.
      isQuiz: newPollIsQuiz,
      correctOption: newPollIsQuiz ? correctIndex : null,
      isClosed: false,
      timeLimitSeconds: newPollIsQuiz ? newPollTimeLimit : null,
      launchedAt: newPollIsQuiz ? launchedAt : null,
      closesAt: newPollIsQuiz ? launchedAt + newPollTimeLimit * 1000 : null
    };

    setPolls(prev => [...prev, newPoll]);
    setNewPollQuestion('');
    setNewPollOptions(['', '']);
    setNewPollIsQuiz(false);
    setNewPollCorrectOption(null);
    setNewPollTimeLimit(60);

    if (sigChannelRef.current) {
      sigChannelRef.current.send({
        type: 'broadcast',
        event: 'launch-poll',
        payload: { poll: newPoll }
      });
    }
  };

  // Apply one vote to a poll, with per-voter dedup. Used both for our own
  // vote (applied locally, since a broadcast is never echoed back to its
  // sender) and for votes received from other participants. Every client
  // runs the same logic, so all clients converge on the same totals
  // without needing an admin to count.
  const applyPollVote = (pollId: string, optionIndex: number, voterId: string) => {
    if (!voterId) return;
    setPolls(prev => prev.map(p => {
      if (p.id !== pollId) return p;
      const votedBy: { [voterId: string]: number } = { ...(p.votedBy || {}) };
      const previousVote = votedBy[voterId];
      if (previousVote === optionIndex) return p; // already counted
      const votes = [...p.votes];
      if (previousVote !== undefined && previousVote !== null) {
        votes[previousVote] = Math.max(0, (votes[previousVote] || 0) - 1);
      }
      votes[optionIndex] = (votes[optionIndex] || 0) + 1;
      votedBy[voterId] = optionIndex;
      return { ...p, votes, votedBy };
    }));
  };

  const handleVotePoll = (pollId: string, optionIndex: number) => {
    // A closed poll takes no more votes (the close broadcast may still be
    // in flight when the tap lands).
    const poll = polls.find(p => p.id === pollId);
    if (!poll || poll.isClosed) return;
    setUserVotes(prev => ({ ...prev, [pollId]: optionIndex }));
    applyPollVote(pollId, optionIndex, myKey);
    if (sigChannelRef.current) {
      sigChannelRef.current.send({
        type: 'broadcast',
        event: 'vote-poll',
        payload: { pollId, optionIndex, voterId: myKey }
      });
    }
  };

  // Phase 1, host closes a poll: voting stops, results are shown to
  // everyone, and a quiz reveals its correct answer + leaderboard.
  const handleClosePoll = (pollId: string) => {
    setPolls(prev => prev.map(p => p.id === pollId ? { ...p, isClosed: true } : p));
    if (sigChannelRef.current) {
      sigChannelRef.current.send({
        type: 'broadcast',
        event: 'close-poll',
        payload: { pollId }
      });
    }
  };

  // Phase 6 (D3): when a quiz timer runs out, the host closes it
  // for everyone with one broadcast. Every other client treats the
  // timed-out quiz as closed for voting and results, so a missed
  // broadcast never leaves a question open forever.
  useEffect(() => {
    for (const p of polls) {
      if (!p?.isQuiz || p.isClosed || !p.closesAt) continue;
      if (quizNowMs < p.closesAt) continue;
      if (isAdmin && !quizAutoClosedRef.current.has(p.id)) {
        quizAutoClosedRef.current.add(p.id);
        handleClosePoll(p.id);
      }
    }
  }, [polls, quizNowMs, isAdmin]);

  // Phase C2b (8): vote and close for server-run (anonymous) polls.
  // The server returns totals only, never who voted.
  const handleVoteServerPoll = async (pollId: string, optionIndex: number) => {
    try {
      const res: any = await giinApi.voteServerPoll(meetingId, pollId, optionIndex);
      if (res?.poll) setServerPolls(prev => prev.map(p => p.id === pollId ? res.poll : p));
    } catch (err: any) {
      triggerToast(err?.message || 'Your vote did not go through.');
    }
  };
  const handleCloseServerPoll = async (pollId: string) => {
    try {
      const res: any = await giinApi.closeServerPoll(meetingId, pollId);
      if (res?.poll) setServerPolls(prev => prev.map(p => p.id === pollId ? res.poll : p));
    } catch (err: any) {
      triggerToast(err?.message || 'The poll could not be closed.');
    }
  };

  // Phase 1, quiz leaderboard, derived from the votes: a voter scores 1
  // point while their CURRENT vote is the correct answer (changing a vote
  // away from the right answer loses the point, exactly like the totals).
  // Phase 6 (D3) replaced the winners-only list with quizAnswerRows
  // below (every voter, right or wrong) plus running totals.
  const participantNameForKey = (key: string): string => {
    if (key === myKey) return currentUser?.name || 'You';
    const found = participants.find((p: any) => (p.userId || p.id) === key);
    return found?.name || 'Guest';
  };

  // Phase 6 (D3), quiz timer and live scoreboard.
  // Seconds left on an open quiz (0 once time is up, null when the
  // poll has no timer, for example a quiz launched before this build).
  const quizSecondsLeft = (poll: any, nowMs: number): number | null => {
    if (!poll?.isQuiz || !poll.closesAt) return null;
    return Math.max(0, Math.ceil((poll.closesAt - nowMs) / 1000));
  };
  const quizIsTimedOut = (poll: any, nowMs: number): boolean => {
    const left = quizSecondsLeft(poll, nowMs);
    return left !== null && left <= 0 && !poll.isClosed;
  };
  // Every voter on one quiz, right or wrong, in name order. The
  // scoreboard shows who answered, not just who got it right.
  const quizAnswerRows = (poll: any): { voterId: string; name: string; correct: boolean }[] => {
    if (!poll?.isQuiz || poll.correctOption === null || poll.correctOption === undefined) return [];
    const votedBy: { [voterId: string]: number } = poll.votedBy || {};
    const rows = Object.entries(votedBy)
      .map(([voterId, idx]) => ({ voterId, name: participantNameForKey(voterId), correct: idx === poll.correctOption }));
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
  };
  // Running totals across every closed quiz in this meeting, most
  // points first. A correct answer is 1 point, so the class can see
  // who is ahead across the whole lesson, not just one question.
  const quizRunningTotals = (allPolls: any[]): { voterId: string; name: string; points: number; answered: number }[] => {
    const byVoter = new Map<string, { points: number; answered: number }>();
    for (const p of allPolls) {
      if (!p?.isQuiz || p.correctOption === null || p.correctOption === undefined) continue;
      const votedBy: { [voterId: string]: number } = p.votedBy || {};
      for (const [voterId, idx] of Object.entries(votedBy)) {
        const cur = byVoter.get(voterId) || { points: 0, answered: 0 };
        cur.answered += 1;
        if (idx === p.correctOption) cur.points += 1;
        byVoter.set(voterId, cur);
      }
    }
    const rows = [...byVoter.entries()].map(([voterId, v]) => ({ voterId, name: participantNameForKey(voterId), points: v.points, answered: v.answered }));
    rows.sort((a, b) => b.points - a.points || b.answered - a.answered || a.name.localeCompare(b.name));
    return rows;
  };

  // Screen Share Canvas Animation Simulation (unused, but kept for safe ref compatibility)
  useEffect(() => {
    let animationId: number;
    const canvas = canvasRef.current;
    if (isScreenSharing && canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const draw = () => {
          if (screenVideoRef.current && screenVideoRef.current.readyState >= 2) {
            ctx.drawImage(screenVideoRef.current, 0, 0, canvas.width, canvas.height);
          } else {
            ctx.fillStyle = '#0B0F19';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          animationId = requestAnimationFrame(draw);
        };
        draw();
      }
    }
    return () => {
      cancelAnimationFrame(animationId);
    };
  }, [isScreenSharing]);



  // In-meeting file viewer (view-only): images full-size, PDFs in an
  // in-app frame, plain-text files as text. No download button, no
  // link, a shared file stays in the meeting, and the server deletes
  // it when the host ends the meeting (see the end-meeting API route).
  const [fileViewer, setFileViewer] = useState<{ name: string; url: string; kind: 'image' | 'pdf' | 'text' | 'other' } | null>(null);
  const [fileViewerText, setFileViewerText] = useState<string | null>(null);
  const [fileViewerGone, setFileViewerGone] = useState(false);
  const openFileViewer = (f: { name: string; url: string; kind: 'image' | 'pdf' | 'text' | 'other' }) => {
    setFileViewer(f);
    setFileViewerText(null);
    setFileViewerGone(false);
    // A definite 404/410 here means the file was already deleted
    // (meeting ended), only that counts; other failures leave the
    // viewer to show whatever it can.
    fetch(f.url, { method: 'HEAD' }).then(r => { if (r.status === 404 || r.status === 410) setFileViewerGone(true); }).catch(() => {});
    if (f.kind === 'text') {
      fetch(f.url).then(r => { if (!r.ok) throw new Error('gone'); return r.text(); }).then(t => setFileViewerText(t)).catch(() => setFileViewerGone(true));
    }
  };

  // Chat file sharing: upload to the 'chat-files' bucket, then post the
  // file as a chat message. The message text carries only the storage
  // path (`📎 name, file:<meetingId>/<file>`), never a raw URL, and
  // renderChatText shows it VIEW-ONLY (inline thumbnail for images,
  // in-app viewer for everything, no download link). Guests share
  // files too, through a signed upload URL from the chat route.
  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      triggerToast(t('room.that_file_is_larger_than'));
      return;
    }
    triggerToast(`Uploading ${file.name}…`);
    try {
      const { name, path } = await giinApi.uploadMeetingChatFile(meetingId, file);
      await giinApi.sendMeetingChat(meetingId, t('room.file_message', { v1: name, v2: path }));
      const list = await giinApi.getMeetingChat(meetingId);
      if (list) {
        setMessages(prev => mergeChatWithPending(list.map((msg: { id?: string; user_id: string; sender_name: string; text: string; created_at: string }) => ({
          id: msg.id,
          sender: msg.sender_name,
          text: msg.text,
          time: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          self: currentUser ? (msg.user_id === currentUser.id) : false
        })), prev));
      }
    } catch (err: any) {
      console.error('Failed to share the file:', err);
      triggerToast(err?.message || 'Could not share the file. Please try again.');
    }
  };

  // A file message renders VIEW-ONLY, inside the meeting, never as a
  // download link. Images get an inline thumbnail; every file opens in
  // the in-app viewer (openFileViewer). The message text carries only
  // the storage path (`📎 name, file:<meetingId>/<file>`); older
  // messages that still carry a full https URL render the same way,
  // with the URL hidden. Anything else renders as plain text.
  const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'svg'];
  const TEXT_EXTS = ['txt', 'md', 'csv', 'json', 'log'];
  const fileViewerKind = (name: string): 'image' | 'pdf' | 'text' | 'other' => {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (IMAGE_EXTS.includes(ext)) return 'image';
    if (ext === 'pdf') return 'pdf';
    if (TEXT_EXTS.includes(ext)) return 'text';
    return 'other';
  };
  // Chat moderation: automatic bad-word filter. Offensive words are
  // masked for everyone, so nothing offensive reaches the meeting or
  // the stream. Moderators can also delete any message for everyone
  // (existing control below each message).
  const maskBadWords = (text: string) => {
    const badWords = ['fuck', 'shit', 'bitch', 'asshole', 'bastard', 'dick', 'pussy', 'nigger', 'nigga', 'faggot', 'whore', 'slut', 'cunt', 'motherfucker'];
    let masked = text;
    for (const word of badWords) {
      masked = masked.replace(new RegExp(`\\b${word}\\b`, 'gi'), '*'.repeat(word.length));
    }
    return masked;
  };
  const renderChatText = (text: string) => {
    const m = text.match(/^📎 (.+), (?:file:)?(\S+)$/);
    if (!m) return maskBadWords(text);
    const name = m[1];
    const ref = m[2];
    const url = ref.startsWith('http') ? ref : giinApi.getChatFileUrl(ref);
    if (!url) return (<span>📎 {name}</span>);
    const kind = fileViewerKind(name);
    if (kind === 'image') {
      return (
        <span style={{ display: 'block', maxWidth: '220px' }}>
          <img
            src={url}
            alt={name}
            onClick={() => openFileViewer({ name, url, kind: 'image' })}
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
            style={{ width: '100%', maxHeight: '160px', objectFit: 'cover',
                        objectPosition: '50% 30%', borderRadius: '6px', cursor: 'pointer', display: 'block' }}
          />
          <span
            onClick={() => openFileViewer({ name, url, kind: 'image' })}
            style={{ display: 'block', marginTop: '0.3rem', fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-accent)', cursor: 'pointer', overflowWrap: 'break-word' }}
          >
            📎 {name}, tap to view
          </span>
        </span>
      );
    }
    return (
      <span
        onClick={() => openFileViewer({ name, url, kind })}
        style={{ color: 'var(--color-accent)', fontWeight: 600, cursor: 'pointer' }}
      >
        📎 {name}, tap to view
      </span>
    );
  };

  // Phase 4 (B8): the search filters the feed by sender, word, or
  // link, and the match count is announced to screen readers.
  const chatSearchLower = chatSearchQuery.trim().toLowerCase();
  const visibleChatMessages = chatSearchLower
    ? messages.filter((m) => m.sender.toLowerCase().includes(chatSearchLower) || m.text.toLowerCase().includes(chatSearchLower))
    : messages;

  // Phase 4 (B6): pin or unpin one chat message. Only the host, a
  // co-host, or a moderator sees the button (canModerate); the server
  // checks the same rule, so a forged call still gets a 403. A
  // just-sent message has no database row yet, so it cannot be pinned.
  const isChatMessagePinned = (messageId?: string) => !!messageId && pinnedChat.some((p) => p.messageId === messageId);
  const handlePinChatMessage = async (m: ChatMessage) => {
    if (!m.id || m.id.startsWith('local-') || isChatMessagePinned(m.id)) return;
    const res: any = await giinApi.pinChatMessage(meetingId, m.id);
    if (res?.ok && res.pin) {
      setPinnedChat((prev) => (prev.some((p) => p.messageId === m.id) ? prev : [...prev, res.pin]));
    } else {
      triggerToast(res?.message || t('room.that_message_could_not_be_pinned'));
    }
  };
  const handleUnpinChatMessage = async (messageId: string) => {
    const previous = pinnedChat;
    setPinnedChat((prev) => prev.filter((p) => p.messageId !== messageId));
    const res: any = await giinApi.unpinChatMessage(meetingId, messageId);
    if (!res?.ok) {
      setPinnedChat(previous);
      triggerToast(res?.message || t('room.that_message_could_not_be_unpinned'));
    }
  };

  // Phase 4 (B3): download the whole meeting chat as plain text.
  // Anyone in the meeting can download what they can already read.
  const handleDownloadChat = () => {
    downloadSavedChat(meetingTitle, messages.map((m) => ({ sender: m.sender, text: m.text, time: m.time })));
    triggerToast(t('room.chat_downloaded'));
  };

  const sendChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    // The host can lock chat for everyone except the host, co-hosts
    // and moderators. Enforce it here as well as in the UI, a
    // disabled input alone is not a lock.
    if (isChatLocked && !canModerate) return;
    if (!chatInput.trim()) return;

    const senderName = currentUser?.name || currentUser?.email?.split('@')[0] || 'Guest';
    const text = replyTo
      ? `Reply to ${replyTo.sender}: "${replyTo.text.slice(0, 120)}"\n${chatInput}`
      : chatInput;
    setReplyTo(null);
    // Phase C2b (10): a whisper goes only to the tagged person, never
    // into the shared messages table, so it never reaches the shared
    // transcript or the library.
    if (whisperRecipient !== 'everyone') {
      const whisperText = chatInput;
      setChatInput('');
      try {
        const res: any = await giinApi.sendWhisper(meetingId, whisperRecipient, whisperText);
        if (res?.whisper) setWhispers(prev => [...prev, res.whisper]);
      } catch (err: any) {
        setChatInput(whisperText);
        triggerToast(err?.message || 'The whisper did not go through.');
      }
      return;
    }
    // Phase 4 (B5), slow mode: one message per participant every
    // SLOW_MODE_SECONDS seconds. Host, co-hosts and moderators are
    // exempt, and whispers are exempt (they are private, not room
    // chat). The input stays usable while waiting, the send is
    // refused with the wait time instead.
    if (isChatSlowMode && !canModerate) {
      const sinceLast = Date.now() - lastChatSentAtRef.current;
      const waitMs = SLOW_MODE_SECONDS * 1000 - sinceLast;
      if (waitMs > 0) {
        triggerToast(t('room.slow_mode_wait', { v1: Math.ceil(waitMs / 1000) }));
        return;
      }
    }
    // Show the message immediately (optimistic render) so the sender sees
    // it in their own history right away. The temporary copy is swapped
    // for the real database row when the reload / realtime echo arrives
    // (mergeChatWithPending + the INSERT handler), so it never doubles.
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sender: senderName,
      text,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      self: true,
      pending: true
    };
    setMessages(prev => [...prev, optimistic]);
    setChatInput('');

    try {
      const sent = await giinApi.sendMeetingChat(meetingId, text);
      // Resolve the optimistic copy from the server row at once, so
      // Sending never sticks even if the list reload is slow.
      if (sent?.id) {
        setMessages(prev => prev.map(m => m.id === optimistic.id
          ? { id: sent.id, sender: sent.sender_name, text: sent.text, time: new Date(sent.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), self: true }
          : m));
      }
      // Phase 4 (B5): slow mode starts counting from a sent message.
      if (isChatSlowMode && !canModerate) {
        lastChatSentAtRef.current = Date.now();
        setSlowModeWait(SLOW_MODE_SECONDS);
      }

      const list = await giinApi.getMeetingChat(meetingId);
      if (list) {
        const mapped = list.map((msg: { id?: string; user_id: string; sender_name: string; text: string; created_at: string }) => {
          const isSelf = currentUser ? (msg.user_id === currentUser.id) : false;
          return {
            id: msg.id,
            sender: msg.sender_name,
            text: msg.text,
            time: new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            self: isSelf
          };
        });
        setMessages(prev => mergeChatWithPending(mapped, prev));
      }
    } catch (err) {
      // Never silently drop a failed send: take the optimistic message
      // back, put the text back in the box, and say why.
      console.error('Failed to send chat message:', err);
      setMessages(prev => prev.filter(m => m.id !== optimistic.id));
      setChatInput(text);
      triggerToast(err instanceof Error ? err.message : 'Could not send the message, please try again.');
    }
  };

  // Phase 4 (B10): every file shared in the meeting chat, for the
  // Files tab of the chat center.
  const fileMessages = messages.filter(m => FILE_MESSAGE_REGEX.test(m.text));

  const liveParticipants = participants.filter(p => {
    const keys = [p.userId, p.id].filter(Boolean) as string[];
    return keys.some(k => livekitParticipantIds.has(k) || activePeerKeys.includes(k) || !!peerStates[k]);
  });
  const isDirectCall = isP2PCall && liveParticipants.length <= 1 && !isScreenSharing && !Object.keys(peerStates).some(k => peerStates[k].isScreenSharing);

  // Fix Round 6 (Phase 6), the ended screen. Rendered BEFORE the
  // minimised branch so a minimised participant sees it too. The media
  // is already disconnected by enterEndedState; this screen only
  // explains what happened and sends the user back to the dashboard.
  // onEndMeeting(true) skips the server end, it already happened.
  // Live Interview Mode: what the interviewer panel shows about the
  // candidate, in plain words. Presence comes from LiveKit (the
  // candidate's identity is their participant row id); video and audio
  // from the peer state; connection from whether their tracks are
  // actually flowing. Nothing here is guessed.
  const interviewCandidatePresent = interviewCandidateRowId ? livekitParticipantIds.has(interviewCandidateRowId) : false;
  const interviewCandidateStream = interviewCandidateRowId ? livekitRemoteStreams[interviewCandidateRowId] : undefined;
  const interviewCandidateStatus = !interviewCandidateRowId
    ? t('interview.candidate_not_joined_yet')
    : interviewCandidatePresent
      ? t('interview.candidate_is_in_the_room')
      : t('interview.candidate_has_left_the_room');
  const interviewCandidateVideoOn = interviewCandidateRowId ? (peerStates[interviewCandidateRowId]?.isVideoOn !== false) : false;
  const interviewCandidateAudioOn = interviewCandidateRowId ? (peerStates[interviewCandidateRowId]?.isMuted !== true) : false;
  const interviewCandidateConnection = !interviewCandidatePresent
    ? t('interview.not_connected')
    : (interviewCandidateStream && interviewCandidateStream.getTracks().some((tr) => tr.readyState === 'live')
      ? t('interview.connected')
      : t('interview.connected_no_camera'));
  // The id the server knows this interviewer by: the interview
  // participant row for a token join, the account id for a signed-in
  // join (the server stores notes and scores under the same id).
  const interviewMyId = interview?.token ? (myParticipantRowId || myKey) : myKey;
  // Seconds left on the candidate's current question, null when there
  // is no question or no time limit.
  const interviewQuestionSecondsLeft = interviewCurrentQuestion && interviewCurrentQuestion.timeLimitSeconds !== null
    ? Math.max(0, interviewCurrentQuestion.timeLimitSeconds - Math.floor((interviewQuestionNow - interviewCurrentQuestion.startedAt) / 1000))
    : null;

  if (endedState) {
    return (
      <div style={{
        width: '100%',
        height: '100dvh',
        backgroundColor: '#07090E',
        color: 'white',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '1rem',
        padding: '2rem',
        textAlign: 'center'
      }}>
        <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: 'rgba(239, 68, 68, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <PhoneOff size={28} color="#EF4444" />
        </div>
        <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800 }}>{endedState.reason === 'removed' ? 'Removed by host.' : endedState.reason === 'interview-ended' ? t('interview.the_interview_has_ended') : 'This meeting has ended'}</h2>
        <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-muted)', maxWidth: '420px', lineHeight: 1.5 }}>
          {endedState.reason === 'removed'
            ? (reinvited ? 'The host invited you back.' : 'Wait for the host to re-invite you.')
            : endedState.reason === 'interview-ended'
            ? t('interview.thank_you_for_your_time_the_interviewers_will_be_in_touch')
            : endedState.reason === 'you-ended'
            ? 'You ended the meeting for everyone. All participants have been disconnected and the invite link no longer works.'
            : 'The host has ended this meeting. You have been disconnected and the invite link no longer works.'}
        </p>
        {endedState.reason !== 'removed' && endedState.durationSeconds !== undefined && (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', maxWidth: '420px' }}>
            Meeting lasted {formatElapsedTime(endedState.durationSeconds)}{endedState.attendeeCount !== undefined ? t(endedState.attendeeCount === 1 ? 'room.person_attended' : 'room.people_attended', { v1: endedState.attendeeCount }) : ''}
          </p>
        )}
        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', maxWidth: '420px' }}>{meetingTitle}</p>
        {endedState.detail && (
          <p style={{ margin: 0, fontSize: '0.85rem', color: '#FCA5A5', maxWidth: '420px', lineHeight: 1.5 }}>{endedState.detail}</p>
        )}
        {endedState.reason !== 'removed' && endedState.reason !== 'interview-ended' && (
          <MeetingFeedback meetingId={meetingId} guestName={currentUser?.name} />
        )}
        {/* Live Interview Mode: candidate feedback on the ended screen.
            The lead ended the interview; the candidate rates it here.
            One submission only, then a thank you. */}
        {endedState.reason === 'interview-ended' && interview && isInterviewCandidate && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', width: '100%', maxWidth: '420px', padding: '1.25rem', border: '1px solid var(--border-color)', borderRadius: '12px' }}>
            {interviewFeedbackSent ? (
              <span style={{ fontSize: '0.9rem', color: '#86EFAC' }}>{t('interview.feedback_sent_thank_you')}</span>
            ) : (
              <>
                <span style={{ fontSize: '0.95rem', fontWeight: 700 }}>{t('interview.how_was_your_interview')}</span>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" onClick={() => setInterviewFeedbackRating(n)} aria-label={`${n} / 5`} style={{ width: '44px', height: '44px', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: interviewFeedbackRating === n ? 'var(--color-accent)' : 'transparent', color: interviewFeedbackRating === n ? 'black' : 'white', fontWeight: 700, fontSize: '1rem', cursor: 'pointer' }}>{n}</button>
                  ))}
                </div>
                <textarea
                  value={interviewFeedbackComment}
                  onChange={(e) => setInterviewFeedbackComment(e.target.value)}
                  maxLength={1000}
                  placeholder={t('interview.feedback_placeholder')}
                  className="premium-input"
                  style={{ width: '100%', minHeight: '64px', fontSize: '0.85rem', resize: 'vertical' }}
                />
                <button
                  type="button"
                  disabled={interviewFeedbackRating === null}
                  onClick={async () => {
                    if (interviewFeedbackRating === null) return;
                    try {
                      await giinApi.interviewPost('feedback-submit', { interviewId: interview.interviewId, rating: interviewFeedbackRating, comment: interviewFeedbackComment.trim(), token: interview.token || undefined });
                      setInterviewFeedbackSent(true);
                    } catch (e) { /* the form stays so they can try again */ }
                  }}
                  className="premium-btn premium-btn-primary"
                  style={{ height: '44px', padding: '0 1.25rem' }}
                >
                  {t('interview.send_feedback')}
                </button>
              </>
            )}
          </div>
        )}
        {endedState.reason !== 'removed' && !reportSent && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', width: '100%', maxWidth: '420px' }}>
            {reportOpen ? (
              <>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="premium-input"
                  style={{ width: '100%', height: '40px', fontSize: '0.85rem' }}
                >
                  <option value="spam">{t('room.spam')}</option>
                  <option value="abuse">{t('room.abuse')}</option>
                  <option value="harassment">{t('room.harassment')}</option>
                  <option value="scam">{t('room.scam')}</option>
                  <option value="other">{t('room.something_else')}</option>
                </select>
                <input
                  type="text"
                  value={reportDetail}
                  onChange={(e) => setReportDetail(e.target.value)}
                  maxLength={500}
                  placeholder={t('room.what_happened_optional')}
                  className="premium-input"
                  style={{ width: '100%', height: '40px', fontSize: '0.85rem' }}
                />
                <button
                  onClick={async () => {
                    setReportError('');
                    try {
                      await giinApi.reportMeeting(meetingId, reportReason, reportDetail.trim() || undefined);
                      setReportSent(true);
                      setReportOpen(false);
                    } catch (err: any) {
                      setReportError(err?.message || 'Could not send the report.');
                    }
                  }}
                  className="premium-btn premium-btn-secondary"
                  style={{ height: '40px', padding: '0 1.25rem', fontSize: '0.85rem', fontWeight: 700, borderRadius: '8px', cursor: 'pointer' }}
                >
                  {t('room.send_report')}
                </button>
                {reportError && (
                  <span style={{ fontSize: '0.8rem', color: '#FCA5A5' }}>{reportError}</span>
                )}
              </>
            ) : (
              <button
                onClick={() => setReportOpen(true)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.8rem', textDecoration: 'underline' }}
              >
                {t('room.report_a_problem_with_this')}
              </button>
            )}
          </div>
        )}
        {reportSent && (
          <span style={{ fontSize: '0.85rem', color: '#10B981', fontWeight: 600 }}>{t('room.report_sent_the_superadmin_will')}</span>
        )}
        {endedState.reason === 'removed' && reinvited && (
          <button
            onClick={() => window.location.reload()}
            className="premium-btn premium-btn-primary"
            style={{ marginTop: '0.5rem', height: '44px', padding: '0 1.5rem', fontSize: '0.9rem', fontWeight: 700, borderRadius: '8px', cursor: 'pointer' }}
          >
            Rejoin
          </button>
        )}
        {currentUser?.email === 'guest@phone.giinmeet.com' ? (
          <>
            {endedState.reason !== 'removed' && (
              <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-muted)', maxWidth: '420px' }}>{t('room.thanks_for_joining')}</p>
            )}
            <button
              onClick={() => {
                try { window.close(); } catch (e) { /* tab was not opened by script */ }
                // Browsers only close script-opened tabs. If we are
                // still here, go to GiinMeet home so the button
                // always does something visible (Suku, 2026-12-11).
                window.setTimeout(() => { window.location.href = '/'; }, 350);
              }}
              className="premium-btn premium-btn-primary"
              style={{ marginTop: '0.5rem', height: '44px', padding: '0 1.5rem', fontSize: '0.9rem', fontWeight: 700, borderRadius: '8px', cursor: 'pointer' }}
            >
              {t('room.close_this_tab')}
            </button>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', maxWidth: '420px' }}>{t('room.if_the_tab_stays_open')}</p>
          </>
        ) : (
          <button
            onClick={() => onEndMeeting(true)}
            className="premium-btn premium-btn-primary"
            style={{ marginTop: '0.5rem', height: '44px', padding: '0 1.5rem', fontSize: '0.9rem', fontWeight: 700, borderRadius: '8px', cursor: 'pointer' }}
          >
            {t('room.back_to_dashboard')}
          </button>
        )}
      </div>
    );
  }

  // Leave-call screen (see leaveToLeaveScreen): Rejoin, Go to dashboard,
  // or the countdown takes the user to the dashboard on its own.
  if (leftCall) {
    return (
      <div style={{
        width: '100%',
        height: '100dvh',
        backgroundColor: '#07090E',
        color: 'white',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '1rem',
        padding: '2rem',
        textAlign: 'center'
      }}>
        <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: 'rgba(250, 189, 2, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <PhoneOff size={28} color="var(--color-accent)" />
        </div>
        <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800 }}>{t('room.you_left_the_meeting')}</h2>
        <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-muted)', maxWidth: '420px', lineHeight: 1.5 }}>
          {leftCall.title} · Meeting lasted {formatElapsedTime(leftCall.durationSeconds)}
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            onClick={() => { const r = onRejoinMeeting; setLeftCall(null); if (r) r(meetingId); else onEndMeeting(); }}
            className="premium-btn premium-btn-primary"
            style={{ height: '44px', padding: '0 1.5rem', fontSize: '0.9rem', fontWeight: 700, borderRadius: '8px', cursor: 'pointer' }}
          >
            {t('room.rejoin_meeting')}
          </button>
          <button
            onClick={() => onEndMeeting()}
            className="premium-btn premium-btn-secondary"
            style={{ height: '44px', padding: '0 1.5rem', fontSize: '0.9rem', fontWeight: 700, borderRadius: '8px', cursor: 'pointer' }}
          >
            {t('room.go_to_dashboard')}
          </button>
        </div>
        <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>Returning to the dashboard in {leftCallCountdown}s…</p>
      </div>
    );
  }

  if (isMinimized) {
    // Determine which stream to display in the mini window
    // Phase A (1): fall back to the screen-track map, like the main
    // layout, a missed broadcast must not hide a live share here either.
    const screenPeerKey = Object.keys(peerStates).find(k => peerStates[k].isScreenSharing) || Object.keys(remoteScreenStreams)[0];
    const activeRemoteKey = Object.keys(peerStates).find(k => peerStates[k].isSpeaking) || Object.keys(remoteStreams)[0] || Object.keys(livekitRemoteStreams)[0];

    // Fix Round 6: the mini window used to read the P2P stream map
    // only, with the mesh gated off in LiveKit mode that map is
    // empty, so minimising showed yourself instead of the speaker.
    // Resolve through the active (LiveKit-first) stream, like the
    // tiles do.
    const activeStreamFor = (peerKey: string) => getRemoteTileState(peerKey).activeStreamObj;
    const showStream = screenPeerKey ? (activeStreamFor(screenPeerKey) || remoteScreenStreams[screenPeerKey]) : (activeRemoteKey ? activeStreamFor(activeRemoteKey) : stream);
    const isLocalStream = !screenPeerKey && !activeRemoteKey;
    
    let label = 'You';
    let isVideoActive = isVideoOn;
    let avatarName = currentUser?.name || 'You';
    
    if (screenPeerKey) {
      label = t('room.name_screen', { v1: peerStates[screenPeerKey]?.name || 'Someone' });
      isVideoActive = true;
    } else if (activeRemoteKey) {
      label = peerStates[activeRemoteKey]?.name || 'Participant';
      isVideoActive = peerStates[activeRemoteKey]?.isVideoOn;
      avatarName = label;
    }

    const initials = getParticipantInitials(avatarName);

    return (
      <div 
        onMouseDown={handleMouseDown}
        style={{
          position: 'fixed',
          left: `${position.x}px`,
          top: `${position.y}px`,
          width: '320px',
          height: '180px',
          zIndex: 9999,
          borderRadius: '12px',
          overflow: 'hidden',
          backgroundColor: '#0F172A',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 10px 10px -5px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.1)',
          display: 'flex',
          flexDirection: 'column',
          cursor: isDragging ? 'grabbing' : 'grab',
          userSelect: 'none',
          animation: 'pop-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)'
        }}
      >
        <div style={{ flex: 1, position: 'relative', backgroundColor: '#020617' }}>
          {showStream && isVideoActive && (
            <video
              className="remote-video-feed"
              ref={el => {
                if (el && showStream && el.srcObject !== showStream) {
                  el.srcObject = showStream;
                }
              }}
              autoPlay
              playsInline
              // Fix Round 6: when minimised this is the only player for
              // the remote voice, except with Spatial Audio on, when
              // the WebAudio panner also plays it. Mute the element
              // then, like the grid tiles do.
              muted={isLocalStream || isSpatialAudioEnabled}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover'
              }}
            />
          )}

          {(!showStream || !isVideoActive) && (
            <CameraOffAvatar name={label} avatarUrl={isLocalStream ? currentUser?.avatar_url : peerStates[activeRemoteKey || '']?.avatarUrl} size="sm" />
          )}

          {/* Mini Header overlay */}
          <div style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            padding: '8px 12px',
            background: 'linear-gradient(to bottom, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0) 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            pointerEvents: 'none',
            zIndex: 10
          }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'white', textShadow: '0 1px 2px rgba(0,0,0,0.8)' }}>
              {label}
            </span>
            <div style={{ display: 'flex', gap: '4px', pointerEvents: 'auto' }}>
              <button 
                onClick={() => onMinimizeToggle?.(false)}
                title={t('room.restore_to_full_screen')}
                aria-label={t('room.restore_to_full_screen')}
                style={{
                  background: 'rgba(255, 255, 255, 0.15)',
                  border: 'none',
                  borderRadius: '4px',
                  color: 'white',
                  padding: '4px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <Maximize2 size={12} />
              </button>
            </div>
          </div>

          {/* Mini Controls overlay */}
          <div style={{
            position: 'absolute',
            bottom: '8px',
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            gap: '8px',
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            backdropFilter: 'blur(4px)',
            padding: '6px 12px',
            borderRadius: '20px',
            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.3)',
            zIndex: 10,
            alignItems: 'center'
          }}>
            <button 
              onClick={() => {
                setIsMuted(!isMuted);
                if (localAudioTrackRef.current) {
                  localAudioTrackRef.current.enabled = isMuted;
                }
              }}
              style={{
                background: 'none',
                border: 'none',
                color: isMuted ? '#EF4444' : '#10B981',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex'
              }}
            >
              {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
            </button>
            
            <button 
              onClick={() => {
                setIsVideoOn(!isVideoOn);
                if (localVideoTrackRef.current) {
                  localVideoTrackRef.current.enabled = !isVideoOn;
                }
              }}
              style={{
                background: 'none',
                border: 'none',
                color: !isVideoOn ? '#EF4444' : '#10B981',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex'
              }}
            >
              {!isVideoOn ? <VideoOff size={14} /> : <VideoIcon size={14} />}
            </button>

            <button
              onClick={handleTogglePictureInPicture}
              aria-label={t('room.pop_out_picture_in_picture')}
              style={{
                background: 'none',
                border: 'none',
                color: 'white',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex'
              }}
              title={t('room.pop_out_picture_in_picture')}
            >
              <Monitor size={14} />
            </button>

            <button
              onClick={handleTogglePopOutWindow}
              aria-label={isPopoutOpen ? t('room.close_pop_out_window') : t('room.pop_out_video_window')}
              aria-pressed={isPopoutOpen}
              style={{
                background: 'none',
                border: 'none',
                color: isPopoutOpen ? 'var(--color-accent)' : 'white',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex'
              }}
              title={isPopoutOpen ? t('room.close_pop_out_window') : t('room.pop_out_video_window')}
            >
              <ExternalLink size={14} />
            </button>

            <div style={{ width: '1px', height: '12px', backgroundColor: 'rgba(255,255,255,0.2)' }} />

            <button 
              onClick={handleLeaveOrEnd}
              style={{
                background: 'none',
                border: 'none',
                color: '#EF4444',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex'
              }}
              title={t('room.leave_call')}
            >
              <PhoneOff size={14} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (admissionBlocked) {
    return (
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '12px', backgroundColor: '#0B1E3A', color: 'white', padding: '24px', textAlign: 'center' }}>
        <img src="/logo.png" alt="" style={{ width: '72px', height: '72px', objectFit: 'contain' }} />
        <div style={{ fontSize: '1.25rem', fontWeight: 800 }}>Waiting for the host</div>
        <div style={{ fontSize: '0.95rem', color: '#B6C2D6', maxWidth: '420px' }}>You are not admitted yet. Please wait for the host to admit you.</div>
      </div>
    );
  }

  return (
    <div ref={meetingRoomRef} className={isMobileRoom ? `giin-immersive${chromeVisible || activePanel !== 'none' ? '' : ' chrome-hidden'}` : undefined} onPointerDown={isMobileRoom ? showChrome : undefined} style={{
      display: 'flex',
      flexDirection: 'column',
      height: isFullscreen ? '100dvh' : '100%',
      minHeight: 0,
      backgroundColor: 'var(--bg-app)',
      color: 'var(--text-main)',
      borderRadius: isFullscreen ? '0' : 'var(--radius-lg)',
      overflow: 'hidden',
      position: 'relative',
      border: isFullscreen ? 'none' : '1px solid var(--border-color)',
      animation: 'pop-in var(--transition-normal)'
    }}>
      {/* Phase 7 (E9), webinar audience banner: the audience sees the
          stage, asks in Q&A and votes in polls, with mic and camera off.
          Honest limit: the room does not yet hide audience video tiles
          from other audience members (stage-only video layout is
          follow-up work), and the 1,000-person capacity is NOT
          load-tested, the schedule form says so plainly. */}
      {isAudience && (
        <div role="status" style={{ backgroundColor: '#78350F', color: '#FEF3C7', padding: '0.6rem 1rem', fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', borderBottom: '1px solid #92400E' }}>
          <span>{t('web.you_are_in_the_audience')}</span>
          <span style={{ fontWeight: 400 }}>{t('web.audience_can_use_qa_polls')}</span>
        </div>
      )}
      {isWebinar && !isAudience && (
        <div role="status" style={{ backgroundColor: '#1E3A5F', color: '#DBEAFE', padding: '0.6rem 1rem', fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', borderBottom: '1px solid #1E40AF' }}>
          <span>{t('web.webinar_live')}</span>
          <span style={{ fontWeight: 400 }}>{t('web.webinar_capacity_note')}</span>
        </div>
      )}
      {/* Live Interview Mode: candidate banners. One stacked pill
          column, so the full screen notice, the Recording indicator and
          the current question never cover each other. Interviewers never
          see these; the candidate never sees the flags feed. */}
      {interview && isInterviewCandidate && (
        <div style={{ position: 'absolute', top: '80px', left: '50%', transform: 'translateX(-50%)', zIndex: 99, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', width: 'min(92vw, 560px)' }}>
          {!isFullscreen && (
            <div style={{ backgroundColor: 'rgba(245, 158, 11, 0.95)', color: '#111827', padding: '8px 12px', borderRadius: '12px', fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '10px', boxShadow: '0 4px 12px rgba(0,0,0,0.25)', width: '100%' }}>
              <span style={{ flex: 1 }}>{interviewFullscreenExits === 0 ? t('interview.please_stay_in_full_screen') : interviewFullscreenExits === 1 ? t('interview.you_left_full_screen_once') : t('interview.you_left_full_screen_again')}</span>
              <button type="button" onClick={toggleFullscreen} style={{ padding: '0.4rem 0.9rem', minHeight: '40px', borderRadius: '8px', border: 'none', backgroundColor: '#111827', color: 'white', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{t('interview.enter_full_screen')}</button>
            </div>
          )}
          {interviewBeingRecorded && (
            <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.95)', color: 'white', padding: '6px 14px', borderRadius: '20px', fontSize: '0.8rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.25)' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'white', animation: 'pulse-red 1.5s infinite' }} />
              {t('interview.you_are_being_recorded')}
            </div>
          )}
          {interviewCurrentQuestion && (
            <div style={{ backgroundColor: 'rgba(11, 15, 25, 0.95)', color: 'white', padding: '10px 14px', borderRadius: '12px', fontSize: '0.9rem', display: 'flex', flexDirection: 'column', gap: '2px', boxShadow: '0 4px 12px rgba(0,0,0,0.25)', width: '100%', border: '1px solid #1E293B' }}>
              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--color-accent)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('interview.current_question')}</span>
              <span style={{ lineHeight: 1.4 }}>{interviewCurrentQuestion.text}</span>
              {interviewQuestionSecondsLeft !== null && (
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: interviewQuestionSecondsLeft <= 30 ? '#FCA5A5' : 'var(--text-muted)', fontFamily: 'monospace' }}>
                  {interviewQuestionSecondsLeft > 0
                    ? t('interview.time_left', { v1: `${Math.floor(interviewQuestionSecondsLeft / 60)}:${String(interviewQuestionSecondsLeft % 60).padStart(2, '0')}` })
                    : t('interview.time_is_up')}
                </span>
              )}
            </div>
          )}
          {/* Wave F: the demo button shows the candidate exactly what
              a screenshot attempt gets, through the same path as a
              real key press. It only shows while protection is on. */}
          {interviewScreenshotOn && (
            <ScreenshotDemoButton onDemo={handleInterviewScreenshotAttempt} />
          )}
          {interviewScreenshotAttempts.length > 0 && (
            <span style={{ fontSize: '0.75rem', color: '#FCA5A5', fontWeight: 700 }}>{t('screenshot.attempts')}: {interviewScreenshotAttempts.length}</span>
          )}
        </div>
      )}
      {/* Live Interview Mode: paused overlay (candidate only). The room
          stays mounted behind it; Leave still works from here. */}
      {interview && isInterviewCandidate && interviewPaused && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 120, backgroundColor: 'rgba(7, 9, 14, 0.92)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', padding: '2rem', textAlign: 'center', color: 'white' }}>
          <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>{t('interview.the_interview_is_paused')}</h2>
          <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-muted)', maxWidth: '420px', lineHeight: 1.5 }}>{t('interview.please_wait_the_interviewer_will_continue')}</p>
          <button type="button" onClick={() => leaveToLeaveScreen()} className="premium-btn premium-btn-secondary" style={{ height: '44px', padding: '0 1.25rem' }}>{t('interview.leave_the_interview')}</button>
        </div>
      )}
      {/* Live Interview Mode: sent back to the waiting room (candidate
          only). The lead brings the candidate back; the message the lead
          typed shows here. Leave still works from here. */}
      {interview && isInterviewCandidate && interviewSentToWaiting && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 120, backgroundColor: 'rgba(7, 9, 14, 0.92)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', padding: '2rem', textAlign: 'center', color: 'white' }}>
          <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>{t('interview.you_have_been_sent_back_to_the_waiting_room')}</h2>
          {interviewWaitingMessage && (<p style={{ margin: 0, fontSize: '0.95rem', color: 'white', maxWidth: '420px', lineHeight: 1.5 }}>{interviewWaitingMessage}</p>)}
          <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-muted)', maxWidth: '420px', lineHeight: 1.5 }}>{t('interview.the_interviewer_will_bring_you_back_shortly')}</p>
          <button type="button" onClick={() => leaveToLeaveScreen()} className="premium-btn premium-btn-secondary" style={{ height: '44px', padding: '0 1.25rem' }}>{t('interview.leave_the_interview')}</button>
        </div>
      )}
      {/* Wave F: blocked notices. The interview notice is the
          candidate's only; the quiz notice shows to anyone in the room
          while a quiz is open. Dialogs, not toasts: the attempt and
          its exact time must be seen. */}
      {interview && isInterviewCandidate && interviewScreenshotNoticeAt && (
        <ScreenshotBlockedNotice attemptAt={interviewScreenshotNoticeAt} onClose={() => setInterviewScreenshotNoticeAt(null)} />
      )}
      {quizScreenshotNoticeAt && (
        <ScreenshotBlockedNotice attemptAt={quizScreenshotNoticeAt} onClose={() => setQuizScreenshotNoticeAt(null)} />
      )}
      {/* Live Interview Mode: shared code pad (candidate only; the
          interviewers use the Code tab in their panel). Plain text
          area with a Run button, as specified for v1. */}
      {interview && isInterviewCandidate && interviewCodeOpen && (
        <div style={{ position: 'absolute', left: '12px', right: '12px', bottom: '84px', height: 'min(45%, 320px)', zIndex: 60, backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '12px', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.6rem 0.9rem', borderBottom: '1px solid var(--border-color)' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('interview.shared_code')}</span>
            <button type="button" onClick={() => interviewToggleCode(false)} className="panel-close-btn" aria-label={t('room.close_panel')}><X size={16} /></button>
          </div>
          <textarea
            value={interviewCode}
            onChange={(e) => interviewCodeChange(e.target.value)}
            // Phase 2 (C5): a large block pasted here is flagged to the
            // timeline. Only large pastes count: more than 200 characters
            // or more than 5 lines. Typing, small pastes and normal edits
            // never flag, and nothing shows on screen.
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData('text') || '';
              if (!pasted) return;
              const lineCount = pasted.split('\n').length;
              if (pasted.length <= 200 && lineCount <= 5) return;
              interviewMonitor.reportCodePaste(pasted.length, lineCount);
            }}
            placeholder={t('interview.write_code_here')}
            style={{ flex: 1, minHeight: 0, resize: 'none', border: 'none', outline: 'none', backgroundColor: 'transparent', color: 'var(--text-main)', fontFamily: 'monospace', fontSize: '0.85rem', padding: '0.75rem 0.9rem' }}
          />
          {interviewCodeOutput && (<pre style={{ margin: 0, padding: '0.6rem 0.9rem', borderTop: '1px solid var(--border-color)', fontSize: '0.8rem', fontFamily: 'monospace', whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: '90px', overflowY: 'auto', backgroundColor: 'rgba(255,255,255,0.04)' }}>{interviewCodeOutput}</pre>)}
          <div style={{ display: 'flex', gap: '0.5rem', padding: '0.6rem 0.9rem', borderTop: '1px solid var(--border-color)' }}>
            <button type="button" onClick={interviewRunCode} className="premium-btn premium-btn-primary" style={{ height: '38px', padding: '0 1rem' }}>{t('interview.run_code')}</button>
            {interviewCodeUpdatedBy && (<span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', alignSelf: 'center' }}>{t('interview.last_edited_by', { v1: interviewCodeUpdatedBy })}</span>)}
          </div>
        </div>
      )}
      {/* Breakout Room Status Banner */}
      {breakoutRoom !== null && (
        <div style={{
          position: 'absolute',
          top: '80px',
          left: '50%',
          transform: 'translateX(-50%)',
          backgroundColor: 'rgba(239, 68, 68, 0.9)',
          color: 'white',
          padding: '6px 16px',
          borderRadius: '20px',
          fontSize: '0.8rem',
          fontWeight: 600,
          zIndex: 99,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
        }}>
          <span>Breakout Room {breakoutRoom}</span>
          {breakoutTimeRemaining !== null && (
            <span style={{ fontFamily: 'monospace', backgroundColor: breakoutTimeRemaining !== null && breakoutTimeRemaining <= 60 ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.2)', color: breakoutTimeRemaining !== null && breakoutTimeRemaining <= 60 ? '#FCA5A5' : 'white', padding: '2px 6px', borderRadius: '4px' }}>
              {Math.floor(breakoutTimeRemaining / 60)}:{(breakoutTimeRemaining % 60).toString().padStart(2, '0')}
            </span>
          )}
          {breakoutTimeRemaining !== null && breakoutTimeRemaining <= 60 && (
            <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>{t('room.ending_soon')}</span>
          )}
        </div>
      )}
      {/* Phase 3 (Feature 1), host broadcast banner. Shown to everyone
          (main room and all breakout rooms) until dismissed or the
          breakouts end. Sits below the room banner when both show. */}
      {breakoutBroadcast && (
        <div style={{
          position: 'absolute',
          top: breakoutRoom !== null ? '125px' : '80px',
          left: '50%',
          transform: 'translateX(-50%)',
          backgroundColor: 'rgba(245, 158, 11, 0.95)',
          color: '#111827',
          padding: '6px 12px',
          borderRadius: '20px',
          fontSize: '0.8rem',
          fontWeight: 600,
          zIndex: 99,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
          maxWidth: '90%'
        }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {breakoutBroadcast.from}: {breakoutBroadcast.message}
          </span>
          <button
            onClick={() => setBreakoutBroadcast(null)}
            aria-label={t('room.dismiss_broadcast')}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 700, color: '#111827', padding: 0, lineHeight: 1 }}
          >
            ×
          </button>
        </div>
      )}
      {/* Phase B (21): automatic low-bandwidth suggestion, shown when
          the Phase A quality guard steps the uplink down. */}
      {showLowBandwidthSuggestion && !lowBandwidth && (
        <div style={{
          position: 'absolute',
          top: breakoutRoom !== null || breakoutBroadcast ? '170px' : '80px',
          left: '50%',
          transform: 'translateX(-50%)',
          backgroundColor: 'rgba(11, 15, 25, 0.95)',
          color: 'white',
          padding: '8px 12px',
          borderRadius: '12px',
          fontSize: '0.8rem',
          fontWeight: 600,
          zIndex: 99,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
          border: '1px solid var(--color-accent)',
          maxWidth: '90%'
        }}>
          <WifiOff size={14} color="var(--color-accent)" />
          <span>{t('room.connection_is_weak_switch_to')}</span>
          <button
            onClick={() => void setLowBandwidthMode(true)}
            style={{ border: 'none', background: 'var(--color-accent)', color: 'black', padding: '4px 10px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
          >
            {t('room.turn_on')}
          </button>
          <button
            onClick={() => setShowLowBandwidthSuggestion(false)}
            aria-label={t('room.dismiss_suggestion')}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 700, color: 'white', padding: 0, lineHeight: 1 }}
          >
            ×
          </button>
        </div>
      )}
      {/* Phase B (21): low-bandwidth mode indicator. */}
      {lowBandwidth && (
        <div style={{
          position: 'absolute',
          top: breakoutRoom !== null ? '125px' : '80px',
          left: '50%',
          transform: 'translateX(-50%)',
          backgroundColor: 'rgba(250, 189, 2, 0.95)',
          color: '#111827',
          padding: '6px 12px',
          borderRadius: '20px',
          fontSize: '0.8rem',
          fontWeight: 600,
          zIndex: 99,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
        }}>
          <WifiOff size={14} />
          <span>{t('room.low_bandwidth_mode_audio_first')}</span>
          <button
            onClick={() => void setLowBandwidthMode(false)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700, color: '#111827', textDecoration: 'underline', padding: 0 }}
          >
            {t('room.turn_off')}
          </button>
        </div>
      )}
      {/* Upper Status Bar */}
      {/* The room header is always dark, in both themes: the header
          buttons use light text (see .meeting-topbar in index.css), so
          a theme-coloured header turned them white on white in light
          mode. */}
      <div className="meeting-topbar" style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0.6rem 1rem',
        borderBottom: '1px solid #1E293B',
        backgroundColor: '#0B1220',
        zIndex: 10
      }}>
        <div className="meeting-topbar-title-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
          <span className="badge badge-premium" style={{ color: '#000', backgroundColor: 'var(--color-accent)', border: 'none' }}>
            LIVE
          </span>
          <h3 className="meeting-topbar-title" style={{ fontSize: '1.1rem', color: '#F1F5F9', fontFamily: 'var(--font-heading)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
            {meetingTitle}
          </h3>
        </div>
        <div className="meeting-topbar-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
          {/* Phone only: connection dot and meeting timer live here, in
              the slim top strip, so the bottom bar stays one compact row. */}
          <Tooltip label={t('room.connection_status', { v1: connectionQuality === 'excellent' ? 'Excellent' : connectionQuality === 'good' ? 'Good' : connectionQuality === 'poor' ? 'Weak' : connectionQuality === 'lost' ? 'Poor' : 'Good' })} tapMode="activate">
          <span className="mobile-room-meta" style={{ alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', fontWeight: 600, color: '#E2E8F0' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: connectionQuality === 'excellent' || connectionQuality === 'good' ? '#10B981' : connectionQuality === 'poor' ? '#F59E0B' : connectionQuality === 'lost' ? '#EF4444' : '#64748B' }} />
            <Clock size={12} color="var(--color-accent)" />
            {formatElapsedTime(elapsedSeconds)}
            {isRecording && <span style={{ color: '#EF4444' }}>REC</span>}
          </span>
          </Tooltip>
          {/* Wave F: shield pill in the room header while this
              meeting is a live interview, so everyone in the room
              sees whether screenshots are blocked. */}
          {interview && (
            <ScreenshotShieldPill enabled={interviewScreenshotOn} />
          )}
          {/* Participant count */}
          <Tooltip label={t('room.people_in_this_meeting_including', { v1: liveParticipants.length + 1 })} tapMode="activate">
          <span
            style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#F1F5F9', fontWeight: 600 }}
            aria-label={t('room.people_in_this_meeting_including', { v1: liveParticipants.length + 1 })}
          >
            <Users size={14} color="var(--color-accent)" />
            {liveParticipants.length + 1}
          </span>
          </Tooltip>
          {/* Meeting duration countdown: everyone sees the time
              left, the host taps it to set, extend or turn off. */}
          <MeetingCountdownChip
            endsAt={countdownEndsAt}
            isHost={!!isAdmin}
            onSetMinutes={setMeetingDurationMinutes}
            onExtendMinutes={extendMeetingMinutes}
          />
          {/* One window toggle, not two look-alike buttons: click to
              minimise to the floating window, the same toggle there
              shows the expand icon and restores the meeting.
              Fullscreen stays reachable in the More menu. */}
          <Tooltip label={isMinimized ? t('room.restore_to_full_screen') : t('room.minimize_to_floating_window')} tapMode="activate">
          <button
            onClick={() => onMinimizeToggle?.(!isMinimized)}
            className="premium-btn premium-btn-secondary"
            style={{
              padding: '0.35rem 0.55rem',
              fontSize: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              border: '1px solid var(--border-color)',
              borderRadius: '4px'
            }}
            aria-label={isMinimized ? t('room.restore_to_full_screen') : t('room.minimize_to_floating_window')}
            aria-pressed={isMinimized}
          >
            {isMinimized ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
          </button>
          </Tooltip>

            <Tooltip label={t('room.invite_info')} tapMode="activate">
            <button 
              ref={infoToggleDesktopRef}
              onClick={() => setShowMeetingInfo(!showMeetingInfo)} aria-label={t('room.invite_info')}
              className="premium-btn premium-btn-secondary"
              style={{
                padding: '0.35rem 0.55rem',
                fontSize: '0.75rem',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                border: '1px solid var(--border-color)',
                borderRadius: '4px'
              }}
            >
              <Share2 size={14} />
            </button>
            </Tooltip>
          {/* Security details hidden to run silently in the background */}
        </div>
      </div>

      {/* Parity Wave B (Calls, New 25): recording consent. The card
          asks the other person; the banner shows while a consented
          recording runs, with its timer and a Stop button. */}
      {isRecording && consentRecording && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem', backgroundColor: '#991B1B', color: 'white', fontSize: '0.85rem', fontWeight: 600, zIndex: 60 }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#EF4444', flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{t('room.recording_consent_banner')}</span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatElapsedTime(recordingSeconds)}</span>
          <button onClick={() => { stopRecording(); setConsentRecording(false); }} style={{ background: 'none', border: 'none', color: '#FCA5A5', cursor: 'pointer', fontWeight: 700, padding: '0.25rem 0.5rem' }}>{t('room.stop_recording')}</button>
        </div>
      )}
      {recConsent === 'waiting' && (
        <div role="dialog" aria-label={t('room.recording_consent_title')} style={{ position: 'fixed', inset: 0, zIndex: 300, backgroundColor: 'rgba(2, 6, 23, 0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ width: '100%', maxWidth: '420px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '1.25rem' }}>
            <h4 style={{ margin: '0 0 0.5rem', fontSize: '1.05rem', fontFamily: 'var(--font-heading)' }}>{t('room.recording_consent_title')}</h4>
            <p style={{ margin: '0 0 1rem', fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('room.recording_consent_waiting')}</p>
            <button onClick={() => { recConsentRef.current = 'idle'; setRecConsent('idle'); }} className="premium-btn premium-btn-secondary" style={{ width: '100%', justifyContent: 'center' }}>{t('common.cancel')}</button>
          </div>
        </div>
      )}
      {recConsent === 'incoming' && recConsentFrom && (
        <div role="dialog" aria-label={t('room.recording_consent_title')} style={{ position: 'fixed', inset: 0, zIndex: 300, backgroundColor: 'rgba(2, 6, 23, 0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ width: '100%', maxWidth: '420px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '1.25rem' }}>
            <h4 style={{ margin: '0 0 0.5rem', fontSize: '1.05rem', fontFamily: 'var(--font-heading)' }}>{t('room.recording_consent_title')}</h4>
            <p style={{ margin: '0 0 1rem', fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('room.recording_consent_ask', { v1: recConsentFrom.name })}</p>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button onClick={() => respondRecordingConsent(true)} className="premium-btn premium-btn-primary" style={{ flex: 1, justifyContent: 'center' }}>{t('room.recording_consent_accept')}</button>
              <button onClick={() => respondRecordingConsent(false)} className="premium-btn premium-btn-secondary" style={{ flex: 1, justifyContent: 'center' }}>{t('room.recording_consent_decline')}</button>
            </div>
          </div>
        </div>
      )}
      {recConsent === 'declined' && (
        <div role="dialog" aria-label={t('room.recording_consent_title')} style={{ position: 'fixed', inset: 0, zIndex: 300, backgroundColor: 'rgba(2, 6, 23, 0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ width: '100%', maxWidth: '420px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '1.25rem' }}>
            <h4 style={{ margin: '0 0 0.5rem', fontSize: '1.05rem', fontFamily: 'var(--font-heading)' }}>{t('room.recording_consent_title')}</h4>
            <p style={{ margin: '0 0 1rem', fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('room.recording_consent_declined')}</p>
            <button onClick={() => { recConsentRef.current = 'idle'; setRecConsent('idle'); }} className="premium-btn premium-btn-secondary" style={{ width: '100%', justifyContent: 'center' }}>{t('common.close')}</button>
          </div>
        </div>
      )}

      {/* Floating Invite Info Card Overlay */}
      {showMeetingInfo && (
        <div ref={infoCardRef} style={{
          position: 'absolute',
          top: '80px',
          right: '16px',
          zIndex: 100,
          width: 'min(320px, calc(100vw - 32px))',
          animation: 'slide-in var(--transition-normal)'
        }}>
          <div className="glass-panel solid-popover" style={{
            padding: '1.5rem',
            border: '1px solid var(--border-color)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            boxShadow: 'var(--shadow-premium)'
          }}>
            <div className="flex-between">
              <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>{t('room.boardroom_invite_info')}</h4>
              <button 
                onClick={() => setShowMeetingInfo(false)}
                className="panel-close-btn" aria-label={t('room.close_invite_info')}
              >
                &times;
              </button>
            </div>
            
            <hr style={{ border: 'none', borderBottom: '1px solid var(--border-color)', margin: 0 }} />

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>{t('room.meeting_join_link')}</span>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <input 
                  type="text" 
                  value={buildJoinLink(meetingId, passcode)}
                  readOnly 
                  className="premium-input"
                  style={{ fontSize: '0.7rem', padding: '0.35rem 0.5rem', backgroundColor: 'rgba(0,0,0,0.15)', flex: 1 }}
                />
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(buildJoinLink(meetingId, passcode));
                    setCopiedInfo('link');
                    setTimeout(() => setCopiedInfo(null), 2000);
                  }}
                  className={`premium-btn ${copiedInfo === 'link' ? 'premium-btn-accent' : 'premium-btn-secondary'}`}
                  style={{ padding: '0.35rem 0.5rem', height: '28px', fontSize: '0.7rem', flexShrink: 0 }}
                >
                  {copiedInfo === 'link' ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
            </div>

            {/* Phase C2a (1 + 2): short link and QR code, host only. */}
            {isAdmin && (<ShortLinkBox meetingId={meetingId} showQr />)}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              <div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>{t('room.meeting_id')}</span>
                <div style={{ fontFamily: 'monospace', fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  {meetingId}
                </div>
              </div>
              <div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>{t('room.passcode')}</span>
                <div style={{ fontFamily: 'monospace', fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  {passcode || ','}
                </div>
              </div>
            </div>

            <button
              onClick={() => {
                const link = buildJoinLink(meetingId, passcode);
                const invitation = t('room.please_join_my_video_conference', { v1: getLocalBrandName(), v2: meetingTitle, v3: link, v4: meetingId, v5: passcode || ',' });
                navigator.clipboard.writeText(invitation);
                setCopiedInfo('details');
                setTimeout(() => setCopiedInfo(null), 2000);
              }}
              className={`premium-btn ${copiedInfo === 'details' ? 'premium-btn-accent' : 'premium-btn-secondary'}`}
              style={{ width: '100%', justifyContent: 'center', gap: '6px', padding: '0.5rem', fontSize: '0.75rem' }}
            >
              {copiedInfo === 'details' ? <Check size={12} /> : <Copy size={12} />}
              <span>{copiedInfo === 'details' ? 'Invitation Details Copied' : 'Copy Invitation Email'}</span>
            </button>
            {/* Phase 2 (#2), WhatsApp invite: a wa.me share link, no
                provider needed. Opens WhatsApp with the invitation ready
                to send; the host picks the contact there. */}
            <button
              onClick={() => {
                const link = buildJoinLink(meetingId, passcode);
                window.open(buildWhatsAppInviteUrl({ id: meetingId, title: meetingTitle, passcode }, link, undefined, getLocalBrandName()), '_blank', 'noopener,noreferrer');
              }}
              className="premium-btn premium-btn-secondary"
              style={{ width: '100%', justifyContent: 'center', gap: '6px', padding: '0.5rem', fontSize: '0.75rem' }}
            >
              <span>{t('room.share_invite_on_whatsapp')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main workspace (Grid & Panels) */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
        
        {/* Floating Subtitles Overlay */}
        {activeCaption && (
          <div style={{
            position: 'absolute',
            bottom: '80px',
            left: '50%',
            transform: 'translateX(-50%)',
            backgroundColor: 'rgba(7, 9, 14, 0.85)',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--border-color)',
            borderTop: '2px solid var(--color-accent)',
            borderRadius: '10px',
            padding: '0.6rem 1.25rem',
            zIndex: 100,
            maxWidth: '80%',
            textAlign: 'center',
            boxShadow: 'var(--shadow-premium)',
            pointerEvents: 'none',
            animation: 'pop-in 0.2s ease'
          }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-accent)', display: 'block', marginBottom: '0.15rem' }}>
              {activeCaption.name}
            </span>
            <span style={{ fontSize: '0.9rem', color: 'white', fontWeight: 500 }}>
              {activeCaption.text}
            </span>
          </div>
        )}

        {/* Waiting Room Alert Overlay for Hosts, the full queue, not just
            the first person waiting. */}
        {canAdmit && waitingList.length > 0 && (
          <div className="scroll-refined-dark" style={{
            position: 'absolute',
            top: '20px',
            left: '50%',
            transform: 'translateX(-50%)',
            backgroundColor: '#00205B',
            border: '1px solid var(--color-accent)',
            color: 'white',
            padding: '0.75rem 1rem',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
            zIndex: 100,
            boxShadow: '0 8px 30px rgba(0,0,0,0.5)',
            animation: 'pop-in 0.3s ease',
            maxHeight: '40vh',
            overflowY: 'auto',
            minWidth: '320px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>
                {waitingList.length} {waitingList.length === 1 ? 'person' : 'people'} waiting to join
              </span>
              {waitingList.length > 1 && (
                <button
                  onClick={handleAdmitAll}
                  className="premium-btn premium-btn-accent"
                  style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', height: '28px' }}
                >
                  {t('room.admit_all')}
                </button>
              )}
            </div>
            {waitingList.map((w: any) => (
              <div key={w.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', padding: '0.5rem 0', borderTop: '1px solid rgba(255,255,255,0.12)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>{w.name}</span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      onClick={() => handleAdmitParticipant(w.participantRowId || w.id, 'Admitted')}
                      className="premium-btn premium-btn-accent"
                      style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', height: '28px' }}
                    >
                      {t('room.admit')}
                    </button>
                    <button
                      onClick={() => handleAdmitParticipant(w.participantRowId || w.id, 'Declined')}
                      className="premium-btn premium-btn-danger"
                      style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', height: '28px', backgroundColor: '#EF4444' }}
                    >
                      {t('room.decline')}
                    </button>
                  </div>
                </div>
                {w.knock_message && (
                  <span style={{ fontSize: '0.8rem', color: '#FDE68A', lineHeight: 1.4 }}>Knock: {w.knock_message}</span>
                )}
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="text"
                    value={lobbyDrafts[w.participantRowId || w.id] || ''}
                    onChange={(e) => setLobbyDrafts((prev) => ({ ...prev, [w.participantRowId || w.id]: e.target.value }))}
                    maxLength={280}
                    placeholder={t('room.message_this_guest_while_they')}
                    style={{ flex: 1, minWidth: 0, height: '30px', padding: '0 0.6rem', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.25)', backgroundColor: 'rgba(0,0,0,0.25)', color: 'white', fontSize: '0.8rem' }}
                  />
                  <button
                    onClick={() => handleSendLobbyMessage(w.participantRowId || w.id)}
                    disabled={!(lobbyDrafts[w.participantRowId || w.id] || '').trim()}
                    style={{ border: '1px solid rgba(255,255,255,0.35)', background: 'none', color: 'white', cursor: 'pointer', padding: '0 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600, height: '30px', opacity: (lobbyDrafts[w.participantRowId || w.id] || '').trim() ? 1 : 0.5 }}
                  >
                    {t('room.send')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        
        {/* Q&A banner: a new question scrolls across for everyone for 30s.
            Tap it to open the Q&A Hub; the X dismisses it early. */}
        {qaBanner && (
          <div
            style={{ position: 'absolute', top: '12px', left: '50%', transform: 'translateX(-50%)', width: 'min(680px, calc(100% - 2rem))', backgroundColor: 'rgba(2, 6, 23, 0.95)', border: '1px solid var(--color-accent)', borderRadius: '10px', padding: '0.6rem 0.9rem', zIndex: 101, boxShadow: '0 8px 30px rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer', animation: 'pop-in 0.25s ease' }}
            onClick={() => { setActivePanel('polls'); setIsQAActive(true); setQaBanner(null); }}
            role="button"
            title={t('room.open_the_q_a_hub')}
          >
            <span style={{ fontSize: '1rem', flexShrink: 0 }}>❓</span>
            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--color-accent)', whiteSpace: 'nowrap', flexShrink: 0 }}>NEW QUESTION · {qaBanner.author}</span>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
              <span key={qaBanner.id} className="qa-banner-scroll-text" style={{ display: 'inline-block', whiteSpace: 'nowrap', fontSize: '0.9rem', fontWeight: 600, color: 'white', animationDuration: `${Math.min(20, Math.max(10, Math.ceil(qaBanner.text.length / 6)))}s` }}>{qaBanner.text}</span>
            </span>
            <button onClick={(e) => { e.stopPropagation(); setQaBanner(null); setHighlightedQaId(null); }} aria-label={t('room.dismiss')} style={{ background: 'none', border: 'none', color: '#94A3B8', fontSize: '1.3rem', cursor: 'pointer', flexShrink: 0, padding: '0.35rem 0.5rem', minWidth: '36px', minHeight: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}>&times;</button>
          </div>
        )}

        {/* Meeting agenda sticky note: appears for everyone when the host
            sets or updates the agenda, and for joiners on arrival. Drag
            it anywhere by its header; the X closes it. Reopen it from the
            Agenda button in the toolbar. */}
        {agendaNoteVisible && agendaItems.length > 0 && (
          <div
            style={{
              position: 'absolute',
              left: `${(agendaNotePos ?? { x: Math.max(16, window.innerWidth - 340), y: 76 }).x}px`,
              top: `${(agendaNotePos ?? { x: Math.max(16, window.innerWidth - 340), y: 76 }).y}px`,
              width: '300px', maxWidth: 'calc(100vw - 2rem)',
              backgroundColor: '#FABD02', color: '#0B0F19',
              borderRadius: '10px', boxShadow: '0 12px 30px rgba(0,0,0,0.5)',
              zIndex: 102, overflow: 'hidden', animation: 'pop-in 0.25s ease'
            }}
          >
            <div onPointerDown={onAgendaNotePointerDown} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 0.8rem', backgroundColor: 'rgba(0,0,0,0.08)', cursor: 'grab', touchAction: 'none', userSelect: 'none' }}>
              <GripVertical size={14} />
              <span style={{ flex: 1, fontSize: '0.8rem', fontWeight: 800 }}>{t('room.meeting_agenda')}</span>
              <button onClick={() => setAgendaNoteVisible(false)} aria-label={t('room.close_agenda')} style={{ background: 'none', border: 'none', color: '#0B0F19', fontSize: '1.2rem', cursor: 'pointer', lineHeight: 1, padding: '0.1rem 0.3rem' }}>&times;</button>
            </div>
            <ol style={{ margin: 0, padding: '0.75rem 0.9rem 0.9rem 1.9rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.85rem', fontWeight: 600, lineHeight: 1.45 }}>
              {agendaItems.map(item => (<li key={item.id} style={{ display: 'flex', gap: '0.4rem', alignItems: 'baseline', flexWrap: 'wrap' }}><span style={{ flex: '1 1 auto' }}>{item.startTime && item.endTime ? `${formatAgendaTime(item.startTime)} to ${formatAgendaTime(item.endTime)} · ` : ''}{item.text}</span><AgendaTimerChip item={item} /></li>))}
            </ol>
          </div>
        )}

        {isDirectCall ? (
          <div style={{
            flex: 1,
            position: 'relative',
            backgroundColor: '#07090E',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden'
          }}>
            {/* Full-bleed Remote Participant Video/Avatar */}
            {liveParticipants.length === 1 ? (
              (() => {
                const p = liveParticipants[0];
                const peerKey = p.userId || p.id;
                const tile = getRemoteTileState(peerKey);
                const hasConnection = tile.isPresent;
                const peerStreamObj = tile.activeStreamObj;
                const pState = peerStates[peerKey] || {
                  name: p.name,
                  isVideoOn: p.isVideoOn,
                  isMuted: p.isMuted,
                  isSpeaking: p.isSpeaking,
                  latency: undefined,
                };

                return (
                  <div style={tile.showVideo ? {
                    // A portrait phone caller stays portrait here too:
                    // the frame follows their real video shape, centred,
                    // height capped, no stretch and no heavy crop.
                    position: 'relative',
                    width: `min(100%, calc((100dvh - 230px) * ${tileAspectFor(peerKey).toFixed(3)}))`,
                    maxHeight: '100%',
                    aspectRatio: String(tileAspectFor(peerKey)),
                    margin: 'auto',
                    borderRadius: 'var(--radius-lg)',
                    overflow: 'hidden',
                  } : { width: '100%', height: '100%', position: 'relative' }}>
                    {hasConnection && peerStreamObj && (
                      <audio
                        ref={el => attachTileVideo(el, peerKey, peerStreamObj)}
                        autoPlay
                        // Fix Round 6: the grid tile already mutes its
                        // audio element when Spatial Audio is on (the
                        // WebAudio panner plays the voice instead). This
                        // 1:1 view did not, so with Spatial on, a voice
                        // played twice, centre + panned, slightly out of
                        // sync: the echo / interference in a two-person
                        // call.
                        muted={isSpatialAudioEnabled || isInterpretationMutedFor(peerKey)}
                      />
                    )}
                    {tile.showVideo && peerStreamObj && (
                      <video
                        className="remote-video-feed"
                        ref={el => {
                          if (el && peerStreamObj && el.srcObject !== peerStreamObj) {
                            el.srcObject = peerStreamObj;
                          }
                        }}
                        autoPlay
                        playsInline
                        muted
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                        objectPosition: '50% 30%',
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          zIndex: 1
                        }}
                      />
                    )}
                    {!tile.showVideo && (
                      <div style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
                        <CameraOffAvatar name={p.name} avatarUrl={p.avatarUrl || peerStates[peerKey]?.avatarUrl} speaking={!!peerStates[peerKey]?.isSpeaking} size="lg" statusText={tile.connecting ? 'Connecting secure tunnel...' : 'Camera Off'} />
                      </div>
                    )}

                    {/* Remote Info Banner on top of remote view */}
                    <div style={{
                      position: 'absolute',
                      bottom: '24px',
                      left: '24px',
                      backgroundColor: 'rgba(7, 9, 14, 0.75)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      padding: '0.5rem 1rem',
                      borderRadius: '30px',
                      fontSize: '0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      backdropFilter: 'blur(8px)',
                      zIndex: 10
                    }}>
                      <span style={{ fontWeight: 600, color: 'var(--color-accent)' }}>{p.name}{p.userId ? <> <VerifiedBadge /></> : null}{tileRoleSuffix(p.role)}</span>
                    {isWebinar && isStageRole(p.role) && (<span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'black', backgroundColor: '#F59E0B', padding: '2px 6px', borderRadius: '10px' }}>{t('web.stage')}</span>)}
                    {pinnedKeys.includes(peerKey) && (<span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'black', backgroundColor: 'var(--color-accent)', padding: '2px 6px', borderRadius: '10px' }}>{t('room.pinned')}</span>)}
                    {signInterpreter?.active && signInterpreter.interpreterKey === peerKey && (<span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'black', backgroundColor: 'var(--color-accent)', padding: '2px 6px', borderRadius: '10px' }}>{t('room.sign_interpreter')}</span>)}
                    {/* Phase C2b (11), organisation badge on the tile. */}
                    <OrgBadge org={orgBadges[peerKey]} />
                      {pState.isMuted ? <MicOff size={14} color="#EF4444" /> : <Mic size={14} color="#10B981" />}
                      {/* Latency badge removed to run in the background */}
                    </div>
                    {activeReactions.filter(r => r.senderKey === peerKey).map(r => (
                      <div 
                        key={r.id} 
                        className={r.emoji === 'Yes' || r.emoji === 'No' ? 'floating-emoji-bubble floating-word-bubble' : 'floating-emoji-bubble'}
                        style={{
                          position: 'absolute',
                          bottom: '40px',
                          left: `${50 + (r.offset || 0)}%`,
                          transform: 'translateX(-50%)',
                          fontSize: '4rem',
                          pointerEvents: 'none',
                          zIndex: 100
                        }}
                      >
                        {r.emoji}
                      </div>
                    ))}
                  </div>
                );
              })()
            ) : (
              /* Calling Screen (participants.length === 0) */
              <div style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'linear-gradient(to bottom, #0A0F1D, #04060B)'
              }}>
                <div style={{
                  width: '120px',
                  height: '120px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '3rem',
                  fontWeight: 700,
                  color: 'white',
                  border: '4px solid rgba(255,255,255,0.1)',
                  boxShadow: '0 0 50px rgba(59, 130, 246, 0.3)',
                  animation: 'pulse-ring 2.5s infinite'
                }}>
                  {meetingTitle ? meetingTitle.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2) : 'C'}
                </div>
                <h4 style={{ marginTop: '1.5rem', fontSize: '1.4rem', fontWeight: 700, color: 'white' }}>
                  {meetingTitle || 'Calling...'}
                </h4>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.75rem', color: 'var(--text-muted)', fontSize: '0.95rem' }}>
                  <span>{t('room.calling')}</span>
                  <span className="calling-dot">.</span>
                  <span className="calling-dot">.</span>
                  <span className="calling-dot">.</span>
                </div>
              </div>
            )}

            {/* Floating PiP Local Preview Card */}
            <div className="local-hover-tile" style={{
              position: 'absolute',
              top: '24px',
              right: '24px',
              width: tileAspectFor('local') < 0.95 ? '122px' : '168px',
              aspectRatio: String(tileAspectFor('local')),
              borderRadius: '16px',
              overflow: 'hidden',
              backgroundColor: '#111827',
              border: isSpeaking && !isMuted ? '3px solid var(--color-accent)' : '2px solid rgba(255, 255, 255, 0.15)',
              boxShadow: '0 12px 30px rgba(0, 0, 0, 0.5)',
              zIndex: 50,
              transition: 'all 0.3s ease'
            }}>
              {renderLocalTileHoverControls()}
              {isVideoOn && stream && localCameraLive ? (
                <video 
                  ref={el => attachTileVideo(el, 'local', bgFxPreviewStream || stream)}
                  autoPlay
                  playsInline
                  muted
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                        objectPosition: '50% 30%',
                    transform: bgFxMode === 'none' ? 'scaleX(-1)' : 'none', /* no effect: mirror self view. Effect: preview stream is already mirrored, branding readable (Suku, 2026-12-11) */
                    display: isVideoOn ? 'block' : 'none',
                    filter: videoFilter === 'blur' ? 'blur(6px)' : videoFilter === 'sepia' ? 'sepia(0.8)' : videoFilter === 'grayscale' ? 'grayscale(1)' : videoFilter === 'warm' ? 'sepia(0.3) hue-rotate(-10deg) saturate(1.4)' : videoFilter === 'cyberpunk' ? 'hue-rotate(90deg) saturate(1.5)' : 'none'
                  }}
                />
              ) : (
                <CameraOffAvatar name={currentUser?.name || t('room.you')} avatarUrl={currentUser?.avatar_url} speaking={isSpeaking && !isMuted} size="sm" showName={false} />
              )}
              <div className="tile-name-label" style={{
                position: 'absolute',
                bottom: '8px',
                left: '8px',
                backgroundColor: 'rgba(7, 9, 14, 0.75)',
                padding: '2px 6px',
                borderRadius: '4px',
                fontSize: '0.65rem',
                color: 'white'
              }}>
                {t('room.you')}
              </div>
            </div>
          </div>
        ) : liveParticipants.length === 0 && !isScreenSharing ? (
          /* Professional Fintech boardroom details dashboard when alone in a meeting (and not sharing your screen -- sharing uses the main screen-share layout below) */
          <div className="scroll-refined-dark" style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'flex-start',
            padding: '2rem',
            background: 'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(250, 189, 2, 0.06), transparent 60%), radial-gradient(ellipse 70% 55% at 50% 110%, rgba(37, 99, 235, 0.10), transparent 65%), #07090E',
            overflowY: 'auto'
          }}>
            {/* Centered: Your webcam tile */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%', maxWidth: '800px', margin: 'auto' }}>
              <div style={{
                position: 'relative',
                borderRadius: 'var(--radius-lg)',
                overflow: 'hidden',
                backgroundColor: '#111827',
                aspectRatio: String(tileAspectFor('local')),
                border: isSpeaking && !isMuted ? '3px solid var(--color-accent)' : '2px solid #1E293B',
                boxShadow: 'var(--shadow-premium)',
                transition: 'all 0.25s ease',
                /* Fit the tile to the visible height as well as the width:
                   a 16/9 tile wider than (viewport - chrome) * 16/9 would
                   run off the bottom of the meeting area. */
                alignSelf: 'center',
                width: '100%',
                maxWidth: `calc((100dvh - 280px) * ${tileAspectFor('local').toFixed(3)})`
              }} className="local-hover-tile">
                {renderLocalTileHoverControls()}
                {isVideoOn && stream && localCameraLive ? (
                  <>
                    <video 
                      ref={el => attachTileVideo(el, 'local', bgFxPreviewStream || stream)}
                      autoPlay 
                      playsInline 
                      muted 
                      style={{ 
                        width: '100%', 
                        height: '100%', 
                        objectFit: 'cover',
                        objectPosition: '50% 30%', 
                        transform: bgFxMode === 'none' ? 'scaleX(-1)' : 'none', /* no effect: mirror self view. Effect: preview stream is already mirrored, branding readable (Suku, 2026-12-11) */
                        filter: `${videoFilter === 'blur' ? 'blur(6px)' : videoFilter === 'sepia' ? 'sepia(0.8)' : videoFilter === 'grayscale' ? 'grayscale(1)' : videoFilter === 'warm' ? 'sepia(0.3) hue-rotate(-10deg) saturate(1.4)' : videoFilter === 'cyberpunk' ? 'hue-rotate(90deg) saturate(1.5)' : 'none'} ${isStudioLightEnabled ? 'brightness(1.15) contrast(1.05) saturate(1.1)' : ''}`
                      }} 
                    />
                    {isStudioLightEnabled && (
                      <div style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        background: 'radial-gradient(circle, rgba(255,255,255,0.18) 0%, rgba(0,0,0,0.1) 80%)',
                        pointerEvents: 'none',
                        zIndex: 2
                      }} />
                    )}
                  </>
                ) : (
                  <CameraOffAvatar name={currentUser?.name || t('room.you')} avatarUrl={currentUser?.avatar_url} speaking={isSpeaking && !isMuted} size="lg" statusText={t('room.webcam_off')} />
                )}

                {/* E2EE secure emblem removed to run silently in the background */}

                <div style={{
                  position: 'absolute',
                  bottom: '12px',
                  left: '12px',
                  backgroundColor: 'rgba(7, 9, 14, 0.85)',
                  border: '1px solid #1E293B',
                  padding: '0.35rem 0.7rem',
                  borderRadius: '4px',
                  fontSize: '0.75rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  backdropFilter: 'blur(4px)'
                }}>
                </div>
                {activeReactions.filter(r => r.senderKey === myKey).map(r => (
                  <div 
                    key={r.id} 
                    className={r.emoji === 'Yes' || r.emoji === 'No' ? 'floating-emoji-bubble floating-word-bubble' : 'floating-emoji-bubble'}
                    style={{
                      position: 'absolute',
                      bottom: '40px',
                      left: `${50 + (r.offset || 0)}%`,
                      transform: 'translateX(-50%)',
                      fontSize: '4rem',
                      pointerEvents: 'none',
                      zIndex: 100
                    }}
                  >
                    {r.emoji}
                  </div>
                ))}
              </div>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: '0.5rem' }}>
                {t('room.you_are_currently_the_only')}
              </span>
            </div>
          </div>
        ) : (
          (() => {
            // Phase A (1): a screen share is real when a screen TRACK
            // has arrived, not only when the sharer's broadcast flag
            // says so. A missed broadcast (joining mid-share, a dropped
            // announcement) used to leave the share invisible even
            // though the track was already in the room, the layout
            // stayed on the normal grid and the screen sat in
            // remoteScreenStreams unused. The track map is the truth.
            const hasScreenShare = isScreenSharing || Object.keys(peerStates).some(k => peerStates[k].isScreenSharing) || Object.keys(remoteScreenStreams).length > 0;
            // Who is sharing: the broadcast flag first, the screen-track
            // map second (same missed-broadcast case as above).
            // Prefer the key that actually HAS a stream (the LiveKit
            // identity). A guest sharer's broadcast key is a random
            // UUID while their stream arrives under the participant
            // row id; picking the broadcast key first left the share
            // tile on "Waiting for screen stream" forever.
            const screenSharePeerKey = Object.keys(remoteScreenStreams)[0] || Object.keys(peerStates).find(k => peerStates[k].isScreenSharing) || null;

            // Phase B (14 + 15): the spotlight is the host's pick first
            // (for everyone in the room), then your own pin, then whoever
            // is speaking, else the first remote participant, else
            // yourself. It drives speaker view AND side-by-side view.
            const remotePeerKeys = liveParticipants
              .filter(p => (p.userId || p.id) !== myKey)
              .map(p => p.userId || p.id);
            // Phase 3 (A6): the speaker now includes you, not only
            // remote peers, so your own turn moves you to the big card.
            const speakingPeerKey = (isSpeaking && !isMuted)
              ? 'local'
              : remotePeerKeys.find(k => peerStates[k]?.isSpeaking && !peerStates[k]?.isMuted);
            // The last speaker heard, still in the room, so silence
            // holds the big card instead of dropping it.
            const lastSpeakerKey = autoSpotlightKey && (autoSpotlightKey === 'local' || remotePeerKeys.includes(autoSpotlightKey)) ? autoSpotlightKey : null;
            // Phase C2a (8): Focus uses the same spotlight as Speaker
            // and Side-by-side, then hides every other tile.
            // Priority never changes: host spotlight first, then the
            // sign interpreter when my toggle is on, then your pin,
            // then (only while auto spotlight is on) the last speaker,
            // then the speaker right now, then the first person. A
            // manual pin or spotlight set by the host or by you always
            // wins over auto spotlight, it never fights it. With auto
            // spotlight off the big card is stable: host spotlight,
            // sign interpreter, pin, or the first person, never the
            // speaker.
            // Phase 7 (E4): the sign interpreter's tile key ('local'
            // when I am the interpreter). When my toggle is on, it
            // leads the effective pin list, so the interpreter is
            // first in the grid pinned row too.
            const signTileKey = signSpotlightAlways && signInterpreter?.active && signInterpreter.interpreterKey
              ? (signInterpreter.interpreterKey === myKey ? 'local' : signInterpreter.interpreterKey)
              : null;
            const effectivePinnedKeys = signTileKey ? [signTileKey, ...pinnedKeys.filter(k => k !== signTileKey)] : pinnedKeys;
            const computedSpotlightKey = (layoutMode === 'speaker' || layoutMode === 'side' || layoutMode === 'focus')
              ? (spotlightKey && (spotlightKey === 'local' || remotePeerKeys.includes(spotlightKey)) ? spotlightKey : (signTileKey && (signTileKey === 'local' || remotePeerKeys.includes(signTileKey)) ? signTileKey : (pinnedKey && (pinnedKey === 'local' || remotePeerKeys.includes(pinnedKey)) ? pinnedKey : (autoSpotlight ? (lastSpeakerKey || speakingPeerKey || remotePeerKeys[0] || 'local') : (remotePeerKeys[0] || 'local')))))
              : null;

            // Phase 1 (7): video grid pagination. Before this, every
            // tile rendered at once, so at 10, 15, 20 or 50 people the
            // grid scrolled and tiles ran under the control bar or off
            // the stage. Only the tiles that fit the stage show, the
            // rest sit on later pages. The participants panel is
            // untouched and still lists everyone.
            const totalTiles = liveParticipants.length + 1;
            const isPhoneStage = viewportSize.width < 768;
            const panelWidth = activePanel !== 'none' && !isPhoneStage ? 340 : 0;
            const stageWidth = Math.max(280, viewportSize.width - panelWidth - (isPhoneStage ? 16 : 48));
            const stageHeightBase = Math.max(240, viewportSize.height - (isPhoneStage ? 150 : 175));
            const pageSizeFor = (availH: number): number => {
              if (layoutMode === 'focus') return totalTiles;
              if (isPhoneStage) return Math.max(2, Math.min(6, Math.floor(availH / 140)));
              if (layoutMode === 'speaker') {
                const spotlightH = Math.min(stageWidth * 9 / 16, availH * 0.62);
                const remaining = Math.max(108, availH - spotlightH - 24);
                const cols = Math.max(1, Math.floor((stageWidth + 12) / 182));
                const rows = Math.max(1, Math.floor((remaining + 12) / 108));
                return Math.max(2, cols * rows);
              }
              if (layoutMode === 'side') return Math.max(1, Math.floor((availH + 20) / 155));
              const gap = 20;
              const cols = Math.max(1, Math.floor((stageWidth + gap) / 300));
              const tileW = (stageWidth - (cols - 1) * gap) / cols;
              const tileH = tileW * 9 / 16;
              const rows = Math.max(1, Math.floor((availH + gap) / (tileH + gap)));
              return Math.max(1, cols * rows);
            };
            // In speaker / side-by-side the spotlight tile is always
            // shown big and only the other tiles paginate; in grid
            // every tile paginates, spotlight included.
            // Phase 3 (A10): in grid view the pinned tiles live in the
            // pinned row above the grid, so they do not paginate.
            const paginatedCount = (layoutMode === 'speaker' || layoutMode === 'side') ? Math.max(0, totalTiles - 1) : (layoutMode === 'grid' ? Math.max(0, totalTiles - effectivePinnedKeys.length) : totalTiles);
            // Fit-to-viewport (Suku, 2026-12-11): no pagination, no
            // scrolling, nobody hidden. Every tile shows and tiles
            // shrink as more people join.
            void pageSizeFor;
            let gridPageSize = Math.max(1, totalTiles);
            let gridTotalPages = 1;
            const fitGap = isPhoneStage ? 8 : 12;
            const pinnedCount = layoutMode === 'grid' ? effectivePinnedKeys.length : 0;
            const fitCount = Math.max(1, totalTiles - pinnedCount);
            const fitAvailH = Math.max(200, stageHeightBase - (pinnedCount > 0 ? 215 : 0));
            const tileAspectsList = ['local', ...remotePeerKeys].map(k => tileAspectFor(k));
            const avgAspect = tileAspectsList.reduce((a, b) => a + b, 0) / Math.max(1, tileAspectsList.length);
            const gridFit = fitGrid(fitCount, stageWidth, fitAvailH, fitGap, avgAspect);
            const othersCount = Math.max(0, totalTiles - 1);
            const filmstripW = othersCount > 0
              ? Math.max(56, Math.min(170, Math.floor((stageWidth - fitGap * (othersCount - 1)) / othersCount)))
              : 170;
            const railTileH = othersCount > 0
              ? Math.max(48, Math.floor((stageHeightBase - fitGap * (othersCount - 1)) / othersCount))
              : stageHeightBase;
            const safeGridPage = Math.min(gridPage, gridTotalPages - 1);
            const gridPageStart = safeGridPage * gridPageSize;
            const gridPageEnd = Math.min(paginatedCount, gridPageStart + gridPageSize);
            const spotlightIsLocal = computedSpotlightKey === 'local';

            // Render local video card
            const localVideoCard = (
              <div className={`meeting-card ${isSpeaking && !isMuted ? 'speaking' : ''}${computedSpotlightKey === 'local' ? ' spotlight' : ''}${tileAspectFor('local') < 0.95 ? ' portrait-tile' : ''}`} style={{
                position: 'relative',
                borderRadius: 'var(--radius-md)',
                overflow: 'hidden',
                backgroundColor: '#111827',
                ...tileCardStyle('local', computedSpotlightKey === 'local' && layoutMode !== 'grid'),
                border: isSpeaking && !isMuted ? '3px solid var(--color-accent)' : '2px solid #1E293B',
                transition: 'all 0.25s ease'
              }}>
                {renderLocalTileHoverControls()}
                {/* Pin to spotlight (speaker view) */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePin('local');
                  }}
                  style={{
                    position: 'absolute',
                    top: '10px',
                    right: '10px',
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    backgroundColor: pinnedKeys.includes('local') ? 'var(--color-accent)' : 'rgba(0,0,0,0.55)',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: pinnedKeys.includes('local') ? 'black' : 'white',
                    cursor: 'pointer',
                    zIndex: 10
                  }}
                  title={pinLabelFor('local', currentUser?.name || t('room.you'))}
                  aria-label={pinLabelFor('local', currentUser?.name || t('room.you'))}
                  aria-pressed={pinnedKeys.includes('local')}
                >
                  <Pin size={13} />
                </button>
                    {/* Phase B design pass (14): a gold SPOTLIGHT chip so
                        everyone sees at a glance who the host spotlighted. */}
                    {computedSpotlightKey === 'local' && (layoutMode === 'speaker' || layoutMode === 'side') && (
                      <button type="button" onClick={(e) => { e.stopPropagation(); clearSpotlight(); }} title="Tap to remove the spotlight" aria-label="Remove spotlight" style={{ position: 'absolute', top: '10px', left: '50%', transform: 'translateX(-50%)', zIndex: 10, display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: 'var(--color-accent)', color: 'black', fontSize: '0.65rem', fontWeight: 800, letterSpacing: '0.05em', padding: '3px 9px', borderRadius: '20px', border: 'none', cursor: 'pointer', boxShadow: '0 2px 10px rgba(0,0,0,0.4)' }}>
                        <Star size={11} /> SPOTLIGHT
                      </button>
                    )}
                {isVideoOn && stream && localCameraLive ? (
                  <>
                    <video 
                      ref={el => attachTileVideo(el, 'local', bgFxPreviewStream || stream)}
                      autoPlay 
                      playsInline 
                      muted 
                      style={{ 
                        width: '100%', 
                        height: '100%', 
                        objectFit: 'cover',
                        objectPosition: '50% 30%', 
                        transform: bgFxMode === 'none' ? 'scaleX(-1)' : 'none', /* no effect: mirror self view. Effect: preview stream is already mirrored, branding readable (Suku, 2026-12-11) */
                        filter: `${videoFilter === 'blur' ? 'blur(6px)' : videoFilter === 'sepia' ? 'sepia(0.8)' : videoFilter === 'grayscale' ? 'grayscale(1)' : videoFilter === 'warm' ? 'sepia(0.3) hue-rotate(-10deg) saturate(1.4)' : videoFilter === 'cyberpunk' ? 'hue-rotate(90deg) saturate(1.5)' : 'none'} ${isStudioLightEnabled ? 'brightness(1.15) contrast(1.05) saturate(1.1)' : ''}`
                      }} 
                    />
                  </>
                ) : (
                  <CameraOffAvatar name={currentUser?.name || t('room.you')} avatarUrl={currentUser?.avatar_url} speaking={isSpeaking && !isMuted} size="lg" statusText={localCameraRecovering ? 'Camera reconnecting…' : 'Camera Off'} />
                )}
                
                {localHandRaised && (
                  <div style={{
                    position: 'absolute',
                    top: '52px',
                    left: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    backgroundColor: 'var(--color-accent)',
                    color: 'black',
                    padding: '4px 8px',
                    borderRadius: '4px',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    zIndex: 10,
                    boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
                  }}>
                    <Hand size={11} />
                    <span>{handRaiseReason ? handRaiseReason.split(' ')[1] || handRaiseReason : t('hand.raised')}</span>
                  </div>
                )}

                {isSpeaking && !isMuted && (
                  <div style={{
                    position: 'absolute',
                    bottom: '12px',
                    right: '12px',
                    display: 'flex',
                    gap: '3px',
                    alignItems: 'center',
                    backgroundColor: 'rgba(0,0,0,0.65)',
                    padding: '6px',
                    borderRadius: '6px',
                    zIndex: 10
                  }}>
                    <span style={{ width: '3px', height: '10px', backgroundColor: 'var(--color-accent)', animation: 'wave-animation 0.7s ease infinite', transformOrigin: 'bottom' }} />
                    <span style={{ width: '3px', height: '16px', backgroundColor: 'var(--color-accent)', animation: 'wave-animation 0.4s ease infinite', transformOrigin: 'bottom' }} />
                    <span style={{ width: '3px', height: '8px', backgroundColor: 'var(--color-accent)', animation: 'wave-animation 0.8s ease infinite', transformOrigin: 'bottom' }} />
                  </div>
                )}

                <div style={{
                  position: 'absolute',
                  bottom: '12px',
                  left: '12px',
                  backgroundColor: 'rgba(7, 9, 14, 0.65)',
                  border: '1px solid #1E293B',
                  padding: '0.35rem 0.7rem',
                  borderRadius: '4px',
                  fontSize: '0.75rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  backdropFilter: 'blur(4px)',
                  zIndex: 10
                }}>
                  {/* Only Host / Co-host / Moderator get a role shown on a video card;
                      everyone else is just their name. */}
                  <span style={{ fontWeight: 600, color: 'var(--color-accent)' }}>You{isAdmin ? ' (Host)' : isCoHost ? ' (Co-host)' : isModerator ? ' (Moderator)' : ''}</span>
                  {pinnedKeys.includes('local') && (<span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'black', backgroundColor: 'var(--color-accent)', padding: '2px 6px', borderRadius: '10px' }}>{t('room.pinned')}</span>)}
                  {signInterpreter?.active && signInterpreter.interpreterKey === myKey && (<span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'black', backgroundColor: 'var(--color-accent)', padding: '2px 6px', borderRadius: '10px' }}>{t('room.sign_interpreter')}</span>)}
                  {isMuted ? <MicOff size={11} color="#EF4444" /> : <Mic size={11} color="#10B981" />}
                  <span
                    style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: engineType === 'LIVEKIT' ? '#10B981' : 'var(--color-accent)' }}
                    title={t('room.video_connection')}
                  />
                </div>
                {activeReactions.filter(r => r.senderKey === myKey).map(r => (
                  <div 
                    key={r.id} 
                    className={r.emoji === 'Yes' || r.emoji === 'No' ? 'floating-emoji-bubble floating-word-bubble' : 'floating-emoji-bubble'}
                    style={{
                      position: 'absolute',
                      bottom: '40px',
                      left: `${50 + (r.offset || 0)}%`,
                      transform: 'translateX(-50%)',
                      fontSize: '3.25rem',
                      pointerEvents: 'none',
                      zIndex: 100
                    }}
                  >
                    {r.emoji}
                  </div>
                ))}
              </div>
            );

            // Render remote video cards
            const remoteVideoCards = liveParticipants
              .filter(p => (p.userId || p.id) !== myKey)
              .map(p => {
                const peerKey = p.userId || p.id;
                // LiveKit is the engine; the P2P stream is only the
                // fallback when LiveKit could not connect at all.
                // One honest tile state: live video only on a live track,
                // "Connecting..." only while a camera is actually on its
                // way, never for a participant with no tracks at all.
                const tile = getRemoteTileState(peerKey);
                const activeStreamObj = tile.activeStreamObj;
                const hasConnection = tile.isPresent;
                
                const pState = peerStates[peerKey] || {
                  name: p.name,
                  isVideoOn: p.isVideoOn,
                  isMuted: p.isMuted,
                  isSpeaking: p.isSpeaking,
                  latency: undefined,
                  videoFilter: undefined,
                  isStudioLightEnabled: false,
                  // Fix Round 8 (#7): was hardcoded false, so the tile
                  // never showed its own "Reconnecting..." overlay.
                  isReconnecting: isLivekitReconnecting
                };

                return (
                  <div key={p.id} className={`meeting-card participant-tile ${pState.isSpeaking && !pState.isMuted ? 'speaking' : ''}${computedSpotlightKey === peerKey ? ' spotlight' : ''}${tileAspectFor(peerKey) < 0.95 ? ' portrait-tile' : ''}`} style={{
                    position: 'relative',
                    borderRadius: 'var(--radius-md)',
                    overflow: 'hidden',
                    backgroundColor: '#111827',
                    ...tileCardStyle(peerKey, computedSpotlightKey === peerKey && layoutMode !== 'grid'),
                    border: pState.isSpeaking && !pState.isMuted ? '3px solid var(--color-accent)' : '2px solid #1E293B',
                    transition: 'all 0.25s ease'
                  }}>
                    {/* Pin to spotlight (speaker view) */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePin(peerKey);
                      }}
                      style={{
                        position: 'absolute',
                        top: '10px',
                        right: '10px',
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        backgroundColor: pinnedKeys.includes(peerKey) ? 'var(--color-accent)' : 'rgba(0,0,0,0.55)',
                        border: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: pinnedKeys.includes(peerKey) ? 'black' : 'white',
                        cursor: 'pointer',
                        zIndex: 10
                      }}
                      title={pinLabelFor(peerKey, p.name)}
                      aria-label={pinLabelFor(peerKey, p.name)}
                      aria-pressed={pinnedKeys.includes(peerKey)}
                    >
                      <Pin size={13} />
                    </button>
                    {/* Phase B design pass (14): gold SPOTLIGHT chip. */}
                    {computedSpotlightKey === peerKey && (layoutMode === 'speaker' || layoutMode === 'side') && (
                      <button type="button" onClick={(e) => { e.stopPropagation(); clearSpotlight(); }} title="Tap to remove the spotlight" aria-label="Remove spotlight" style={{ position: 'absolute', top: '10px', left: '50%', transform: 'translateX(-50%)', zIndex: 10, display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: 'var(--color-accent)', color: 'black', fontSize: '0.65rem', fontWeight: 800, letterSpacing: '0.05em', padding: '3px 9px', borderRadius: '20px', border: 'none', cursor: 'pointer', boxShadow: '0 2px 10px rgba(0,0,0,0.4)' }}>
                        <Star size={11} /> SPOTLIGHT
                      </button>
                    )}
                    {/* Phase B (14): host spotlight, the host spotlights
                        one speaker for EVERYONE; a participant's own pin
                        (above) only changes what they watch. */}
                    {isAdmin && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (spotlightKey === peerKey) {
                            setHostSpotlight(null);
                          } else {
                            setHostSpotlight(peerKey);
                          }
                        }}
                        style={{
                          position: 'absolute',
                          top: '86px',
                          right: '10px',
                          width: '28px',
                          height: '28px',
                          borderRadius: '50%',
                          backgroundColor: spotlightKey === peerKey ? 'var(--color-accent)' : 'rgba(0,0,0,0.55)',
                          border: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: spotlightKey === peerKey ? 'black' : 'white',
                          cursor: 'pointer',
                          zIndex: 10
                        }}
                        title={spotlightKey === peerKey ? t('room.stop_spotlighting_for_everyone', { v1: p.name }) : t('room.spotlight_for_everyone', { v1: p.name })}
                      >
                        <Star size={13} />
                      </button>
                    )}
                    {/* Fix Round 8: host mute on the video card, the same
                        server-verified mute as the participants list, with
                        its own unmistakable button (red pill, MicOff icon
                        + "Mute" label) so it is never confused with the
                        toolbar mute. Hidden once the participant is
                        already muted; the name bar already shows that. */}
                    {canModerate && !pState.isMuted && (
                      <button
                        className="tile-mute-btn"
                        onClick={async (e) => {
                          e.stopPropagation();
                          try {
                            await giinApi.controlMeeting(meetingId, 'mute-participant', { targetUserId: p.userId || undefined, targetRowId: p.id });
                          } catch (err: any) {
                            triggerToast(err?.message || t('room.could_not_mute_please_try', { v1: p.name }));
                          }
                        }}
                        style={{
                          position: 'absolute',
                          top: '48px',
                          right: '10px',
                          height: '28px',
                          minWidth: '28px',
                          padding: '0 6px',
                          borderRadius: '14px',
                          backgroundColor: 'rgba(239, 68, 68, 0.92)',
                          border: '1px solid rgba(255,255,255,0.35)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '4px',
                          color: 'white',
                          cursor: 'pointer',
                          zIndex: 10,
                          boxShadow: '0 2px 8px rgba(0,0,0,0.4)'
                        }}
                        title={`Mute ${p.name}`}
                      >
                        <MicOff size={13} />
                        <span style={{ fontSize: '0.65rem', fontWeight: 700 }}>{t('room.mute')}</span>
                      </button>
                    )}
                    {hasConnection && activeStreamObj && (
                      <audio
                        ref={el => attachTileVideo(el, peerKey, activeStreamObj)}
                        autoPlay
                        muted={isSpatialAudioEnabled || isInterpretationMutedFor(peerKey)}
                      />
                    )}
                  {tile.showVideo && activeStreamObj ? (
                    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                      {/* Active Video Feed (LiveKit or Swapped P2P) */}
                      <video
                        className="remote-video-feed"
                        ref={el => {
                          if (el && activeStreamObj && el.srcObject !== activeStreamObj) {
                            el.srcObject = activeStreamObj;
                          }
                        }}
                        autoPlay
                        playsInline
                        muted
                        style={{ 
                          width: '100%', 
                          height: '100%', 
                          objectFit: 'cover',
                        objectPosition: '50% 30%',
                          filter: `${pState.videoFilter === 'blur' ? 'blur(6px)' : pState.videoFilter === 'sepia' ? 'sepia(0.8)' : pState.videoFilter === 'grayscale' ? 'grayscale(1)' : pState.videoFilter === 'warm' ? 'sepia(0.3) hue-rotate(-10deg) saturate(1.4)' : pState.videoFilter === 'cyberpunk' ? 'hue-rotate(90deg) saturate(1.5)' : 'none'} ${pState.isStudioLightEnabled ? 'brightness(1.15) contrast(1.05) saturate(1.1)' : ''}`
                        }}
                      />

                    </div>
                  ) : (
                    <CameraOffAvatar name={p.name} avatarUrl={p.avatarUrl || pState.avatarUrl} speaking={!!pState.isSpeaking} size="md" statusText={tile.connecting ? 'Connecting...' : 'Camera Off'} />
                  )}

                  {(() => {
                    const isUserHandRaised = handRaises.some(hr => hr.userId === peerKey);
                    const userHandRaise = handRaises.find(hr => hr.userId === peerKey);
                    const handRaiseIndex = sortHandRaiseQueue(handRaises).findIndex(hr => hr.userId === peerKey);
                    
                    return isUserHandRaised && userHandRaise && (
                      <div style={{
                        position: 'absolute',
                        top: '12px',
                        left: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        backgroundColor: 'var(--color-accent)',
                        color: 'black',
                        padding: '4px 8px',
                        borderRadius: '4px',
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        zIndex: 10,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
                      }}>
                        <Hand size={11} />
                        <span>#{handRaiseIndex + 1} {userHandRaise.reason ? (userHandRaise.reason.split(' ')[1] || userHandRaise.reason) : t('hand.raised_short')}</span>
                      </div>
                    );
                  })()}

                  {/* Phase A (3): a peer whose connection is healing
                      gets a small pulsing dot only, no words, no
                      dimming overlay. Reconnects happen quietly. */}
                  {pState.isReconnecting && (
                    <span
                      title={t('room.connection_healing')}
                      style={{
                        position: 'absolute',
                        top: '10px',
                        left: '10px',
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--color-accent)',
                        animation: 'pulse-red 1.5s infinite',
                        zIndex: 15
                      }}
                    />
                  )}

                  {pState.isSpeaking && !pState.isMuted && (
                    <div style={{
                      position: 'absolute',
                      bottom: '12px',
                      right: '12px',
                      display: 'flex',
                      gap: '3px',
                      alignItems: 'center',
                      backgroundColor: 'rgba(0,0,0,0.65)',
                      padding: '6px',
                      borderRadius: '6px',
                      zIndex: 10
                    }}>
                      <span style={{ width: '3px', height: '10px', backgroundColor: 'var(--color-accent)', animation: 'wave-animation 0.7s ease infinite', transformOrigin: 'bottom' }} />
                      <span style={{ width: '3px', height: '16px', backgroundColor: 'var(--color-accent)', animation: 'wave-animation 0.4s ease infinite', transformOrigin: 'bottom' }} />
                      <span style={{ width: '3px', height: '8px', backgroundColor: 'var(--color-accent)', animation: 'wave-animation 0.8s ease infinite', transformOrigin: 'bottom' }} />
                    </div>
                  )}

                  <div className="tile-name-label" style={{
                    position: 'absolute',
                    bottom: '12px',
                    left: '12px',
                    backgroundColor: 'rgba(7, 9, 14, 0.8)',
                    border: '1px solid #1E293B',
                    padding: '0.35rem 0.7rem',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    backdropFilter: 'blur(4px)',
                    zIndex: 10
                  }}>
                    <span style={{ fontWeight: 600, color: 'var(--color-accent)' }}>{p.name}{p.userId ? <> <VerifiedBadge /></> : null}{tileRoleSuffix(p.role)}</span>
                    {isWebinar && isStageRole(p.role) && (<span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'black', backgroundColor: '#F59E0B', padding: '2px 6px', borderRadius: '10px' }}>{t('web.stage')}</span>)}
                    {pinnedKeys.includes(peerKey) && (<span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'black', backgroundColor: 'var(--color-accent)', padding: '2px 6px', borderRadius: '10px' }}>{t('room.pinned')}</span>)}
                    {signInterpreter?.active && signInterpreter.interpreterKey === peerKey && (<span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'black', backgroundColor: 'var(--color-accent)', padding: '2px 6px', borderRadius: '10px' }}>{t('room.sign_interpreter')}</span>)}
                    {/* Phase C2b (11), organisation badge on the tile. */}
                    <OrgBadge org={orgBadges[peerKey]} />
                    {pState.isMuted ? <MicOff size={11} color="#EF4444" /> : <Mic size={11} color="#10B981" />}
                    {(() => {
                      // Signal dot: shown ONLY when this participant's
                      // connection is bad/unstable (poor or lost). Hidden
                      // completely while the connection is stable, and the
                      // latency number is never printed on the tile.
                      const badConnection = pState.isReconnecting || !hasConnection || (typeof pState.latency === 'number' && pState.latency >= 400);
                      if (!badConnection) return null;
                      return (
                        <span
                          style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: pState.isReconnecting ? 'var(--color-accent)' : !hasConnection ? '#64748B' : '#EF4444' }}
                          title={pState.isReconnecting ? 'Connection healing' : !hasConnection ? 'Connection lost' : 'Weak connection'}
                        />
                      );
                    })()}
                  </div>

                  {activeReactions.filter(r => r.senderKey === peerKey).map(r => (
                    <div 
                      key={r.id} 
                      className={r.emoji === 'Yes' || r.emoji === 'No' ? 'floating-emoji-bubble floating-word-bubble' : 'floating-emoji-bubble'}
                      style={{
                        position: 'absolute',
                        bottom: '30px',
                        left: `${50 + (r.offset || 0)}%`,
                        transform: 'translateX(-50%)',
                        fontSize: '3.25rem',
                        pointerEvents: 'none',
                        zIndex: 100
                      }}
                    >
                      {r.emoji}
                    </div>
                  ))}
                </div>
              );
            });

            if (hasScreenShare) {
              return (
                <div className="screenshare-layout" style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: window.innerWidth < 768 ? 'column' : 'row',
                  overflow: 'hidden',
                  background: 'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(250, 189, 2, 0.06), transparent 60%), radial-gradient(ellipse 70% 55% at 50% 110%, rgba(37, 99, 235, 0.10), transparent 65%), #07090E'
                }}>
                  {/* Main Screen Share Frame */}
                  <div
                    onPointerMove={(e) => { showShareChrome(); handleSharePointer(e, 'move'); }}
                    onPointerDown={(e) => { showShareChrome(); handleSharePointer(e, 'down'); }}
                    style={{
                    flex: 1,
                    position: 'relative',
                    cursor: amRemoteController ? 'crosshair' : undefined,
                    borderRadius: window.innerWidth < 768 ? '8px' : 'var(--radius-lg)',
                    overflow: 'hidden',
                    border: '2px solid var(--color-accent)',
                    display: 'flex',
                    flexDirection: 'column',
                    backgroundColor: '#0A0D14',
                    boxShadow: '0 8px 30px rgba(0,0,0,0.4), 0 0 32px rgba(250, 189, 2, 0.18)',
                    aspectRatio: window.innerWidth < 768 ? 'auto' : '16/9',
                    margin: window.innerWidth < 768 ? '0.5rem' : '1.5rem'
                  }}>
                    {(() => {
                      // 86 Co-presenter: two shared screens side by side.
                      const shares: { key: string; stream: any; label: string; muted: boolean }[] = [];
                      if (isScreenSharing && screenStream) shares.push({ key: 'local-share', stream: screenStream, label: 'Your screen', muted: true });
                      Object.keys(remoteScreenStreams).slice(0, isScreenSharing ? 1 : 2).forEach(k => {
                        shares.push({ key: k, stream: remoteScreenStreams[k], label: peerStates[k]?.name || 'Participant', muted: false });
                      });
                      if (shares.length === 0) return (
                        <div className="flex-center" style={{ flex: 1, flexDirection: 'column', gap: '1rem' }}>
                          <AlertTriangle color="var(--color-accent)" size={32} />
                          <span style={{ fontSize: '0.9rem', color: '#E2E8F0' }}>Waiting for screen stream...</span>
                        </div>
                      );
                      return (
                        <div style={{ display: 'flex', flexDirection: window.innerWidth < 768 ? 'column' : 'row', gap: 8, width: '100%', height: '100%' }}>
                          {shares.map(sh => (
                            <div key={sh.key} style={{ flex: 1, position: 'relative', minWidth: 0, minHeight: 0 }}>
                              <video
                                ref={el => { if (el && sh.stream && el.srcObject !== sh.stream) el.srcObject = sh.stream; }}
                                autoPlay playsInline muted={sh.muted}
                                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                              />
                              {shares.length > 1 && <span style={{ position: 'absolute', top: 8, left: 8, background: 'rgba(7,9,14,0.85)', color: '#FABD02', fontWeight: 800, fontSize: '0.72rem', padding: '3px 9px', borderRadius: 999 }}>{sh.label}</span>}
                            </div>
                          ))}
                        </div>
                      );
                    })()}

                    {/* Feature 68: name watermark over shared content */}
                    {stageWatermark && <WatermarkOverlay text={`${currentUser?.name || 'Guest'} · ${meetingTitle}`} />}

                    {/* Phase C2b (1), remote control: the controller's
                        pointer and click ripple on the sharer's screen,
                        plus the permission panel for this share. */}
                    {remoteCursor && isScreenSharing && (
                      <div style={{ position: 'absolute', left: `${remoteCursor.x * 100}%`, top: `${remoteCursor.y * 100}%`, transform: 'translate(-2px, -2px)', zIndex: 30, pointerEvents: 'none', display: 'flex', alignItems: 'flex-start', gap: '4px' }}>
                        <span style={{ width: '14px', height: '14px', borderRadius: '50%', border: '2px solid var(--color-accent)', backgroundColor: 'rgba(250,189,2,0.35)', flexShrink: 0 }} />
                        <span style={{ fontSize: '0.65rem', fontWeight: 700, color: 'white', backgroundColor: 'rgba(7,9,14,0.85)', padding: '2px 6px', borderRadius: '4px', whiteSpace: 'nowrap' }}>{remoteCursor.name}</span>
                      </div>
                    )}
                    {remoteClick && isScreenSharing && (
                      <span style={{ position: 'absolute', left: `${remoteClick.x * 100}%`, top: `${remoteClick.y * 100}%`, transform: 'translate(-50%, -50%)', width: '28px', height: '28px', borderRadius: '50%', border: '2px solid var(--color-accent)', backgroundColor: 'rgba(250,189,2,0.25)', zIndex: 30, pointerEvents: 'none', animation: 'pop-in 0.25s ease' }} />
                    )}
                    {currentSharerKey && (
                      <div style={{ position: 'absolute', top: '12px', right: '12px', zIndex: 30, maxWidth: 'calc(100% - 24px)', display: 'flex', justifyContent: 'flex-end', opacity: (shareChromeVisible || remoteControlNeedsAttention) ? 1 : 0, pointerEvents: (shareChromeVisible || remoteControlNeedsAttention) ? 'auto' : 'none', transition: 'opacity 0.35s ease' }}>
                        <RemoteControlPanel
                          meetingId={meetingId}
                          myKey={myCanonicalKey}
                          sharerKey={currentSharerKey}
                          sharerName={currentSharerName}
                          status={remoteControlStatus}
                          canModerateControl={canModerate}
                          onRefresh={() => {
                            giinApi.getRemoteControl(meetingId).then((res: any) => {
                              if (res?.ok === false) return;
                              setRemoteControlStatus({ requests: res.requests || [], grant: res.grant || null, declinedAt: res.declinedAt || null });
                              remoteGrantRef.current = res.grant ? { sharerKey: res.grant.sharer_key, controllerKey: res.grant.controller_key } : null;
                            }).catch(() => { /* the 3 s poll refreshes it */ });
                          }}
                        />
                      </div>
                    )}
                    {isAnnotating && isScreenSharing && (
                      <ScreenAnnotation 
                        isPresenter={true} 
                        onClose={() => setIsAnnotating(false)} 
                        sigChannelRef={sigChannelRef}
                        myKey={myKey}
                        userName={currentUser?.name || 'Presenter'}
                      />
                    )}
                    
                    {/* Screen Annotation Overlay for Receivers */}
                    {!isScreenSharing && (
                      <ScreenAnnotation 
                        isPresenter={false} 
                        onClose={() => {}} 
                        sigChannelRef={sigChannelRef}
                        myKey={myKey}
                        userName={currentUser?.name || 'Participant'}
                      />
                    )}
                    
                    {/* Bottom left: only the yellow Stop sharing
                        button, nothing else (Suku, 2026-12-11).
                        Viewers get a completely clear corner. The
                        button auto-hides with the share chrome and
                        returns on hover or tap. */}
                    {isScreenSharing && (
                      <button
                        onClick={handleToggleScreenShare}
                        style={{
                          position: 'absolute',
                          bottom: '16px',
                          left: '16px',
                          backgroundColor: 'var(--color-accent)',
                          color: 'black',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '0.45rem 0.9rem',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          zIndex: 25,
                          boxShadow: '0 2px 10px rgba(0,0,0,0.45)',
                          opacity: shareChromeVisible ? 1 : 0,
                          pointerEvents: shareChromeVisible ? 'auto' : 'none',
                          transition: 'opacity 0.35s ease'
                        }}
                      >
                        {t('room.stopShare')}
                      </button>
                    )}
                  </div>

                  {/* Participant Sidebar */}
                  <div className="screenshare-sidebar" style={{
                    width: window.innerWidth < 768 ? '100%' : '260px',
                    display: 'flex',
                    flexDirection: window.innerWidth < 768 ? 'row' : 'column',
                    gap: '0.5rem',
                    padding: window.innerWidth < 768 ? '0.5rem' : '1.5rem 1.5rem 1.5rem 0',
                    overflow: 'hidden',
                    alignItems: 'center',
                    justifyContent: 'center',
                    ['--share-tile-h' as any]: `${Math.max(44, Math.floor((stageHeightBase - 8 * (totalTiles - 1)) / Math.max(1, totalTiles)))}px`,
                    ['--share-tile-w' as any]: `${Math.max(56, Math.floor((stageWidth - 8 * (totalTiles - 1)) / Math.max(1, totalTiles)))}px`,
                  }}>
                    {localVideoCard}
                    {remoteVideoCards}
                  </div>
                </div>
              );
            }

            // No Screen Share: Normal grid tiling
            return (
              <div className={`meeting-grid scroll-refined${layoutMode === 'speaker' ? ' speaker-mode' : ''}${layoutMode === 'side' ? ' side-mode' : ''}${layoutMode === 'focus' ? ' focus-mode' : ''}`} style={{
                flex: 1,
                minHeight: 0,
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                position: 'relative',
                padding: window.innerWidth < 768 ? '0.5rem' : '1.5rem',
                overflowY: 'auto',
                background: 'var(--room-stage)'
              }}>
                {/* No logo over the video grid: it covered part of the
                    video cards, so the room shows video only. */}
                {/* Phase C2a (8): Focus mode banner, one tap back to everyone. */}
                {layoutMode === 'focus' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.75rem', padding: '0.5rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(250,189,2,0.08)', fontSize: '0.8rem', color: 'var(--text-main)', position: 'relative', zIndex: 5 }}>
                    <span style={{ flex: '1 1 auto', minWidth: 0 }}>{t('room.focusOn')}</span>
                    <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.75rem' }} onClick={() => setLayoutMode('grid')}>{t('room.show_everyone')}</button>
                  </div>
                )}
                {/* Phase 3 (A13): backstage banner. While the green room is
                    on and the event is not live yet, everyone in this room
                    is backstage and the audience is in the lobby. The host
                    goes live from the green room panel; nobody here is
                    interrupted when that happens. */}
                {greenRoom.enabled && !greenRoom.live && (
                  <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.75rem', padding: '0.5rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(245, 158, 11, 0.10)', fontSize: '0.8rem', color: 'var(--text-main)', position: 'relative', zIndex: 5 }}>
                    <span style={{ flex: '1 1 auto', minWidth: 0 }}>{t('greenroom.backstage')} ({t('greenroom.lobby_count', { v1: waitingList.length })})</span>
                    <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.75rem' }} onClick={() => setActivePanel('greenroom')}>{t('greenroom.title')}</button>
                    {(isAdmin || canAdmit) && (
                      <button type="button" className="premium-btn premium-btn-accent" style={{ padding: '0.3rem 0.7rem', fontSize: '0.75rem' }} onClick={() => { void handleGreenRoomGoLive(); }}>{t('greenroom.go_live')}</button>
                    )}
                  </div>
                )}
                {/* Portrait-phone tile auto-size: this inner wrapper carries
                    the wrap layout and margin:auto centres the tiles when
                    they fit, but collapses to the top (never clips the
                    first tiles) when 3+ tiles overflow the viewport height
                   , plain align/justify centering on a scrollable flex
                    container hides the top rows above the scroll origin. */}
                {/* One person in the room: the single tile fills the
                    stage (see .solo-tiles in index.css) instead of a
                    small centred card with empty space on both sides. */}
                {(() => {
                  // Phase 1 (7): which tiles this page shows. Focus
                  // keeps its old behaviour (spotlight only, the rest
                  // hidden by CSS) and gets no page controls. Grid
                  // paginates every tile; speaker / side-by-side keep
                  // the spotlight big and paginate only the rest.
                  const isSpotlightLayout = layoutMode === 'speaker' || layoutMode === 'side';
                  const otherRemoteCards = remoteVideoCards.filter((c: any) => c.key !== computedSpotlightKey);
                  const spotlightRemoteCard = remoteVideoCards.find((c: any) => c.key === computedSpotlightKey);
                  const otherTiles: React.ReactNode[] = isSpotlightLayout
                    ? [...(spotlightIsLocal ? [] : [localVideoCard]), ...otherRemoteCards]
                    : [];
                  const pageOthers = isSpotlightLayout ? otherTiles.slice(gridPageStart, gridPageEnd) : [];
                  // Phase 3 (A10): the pinned row (grid view only) holds
                  // the pinned tiles, in pin order, so the grid below
                  // shows only the unpinned tiles. A pinned tile never
                  // appears twice: it is in the row, not in the grid.
                  const pinnedRemoteCards = remoteVideoCards.filter((c: any) => effectivePinnedKeys.includes(String(c.key)));
                  const pinnedLocalCard = effectivePinnedKeys.includes('local') ? localVideoCard : null;
                  const pinnedRowCards: React.ReactNode[] = [
                    ...(pinnedLocalCard ? [<React.Fragment key="pinned-local">{pinnedLocalCard}</React.Fragment>] : []),
                    ...pinnedRemoteCards
                  ];
                  const unpinnedRemoteCards = remoteVideoCards.filter((c: any) => !effectivePinnedKeys.includes(String(c.key)));
                  const gridPageTiles: React.ReactNode[] = [
                    ...(effectivePinnedKeys.includes('local') ? [] : [<React.Fragment key="grid-local">{localVideoCard}</React.Fragment>]),
                    ...unpinnedRemoteCards
                  ];
                  const visibleGridTiles = gridPageTiles.slice(gridPageStart, gridPageEnd);
                  const shownCount = isSpotlightLayout ? 1 + pageOthers.length : visibleGridTiles.length + (layoutMode === 'grid' ? effectivePinnedKeys.length : 0);
                  return (
                    <>
                      {/* Phase 3 (A10): pinned row, grid view only. */}
                      {layoutMode === 'grid' && pinnedRowCards.length > 0 && (
                        <div style={{ margin: '0 auto 0.75rem auto', width: '100%', flexShrink: 0 }} role="region" aria-label={t('room.pinned_videos', { v1: effectivePinnedKeys.length })}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                            <Pin size={14} color="var(--color-accent)" aria-hidden="true" />
                            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>{t('room.pinned_videos', { v1: effectivePinnedKeys.length })}</span>
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('room.pinned_videos_hint')}</span>
                            <button type="button" onClick={unpinAllPins} style={{ marginLeft: 'auto', minHeight: '32px', padding: '0.25rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'transparent', color: 'var(--text-main)', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>{t('room.unpin_all')}</button>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center' }}>
                            {pinnedRowCards.map((el: any, i: number) => (
                              <div key={el?.key ?? `pinned-${i}`} style={{ flex: '1 1 260px', maxWidth: '360px', minWidth: '220px' }}>{el}</div>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className={`meeting-tiles${liveParticipants.length === 0 && layoutMode === 'grid' ? ' solo-tiles' : ''}${layoutMode === 'grid' ? ' fit-grid' : ''}`} style={{
                        margin: liveParticipants.length === 0 && layoutMode === 'grid' ? 'auto' : '0 auto',
                        flexShrink: 0,
                        width: '100%',
                        height: layoutMode === 'grid' ? `${fitAvailH}px` : undefined,
                        maxHeight: layoutMode === 'grid' ? `${fitAvailH}px` : undefined,
                        display: layoutMode === 'grid' || (layoutMode === 'side' && window.innerWidth >= 768) ? 'grid' : 'flex',
                        gridTemplateColumns: layoutMode === 'grid'
                          ? `repeat(${gridFit.cols}, minmax(0, 1fr))`
                          : layoutMode === 'side' && window.innerWidth >= 768 ? 'minmax(0, 1fr) 240px' : undefined,
                        gridTemplateRows: layoutMode === 'grid' ? `repeat(${gridFit.rows}, minmax(0, 1fr))` : undefined,
                        flexWrap: 'wrap',
                        gap: `${fitGap}px`,
                        justifyContent: 'center',
                        alignContent: 'center',
                        alignItems: 'center',
                        ['--fit-cell-h' as any]: `${Math.floor(gridFit.cellHeight)}px`,
                        ['--filmstrip-w' as any]: `${filmstripW}px`,
                        ['--rail-tile-h' as any]: `${railTileH}px`,
                      }}>
                        {layoutMode === 'focus' ? (
                          <>{localVideoCard}{remoteVideoCards}</>
                        ) : isSpotlightLayout ? (
                          <>
                            {spotlightIsLocal ? localVideoCard : spotlightRemoteCard}
                            {pageOthers.map((el: any, i: number) => (
                              <React.Fragment key={el?.key ?? `other-${gridPageStart + i}`}>{el}</React.Fragment>
                            ))}
                          </>
                        ) : (
                          <>
                            {visibleGridTiles.map((el: any, i: number) => (
                              <React.Fragment key={el?.key ?? `grid-${gridPageStart + i}`}>{el}</React.Fragment>
                            ))}
                          </>
                        )}
                      </div>
                      {layoutMode !== 'focus' && gridTotalPages > 1 && (
                        <div className="grid-pagination-bar" style={{
                          flexShrink: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '0.75rem',
                          padding: '0.5rem 0.75rem',
                          marginTop: '0.75rem',
                          position: 'sticky',
                          bottom: 0,
                          zIndex: 5,
                          backgroundColor: 'var(--room-stage)',
                          borderTop: '1px solid var(--border-color)'
                        }}>
                          <button
                            type="button"
                            onClick={() => setGridPage(safeGridPage - 1)}
                            disabled={safeGridPage === 0}
                            aria-label={t('grid.previous_page')}
                            style={{ minHeight: '40px', padding: '0.4rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.06)', color: 'var(--text-main)', fontSize: '0.85rem', fontWeight: 700, cursor: safeGridPage === 0 ? 'not-allowed' : 'pointer', opacity: safeGridPage === 0 ? 0.45 : 1 }}
                          >
                            {'<'} {t('grid.previous_page')}
                          </button>
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)', whiteSpace: 'nowrap' }}>
                            {t('grid.page_of', { v1: safeGridPage + 1, v2: gridTotalPages })}
                            {' '}·{' '}
                            <span style={{ fontWeight: 500, color: 'var(--text-muted)' }}>{t('grid.showing_people', { v1: shownCount, v2: totalTiles })}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setGridPage(safeGridPage + 1)}
                            disabled={safeGridPage >= gridTotalPages - 1}
                            aria-label={t('grid.next_page')}
                            style={{ minHeight: '40px', padding: '0.4rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.06)', color: 'var(--text-main)', fontSize: '0.85rem', fontWeight: 700, cursor: safeGridPage >= gridTotalPages - 1 ? 'not-allowed' : 'pointer', opacity: safeGridPage >= gridTotalPages - 1 ? 0.45 : 1 }}
                          >
                            {t('grid.next_page')} {'>'}
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            );
          })()
        )}

        {/* Mobile backdrop: tap outside an open side panel to close it,
            so the small close X is not the only way back. */}
        {activePanel !== 'none' && window.innerWidth < 768 && (
          <div
            aria-hidden="true"
            onClick={() => setActivePanel('none')}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(2, 6, 23, 0.5)', zIndex: 55 }}
          />
        )}

        {/* Collapsible Panels */}
        {activePanel === 'chat' && (
          <div className="meeting-side-panel" style={{
            width: '320px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            height: '100%',
            minHeight: 0,
            flexShrink: 0,
            overflow: 'hidden',
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5,
            position: 'relative'
          }}>
            <div className="flex-between" style={{ padding: '0.75rem 1rem', borderBottom: '1px solid #1E293B', flexShrink: 0, position: 'relative' }}>
              <h4 style={{ color: 'white', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('room.meeting_chat')}</h4>
              {/* Language: compact globe + code + arrow. Choosing a
                  language switches the whole interface AND chat
                  message translation in one click; Original
                  restores English interface and original messages. */}
              <span style={{ position: 'relative', marginLeft: 'auto', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={(e) => { anchorPopover(e, 180, 168); setShowLangMenu(open => !open); setShowChatSettings(false); setOpenMsgMenuId(null); }}
                  aria-haspopup="menu"
                  aria-expanded={showLangMenu}
                  aria-label={t('room.translate_chat_messages_into')}
                  title={t('room.translate_chat_messages_into_your')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', height: '30px', padding: '0 7px', borderRadius: '6px', border: '1px solid #1E293B', backgroundColor: showLangMenu ? 'rgba(250,189,2,0.16)' : 'rgba(255,255,255,0.06)', color: 'white', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 800 }}
                >
                  <Globe size={14} aria-hidden="true" />
                  {chatLang === 'original' ? 'EN' : chatLang.toUpperCase()}
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
                {showLangMenu && (
                  <>
                    <span onClick={() => setShowLangMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: 190 }} />
                    <span role="menu" className="solid-popover" style={{ position: 'fixed', top: popoverPos.top, left: popoverPos.left, zIndex: 20000, width: '180px', maxWidth: 'calc(100vw - 16px)', borderRadius: '12px', padding: '5px', display: 'flex', flexDirection: 'column', gap: '1px' }}>
                      {([['original', t('room.original_language')], ['en', 'English'], ['fr', 'Francais'], ['rw', 'Ikinyarwanda']] as const).map(([code, label]) => (
                        <button
                          key={code}
                          type="button"
                          role="menuitemradio"
                          aria-checked={chatLang === code}
                          onClick={() => {
                            setChatLang(code);
                            setUiLanguage(code === 'original' ? 'en' : code);
                            setChatTranslationUnavailable(null);
                            setShowLangMenu(false);
                          }}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', textAlign: 'left', padding: '7px 10px', minHeight: '36px', borderRadius: '8px', border: 'none', backgroundColor: chatLang === code ? 'rgba(250,189,2,0.16)' : 'transparent', color: chatLang === code ? '#FDE68A' : '#F1F5F9', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          <span>{label}</span>
                          <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#B6C2D6' }}>{code === 'original' ? '' : code.toUpperCase()}</span>
                        </button>
                      ))}
                    </span>
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={() => { setChatSearchOpen(open => !open); if (chatSearchOpen) setChatSearchQuery(''); }}
                aria-label={t('room.search_chat')}
                aria-expanded={chatSearchOpen}
                title={t('room.search_messages_or_links')}
                style={{ background: chatSearchOpen ? 'rgba(250,189,2,0.16)' : 'none', border: '1px solid #1E293B', borderRadius: '6px', color: chatSearchOpen ? '#FDE68A' : 'white', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', flexShrink: 0, marginLeft: '0.5rem' }}
              >
                <Search size={15} aria-hidden="true" />
              </button>
              {canModerate && (
                <button
                  type="button"
                  onClick={(e) => { anchorPopover(e, 240, 170); setShowChatSettings(open => !open); setShowLangMenu(false); setOpenMsgMenuId(null); }}
                  aria-label={t('room.host_chat_controls')}
                  aria-expanded={showChatSettings}
                  title={t('room.host_chat_controls')}
                  style={{ background: showChatSettings ? 'rgba(250,189,2,0.16)' : 'none', border: '1px solid #1E293B', borderRadius: '6px', color: showChatSettings ? '#FDE68A' : 'white', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', flexShrink: 0, marginLeft: '0.5rem' }}
                >
                  <MoreHorizontal size={16} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadChat}
                disabled={messages.length === 0}
                aria-label={t('room.download_chat')}
                title={t('room.download_chat')}
                style={{ background: 'none', border: '1px solid #1E293B', borderRadius: '6px', color: 'white', cursor: messages.length === 0 ? 'not-allowed' : 'pointer', opacity: messages.length === 0 ? 0.45 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', flexShrink: 0, marginLeft: '0.5rem' }}
              >
                <Download size={15} aria-hidden="true" />
              </button>
              <button 
                onClick={() => setActivePanel('none')}
                className="panel-close-btn" aria-label={t('room.close_panel')}
              >
                &times;
              </button>
            </div>

            {canModerate && showChatSettings && (
              <>
              <div onClick={() => setShowChatSettings(false)} style={{ position: 'fixed', inset: 0, zIndex: 190 }} />
              <div className="solid-popover" role="menu" aria-label={t('room.host_chat_controls')} style={{ position: 'fixed', top: popoverPos.top, left: popoverPos.left, zIndex: 20000, width: '240px', maxWidth: 'calc(100vw - 16px)', borderRadius: '12px', padding: '0.7rem 0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.host_chat_controls')}</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.85rem', color: 'white', cursor: 'pointer', minHeight: '36px' }}>
                  <input type="checkbox" checked={isChatLocked} onChange={(e) => handleToggleChatLock(e.target.checked)} aria-label={t('room.chat_off_for_participants')} />
                  {t('room.chat_off_for_participants')}
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.85rem', color: 'white', cursor: 'pointer', minHeight: '36px' }}>
                  <input type="checkbox" checked={isChatSlowMode} onChange={(e) => handleToggleSlowMode(e.target.checked)} aria-label={t('room.slow_mode')} />
                  {t('room.slow_mode')}
                </label>
                {isChatSlowMode && (
                  <span style={{ fontSize: '0.72rem', color: '#B6C2D6' }}>{t('room.slow_mode_note')}</span>
                )}
              </div>
              </>
            )}

            {/* Phase 4 (B10), chat center tabs. */}
            <div role="tablist" aria-label={t('room.meeting_chat')} style={{ display: 'flex', borderBottom: '1px solid #1E293B', flexShrink: 0 }}>
              {renderChatCenterTabs(chatCenterTab)}
            </div>

            {/* Slow mode notice for everyone else in the room. */}
            {!canModerate && isChatSlowMode && (
              <div style={{ padding: '0.5rem 1rem', borderBottom: '1px solid #1E293B', fontSize: '0.75rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                {slowModeWait > 0 ? t('room.slow_mode_wait', { v1: slowModeWait }) : t('room.slow_mode_is_on')}
              </div>
            )}

            {chatCenterTab === 'chat' && (<>
            {/* Phase 4 (B8), search the meeting chat by word or link.
                Collapsed behind the header search icon so messages
                keep the space. */}
            {chatSearchOpen && (
            <div style={{ padding: '0.5rem 1rem 0', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', backgroundColor: '#090D16', border: '1px solid #1E293B', borderRadius: '6px', padding: '0.25rem 0.5rem' }}>
                <Search size={15} color="var(--text-muted)" aria-hidden="true" style={{ flexShrink: 0 }} />
                <input
                  type="search"
                  autoFocus
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder={t('room.search_messages_or_links')}
                  aria-label={t('room.search_chat')}
                  style={{ flex: '1 1 0', minWidth: 0, background: 'none', border: 'none', outline: 'none', color: 'white', fontSize: '0.85rem', padding: '0.35rem 0' }}
                />
                {chatSearchQuery && (
                  <button type="button" onClick={() => setChatSearchQuery('')} aria-label={t('room.clear_search')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: '0.2rem', flexShrink: 0 }}>
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
              {chatSearchQuery.trim() && (
                <p role="status" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0.4rem 0 0' }}>
                  {t('room.chat_search_matches', { v1: visibleChatMessages.length, v2: messages.length })}
                </p>
              )}
            </div>
            )}
            {/* Phase 4 (B6), pinned messages stay at the top of chat. */}
            {pinnedChat.length > 0 && (
              <div role="region" aria-label={t('room.pinned_messages')} style={{ flexShrink: 0, maxHeight: '180px', overflowY: 'auto', margin: '0.75rem 1rem 0', padding: '0.6rem 0.75rem', border: '1px solid rgba(250, 189, 2, 0.45)', borderRadius: '8px', backgroundColor: 'rgba(250, 189, 2, 0.08)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#FBBF24', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                  <Pin size={12} aria-hidden="true" /> {t('room.pinned_messages')} ({pinnedChat.length})
                </span>
                {pinnedChat.map((p) => (
                  <div key={p.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {p.senderName}{p.pinnedByName ? ` · ${t('room.pinned_by', { v1: p.pinnedByName })}` : ''}
                    </span>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.85rem', color: 'white', lineHeight: 1.35, overflowWrap: 'anywhere' }}>{renderChatText(p.text)}</span>
                      {canModerate && (
                        <button type="button" onClick={() => void handleUnpinChatMessage(p.messageId)} aria-label={t('room.unpin_this_message')} style={{ background: 'none', border: 'none', color: '#FBBF24', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700, flexShrink: 0, padding: '0.1rem 0.25rem' }}>
                          {t('room.unpin')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {/* Messages Feed, the Chat tab of the chat center (B10). */}
            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {chatTranslationUnavailable && chatLang !== 'original' && (
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', paddingBottom: '0.5rem', borderBottom: '1px solid #1E293B' }}>
                  Translation is not set up yet, messages show in the language they were written.
                  {chatTranslationUnavailable === 'OLLAMA_UNREACHABLE' ? ' The GiinMeet translation server could not be reached.' : ''}
                </div>
              )}
              {visibleChatMessages.map((m, idx) => (
                <div key={m.id || `chat-${idx}`} className="chat-msg" style={{
                  alignSelf: m.self ? 'flex-end' : 'flex-start',
                  maxWidth: '85%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: m.self ? 'flex-end' : 'flex-start',
                  position: 'relative'
                }}>
                  <span style={{ fontSize: '0.64rem', color: 'var(--text-muted)', marginBottom: '0.15rem', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <span><strong style={{ color: senderColor(m.sender), fontWeight: 800 }}>{m.sender}</strong> &bull; {m.time}{m.pending ? ' • Sending…' : ''}</span>
                    {isChatMessagePinned(m.id) && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', fontWeight: 800, color: '#FBBF24' }}>
                        <Pin size={10} aria-hidden="true" /> {t('room.pinned')}
                      </span>
                    )}
                  </span>
                  <div style={{
                    padding: '0.6rem 0.85rem',
                    borderRadius: '8px',
                    backgroundColor: m.self ? 'var(--color-primary)' : '#1E293B',
                    color: 'white',
                    fontSize: '0.85rem',
                    lineHeight: 1.3,
                    opacity: m.pending ? 0.65 : 1
                  }}>
                    {chatLang !== 'original' && !m.text.startsWith('📎')
                    ? <TranslatedChatText messageId={m.id} text={m.text} lang={chatLang} meetingId={meetingId} onUnavailable={(reason) => setChatTranslationUnavailable(reason)} />
                    : renderChatText(m.text)}
                  </div>
                  <button
                    type="button"
                    className="chat-msg-dots"
                    aria-label="Message actions"
                    aria-haspopup="menu"
                    aria-expanded={openMsgMenuId === (m.id || `chat-${idx}`)}
                    onClick={(e) => { anchorPopover(e, 170, 160); setOpenMsgMenuId(openMsgMenuId === (m.id || `chat-${idx}`) ? null : (m.id || `chat-${idx}`)); }}
                    style={{
                      position: 'absolute', top: '14px', [m.self ? 'left' : 'right']: '-6px',
                      width: '28px', height: '28px', borderRadius: '50%',
                      border: '1px solid #334155', backgroundColor: '#0F172A', color: '#E2E8F0',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', zIndex: 6,
                    } as React.CSSProperties}
                  >
                    <MoreHorizontal size={15} aria-hidden="true" />
                  </button>
                  {openMsgMenuId === (m.id || `chat-${idx}`) && (
                    <>
                    <div onClick={() => setOpenMsgMenuId(null)} style={{ position: 'fixed', inset: 0, zIndex: 45 }} />
                    <div role="menu" className="solid-popover" style={{
                      position: 'fixed', top: popoverPos.top, left: popoverPos.left, zIndex: 20000,
                      width: '170px', maxWidth: 'calc(100vw - 16px)', borderRadius: '10px', padding: '5px',
                      display: 'flex', flexDirection: 'column', gap: '1px',
                    } as React.CSSProperties}>
                      {[
                        { label: 'Reply', show: true, danger: false, act: () => setReplyTo({ sender: m.sender, text: m.text }) },
                        { label: t('common.copy'), show: true, danger: false, act: () => { void navigator.clipboard?.writeText(m.text); triggerToast('Message copied.'); } },
                        { label: isChatMessagePinned(m.id) ? t('room.unpin') : t('room.pin'), show: !!(canModerate && m.id && !m.pending && !m.id.startsWith('local-')), danger: false, act: () => { if (m.id) void (isChatMessagePinned(m.id) ? handleUnpinChatMessage(m.id) : handlePinChatMessage(m)); } },
                        { label: t('room.delete_message'), show: !!(canModerate && m.id && !m.pending), danger: true, act: () => { if (m.id) handleDeleteChatMessage(m.id); } },
                      ].filter(item => item.show).map(item => (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          onClick={() => { item.act(); setOpenMsgMenuId(null); }}
                          style={{
                            textAlign: 'left', padding: '7px 10px', minHeight: '34px', borderRadius: '7px',
                            border: 'none', backgroundColor: 'transparent', cursor: 'pointer',
                            color: item.danger ? '#F87171' : '#F1F5F9', fontSize: '0.85rem', fontWeight: 600,
                          }}
                          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)'; }}
                          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                    </>
                  )}
                </div>
              ))}
              {chatSearchQuery.trim() && visibleChatMessages.length === 0 && (
                <p role="status" style={{ fontSize: '0.85rem', color: 'var(--text-muted)', textAlign: 'center', margin: '1rem 0' }}>
                  {t('room.no_messages_match_that_search')}
                </p>
              )}
              {/* Phase C2b (10), private whispers: only you and the other person see these. */}
              {whispers.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid #1E293B', paddingTop: '0.75rem' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#FBBF24' }}>{t('room.private_whispers_only_you_see')}</span>
                  {whispers.map((w) => (
                    <div key={w.id} style={{ alignSelf: w.self ? 'flex-end' : 'flex-start', maxWidth: '85%', display: 'flex', flexDirection: 'column', alignItems: w.self ? 'flex-end' : 'flex-start' }}>
                      <span style={{ fontSize: '0.62rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>
                        <strong style={{ color: senderColor(w.self ? w.recipientName : w.senderName), fontWeight: 800 }}>{w.self ? `Whisper to ${w.recipientName}` : t('room.whisper_from', { v1: w.senderName })}</strong> &bull; {new Date(w.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <div style={{ padding: '0.6rem 0.85rem', borderRadius: '8px', backgroundColor: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.4)', color: 'white', fontSize: '0.85rem', lineHeight: 1.3 }}>
                        <PrivateNote text="Private" /> <span style={{ marginLeft: '0.25rem' }}>{w.text}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {/* Phase C2b (9), voice notes: private playback on your own device only. */}
              {voiceNotes.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid #1E293B', paddingTop: '0.75rem' }}>
                  {voiceNotes.map((n) => (
                    <div key={n.id} style={{ alignSelf: n.self ? 'flex-end' : 'flex-start', maxWidth: '85%', display: 'flex', flexDirection: 'column', alignItems: n.self ? 'flex-end' : 'flex-start' }}>
                      <span style={{ fontSize: '0.62rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>
                        <strong style={{ color: senderColor(n.senderName), fontWeight: 800 }}>{n.senderName}</strong> &bull; {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} &bull; {n.durationSeconds}s
                      </span>
                      <audio controls preload="none" src={n.url} style={{ maxWidth: '220px', height: '36px' }} />
                    </div>
                  ))}
                </div>
              )}
            </div>
            </>)}
            {/* Files tab of the chat center (B10): every file shared in the meeting chat, in one list. */}
            {chatCenterTab === 'files' && (
              <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.shared_files')} ({fileMessages.length})</span>
                {fileMessages.length === 0 ? (
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('room.no_files_shared_yet')}</span>
                ) : fileMessages.map((m, idx) => (
                  <div key={m.id || idx} className="chat-msg" style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', padding: '0.6rem 0.85rem', borderRadius: '8px', backgroundColor: '#1E293B' }}>
                    <span style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>
                      <strong style={{ color: senderColor(m.sender), fontWeight: 800 }}>{m.sender}</strong> &bull; {m.time}
                    </span>
                    <div style={{ fontSize: '0.85rem', color: 'white', lineHeight: 1.3 }}>{renderChatText(m.text)}</div>
                    {canModerate && m.id && !m.pending && (
                      <button type="button" onClick={() => handleDeleteChatMessage(m.id)} aria-label={t('room.delete_message')} className="chat-msg-dots" style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: '#F87171', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', padding: '0.25rem 0' }}>{t('room.delete_message')}</button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Chat Input, Chat tab only (B10). */}
            {chatCenterTab === 'chat' && replyTo && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0.75rem', borderTop: '1px solid #1E293B', backgroundColor: 'rgba(250,189,2,0.08)', flexShrink: 0 }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: '0.78rem', color: '#E2E8F0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Replying to <strong style={{ color: '#FDE68A' }}>{replyTo.sender}</strong>: {replyTo.text}
                </span>
                <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', fontSize: '1rem', lineHeight: 1, padding: '0.25rem' }}>&times;</button>
              </div>
            )}
            {chatCenterTab === 'chat' && (
            <form onSubmit={sendChatMessage} className="meeting-chat-form" style={{ padding: '0.75rem', borderTop: '1px solid #1E293B', display: 'flex', gap: '0.5rem', flexShrink: 0, minHeight: 0, alignItems: 'center' }}>
              {/* Phase C2b (10), whisper to one person instead of everyone. */}
              <select
                value={whisperRecipient}
                onChange={(e) => setWhisperRecipient(e.target.value)}
                disabled={(!canSendChat || (isChatLocked && !canModerate))}
                aria-label={t('room.send_to_everyone_or_whisper')}
                title={t('room.send_to_everyone_or_whisper_2')}
                style={{ height: '40px', fontSize: '0.72rem', fontWeight: 700, backgroundColor: '#1E293B', color: '#F1F5F9', border: '1px solid #334155', borderRadius: '10px', cursor: 'pointer', width: '68px', maxWidth: '68px', flexShrink: 0, padding: '0 0.2rem' }}
              >
                <option value="everyone" style={{ color: 'black' }}>{t('room.everyone')}</option>
                {participants.filter(p => (p.userId || p.id) !== myKey).map(p => (
                  <option key={p.userId || p.id} value={p.userId || p.id} style={{ color: 'black' }}>Whisper: {p.name}</option>
                ))}
              </select>
              <span style={{ position: 'relative', flexShrink: 0 }}>
                <button
                  type="button"
                  aria-label="More chat options"
                  aria-expanded={showChatPlus}
                  onClick={() => { setShowChatPlus(open => !open); setShowChatEmoji(false); }}
                  style={{ background: showChatPlus ? 'rgba(250,189,2,0.18)' : '#1E293B', border: '1px solid #334155', borderRadius: '50%', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FDE68A', cursor: 'pointer', transform: showChatPlus ? 'rotate(45deg)' : 'none', transition: 'transform 0.18s ease' }}
                >
                  <Plus size={20} />
                </button>
                {showChatPlus && (
                  <span style={{
                    position: 'absolute', bottom: '48px', left: 0, zIndex: 15000,
                    display: 'flex', flexDirection: 'column', width: 'min(210px, calc(100vw - 32px))', maxHeight: 'calc(100dvh - 180px)', overflowY: 'auto',
                    padding: '6px', borderRadius: '16px',
                    backgroundColor: '#0F172A', border: '1px solid #334155',
                    boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
                  }}>
                    <button
                      type="button"
                      aria-label="Emoji picker"
                      aria-expanded={showChatEmoji}
                      onClick={() => setShowChatEmoji(open => !open)}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', width: '100%', minHeight: '40px', padding: '0.5rem 0.7rem', borderRadius: '10px', background: 'transparent', border: 'none', color: '#F1F5F9', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}
                    >
                      <Smile size={19} aria-hidden="true" /> Emoji
                    </button>
                    {showChatEmoji && (
                      <span style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '2px', padding: '4px 2px 8px' }}>
                        {['😀','😂','😍','🙏','👏','👍','❤️','🔥','🎉','😮','😢','🤔','👀','💯','🙌','😴','🤝','✨','📌','✅','❌','⏰','📚','🎤'].map(emoji => (
                          <button
                            key={emoji}
                            type="button"
                            aria-label={`Insert ${emoji}`}
                            onClick={() => setChatInput(prev => prev + emoji)}
                            style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer', minHeight: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px' }}
                          >
                            {emoji}
                          </button>
                        ))}
                      </span>
                    )}
                    <label
                      title={t('room.share_a_file_up_to')}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', width: '100%', minHeight: '40px', padding: '0.5rem 0.7rem', borderRadius: '10px', color: '#F1F5F9', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer', boxSizing: 'border-box' }}
                    >
                      <Paperclip size={19} aria-hidden="true" /> Share a file
                      <input type="file" onChange={(e) => { handleAttachFile(e); setShowChatPlus(false); }} style={{ display: 'none' }} />
                    </label>
                    <VoiceNoteButton meetingId={meetingId} disabled={(!canSendChat || (isChatLocked && !canModerate))} onSent={(note) => { setVoiceNotes(prev => [...prev, note]); setShowChatPlus(false); }} />
                  </span>
                )}
              </span>
              <input 
                type="text" 
                placeholder={slowModeWait > 0 && isChatSlowMode && !canModerate ? t('room.slow_mode_wait', { v1: slowModeWait }) : isChatLocked && !canModerate ? "Chat is disabled by the host." : whisperRecipient !== 'everyone' ? t('room.whisper_privately_to', { v1: (participants.find(p => (p.userId || p.id) === whisperRecipient)?.name) || 'that person' }) : "Send message to everyone..."} 
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                disabled={(!canSendChat || (isChatLocked && !canModerate))}
                style={{
                  flex: '1 1 0',
                  minWidth: 0,
                  padding: '0.65rem 0.85rem',
                  height: '40px', boxSizing: 'border-box',
                  borderRadius: '999px',
                  backgroundColor: (!canSendChat || (isChatLocked && !canModerate)) ? '#1E293B' : '#090D16',
                  border: '1px solid #334155',
                  color: 'white',
                  fontSize: '0.85rem',
                  cursor: (!canSendChat || (isChatLocked && !canModerate)) ? 'not-allowed' : 'text'
                }}
              />
              <button 
                type="submit" 
                disabled={(!canSendChat || (isChatLocked && !canModerate))}
                style={{
                  background: (!canSendChat || (isChatLocked && !canModerate)) ? '#475569' : 'var(--color-primary)',
                  border: 'none',
                  borderRadius: '4px',
                  width: '34px',
                  height: '34px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  cursor: (!canSendChat || (isChatLocked && !canModerate)) ? 'not-allowed' : 'pointer',
                  opacity: (!canSendChat || (isChatLocked && !canModerate)) ? 0.6 : 1,
                  flexShrink: 0
                }}
              >
                <SendHorizontal size={16} />
              </button>
            </form>
            )}
          </div>
        )}

        {/* Live Interview Mode: interviewer dashboard. Only ever
            rendered for interviewers; the candidate never sees notes,
            scores or the flags feed. */}
        {activePanel === 'interview' && interview && isInterviewViewer && (
          <div className="meeting-side-panel" style={{
            width: '360px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '0.6rem 0.75rem 0' }}>
              <button onClick={() => setActivePanel('none')} className="panel-close-btn" aria-label={t('room.close_panel')}><X size={16} /></button>
            </div>
            <div style={{ flex: 1, minHeight: 0, padding: '0 1rem 1rem', display: 'flex', flexDirection: 'column' }}>
              <InterviewPanel
                interviewId={interview.interviewId}
                interviewTitle={meetingTitle}
                meetingId={meetingId}
                myRole={isInterviewLead ? 'lead' : 'interviewer'}
                myId={interviewMyId}
                myName={currentUser?.name || ''}
                token={interview.token}
                candidateName={interview.candidateName}
                candidateRowId={interviewCandidateRowId}
                candidateStatus={interviewCandidateStatus}
                candidateVideoOn={interviewCandidateVideoOn}
                candidateAudioOn={interviewCandidateAudioOn}
                connectionQuality={interviewCandidateConnection}
                events={interviewFlags}
                isPaused={interviewPaused}
                candidateInWaiting={interviewSentToWaiting}
                isRecordingCandidate={interviewRecordingOn}
                recordingSeconds={interviewRecordingSeconds}
                codeOpen={interviewCodeOpen}
                codeValue={interviewCode}
                codeOutput={interviewCodeOutput}
                currentQuestion={interviewCurrentQuestion}
                onPause={interviewPause}
                onEnd={interviewEnd}
                onSendToWaiting={interviewSendToWaiting}
                onMuteCandidate={interviewMuteCandidate}
                onStartCandidateRecording={startInterviewRecording}
                onStopCandidateRecording={stopInterviewRecording}
                transcriptLines={transcripts}
                onAskQuestion={interviewAskQuestion}
                onCodeChange={interviewCodeChange}
                onToggleCode={interviewToggleCode}
                onRunCode={interviewRunCode}
                onSendWaitingMessage={interviewSendWaitingMessage}
                screenshotProtectionOn={interviewScreenshotOn}
                onScreenshotProtectionChange={interviewSetScreenshotProtection}
              />
              {interviewRecordingError && (
                <span style={{ fontSize: '0.8rem', color: '#FCA5A5', marginTop: '0.5rem' }}>{interviewRecordingError}</span>
              )}
              {interviewRecordingPath && (
                <span style={{ fontSize: '0.8rem', color: '#86EFAC', marginTop: '0.5rem' }}>{t('interview.recording_saved')}</span>
              )}
            </div>
          </div>
        )}
        {activePanel === 'broadcast' && canControlStage && (
          <div className="meeting-side-panel" style={{
            width: '360px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.6rem 0.75rem 0' }}>
              <span style={{ fontSize: '0.95rem', fontWeight: 900, color: 'white' }}>Broadcast</span>
              <button onClick={() => setActivePanel('none')} className="panel-close-btn" aria-label={t('room.close_panel')}><X size={16} /></button>
            </div>
            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0.75rem 1rem 1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {isAdmin && (
                <LiveStreamPanel
                  meetingId={meetingId}
                  roomSlug={getMeetingRoomSlug(meetingId)}
                  onStreamingChange={handleStreamingChange}
                  onPlatformSelect={(p) => {
                    if (p === 'tiktok') setStageOrientationAndBroadcast('portrait');
                    else if (p === 'youtube' || p === 'facebook' || p === 'x') setStageOrientationAndBroadcast('landscape');
                  }}
                />
              )}
              {isAdmin && <TipPanel meetingId={meetingId} tipperName={currentUser?.name || 'Guest'} />}
              <div style={{ borderTop: '1px solid #1E293B', paddingTop: '0.9rem' }}>
                <div style={{ fontSize: '0.85rem', fontWeight: 900, color: 'white', marginBottom: '0.35rem' }}>Broadcast stage</div>
                <p style={{ margin: '0 0 0.7rem', fontSize: '0.8rem', color: '#B6C2D6', lineHeight: 1.45 }}>
                  One stage for every platform. Portrait for TikTok, landscape for YouTube and Facebook.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setStageOpen(true)}
                  style={{ flex: 1, minHeight: '48px', borderRadius: '10px', border: 'none', background: 'linear-gradient(90deg, #B8860B, #FABD02)', color: '#1A1202', fontWeight: 900, fontSize: '0.9rem', cursor: 'pointer' }}
                >
                  Open stage
                </button>
                <button
                  type="button"
                  onClick={toggleStagePanic}
                  style={{ minHeight: '48px', padding: '0 1rem', borderRadius: '10px', border: 'none', backgroundColor: stagePanic ? '#059669' : '#DC2626', color: 'white', fontWeight: 900, fontSize: '0.9rem', cursor: 'pointer' }}
                >
                  {stagePanic ? 'Back live' : 'Panic'}
                </button>
              </div>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#B6C2D6', lineHeight: 1.45 }}>
                Only on-stage people stream.
              </p>

              {/* Square icon tiles for broadcast tools (Suku live test
                  2026-12-11): icon on top, short label under, gold
                  when active, generous tap targets. */}
              <div className="broadcast-tool-grid" role="group" aria-label="Broadcast tools">
                <button type="button" className={`broadcast-tool-tile${stagePanic ? '' : ' tile-active'}`}
                  onClick={() => document.getElementById('broadcast-scene-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  aria-label="Scenes">
                  <Clapperboard size={24} /><span>Scenes</span>
                </button>
                <button type="button" className={`broadcast-tool-tile${luckyDraw.spinning ? ' tile-active' : ''}`}
                  onClick={runLuckyDraw} disabled={luckyDraw.spinning} aria-label="Spin the lucky draw">
                  <Trophy size={24} /><span>{luckyDraw.spinning ? 'Spinning' : 'Lucky draw'}</span>
                </button>
                <button type="button" className={`broadcast-tool-tile${applauseLevel > 0 ? ' tile-active' : ''}`}
                  onClick={() => triggerToast('Live audience energy.')}
                  aria-label="Applause meter">
                  <PartyPopper size={24} /><span>Applause{applauseLevel > 0 ? ` ${applauseLevel}` : ''}</span>
                </button>
                <button type="button" className="broadcast-tool-tile"
                  onClick={() => document.getElementById('broadcast-onstage-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  aria-label="Bring people on stage">
                  <Users size={24} /><span>On stage</span>
                </button>
                <button type="button" className={`broadcast-tool-tile${stageBanner ? ' tile-active' : ''}`}
                  onClick={() => document.getElementById('broadcast-banner-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  aria-label="Announcement banner">
                  <Megaphone size={24} /><span>Banner</span>
                </button>
                <button type="button" className="broadcast-tool-tile"
                  onClick={() => document.getElementById('broadcast-checklist-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  aria-label="Go-live checklist">
                  <ListChecks size={24} /><span>Checklist</span>
                </button>
                <button type="button" className={`broadcast-tool-tile${stageWatermark ? ' tile-active' : ''}`}
                  onClick={toggleStageWatermark} aria-pressed={stageWatermark} aria-label="Name watermark">
                  <Droplets size={24} /><span>Watermark</span>
                </button>
                <button type="button" className={`broadcast-tool-tile tile-danger${stagePanic ? ' tile-active' : ''}`}
                  onClick={toggleStagePanic}
                  aria-pressed={stagePanic} aria-label={stagePanic ? 'Back live' : 'Panic, cut to standby'}>
                  <Siren size={24} /><span>{stagePanic ? 'Back live' : 'Panic'}</span>
                </button>
              </div>

              <div>
                <div id="broadcast-scene-section" style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>SCENE</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {([['intro', 'Intro'], ['speaker', 'Speaker'], ['slides', 'Slides'], ['break', 'Break'], ['closing', 'Closing']] as const).map(([scene, label]) => (
                    <button
                      key={scene}
                      type="button"
                      onClick={() => setStageSceneAndBroadcast(scene)}
                      aria-pressed={stageScene === scene && !stagePanic}
                      style={{
                        padding: '0.45rem 0.8rem', borderRadius: '999px', minHeight: '40px',
                        border: stageScene === scene && !stagePanic ? '1px solid var(--color-accent)' : '1px solid #334155',
                        backgroundColor: stageScene === scene && !stagePanic ? 'rgba(250,189,2,0.14)' : '#1E293B',
                        color: stageScene === scene && !stagePanic ? '#FDE68A' : '#E2E8F0',
                        fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>STAGE SHAPE</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {([['portrait', 'Portrait 9:16'], ['landscape', 'Landscape 16:9'], ['auto', 'Automatic']] as const).map(([shape, label]) => (
                    <button
                      key={shape}
                      type="button"
                      onClick={() => setStageOrientationAndBroadcast(shape)}
                      aria-pressed={stageOrientation === shape}
                      style={{
                        padding: '0.45rem 0.8rem', borderRadius: '999px', minHeight: '40px',
                        border: stageOrientation === shape ? '1px solid var(--color-accent)' : '1px solid #334155',
                        backgroundColor: stageOrientation === shape ? 'rgba(250,189,2,0.14)' : '#1E293B',
                        color: stageOrientation === shape ? '#FDE68A' : '#E2E8F0',
                        fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p style={{ margin: '0.45rem 0 0', fontSize: '0.8rem', color: '#B6C2D6', lineHeight: 1.45 }}>
                  Platform choice sets the shape, you can override any time.
                </p>
              </div>

              <ApplauseMeter level={applauseLevel} />

              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>LUCKY DRAW</div>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'stretch' }}>
                  <button
                    type="button"
                    onClick={runLuckyDraw}
                    disabled={luckyDraw.spinning}
                    style={{ flex: 1, minHeight: '46px', borderRadius: '10px', border: 'none', background: 'linear-gradient(90deg, #B8860B, #FABD02)', color: '#1A1202', fontWeight: 900, fontSize: '0.88rem', cursor: luckyDraw.spinning ? 'wait' : 'pointer', opacity: luckyDraw.spinning ? 0.65 : 1 }}
                  >
                    {luckyDraw.spinning ? `Spinning: ${luckyDraw.current}` : 'Spin the lucky draw'}
                  </button>
                  {(luckyDraw.winner || luckyDraw.spinning) && (
                    <button type="button" onClick={clearLuckyDraw} style={{ padding: '0 0.8rem', borderRadius: '10px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#E2E8F0', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}>
                      Clear
                    </button>
                  )}
                </div>
                <p style={{ margin: '0.45rem 0 0', fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  {luckyDraw.winner && !luckyDraw.spinning
                    ? `Winner: ${luckyDraw.winner}. Announced to the whole room and on stage.`
                    : `A fair random pick from the ${participants.length} participant${participants.length === 1 ? '' : 's'} in the meeting now. The winner is announced to the whole room and on stage.`}
                </p>
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'white' }}>Name watermark</span>
                  <button
                    type="button"
                    onClick={toggleStageWatermark}
                    aria-pressed={stageWatermark}
                    style={{ padding: '0.4rem 0.85rem', borderRadius: '999px', minHeight: '38px', border: stageWatermark ? '1px solid var(--color-accent)' : '1px solid #334155', backgroundColor: stageWatermark ? 'rgba(250,189,2,0.16)' : '#1E293B', color: stageWatermark ? '#FDE68A' : '#E2E8F0', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {stageWatermark ? 'On' : 'Off'}
                  </button>
                </div>
                <p style={{ margin: '0.4rem 0 0', fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Your name shows faintly across the broadcast stage and shared content, so a leaked capture carries its source.
                </p>
              </div>

              <div>
                <div id="broadcast-onstage-section" style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>ON STAGE, ONE TAP</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.45rem 0.6rem', borderRadius: '10px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid #1E293B' }}>
                    <span style={{ flex: 1, minWidth: 0, color: 'white', fontSize: '0.85rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>You{isAdmin ? ' (Host)' : ''}</span>
                    <button
                      type="button"
                      onClick={() => toggleOnStage('self')}
                      style={{ padding: '0.4rem 0.75rem', borderRadius: '999px', border: 'none', minHeight: '38px', backgroundColor: stageKeys.includes('self') ? '#DC2626' : '#059669', color: 'white', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                    >
                      {stageKeys.includes('self') ? 'Remove' : 'Bring on'}
                    </button>
                  </div>
                  {participants.map(participant => {
                    const key = participant.userId || participant.id;
                    const onStage = stageKeys.includes(key);
                    return (
                      <div key={participant.id} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.45rem 0.6rem', borderRadius: '10px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid #1E293B' }}>
                        <span style={{ flex: 1, minWidth: 0, color: 'white', fontSize: '0.85rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {participant.name}{participant.isMuted ? ' (muted)' : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleOnStage(key)}
                          style={{ padding: '0.4rem 0.7rem', borderRadius: '999px', border: 'none', minHeight: '38px', backgroundColor: onStage ? '#DC2626' : '#059669', color: 'white', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                        >
                          {onStage ? 'Remove' : 'Bring on'}
                        </button>
                        {canModerate && !participant.isMuted && (
                          <button
                            type="button"
                            aria-label={`Mute ${participant.name}`}
                            title="Mute instantly"
                            onClick={async () => {
                              try { await giinApi.controlMeeting(meetingId, 'mute-participant', { targetUserId: participant.userId || undefined, targetRowId: participant.id }); }
                              catch (err: any) { triggerToast(err?.message || 'Could not mute, please try again.'); }
                            }}
                            style={{ padding: '0.4rem 0.55rem', borderRadius: '999px', border: '1px solid rgba(239,68,68,0.5)', minHeight: '38px', backgroundColor: 'rgba(239,68,68,0.12)', color: '#FCA5A5', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                          >
                            Mute
                          </button>
                        )}
                        {canModerate && (
                          <button
                            type="button"
                            aria-label={`Remove ${participant.name} from meeting`}
                            title="Remove from meeting"
                            onClick={async () => {
                              if (!confirm(`Remove ${participant.name} from the meeting?`)) return;
                              try {
                                cleanupPeer(key);
                                setParticipants(prev => prev.filter(x => x.id !== participant.id));
                                if (onStage) toggleOnStage(key);
                                await giinApi.controlMeeting(meetingId, 'remove-participant', { targetUserId: participant.userId || undefined, targetRowId: participant.id });
                              } catch (err: any) { triggerToast(err?.message || 'Could not remove, please try again.'); }
                            }}
                            style={{ padding: '0.4rem 0.55rem', borderRadius: '999px', border: 'none', minHeight: '38px', backgroundColor: '#7F1D1D', color: '#FECACA', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                          >
                            Kick
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {participants.length === 0 && (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>No guests yet.</span>
                  )}
                </div>
                {canModerate && (
                  <button
                    type="button"
                    onClick={() => void handleMuteAll()}
                    style={{ marginTop: '0.5rem', width: '100%', minHeight: '42px', borderRadius: '10px', border: '1px solid rgba(239,68,68,0.5)', backgroundColor: 'rgba(239,68,68,0.12)', color: '#FCA5A5', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer' }}
                  >
                    Mute everyone instantly
                  </button>
                )}
              </div>

              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>SCREEN SHARE ON STREAM</div>
                {isScreenSharing ? (
                  <span style={{ fontSize: '0.82rem', color: '#86EFAC' }}>You are sharing.</span>
                ) : Object.keys(remoteScreenStreams).length > 0 ? (
                  stageShareApproved ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ flex: 1, fontSize: '0.82rem', color: '#86EFAC' }}>Share approved.</span>
                      <button type="button" onClick={() => { setStageShareApproved(false); broadcastStageState({ shareApproved: false }); }} style={{ padding: '0.4rem 0.7rem', borderRadius: '999px', border: 'none', minHeight: '38px', backgroundColor: '#DC2626', color: 'white', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>Revoke</button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ flex: 1, fontSize: '0.82rem', color: '#FDE68A' }}>Guest sharing. Approve to stream.</span>
                      <button type="button" onClick={() => { setStageShareApproved(true); broadcastStageState({ shareApproved: true }); setStageSceneAndBroadcast('slides'); }} style={{ padding: '0.4rem 0.7rem', borderRadius: '999px', border: 'none', minHeight: '38px', backgroundColor: '#059669', color: 'white', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>Approve</button>
                    </div>
                  )
                ) : (
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Nobody sharing.</span>
                )}
              </div>

              <div>
                <div id="broadcast-banner-section" style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>ANNOUNCEMENT BANNER</div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <input
                    type="text"
                    value={stageBannerDraft}
                    onChange={(e) => setStageBannerDraft(e.target.value)}
                    placeholder="Example: Questions open, ask in chat"
                    aria-label="Announcement banner text"
                    style={{ flex: 1, minWidth: 0, padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F1F5F9', fontSize: '0.85rem' }}
                  />
                  <button type="button" onClick={() => { setStageBanner(stageBannerDraft.trim()); broadcastStageState({ banner: stageBannerDraft.trim() }); }} style={{ padding: '0.5rem 0.85rem', borderRadius: '8px', border: 'none', minHeight: '42px', backgroundColor: 'var(--color-accent)', color: '#000', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}>Show</button>
                  {stageBanner && (
                    <button type="button" onClick={() => { setStageBanner(''); setStageBannerDraft(''); broadcastStageState({ banner: '' }); }} style={{ padding: '0.5rem 0.7rem', borderRadius: '8px', border: '1px solid #334155', minHeight: '42px', backgroundColor: '#1E293B', color: '#E2E8F0', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}>Clear</button>
                  )}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>SHOW A CHAT COMMENT BIG</div>
                {featuredComment && (
                  <button type="button" onClick={() => { setFeaturedComment(null); broadcastStageState({ featuredComment: null }); }} style={{ marginBottom: '0.45rem', padding: '0.4rem 0.7rem', borderRadius: '999px', border: '1px solid #334155', minHeight: '38px', backgroundColor: '#1E293B', color: '#E2E8F0', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                    Hide featured comment
                  </button>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  {messages.slice(-8).reverse().map((m, idx) => (
                    <button
                      key={m.id || `feat-${idx}`}
                      type="button"
                      onClick={() => { const fc = { author: m.sender, text: maskBadWords(m.text) }; setFeaturedComment(fc); broadcastStageState({ featuredComment: fc }); }}
                      style={{ textAlign: 'left', padding: '0.5rem 0.65rem', borderRadius: '10px', border: '1px solid #1E293B', backgroundColor: 'rgba(255,255,255,0.03)', color: '#E2E8F0', fontSize: '0.8rem', cursor: 'pointer', minHeight: '40px' }}
                    >
                      <span style={{ color: '#FDE68A', fontWeight: 700 }}>{m.sender}: </span>{maskBadWords(m.text)}
                    </button>
                  ))}
                  {messages.length === 0 && <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Tap a comment to feature it.</span>}
                </div>
              </div>

              {isAdmin && participants.length > 0 && (
                <div>
                  <div style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>DELEGATE CONTROL TO GUESTS</div>
                  <p style={{ margin: '0 0 0.5rem', fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                    Give a guest specific jobs. Each permission is separate and you can take it back instantly. You always keep full control, panic, mute and remove always work.
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {participants.map(participant => {
                      const key = participant.userId || participant.id;
                      const d = delegations[key] || { qa: false, chat: false, polls: false, reactions: false, stage: false };
                      return (
                        <div key={participant.id} style={{ padding: '0.55rem 0.65rem', borderRadius: '10px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid #1E293B' }}>
                          <div style={{ color: 'white', fontSize: '0.85rem', fontWeight: 700, marginBottom: '0.4rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{participant.name}</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                            {([['qa', 'Q and A'], ['chat', 'Chat'], ['polls', 'Polls'], ['reactions', 'Reactions'], ['stage', 'Stage']] as const).map(([field, label]) => (
                              <button
                                key={field}
                                type="button"
                                aria-pressed={d[field]}
                                onClick={() => setDelegation(key, field, !d[field])}
                                style={{
                                  padding: '0.35rem 0.65rem', borderRadius: '999px', minHeight: '36px',
                                  border: d[field] ? '1px solid var(--color-accent)' : '1px solid #334155',
                                  backgroundColor: d[field] ? 'rgba(250,189,2,0.16)' : '#1E293B',
                                  color: d[field] ? '#FDE68A' : '#CBD5E1',
                                  fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                                }}
                              >
                                {label}{d[field] ? ' on' : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div id="broadcast-checklist-section" style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', marginBottom: '0.45rem' }}>GO-LIVE CHECKLIST</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.82rem', color: '#E2E8F0' }}>
                  <span>{isVideoOn ? '✅' : '⬜'} Camera on and framed portrait</span>
                  <span>{!isMuted ? '✅' : '⬜'} Microphone live</span>
                  <span>{stageKeys.length > 0 ? '✅' : '⬜'} At least one person on stage ({stageKeys.length} now)</span>
                  <span>{stageBanner ? '✅' : '⬜'} Announcement banner set</span>
                  <span>✅ Name titles, logo and LIVE badge on stage</span>
                  <span>✅ Chat bad-word filter on, delete control ready</span>
                  <TableDownloadMenu
                    label="Download attendance list"
                    getData={() => attendanceExportData(meetingTitle, `giinmeet-attendance-${meetingId.slice(0, 8)}`, readClassroomAttendance())}
                    onEmpty={() => triggerToast('No attendance yet.')}
                  />
                  <span style={{ color: '#FDE68A', lineHeight: 1.45 }}>No copyrighted music. Panic ready.</span>
                </div>
              </div>
            </div>
          </div>
        )}
        {activePanel === 'greenroom' && (
          <div className="meeting-side-panel" style={{
            width: '360px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '0.6rem 0.75rem 0' }}>
              <button onClick={() => setActivePanel('none')} className="panel-close-btn" aria-label={t('room.close_panel')}><X size={16} /></button>
            </div>
            <div style={{ flex: 1, minHeight: 0, padding: '0 1rem 1rem', display: 'flex', flexDirection: 'column' }}>
              <GreenRoomPanel
                meetingTitle={meetingTitle}
                isHost={isAdmin || canAdmit}
                enabled={greenRoom.enabled}
                live={greenRoom.live}
                configured={greenRoom.configured}
                isVideoOn={isVideoOn}
                isMuted={isMuted}
                backstage={participants.map((p) => ({ name: p.name, role: displayRoleLabel(p.role) }))}
                waitingCount={waitingList.length}
                onToggleEnabled={handleGreenRoomToggle}
                onGoLive={handleGreenRoomGoLive}
              />
            </div>
          </div>
        )}
        {activePanel === 'participants' && (
          <div className="meeting-side-panel" style={{
            width: '300px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div className="flex-between" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #1E293B' }}>
              <h4 style={{ color: 'white', fontFamily: 'var(--font-heading)' }}>Participants ({liveParticipants.length + 1}{roomCapacity ? ` / ${roomCapacity}` : ''})</h4>
              <button 
                onClick={() => setActivePanel('none')}
                className="panel-close-btn" aria-label={t('room.close_panel')}
              >
                &times;
              </button>
            </div>

            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Phase C2b (6), breakout self-select: anyone in a live
                  breakout session picks their own room here. The host
                  can still move people, and a refresh lands each person
                  back in the room they chose. */}
              {breakoutTimeRemaining !== null && (
                <div style={{ padding: '0.75rem', border: '1px solid var(--color-accent)', borderRadius: '8px', backgroundColor: 'rgba(250, 189, 2, 0.05)' }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white' }}>{t('room.breakout_rooms_choose_your_room')}</div>
                  <p style={{ margin: '0.3rem 0 0.6rem', fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                    You are in {breakoutRoom ? `Room ${breakoutRoom}` : 'the main room'}. Pick a room to move yourself.
                  </p>
                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                    <button
                      onClick={() => handleSelfSelectRoom(null)}
                      style={{ padding: '4px 8px', fontSize: '0.75rem', borderRadius: '4px', border: 'none', backgroundColor: breakoutRoom === null ? 'var(--color-accent)' : 'rgba(255,255,255,0.1)', color: breakoutRoom === null ? 'black' : 'white', cursor: 'pointer', fontWeight: 600 }}
                    >
                      {t('room.main_room')}
                    </button>
                    {Array.from({ length: breakoutRoomsCount }).map((_, idx) => {
                      const rNum = idx + 1;
                      return (
                        <button
                          key={rNum}
                          onClick={() => handleSelfSelectRoom(rNum)}
                          style={{ padding: '4px 8px', fontSize: '0.75rem', borderRadius: '4px', border: 'none', backgroundColor: breakoutRoom === rNum ? 'var(--color-accent)' : 'rgba(255,255,255,0.1)', color: breakoutRoom === rNum ? 'black' : 'white', cursor: 'pointer', fontWeight: 600 }}
                        >
                          Room {rNum}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {/* Parity Wave D (New 7): Classroom mode switch, host/teacher only. */}
              {isAdmin && (
                <div style={{ marginBottom: '1rem' }}>
                  <button
                    type="button"
                    onClick={() => setClassroomMode((v) => !v)}
                    className={classroomMode ? 'premium-btn premium-btn-primary' : 'premium-btn premium-btn-secondary'}
                    style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    <GraduationCap size={15} /> {t('classroom.title')} {classroomMode ? t('classroom.marked_auto') : ''}
                  </button>
                </div>
              )}
              {classroomMode && isAdmin && (
                <ClassroomModePanel
                  meetingTitle={meetingTitle}
                  className=""
                  attendance={readClassroomAttendance()}
                  handRaises={sortHandRaiseQueue(handRaises)}
                  participants={participants.map((pt) => ({ key: pt.userId || pt.id, name: pt.name }))}
                  spotlightKey={spotlightKey}
                  waiting={waitingList.map((w: any) => ({ id: w.id, name: w.name || 'Guest' }))}
                  onMuteAll={() => void handleMuteAll()}
                  onAdmitAll={() => void handleAdmitAll()}
                  onAdmitOne={(id) => void handleAdmitParticipant(id, 'Admitted')}
                  onCallOnNext={callOnNext}
                  onLowerHand={lowerHand}
                  onSpotlight={(key) => setHostSpotlight(key)}
                  onClearSpotlight={() => setHostSpotlight(null)}
                  onSaveAttendance={async () => { await sendAttendanceReport(); }}
                  onOpenAssignments={() => setShowRoomAssignments(true)}
                  onClose={() => setClassroomMode(false)}
                />
              )}
              {showRoomAssignments && (
                <div className="solid-mode-panel" style={{ position: 'fixed', top: '60px', bottom: '78px', left: 0, right: 0, zIndex: 500, overflowY: 'auto' }}>
                  <AssignmentsPanel onClose={() => setShowRoomAssignments(false)} />
                </div>
              )}
              {/* Speaker Queue (Handraises) */}
              {handRaises.length > 0 && (
                <div style={{
                  padding: '0.75rem',
                  border: '1px solid var(--color-accent)',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(250, 189, 2, 0.05)',
                  marginBottom: '1rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem'
                }}>
                  <div className="flex-between">
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-accent)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      🙋 Speaker Queue ({handRaises.length})
                    </span>
                    {isAdmin && (
                      <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <button
                          onClick={callOnNext}
                          style={{ border: 'none', background: 'var(--color-accent)', color: 'black', fontSize: '0.7rem', cursor: 'pointer', fontWeight: 700, padding: '3px 8px', borderRadius: '4px', boxShadow: '0 2px 8px rgba(250,189,2,0.35)' }}
                        >
                          {t('room.call_on_next')}
                        </button>
                        <button 
                          onClick={clearAllHands}
                          style={{ border: 'none', background: 'none', color: '#EF4444', fontSize: '0.7rem', cursor: 'pointer', fontWeight: 600 }}
                        >
                          {t('room.lower_all')}
                        </button>
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {sortHandRaiseQueue(handRaises).map((hr, index) => {
                      const waitingSecs = Math.floor((Date.now() - hr.timestamp) / 1000);
                      const waitingText = waitingSecs < 60 ? `${waitingSecs}s` : `${Math.floor(waitingSecs / 60)}m`;
                      
                      return (
                        <div key={hr.userId} className="flex-between" style={{
                          padding: '0.45rem 0.6rem',
                          borderRadius: '4px',
                          backgroundColor: 'rgba(255, 255, 255, 0.04)',
                          borderLeft: '3px solid var(--color-accent)'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-accent)', minWidth: '16px' }}>
                              #{index + 1}
                            </span>
                            <span style={{ width: '24px', height: '24px', borderRadius: '50%', backgroundColor: 'rgba(250,189,2,0.15)', border: '1px solid var(--color-accent)', color: 'var(--color-accent)', fontSize: '0.6rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              {getParticipantInitials(hr.name)}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.85rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {hr.name}
                              </div>
                              {hr.reason && (
                                <div style={{ fontSize: '0.7rem', color: 'var(--color-secondary)', fontStyle: 'italic' }}>
                                  {hr.reason}
                                </div>
                              )}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                              {waitingText}
                            </span>
                            {isAdmin && (
                              <button 
                                onClick={() => lowerHand(hr.userId)}
                                style={{
                                  border: 'none',
                                  background: 'rgba(239, 68, 68, 0.15)',
                                  color: '#EF4444',
                                  padding: '2px 6px',
                                  borderRadius: '3px',
                                  fontSize: '0.65rem',
                                  cursor: 'pointer',
                                  fontWeight: 600
                                }}
                              >
                                {t('room.lower')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {/* Host */}
              <div className="flex-between">
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }}
                  onClick={() => setProfileParticipant({
                    id: myParticipantRowId || myKey,
                    userId: currentUser?.id,
                    name: currentUser?.name || t('room.you'),
                    avatar: getParticipantInitials(currentUser?.name || 'You'),
                    role: isAdmin ? 'Host' : isCoHost ? 'CoHost' : isModerator ? 'Moderator' : 'Participant',
                    isMuted,
                    isSpeaking,
                    isVideoOn,
                    avatarBg: 'var(--color-accent)',
                  })}
                  title={t('memberprof.profile')}
                >
                  <div style={{ width: '36px', height: '36px', borderRadius: '50%', overflow: 'hidden', backgroundColor: '#0A2456', border: '2px solid #FABD02', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.85rem', flexShrink: 0 }}>
                    {currentUser?.avatar_url ? <img src={currentUser.avatar_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : getParticipantInitials(currentUser?.name || 'You')}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.3rem', minWidth: 0 }}>{t('room.you')}{currentUser ? <VerifiedBadge /> : null}<OrgBadge org={orgBadges[myKey] || (myParticipantRowId ? orgBadges[myParticipantRowId] : undefined)} /></div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{isAdmin ? 'Host' : isCoHost ? 'Co-host' : isModerator ? 'Moderator' : 'Guest'}</div>
                  </div>
                </div>
                <div>
                  {isMuted ? <MicOff size={14} color="#EF4444" /> : <Mic size={14} color="#10B981" />}
                </div>
              </div>

              {/* Other participants */}
              {liveParticipants.map(p => (
                <div key={p.id} className="flex-between" style={{ padding: '0.5rem 0', borderBottom: '1px solid rgba(255,255,255,0.02)', flexWrap: 'wrap', rowGap: '0.5rem' }}>
                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: '1 1 140px', cursor: 'pointer' }}
                    onClick={() => setProfileParticipant(p)}
                    title={t('memberprof.profile')}
                  >
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', overflow: 'hidden', backgroundColor: '#0A2456', border: '2px solid #FABD02', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.85rem', color: 'white', flexShrink: 0 }}>
                      {(p.avatarUrl || peerStates[p.userId || p.id]?.avatarUrl) ? <img src={p.avatarUrl || peerStates[p.userId || p.id]?.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : p.avatar}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.9rem', fontWeight: 600, display: 'flex', alignItems: 'center', minWidth: 0 }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>{p.userId ? <VerifiedBadge /> : null}<OrgBadge org={orgBadges[p.userId || p.id]} /></div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{displayRoleLabel(p.role)}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: '100%' }}>
                    {p.isSpeaking && !p.isMuted && <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--color-accent)', animation: 'pulse-ring 2s infinite' }} />}
                    
                    {/* Fix Round 7 (#5): moderation is offered for guest
                        rows too - guests have user_id NULL, so gating on
                        p.userId hid every control from them. Actions that
                        need a signed-in user (Make Admin) still check
                        p.userId individually below. */}
                    {canModerate && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        {isAdmin && p.userId && (
                          <button
                            onClick={() => handleDesignateAdmin(p.userId!)}
                            style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: '0.7rem', color: 'var(--color-accent)', fontWeight: 600, padding: '2px 4px' }}
                            title={t('room.designate_admin')}
                          >
                            {t('room.make_admin')}
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            onClick={async () => {
                              const { error } = await giinApi.setParticipantRole(meetingId, p.id, 'CoHost');
                              if (error) {
                                triggerToast(t('room.could_not_make_a_co', { v1: p.name }));
                              } else {
                                setCoHostKeys(prev => {
                                  const next = new Set(prev);
                                  next.add(p.id);
                                  if (p.userId) next.add(p.userId);
                                  return next;
                                });
                                triggerToast(t('room.is_now_a_co_host', { v1: p.name }));
                              }
                            }}
                            style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: '0.7rem', color: 'var(--color-accent)', fontWeight: 600, padding: '2px 4px' }}
                            title={t('room.make_co_host_can_admit')}
                          >
                            {t('room.make_co_host')}
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            onClick={async () => {
                              const { error } = await giinApi.setParticipantRole(meetingId, p.id, 'Moderator');
                              if (error) {
                                triggerToast(t('room.could_not_make_a_moderator', { v1: p.name }));
                              } else {
                                setModeratorKeys(prev => {
                                  const next = new Set(prev);
                                  next.add(p.id);
                                  if (p.userId) next.add(p.userId);
                                  return next;
                                });
                                triggerToast(t('room.is_now_a_moderator_and', { v1: p.name }));
                              }
                            }}
                            style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: '0.7rem', color: 'var(--color-accent)', fontWeight: 600, padding: '2px 4px' }}
                            title={t('room.make_moderator_can_mute_and')}
                          >
                            {t('room.make_moderator')}
                          </button>
                        )}
                        {isAdmin && (p.role === 'CoHost' || p.role === 'Moderator') && (
                          <button
                            onClick={async () => {
                              const { error } = await giinApi.setParticipantRole(meetingId, p.id, 'Participant');
                              if (error) {
                                triggerToast(t('room.could_not_remove_s_role', { v1: p.name }));
                              } else {
                                setCoHostKeys(prev => {
                                  const next = new Set(prev);
                                  next.delete(p.id);
                                  if (p.userId) next.delete(p.userId);
                                  return next;
                                });
                                setModeratorKeys(prev => {
                                  const next = new Set(prev);
                                  next.delete(p.id);
                                  if (p.userId) next.delete(p.userId);
                                  return next;
                                });
                                triggerToast(t('room.is_a_participant_again', { v1: p.name }));
                              }
                            }}
                            style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: '0.7rem', color: '#FCA5A5', fontWeight: 600, padding: '2px 4px' }}
                            title={t('room.remove_this_persons_co_host')}
                          >
                            {t('room.remove_role')}
                          </button>
                        )}
                        
                        {!p.isMuted && (
                          <button 
                            onClick={async () => {
                              // Fix Round 7 (#3): mute goes through the
                              // host-verified server route. Guests are
                              // targeted by row id - their user_id is NULL.
                              try {
                                await giinApi.controlMeeting(meetingId, 'mute-participant', { targetUserId: p.userId || undefined, targetRowId: p.id });
                              } catch (err: any) {
                                triggerToast(err?.message || t('room.could_not_mute_please_try', { v1: p.name }));
                              }
                            }}
                            style={{
                              border: 'none',
                              background: 'none',
                              cursor: 'pointer',
                              color: '#EF4444',
                              display: 'flex',
                              alignItems: 'center',
                              padding: '4px',
                              borderRadius: '4px'
                            }}
                            title={t('room.mute_participant')}
                          >
                            <MicOff size={13} />
                          </button>
                        )}

                        {canModerate && (isAdmin || (p.role !== 'Admin' && p.role !== 'CoHost' && p.role !== 'Moderator')) && (
                        <button
                          disabled={busyControlKey === p.id}
                          onClick={async () => {
                            if (busyControlKey) return;
                            if (confirm(t('room.are_you_sure_you_want_2', { v1: p.name }))) {
                              // Fix Round 7 (#1 + #3): the kick goes
                              // through the host-verified server route -
                              // the server deletes the row AND broadcasts
                              // the removal with a server marker. The
                              // guest leaves even if the broadcast is
                              // missed (participants poll self-row-gone
                              // check).
                              setBusyControlKey(p.id);
                              try {
                                // Optimistic: the tile goes now, the
                                // server call confirms behind it.
                                cleanupPeer(p.userId || p.id);
                                setParticipants(prev => prev.filter(x => x.id !== p.id));
                                await giinApi.controlMeeting(meetingId, 'remove-participant', { targetUserId: p.userId || undefined, targetRowId: p.id });
                                // Round 9 (9A): the person now shows in
                                // the Removed section below, with Re-invite.
                                loadRemovedParticipants();
                              } catch (err: any) {
                                triggerToast(err?.message || t('room.could_not_remove_from_the', { v1: p.name }));
                              } finally {
                                setBusyControlKey(null);
                              }
                            }
                          }}
                          style={{
                            border: 'none',
                            background: 'rgba(239, 68, 68, 0.1)',
                            cursor: busyControlKey === p.id ? 'wait' : 'pointer',
                            opacity: busyControlKey === p.id ? 0.5 : 1,
                            color: '#EF4444',
                            fontSize: '0.7rem',
                            fontWeight: 600,
                            padding: '3px 6px',
                            borderRadius: '4px'
                          }}
                          title={t('room.remove_participant')}
                        >
                          {t('room.remove')}
                        </button>
                        )}
                        {isAdmin && p.userId && p.userId !== currentUser?.id && (
                          <button
                            onClick={() => handleBlockParticipant(p)}
                            style={{
                              border: 'none',
                              background: 'rgba(239, 68, 68, 0.1)',
                              cursor: 'pointer',
                              color: '#EF4444',
                              fontSize: '0.7rem',
                              fontWeight: 600,
                              padding: '3px 6px',
                              borderRadius: '4px'
                            }}
                            title={t('room.block_this_person_from_your')}
                          >
                            {t('room.block')}
                          </button>
                        )}
                      </div>
                    )}
                    
                    {!isAdmin && (p.isMuted ? <MicOff size={14} color="#EF4444" /> : <Mic size={14} color="#10B981" />)}
                    {isAdmin && p.isMuted && <MicOff size={14} color="#EF4444" style={{ marginLeft: '4px' }} />}
                  </div>
                </div>
              ))}

              {/* Round 9 (9A): removed participants, with a host re-invite. */}
              {isAdmin && removedParticipants.length > 0 && (
                <div style={{ borderTop: '1px solid #1E293B', paddingTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#FCA5A5' }}>Removed ({removedParticipants.length})</span>
                  {removedParticipants.map((rp: any) => (
                    <div key={rp.id} className="flex-between" style={{ flexWrap: 'wrap', rowGap: '0.35rem' }}>
                      <span style={{ fontSize: '0.8rem', color: 'white', fontWeight: 600 }}>{rp.name}</span>
                      <button
                        onClick={async () => {
                          try {
                            await giinApi.admitParticipant(meetingId, rp.id, 'Admitted');
                            triggerToast(t('room.was_invited_back_they_can', { v1: rp.name }));
                            loadRemovedParticipants();
                          } catch (err: any) {
                            triggerToast(err?.message || t('room.could_not_invite_back_please', { v1: rp.name }));
                          }
                        }}
                        style={{ border: 'none', background: 'rgba(16, 185, 129, 0.12)', cursor: 'pointer', color: '#10B981', fontSize: '0.7rem', fontWeight: 600, padding: '3px 8px', borderRadius: '4px' }}
                        title={t('room.invite_this_person_back_into')}
                      >
                        Re-invite
                      </button>
                    </div>
                  ))}
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('room.removed_people_cannot_rejoin_with')}</span>
                </div>
              )}
            </div>
          </div>
        )}
        {/* Parity Wave I: member profile screen inside a meeting. Tap a
            participant to see their profile with role and status; the
            admin actions call the same giinApi paths as the list. */}
        {profileParticipant && (() => {
          const p = profileParticipant;
          const isSelf = p.id === (myParticipantRowId || myKey) || (!!currentUser?.id && p.userId === currentUser.id);
          return (
            <MemberProfilePanel
              contextLabel={meetingTitle}
              memberName={p.name}
              memberAvatarBg={p.avatarBg}
              roleLabel={displayRoleLabel(p.role)}
              isSelf={isSelf}
              statusLines={[
                { label: t('memberprof.role'), value: displayRoleLabel(p.role) },
                { label: t('memberprof.microphone'), value: p.isMuted ? t('memberprof.microphone_muted') : t('memberprof.microphone_live') },
                { label: t('memberprof.speaking'), value: p.isSpeaking ? t('memberprof.yes') : t('memberprof.no') },
              ]}
              onWhisper={isSelf ? undefined : () => { setWhisperRecipient(p.userId || p.id); setActivePanel('chat'); setProfileParticipant(null); }}
              participantMuted={p.isMuted}
              onMuteParticipant={canModerate && !isSelf ? () => handleProfileMute(p) : undefined}
              onSetRole={isAdmin && !isSelf ? (role) => handleProfileSetRole(p, role) : undefined}
              onRemove={canModerate && !isSelf && (isAdmin || (p.role !== 'Admin' && p.role !== 'CoHost' && p.role !== 'Moderator')) ? () => handleProfileRemove(p) : undefined}
              onBlock={isAdmin && p.userId && p.userId !== currentUser?.id ? () => { handleBlockParticipant(p); setProfileParticipant(null); } : undefined}
              busy={profileBusy}
              onClose={() => setProfileParticipant(null)}
            />
          );
        })()}
        {activePanel === 'host-settings' && (isAdmin || canModerate) && (
          <div className="meeting-side-panel" style={{
            width: '300px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div className="flex-between" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #1E293B' }}>
              <h4 style={{ color: 'white', fontFamily: 'var(--font-heading)' }}>{isAdmin ? 'Host Controls' : 'Moderator Controls'}</h4>
              <button 
                onClick={() => setActivePanel('none')}
                className="panel-close-btn" aria-label={t('room.close_panel')}
              >
                &times;
              </button>
            </div>

            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.5rem' }}>
                {([['participants', 'People'], ['chat', 'Chat'], ['broadcast', 'Broadcast'], ['greenroom', 'Stage']] as const).map(([panel, label]) => (
                  <button key={panel} type="button" onClick={() => setActivePanel(panel as any)} style={{ aspectRatio: '1', borderRadius: '10px', border: '1px solid #24365E', backgroundColor: '#16213A', color: '#F8FAFC', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer', padding: '0.25rem' }}>{label}</button>
                ))}
              </div>
              <HostRolesPanel meetingId={meetingId} isHost={!!isAdmin} onToast={(msg) => { setToastMessage(msg); setTimeout(() => setToastMessage(null), 3500); }} />
              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />
              {/* Host-only settings (lock, waiting room, chat, screen share,
                  mute on entry): the toggles call host-only routes, so they
                  stay hidden from co-hosts and moderators. Global Actions
                  and Breakout Rooms below are moderation powers, so every
                  role-holder sees them. */}
              {isAdmin && (<>
              {/* Lock Meeting Toggle */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.lock_meeting')}</span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input 
                      type="checkbox" 
                      checked={isMeetingLocked} 
                      onChange={(e) => handleToggleMeetingLock(e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isMeetingLocked ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: isMeetingLocked ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: isMeetingLocked ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {t('room.prevent_any_new_participants_from')}
                </span>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Phase D (37): media end-to-end encryption toggle.
                  The key is derived in each browser from the meeting
                  passcode, so a meeting with no passcode cannot turn
                  it on. People already in the room must rejoin for
                  their media to be encrypted. */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.encrypted_media')}</span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input
                      type="checkbox"
                      checked={e2eeEnabled}
                      onChange={(e) => handleToggleE2ee(e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: e2eeEnabled ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: e2eeEnabled ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: e2eeEnabled ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {t('room.audio_and_video_encrypted_between')}
                </span>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Phase D (38): regulars who bypass the lobby. */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.regulars_skip_the_lobby')}</span>
                  <button
                    onClick={loadRegulars}
                    style={{ background: 'none', border: '1px solid #1E293B', borderRadius: '6px', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.25rem 0.6rem', fontSize: '0.75rem', fontWeight: 600 }}
                  >
                    {t('room.show_list')}
                  </button>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {t('room.people_you_trust_bypass_the')}
                </span>
                {regulars.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    {regulars.map((r) => (
                      <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <span style={{ fontSize: '0.8rem', color: 'white' }}>{r.name ? `${r.name} (${r.email})` : r.email}</span>
                        <button
                          onClick={async () => { try { await giinApi.removeRegular(r.email); await loadRegulars(); } catch (err: any) { triggerToast(err?.message || 'Could not remove the regular.'); } }}
                          style={{ background: 'none', border: 'none', color: '#FCA5A5', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600 }}
                        >
                          {t('room.remove')}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="email"
                    value={newRegularEmail}
                    onChange={(e) => setNewRegularEmail(e.target.value)}
                    placeholder={t('room.email_of_a_regular')}
                    style={{ flex: 1, minWidth: 0, height: '34px', padding: '0 0.6rem', borderRadius: '6px', border: '1px solid #1E293B', backgroundColor: '#0B0F19', color: 'white', fontSize: '0.8rem' }}
                  />
                  <button
                    onClick={handleAddRegular}
                    disabled={!newRegularEmail.trim()}
                    style={{ background: 'var(--color-accent)', border: 'none', color: '#07090E', cursor: 'pointer', padding: '0 0.75rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 700, height: '34px', opacity: newRegularEmail.trim() ? 1 : 0.5 }}
                  >
                    {t('room.add')}
                  </button>
                </div>
                <input
                  type="text"
                  value={newRegularName}
                  onChange={(e) => setNewRegularName(e.target.value)}
                  maxLength={120}
                  placeholder={t('room.name_optional')}
                  style={{ height: '34px', padding: '0 0.6rem', borderRadius: '6px', border: '1px solid #1E293B', backgroundColor: '#0B0F19', color: 'white', fontSize: '0.8rem' }}
                />
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Toggle Waiting Room */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.waiting_room')}</span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input 
                      type="checkbox" 
                      checked={isWaitingRoomEnabled} 
                      onChange={(e) => handleToggleWaitingRoom(e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isWaitingRoomEnabled ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: isWaitingRoomEnabled ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: isWaitingRoomEnabled ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {t('room.new_participants_must_be_approved')}
                </span>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Feature 67: anti-raid toggle */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>Anti-raid protection</span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input
                      type="checkbox"
                      checked={antiRaidOn}
                      onChange={toggleAntiRaid}
                      aria-label="Anti-raid protection"
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: antiRaidOn ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: antiRaidOn ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: antiRaidOn ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  {antiRaidSpikeUntil > Date.now()
                    ? 'Join spike held. Approve known people.'
                    : 'When on, a sudden spike of new joins (five or more inside 30 seconds) is held in the waiting room for your approval, even with the waiting room off. People already in the meeting stay in.'}
                </span>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Toggle In-Call Chat */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.lock_in_call_chat')}</span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input 
                      type="checkbox" 
                      checked={isChatLocked} 
                      onChange={(e) => handleToggleChatLock(e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isChatLocked ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: isChatLocked ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: isChatLocked ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {t('room.when_locked_only_you_can')}
                </span>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Block Screen Sharing for Guests */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.block_guest_screen_share')}</span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input 
                      type="checkbox" 
                      checked={isScreenShareBlockedForGuests} 
                      onChange={(e) => handleToggleScreenShareBlock(e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isScreenShareBlockedForGuests ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: isScreenShareBlockedForGuests ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: isScreenShareBlockedForGuests ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {t('room.block_guests_from_sharing_their')}
                </span>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Mute on Entry */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.mute_on_entry')}</span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input 
                      type="checkbox" 
                      checked={isMuteOnEntryEnabled} 
                      onChange={(e) => handleToggleMuteOnEntry(e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isMuteOnEntryEnabled ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: isMuteOnEntryEnabled ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: isMuteOnEntryEnabled ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {t('room.mute_new_participants_automatically_when')}
                </span>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />
              </>)}

              {/* Global Audio/Video Actions */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.global_actions')}</span>
                
                <button 
                  onClick={handleMuteAll}
                  className="premium-btn premium-btn-secondary"
                  style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem', padding: '0.5rem' }}
                >
                  <MicOff size={14} style={{ marginRight: '4px' }} />
                  {t('room.mute_all_participants')}
                </button>
 
                <button 
                  onClick={handleDisableVideoAll}
                  className="premium-btn premium-btn-secondary"
                  style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem', padding: '0.5rem' }}
                >
                  <VideoOff size={14} style={{ marginRight: '4px' }} />
                  {t('room.turn_off_all_videos')}
                </button>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Breakout Rooms Management */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white' }}>{t('room.breakout_rooms')}</span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  {t('room.breakout_rooms_work_just_like')}
                </span>
                {breakoutTimeRemaining === null ? (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Rooms:</span>
                      <input 
                        type="number" 
                        min="2" 
                        max="5" 
                        value={breakoutRoomsCount}
                        onChange={(e) => setBreakoutRoomsCount(parseInt(e.target.value) || 2)}
                        className="premium-input"
                        style={{ width: '60px', height: '28px', fontSize: '0.8rem', textAlign: 'center' }}
                      />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Duration:</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <input 
                          type="number" 
                          min="1" 
                          max="60" 
                          value={breakoutDurationMinutes}
                          onChange={(e) => setBreakoutDurationMinutes(parseInt(e.target.value) || 5)}
                          className="premium-input"
                          style={{ width: '60px', height: '28px', fontSize: '0.8rem', textAlign: 'center' }}
                        />
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>min</span>
                      </div>
                    </div>

                    {/* Phase B (20): pre-assign rooms before starting ,
                        the host places each person in a room in advance;
                        anyone left on Auto is dealt round-robin. */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.25rem' }}>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('room.place_people_in_rooms_first')}</span>
                      {participants.filter(p => (p.userId || p.id) !== myKey && p.role !== 'Admin').length === 0 ? (
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('room.no_other_participants_yet_they')}</span>
                      ) : (
                        participants.filter(p => (p.userId || p.id) !== myKey && p.role !== 'Admin').map(p => {
                          const peerKey = p.userId || p.id;
                          const assigned = breakoutAssignments[peerKey];
                          return (
                            <div key={peerKey} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                              <span style={{ fontSize: '0.75rem', color: 'white', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1 1 auto', minWidth: 0 }}>{p.name}</span>
                              <select
                                value={assigned ? String(assigned) : 'auto'}
                                onChange={(e) => setBreakoutAssignments(prev => { const next = { ...prev }; if (e.target.value === 'auto') delete next[peerKey]; else next[peerKey] = parseInt(e.target.value, 10); return next; })}
                                aria-label={t('room.pre_assign_to_a_breakout', { v1: p.name })}
                                style={{ height: '26px', fontSize: '0.75rem', backgroundColor: 'rgba(255,255,255,0.1)', color: 'white', border: '1px solid #1E293B', borderRadius: '4px', cursor: 'pointer' }}
                              >
                                <option value="auto" style={{ color: 'black' }}>{t('room.auto')}</option>
                                {Array.from({ length: breakoutRoomsCount }).map((_, idx) => (
                                  <option key={idx + 1} value={String(idx + 1)} style={{ color: 'black' }}>Room {idx + 1}</option>
                                ))}
                              </select>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <button 
                      onClick={() => handleStartBreakouts(breakoutRoomsCount, breakoutDurationMinutes)}
                      className="premium-btn premium-btn-primary"
                      style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem', padding: '0.5rem', marginTop: '0.25rem' }}
                    >
                      {t('room.start_breakout_rooms')}
                    </button>
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', textAlign: 'center' }}>
                    <span style={{ fontSize: '0.8rem', color: 'var(--color-accent)', fontWeight: 600 }}>
                      {t('room.breakout_rooms_active')}
                    </span>
                    <span style={{ fontSize: '1.25rem', fontWeight: 700, color: breakoutTimeRemaining !== null && breakoutTimeRemaining <= 60 ? '#F87171' : 'white', fontFamily: 'monospace' }}>
                      {Math.floor(breakoutTimeRemaining / 60)}:{(breakoutTimeRemaining % 60).toString().padStart(2, '0')}
                    </span>
                    {breakoutTimeRemaining !== null && breakoutTimeRemaining <= 60 && (
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#F87171' }}>{t('room.ending_soon_wrap_up')}</span>
                    )}
                    
                    {/* Host Join Room Selector */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.5rem' }}>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('room.jump_to_room')}</span>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'center' }}>
                        <button 
                          onClick={() => enterBreakoutRoom(null)}
                          style={{
                            padding: '2px 6px',
                            fontSize: '0.7rem',
                            borderRadius: '4px',
                            border: 'none',
                            backgroundColor: breakoutRoom === null ? 'var(--color-accent)' : 'rgba(255,255,255,0.1)',
                            color: breakoutRoom === null ? 'black' : 'white',
                            cursor: 'pointer'
                          }}
                        >
                          {t('room.main')}
                        </button>
                        {Array.from({ length: breakoutRoomsCount }).map((_, idx) => {
                          const rNum = idx + 1;
                          return (
                            <button 
                              key={rNum}
                              onClick={() => enterBreakoutRoom(rNum)}
                              style={{
                                padding: '2px 6px',
                                fontSize: '0.7rem',
                                borderRadius: '4px',
                                border: 'none',
                                backgroundColor: breakoutRoom === rNum ? 'var(--color-accent)' : 'rgba(255,255,255,0.1)',
                                color: breakoutRoom === rNum ? 'black' : 'white',
                                cursor: 'pointer'
                              }}
                            >
                              Room {rNum}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Phase 3 (Feature 1), who is in which room, with
                        live moves. The roster is the shared assignment
                        record: round-robin at start, updated on every
                        move for every moderator's panel. Anyone who
                        joined after the start shows as Main until the
                        host moves them in. Moves and broadcasts travel
                        on the meeting-events channel, so they reach
                        every room. The video in each room runs on the
                        LiveKit server, the roster itself comes from
                        the admitted-participants list plus these
                        assignments, not from LiveKit presence, so it
                        stays correct across rooms. */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.5rem', textAlign: 'left' }}>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('room.who_is_where')}</span>
                      {participants.filter(p => (p.userId || p.id) !== myKey && p.role !== 'Admin').length === 0 ? (
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('room.no_other_participants_yet')}</span>
                      ) : (
                        participants.filter(p => (p.userId || p.id) !== myKey && p.role !== 'Admin').map(p => {
                          const peerKey = p.userId || p.id;
                          const currentRoom = breakoutAssignments[peerKey] ?? null;
                          return (
                            <div key={peerKey} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                              <span style={{ fontSize: '0.75rem', color: 'white', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1 1 auto', minWidth: 0 }}>{p.name}</span>
                              <select
                                value={currentRoom === null ? 'main' : String(currentRoom)}
                                onChange={(e) => handleMoveParticipant(peerKey, e.target.value === 'main' ? null : parseInt(e.target.value, 10))}
                                aria-label={t('room.move_to_another_room', { v1: p.name })}
                                style={{ height: '26px', fontSize: '0.75rem', backgroundColor: 'rgba(255,255,255,0.1)', color: 'white', border: '1px solid #1E293B', borderRadius: '4px', cursor: 'pointer' }}
                              >
                                <option value="main" style={{ color: 'black' }}>{t('room.main_room')}</option>
                                {Array.from({ length: breakoutRoomsCount }).map((_, idx) => (
                                  <option key={idx + 1} value={String(idx + 1)} style={{ color: 'black' }}>Room {idx + 1}</option>
                                ))}
                              </select>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Phase 3 (Feature 1), broadcast a message to all rooms at once. */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.5rem' }}>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textAlign: 'left' }}>{t('room.broadcast_to_all_rooms')}</span>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <input
                          type="text"
                          value={breakoutBroadcastDraft}
                          onChange={(e) => setBreakoutBroadcastDraft(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') handleBroadcastToBreakouts(); }}
                          placeholder={t('room.message_for_every_room')}
                          aria-label={t('room.broadcast_message_to_all_breakout')}
                          className="premium-input"
                          style={{ flex: '1 1 auto', minWidth: 0, height: '28px', fontSize: '0.8rem' }}
                        />
                        <button
                          onClick={handleBroadcastToBreakouts}
                          className="premium-btn premium-btn-primary"
                          style={{ fontSize: '0.8rem', padding: '0.4rem 0.6rem', whiteSpace: 'nowrap' }}
                        >
                          {t('room.send')}
                        </button>
                      </div>
                    </div>

                    <button 
                      onClick={handleEndBreakouts}
                      className="premium-btn"
                      style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem', padding: '0.5rem', backgroundColor: '#EF4444', border: 'none', color: 'white', marginTop: '0.5rem' }}
                    >
                      {t('room.end_breakout_rooms')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {activePanel === 'polls' && (
          <div className="meeting-side-panel" style={{
            width: '320px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            {/* Phase 4 (B10), chat center tabs: the same tab bar as the chat panel, with Q and A or Polls selected. */}
            <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid #1E293B', flexShrink: 0 }}>
              <div role="tablist" aria-label={t('room.meeting_chat')} style={{ display: 'flex', flex: 1, minWidth: 0 }}>
                {renderChatCenterTabs(isQAActive ? 'qa' : 'polls')}
              </div>
              <button
                onClick={() => setActivePanel('none')}
                className="panel-close-btn" aria-label={t('room.close_panel')}
                style={{ flexShrink: 0 }}
              >
                &times;
              </button>
            </div>

            {/* Content */}
            {!isQAActive ? (
              <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                {/* Host Poll Creator */}
                {isAdmin && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.02)' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white' }}>{t('room.create_a_poll')}</span>
                    <input 
                      type="text" 
                      placeholder={t('room.ask_a_question')}
                      value={newPollQuestion}
                      onChange={(e) => setNewPollQuestion(e.target.value)}
                      className="premium-input"
                      style={{ fontSize: '0.8rem', height: '36px' }}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {newPollOptions.map((opt, idx) => (
                        <div key={idx} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <input
                            type="text"
                            placeholder={`Option ${idx + 1}`}
                            value={opt}
                            onChange={(e) => {
                              const copy = [...newPollOptions];
                              copy[idx] = e.target.value;
                              setNewPollOptions(copy);
                            }}
                            className="premium-input"
                            style={{ fontSize: '0.8rem', height: '32px', flex: 1, minWidth: 0 }}
                          />
                          {newPollIsQuiz && (
                            <label title={t('room.mark_as_the_correct_answer')} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.7rem', color: 'var(--text-muted)', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                              <input
                                type="radio"
                                name="quiz-correct-option"
                                checked={newPollCorrectOption === idx}
                                onChange={() => setNewPollCorrectOption(idx)}
                              />
                              {t('room.correct')}
                            </label>
                          )}
                        </div>
                      ))}
                      <button
                        onClick={() => setNewPollOptions([...newPollOptions, ''])}
                        style={{ background: 'none', border: 'none', color: 'var(--color-accent)', fontSize: '0.75rem', textAlign: 'left', cursor: 'pointer', padding: 0 }}
                      >
                        {t('room.add_option')}
                      </button>
                    </div>
                    {/* Phase 1, quiz mode: one option is the correct answer. */}
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: 'white', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={newPollIsQuiz}
                        onChange={(e) => { setNewPollIsQuiz(e.target.checked); if (!e.target.checked) setNewPollCorrectOption(null); }}
                      />
                      {t('room.quiz_mode_mark_one_correct')}
                    </label>
                    {newPollIsQuiz && newPollCorrectOption === null && (
                      <span style={{ fontSize: '0.75rem', color: '#F59E0B' }}>{t('room.pick_the_correct_answer_above')}</span>
                    )}
                    {newPollIsQuiz && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: 'white' }}>
                        <span style={{ whiteSpace: 'nowrap' }}>{t('room.quiz_time_limit')}</span>
                        <select
                          value={newPollTimeLimit}
                          onChange={(e) => setNewPollTimeLimit(parseInt(e.target.value, 10) || 60)}
                          aria-label={t('room.quiz_time_limit')}
                          className="premium-input"
                          style={{ height: '32px', fontSize: '0.8rem', flex: 1, minWidth: 0 }}
                        >
                          {[30, 60, 90, 120].map((secs) => (
                            <option key={secs} value={secs}>{secs} seconds</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {/* Phase C2b (8), anonymous polls run on the server. */}
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: 'white', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={newPollIsAnonymous}
                        disabled={newPollIsQuiz}
                        onChange={(e) => setNewPollIsAnonymous(e.target.checked)}
                      />
                      {t('room.anonymous_nobody_sees_who_answered')}
                    </label>
                    {newPollIsQuiz && (
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('room.a_quiz_cannot_be_anonymous')}</span>
                    )}
                    <button
                      onClick={handleCreatePoll}
                      className="premium-btn premium-btn-primary"
                      style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem', height: '36px' }}
                      disabled={newPollIsQuiz && newPollCorrectOption === null}
                    >
                      {t('room.launch_poll')}
                    </button>
                  </div>
                )}

                {/* Wave F (screenshot protection, D3 quiz mode):
                    warning, setting and demo for the live quiz. The
                    host controls the setting; everyone in the room
                    sees the state. */}
                {!!openQuizForProtection && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.02)' }}>
                    <ScreenshotWarningCard variant="quiz" acknowledged={quizScreenshotAcked} onAcknowledge={() => setQuizScreenshotAcked(true)} />
                    <ScreenshotProtectionSetting
                      enabled={quizScreenshotOn}
                      onChange={isAdmin ? (on: boolean) => setQuizScreenshotOn(on) : null}
                      description={t('screenshot.quiz_text')}
                    />
                    {quizScreenshotOn && (
                      <ScreenshotDemoButton onDemo={() => handleQuizScreenshotAttempt(openQuizForProtection ? openQuizForProtection.id : null)} />
                    )}
                    <ScreenshotHonestNote />
                  </div>
                )}

                {/* Active Polls List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.active_polls')}</span>
                  {polls.length === 0 && serverPolls.length === 0 ? (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', display: 'block', padding: '1rem 0' }}>{t('room.no_active_polls_yet')}</span>
                  ) : (
                    polls.map(p => {
                      const totalVotes = p.votes.reduce((a: number, b: number) => a + b, 0);
                      const hasVoted = userVotes[p.id] !== undefined;
                      // Phase 1, a closed poll shows its results to everyone,
                      // even those who never voted. The correct answer of a
                      // quiz is only revealed once the poll is closed.
                      // Phase 6 (D3), a quiz whose timer ran out counts as
                      // closed here too, even before the host's broadcast
                      // lands, so voting stops on time on every screen.
                      const quizTimedOut = quizIsTimedOut(p, quizNowMs);
                      const quizClosed = p.isClosed || quizTimedOut;
                      const showResults = hasVoted || quizClosed;
                      const quizSeconds = p.isQuiz ? quizSecondsLeft(p, quizNowMs) : null;
                      const quizAnswered = p.isQuiz ? Object.keys(p.votedBy || {}) : [];
                      const quizRoomSize = participants.length > 0 ? participants.length : quizAnswered.length;

                      return (
                        <div key={p.id} style={{ padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white', flex: 1, minWidth: 0 }}>{p.question}</span>
                            {p.isQuiz && (
                              <span style={{ fontSize: '0.65rem', fontWeight: 700, color: '#F59E0B', border: '1px solid #F59E0B', borderRadius: '4px', padding: '0.1rem 0.35rem', whiteSpace: 'nowrap' }}>QUIZ</span>
                            )}
                            {p.isQuiz && !quizClosed && (
                              <ScreenshotShieldPill enabled={quizScreenshotOn} />
                            )}
                            {p.isQuiz && quizTimedOut && !p.isClosed && (
                              <span style={{ fontSize: '0.65rem', fontWeight: 700, color: '#F59E0B', border: '1px solid #F59E0B', borderRadius: '4px', padding: '0.1rem 0.35rem', whiteSpace: 'nowrap' }}>{t('room.quiz_time_up')}</span>
                            )}
                            {p.isClosed && (
                              <span style={{ fontSize: '0.65rem', fontWeight: 800, color: '#F1F5F9', border: '1px solid var(--border-color)', borderRadius: '4px', padding: '0.1rem 0.35rem', whiteSpace: 'nowrap' }}>CLOSED</span>
                            )}
                          </div>

                          {/* Phase 6 (D3), quiz countdown and live answered list. */}
                          {p.isQuiz && !quizClosed && quizSeconds !== null && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                              <span role="timer" aria-label={t('room.quiz_seconds_left', { v1: quizSeconds })} style={{ fontSize: '0.85rem', fontWeight: 700, color: quizSeconds <= 10 ? '#F59E0B' : 'white' }}>
                                {t('room.quiz_seconds_left', { v1: quizSeconds })}
                              </span>
                              <div style={{ width: '100%', height: '6px', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }} aria-hidden="true">
                                <div style={{ width: `${p.timeLimitSeconds ? Math.round((quizSeconds / p.timeLimitSeconds) * 100) : 0}%`, height: '100%', backgroundColor: quizSeconds <= 10 ? '#F59E0B' : 'var(--color-accent)', borderRadius: '3px', transition: 'width 1s linear' }} />
                              </div>
                            </div>
                          )}
                          {p.isQuiz && !quizClosed && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>
                                {t('room.quiz_answered_so_far', { v1: quizAnswered.length, v2: quizRoomSize })}
                              </span>
                              {quizAnswered.length > 0 ? (
                                <span style={{ fontSize: '0.8rem', color: 'white' }}>
                                  {t('room.quiz_who_answered')}: {quizAnswered.map((k: string) => participantNameForKey(k)).join(', ')}
                                </span>
                              ) : (
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('room.quiz_no_answers_yet')}</span>
                              )}
                            </div>
                          )}

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {p.options.map((opt: string, idx: number) => {
                              const voteCount = p.votes[idx] || 0;
                              const percent = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
                              const isMyVote = userVotes[p.id] === idx;
                              const isCorrectAnswer = p.isQuiz && quizClosed && idx === p.correctOption;

                              if (showResults) {
                                return (
                                  <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                    <div className="flex-between" style={{ fontSize: '0.8rem' }}>
                                      <span style={{ color: isCorrectAnswer ? '#10B981' : isMyVote ? 'var(--color-accent)' : 'white' }}>
                                        {opt} {isMyVote && '✓'}{isCorrectAnswer && ' ✓ Correct answer'}
                                      </span>
                                      <span style={{ color: 'var(--text-muted)' }}>{voteCount} ({percent}%)</span>
                                    </div>
                                    <div style={{ width: '100%', height: '6px', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
                                      <div style={{ width: `${percent}%`, height: '100%', backgroundColor: isCorrectAnswer ? '#10B981' : isMyVote ? 'var(--color-accent)' : 'var(--color-primary)', borderRadius: '3px', transition: 'width 0.3s ease' }} />
                                    </div>
                                  </div>
                                );
                              } else {
                                return (
                                  <button
                                    key={idx}
                                    onClick={() => handleVotePoll(p.id, idx)}
                                    className="premium-btn premium-btn-secondary"
                                    style={{ width: '100%', justifyContent: 'flex-start', fontSize: '0.8rem', padding: '0.5rem 0.75rem' }}
                                  >
                                    {opt}
                                  </button>
                                );
                              }
                            })}
                          </div>
                          {p.isQuiz && quizClosed && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.6rem' }}>
                              <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.quiz_scoreboard')}</span>
                              {quizAnswerRows(p).length === 0 ? (
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('room.no_one_got_it_right')}</span>
                              ) : (
                                quizAnswerRows(p).map((row) => (
                                  <div key={row.voterId} className="flex-between" style={{ fontSize: '0.8rem' }}>
                                    <span style={{ color: 'white' }}>{row.correct ? '🏆 ' : ''}{row.name}</span>
                                    <span style={{ color: row.correct ? '#10B981' : 'var(--text-muted)', fontWeight: 700 }}>{row.correct ? t('room.quiz_correct') : t('room.quiz_wrong')}</span>
                                  </div>
                                ))
                              )}
                              {quizRunningTotals(polls.filter((q: any) => q.isQuiz && (q.isClosed || quizIsTimedOut(q, quizNowMs)))).length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.5rem', marginTop: '0.25rem' }}>
                                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.quiz_total_points')}</span>
                                  {quizRunningTotals(polls.filter((q: any) => q.isQuiz && (q.isClosed || quizIsTimedOut(q, quizNowMs)))).map((row, i) => (
                                    <div key={row.voterId} className="flex-between" style={{ fontSize: '0.8rem' }}>
                                      <span style={{ color: 'white' }}>{i + 1}. {row.name} <span style={{ color: 'var(--text-muted)' }}>({row.answered} answered)</span></span>
                                      <span style={{ color: '#10B981', fontWeight: 700 }}>{row.points} pt{row.points === 1 ? '' : 's'}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          <div className="flex-between" style={{ alignItems: 'center' }}>
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Total votes: {totalVotes}</span>
                            {isAdmin && !p.isClosed && (
                              <button
                                onClick={() => handleClosePoll(p.id)}
                                style={{ background: 'none', border: 'none', color: 'var(--color-accent)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                              >
                                {t('room.close_poll')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
                {/* Wave F: quiz results and integrity. Screenshot
                    attempts during an open quiz list here with their
                    exact times; when the quiz runs inside a live
                    interview they are also in the interview integrity
                    report. */}
                {quizScreenshotAttempts.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.02)' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>{t('screenshot.results_title')}</span>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'white' }}>{t('screenshot.attempts')}: {quizScreenshotAttempts.length}</span>
                    {quizScreenshotAttempts.map((a, i) => {
                      const q = polls.find((pp: any) => pp.id === a.pollId);
                      return (
                        <div key={`${a.at}-${i}`} style={{ display: 'flex', gap: '0.5rem', fontSize: '0.8rem', color: 'white', lineHeight: 1.45 }}>
                          <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{new Date(a.at).toLocaleTimeString()}</span>
                          <span>{t('screenshot.flag')}{q ? ` (${q.question.length > 60 ? `${q.question.slice(0, 60)}...` : q.question})` : ''}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {/* Phase C2b (8), server-run polls. Anonymous polls show
                    totals only, never who voted. */}
                {serverPolls.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.server_polls')}</span>
                    {serverPolls.map((p: any) => {
                      const totalVotes = (p.votes || []).reduce((a: number, b: number) => a + b, 0);
                      const showResults = (p.hasVoted !== null && p.hasVoted !== undefined) || p.isClosed;
                      return (
                        <div key={p.id} style={{ padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'white', flex: 1, minWidth: 0 }}>{p.question}</span>
                            {p.isAnonymous && (
                              <span style={{ fontSize: '0.65rem', fontWeight: 700, color: '#FBBF24', border: '1px solid #FBBF24', borderRadius: '4px', padding: '0.1rem 0.35rem', whiteSpace: 'nowrap' }}>ANONYMOUS</span>
                            )}
                            {p.isClosed && (
                              <span style={{ fontSize: '0.65rem', fontWeight: 800, color: '#F1F5F9', border: '1px solid var(--border-color)', borderRadius: '4px', padding: '0.1rem 0.35rem', whiteSpace: 'nowrap' }}>CLOSED</span>
                            )}
                          </div>
                          {p.isAnonymous && (
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('room.nobody_sees_who_answered_what')}</span>
                          )}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {p.options.map((opt: string, idx: number) => {
                              const voteCount = p.votes[idx] || 0;
                              const percent = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
                              const isMyVote = p.hasVoted === idx;
                              if (showResults) {
                                return (
                                  <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                    <div className="flex-between" style={{ fontSize: '0.8rem' }}>
                                      <span style={{ color: isMyVote ? 'var(--color-accent)' : 'white' }}>
                                        {opt} {isMyVote && '✓'}
                                      </span>
                                      <span style={{ color: 'var(--text-muted)' }}>{voteCount} ({percent}%)</span>
                                    </div>
                                    <div style={{ width: '100%', height: '6px', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
                                      <div style={{ width: `${percent}%`, height: '100%', backgroundColor: isMyVote ? 'var(--color-accent)' : 'var(--color-primary)', borderRadius: '3px', transition: 'width 0.3s ease' }} />
                                    </div>
                                  </div>
                                );
                              }
                              return (
                                <button
                                  key={idx}
                                  onClick={() => handleVoteServerPoll(p.id, idx)}
                                  disabled={p.isClosed}
                                  className="premium-btn premium-btn-secondary"
                                  style={{ width: '100%', justifyContent: 'flex-start', fontSize: '0.8rem', padding: '0.5rem 0.75rem' }}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex-between" style={{ alignItems: 'center' }}>
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Total votes: {totalVotes}</span>
                            {(isAdmin || p.createdBy === myKey) && !p.isClosed && (
                              <button
                                onClick={() => handleCloseServerPoll(p.id)}
                                style={{ background: 'none', border: 'none', color: 'var(--color-accent)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                              >
                                {t('room.close_poll')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.submit_a_question')}</span>
                <form 
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitQuestion(newQuestionText);
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
                >
                  <input 
                    type="text" 
                    placeholder={t('room.type_your_question')}
                    value={newQuestionText}
                    onChange={(e) => setNewQuestionText(e.target.value)}
                    className="premium-input"
                    style={{ fontSize: '0.8rem', height: '36px' }}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', color: 'var(--text-muted)', cursor: 'pointer', minHeight: '32px' }}>
                    <input
                      type="checkbox"
                      checked={qaAnonymous}
                      onChange={(e) => setQaAnonymous(e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: 'var(--color-accent)' }}
                    />
                    Ask anonymously, my name stays hidden
                  </label>
                  <button 
                    type="submit"
                    className="premium-btn premium-btn-primary"
                    style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem', height: '36px' }}
                  >
                    {t('room.post_question')}
                  </button>
                </form>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>QUESTIONS ({qaQuestions.filter(q => !q.answered).length})</span>
                    {qaQuestions.length > 0 && (
                      <TableDownloadMenu label="Download questions" variant="secondary" getData={questionsExportData} />
                    )}
                  </div>
                  {qaQuestions.filter(q => !q.answered).length === 0 ? (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', display: 'block', padding: '1rem 0' }}>
                      {t('room.no_open_questions_be_the')}
                    </span>
                  ) : (
                    [...qaQuestions]
                      .filter(q => !q.answered)
                      .sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || (b.upvotes - a.upvotes) || ((b.createdAt ?? 0) - (a.createdAt ?? 0)))
                      .map(q => {
                        const userId = currentUser?.id || myKey;
                        const hasUpvoted = q.upvotedBy.includes(userId);
                        return (
                          <div
                            key={q.id}
                            onClick={() => reannounceQuestion(q)}
                            title={t('room.tap_to_show_this_question')}
                            style={{
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              border: highlightedQaId === q.id ? '1px solid var(--color-accent)' : '1px solid var(--border-color)',
                              backgroundColor: highlightedQaId === q.id ? 'rgba(250, 189, 2, 0.08)' : 'rgba(255,255,255,0.02)',
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '0.75rem',
                              cursor: 'pointer'
                            }}
                          >
                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.8rem', color: 'white', fontWeight: 500 }}>{q.text}</span>
                              <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>Asked by {q.author}{q.pinned ? ' · Pinned by host' : ''}</span>
                              {canModerate && (
                                <span style={{ display: 'flex', gap: '0.9rem' }}>
                                <button
                                  onClick={(e) => { e.stopPropagation(); pinQuestion(q.id, !q.pinned); }}
                                  style={{ background: 'none', border: 'none', color: 'var(--color-accent)', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 600, padding: 0, textAlign: 'left' }}
                                >
                                  {q.pinned ? 'Unpin' : 'Pin to top'}
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); markQuestionAnswered(q.id, true); }}
                                  style={{ background: 'none', border: 'none', color: 'var(--color-accent)', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 600, padding: 0, textAlign: 'left' }}
                                >
                                  {t('room.mark_answered')}
                                </button>
                                </span>
                              )}
                            </div>
                            <button
                              onClick={(e) => { e.stopPropagation(); upvoteQuestion(q.id); }}
                              style={{ 
                                display: 'flex', 
                                flexDirection: 'column', 
                                alignItems: 'center', 
                                gap: '2px', 
                                background: 'none', 
                                border: 'none', 
                                color: hasUpvoted ? 'var(--color-accent)' : 'var(--text-muted)',
                                cursor: 'pointer',
                                padding: 0 
                              }}
                            >
                              <span style={{ fontSize: '1rem' }}>▲</span>
                              <span style={{ fontSize: '0.7rem', fontWeight: 600 }}>{q.upvotes}</span>
                            </button>
                          </div>
                        );
                      })
                  )}
                  {qaQuestions.some(q => q.answered) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.5rem' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>ANSWERED ({qaQuestions.filter(q => q.answered).length})</span>
                      {[...qaQuestions]
                        .filter(q => q.answered)
                        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
                        .map(q => (
                          <div
                            key={q.id}
                            style={{
                              padding: '0.75rem 1rem',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)',
                              backgroundColor: 'rgba(255,255,255,0.02)',
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '0.75rem',
                              opacity: 0.6
                            }}
                          >
                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.8rem', color: 'white', fontWeight: 500 }}>✓ {q.text}</span>
                              <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>Asked by {q.author} · {q.upvotes} upvote{q.upvotes === 1 ? '' : 's'}</span>
                            </div>
                            {canModerate && (
                              <button
                                onClick={() => markQuestionAnswered(q.id, false)}
                                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 600, padding: 0, whiteSpace: 'nowrap' }}
                              >
                                {t('room.reopen')}
                              </button>
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {activePanel === 'filters' && (
          <div className="meeting-side-panel" style={{
            width: '300px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div className="flex-between" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #1E293B' }}>
              <h4 style={{ color: 'white', fontFamily: 'var(--font-heading)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Sliders size={16} color="var(--color-accent)" />
                <span>{t('room.av_enhancements')}</span>
              </h4>
              <button 
                onClick={() => setActivePanel('none')}
                className="panel-close-btn" aria-label={t('room.close_panel')}
              >
                &times;
              </button>
            </div>

            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              
              {/* Feature 17: AI noise cleaning (RNNoise, free, on-device). */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <AudioLines size={14} color={isNoiseSuppressionOn && noiseSuppressionStatus !== 'unavailable' ? 'var(--color-accent)' : '#64748B'} />
                    {t('room.noise_cleaning')}
                  </span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input
                      type="checkbox"
                      checked={isNoiseSuppressionOn}
                      onChange={() => void toggleNoiseSuppression()}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isNoiseSuppressionOn && noiseSuppressionStatus !== 'unavailable' ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: isNoiseSuppressionOn ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: isNoiseSuppressionOn ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.3 }}>
                  {noiseSuppressionStatus === 'unavailable'
                    ? 'Noise cleaning failed. Mic still on.'
                    : noiseSuppressionStatus === 'loading'
                    ? 'Starting noise cleaning…'
                    : isNoiseSuppressionOn
                    ? 'Noise cleaning on.r audio never leaves this device.'
                    : 'Noise cleaning off.'}
                </p>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* AI Studio Voice Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Mic size={14} color={isAudioEnhanced ? 'var(--color-accent)' : '#64748B'} />
                    {t('room.studio_voice')}
                  </span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input 
                      type="checkbox" 
                      checked={isAudioEnhanced}
                      onChange={toggleAudioEnhancement}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isAudioEnhanced ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: isAudioEnhanced ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: isAudioEnhanced ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.3 }}>
                  {t('room.studio_voice_focuses_your_voice')}
                </p>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* AI Studio Light Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div className="flex-between">
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Sparkles size={14} color={isStudioLightEnabled ? 'var(--color-accent)' : '#64748B'} />
                    {t('room.studio_light')}
                  </span>
                  <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                    <input 
                      type="checkbox" 
                      checked={isStudioLightEnabled}
                      onChange={toggleStudioLight}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span style={{
                      position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: isStudioLightEnabled ? 'var(--color-accent)' : '#1E293B',
                      transition: '0.3s', borderRadius: '20px'
                    }}>
                      <span style={{
                        position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                        backgroundColor: isStudioLightEnabled ? '#07090E' : 'white',
                        transition: '0.3s', borderRadius: '50%',
                        transform: isStudioLightEnabled ? 'translateX(14px)' : 'none'
                      }} />
                    </span>
                  </label>
                </div>
                <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.3 }}>
                  {t('room.brightens_your_face_and_adds')}
                </p>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Camera Filters Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.camera_filter')}</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem', minWidth: 0 }}>
                  {[
                    { id: 'none', label: 'Normal' },
                    { id: 'blur', label: t('room.soft_blur') },
                    { id: 'sepia', label: 'Sepia' },
                    { id: 'grayscale', label: 'B&W' },
                    { id: 'warm', label: 'Warm' },
                    { id: 'cyberpunk', label: 'Cyberpunk' }
                  ].map(f => (
                    <button 
                      key={f.id}
                      onClick={() => changeVideoFilter(f.id)}
                      className="premium-btn"
                      style={{
                        justifyContent: 'center',
                        fontSize: '0.75rem',
                        height: 'auto',
                        minHeight: '40px',
                        padding: '0.4rem 0.5rem',
                        whiteSpace: 'normal',
                        lineHeight: 1.25,
                        minWidth: 0,
                        border: videoFilter === f.id ? '1px solid var(--color-accent)' : '1px solid var(--border-color)',
                        backgroundColor: videoFilter === f.id ? 'rgba(250,189,2,0.1)' : 'rgba(255,255,255,0.02)',
                        color: videoFilter === f.id ? 'var(--color-accent)' : 'white'
                      }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.3 }}>
                  {t('room.soft_blur_blurs_your_whole')}
                </p>
              </div>

              <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: 0 }} />

              {/* Phase B (16): true background blur / GIIN virtual
                  background, via on-device segmentation. */}
              <div id="giin-background-section" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', borderRadius: '10px', padding: bgSectionFlash ? '0.6rem' : '0', outline: bgSectionFlash ? '2px solid var(--color-accent)' : '2px solid transparent', transition: 'outline-color 0.3s ease, padding 0.3s ease' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}><BackgroundFxIcon size={14} />BACKGROUND</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '0.5rem', minWidth: 0 }}>
                  {[
                    { id: 'none', label: 'Off' },
                    { id: 'blur', label: 'Blur' },
                    { id: 'giin', label: 'Giin' },
                    { id: 'image', label: t('room.custom_background') }
                  ].map(f => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={bgFxMode === f.id}
                      onClick={() => { if (f.id === 'none') void disableBackgroundFx(); else if (f.id === 'image') { if (bgFxImage) void enableBackgroundFx('image'); else bgFxFileInputRef.current?.click(); } else void enableBackgroundFx(f.id as 'blur' | 'giin'); }}
                      className="premium-btn"
                      style={{
                        justifyContent: 'center',
                        fontSize: '0.75rem',
                        height: 'auto',
                        minHeight: '40px',
                        padding: '0.4rem 0.5rem',
                        whiteSpace: 'normal',
                        lineHeight: 1.25,
                        minWidth: 0,
                        border: bgFxMode === f.id ? '1px solid var(--color-accent)' : '1px solid var(--border-color)',
                        background: bgFxMode === f.id ? (f.id === 'giin' ? 'linear-gradient(135deg, #0B1E3A, #1D4ED8)' : 'rgba(250,189,2,0.1)') : 'rgba(255,255,255,0.02)',
                        color: bgFxMode === f.id ? (f.id === 'giin' ? 'white' : 'var(--color-accent)') : 'white'
                      }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                {/* Background gallery: ready GIIN backdrops, one tap. */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.5rem', minWidth: 0 }}>
                  {GIIN_BACKDROP_VARIANTS.map(v => (
                    <button
                      key={v.id}
                      type="button"
                      aria-pressed={bgFxMode === 'giin' && bgBackdrop === v.id}
                      onClick={() => {
                        setBgBackdrop(v.id);
                        if (bgFxMode === 'giin' && bgFxSessionRef.current?.setBackdrop) {
                          bgFxSessionRef.current.setBackdrop(v.id);
                        } else {
                          void enableBackgroundFx('giin', undefined, v.id);
                        }
                      }}
                      style={{
                        minHeight: '44px',
                        borderRadius: '8px',
                        border: bgFxMode === 'giin' && bgBackdrop === v.id ? '2px solid var(--color-accent)' : '1px solid var(--border-color)',
                        background: v.swatch,
                        color: 'white',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: '0.35rem 0.25rem',
                        textShadow: '0 1px 3px rgba(0,0,0,0.7)',
                      }}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                {/* Feature 49: generate a backdrop from words, on device */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>Generate a backdrop</span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <input
                      type="text"
                      value={bgPrompt}
                      onChange={(e) => setBgPrompt(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleGenerateBackground(); } }}
                      placeholder="Example: golden sunset over the ocean"
                      aria-label="Describe the backdrop to generate"
                      maxLength={140}
                      style={{ flex: 1, minWidth: 0, padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F1F5F9', fontSize: '0.82rem', minHeight: '42px' }}
                    />
                    <button
                      type="button"
                      onClick={() => void handleGenerateBackground()}
                      style={{ padding: '0.5rem 0.85rem', borderRadius: '8px', border: 'none', minHeight: '42px', background: 'linear-gradient(90deg, #B8860B, #FABD02)', color: '#1A1202', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer', flexShrink: 0 }}
                    >
                      Generate
                    </button>
                  </div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                    Generated on this device from your words, in navy and gold. Try beach, mountains, city, forest, classroom or starry night. No external AI service is used.
                  </span>
                </div>
                {/* Gallery strength slider, live while a backdrop is on. */}
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  Strength {bgStrength}%
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={bgStrength}
                    aria-label="Strength"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setBgStrength(v);
                      bgFxSessionRef.current?.setBackdropStrength?.(v / 100);
                    }}
                    style={{ width: '100%', accentColor: 'var(--color-accent)', minHeight: '32px' }}
                  />
                </label>
                {/* Blur strength slider, live while blur is on. */}
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  Blur strength {bgBlurStrength}px
                  <input
                    type="range"
                    min={4}
                    max={30}
                    step={1}
                    value={bgBlurStrength}
                    aria-label="Blur strength"
                    onChange={(e) => {
                      const px = Number(e.target.value);
                      setBgBlurStrength(px);
                      bgFxSessionRef.current?.setBlurStrength?.(px);
                    }}
                    style={{ width: '100%', accentColor: 'var(--color-accent)', minHeight: '32px' }}
                  />
                </label>
                {/* Touch-up lighting slider, published to everyone
                    while a background effect is on. */}
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  Touch-up lighting {Math.round(bgTouchUp * 100)}%
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(bgTouchUp * 100)}
                    aria-label="Touch-up lighting"
                    onChange={(e) => {
                      const strength = Number(e.target.value) / 100;
                      setBgTouchUp(strength);
                      bgFxSessionRef.current?.setTouchUp?.(strength);
                    }}
                    style={{ width: '100%', accentColor: 'var(--color-accent)', minHeight: '32px' }}
                  />
                  <span style={{ fontWeight: 400, fontSize: '0.7rem' }}>Brightens your face.</span>
                </label>
                {/* Phase 3 (A4): upload your own photo, see it, remove it. */}
                <input
                  ref={bgFxFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label={t('room.upload_custom_background')}
                  style={{ display: 'none' }}
                  onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void handleCustomBackgroundFile(file); }}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => bgFxFileInputRef.current?.click()} className="premium-btn" style={{ fontSize: '0.75rem', minHeight: '36px', padding: '0.35rem 0.7rem', height: 'auto' }}>
                    {t('room.upload_custom_background')}
                  </button>
                  {bgFxImage && (
                    <>
                      <img src={bgFxImage} alt="" style={{ width: '56px', height: '32px', objectFit: 'cover',
                        objectPosition: '50% 30%', borderRadius: '6px', border: '1px solid var(--border-color)' }} />
                      <button type="button" onClick={() => void removeCustomBackgroundImage()} className="premium-btn" aria-label={t('room.remove_custom_background')} style={{ fontSize: '0.75rem', minHeight: '36px', padding: '0.35rem 0.7rem', height: 'auto' }}>
                        {t('room.remove_custom_background')}
                      </button>
                    </>
                  )}
                </div>
                <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.3 }}>
                  {bgFxStatus || 'You stay sharp and your background is blurred, replaced with the GIIN backdrop, or replaced with your own photo. It loads once from the internet; if it cannot load, your video stays normal. It switches off automatically in low-bandwidth mode.'}
                </p>
              </div>

            </div>
          </div>
        )}

        {activePanel === 'transcript' && (
          <div className="meeting-side-panel" style={{
            width: '320px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div className="flex-between" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #1E293B' }}>
              <h4 style={{ color: 'white', fontFamily: 'var(--font-heading)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Languages size={16} color="var(--color-accent)" />
                <span>{t('room.transcript_ai_summary')}</span>
              </h4>
              <button 
                onClick={() => setActivePanel('none')}
                className="panel-close-btn" aria-label={t('room.close_panel')}
              >
                &times;
              </button>
            </div>

            {/* Tab Selector */}
            <div style={{ display: 'flex', borderBottom: '1px solid #1E293B' }}>
              <button 
                onClick={() => setIsSummaryTabActive(false)}
                style={{
                  flex: 1,
                  padding: '0.75rem',
                  background: !isSummaryTabActive ? 'rgba(255,255,255,0.05)' : 'none',
                  border: 'none',
                  color: !isSummaryTabActive ? 'var(--color-accent)' : 'white',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.8rem'
                }}
              >
                {t('room.captions')}
              </button>
              <button 
                onClick={() => setIsSummaryTabActive(true)}
                style={{
                  flex: 1,
                  padding: '0.75rem',
                  background: isSummaryTabActive ? 'rgba(255,255,255,0.05)' : 'none',
                  border: 'none',
                  color: isSummaryTabActive ? 'var(--color-accent)' : 'white',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.8rem'
                }}
              >
                {t('room.ai_copilot')}
              </button>
            </div>

            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {!isSummaryTabActive ? (
                <>
                  <div className="flex-between" style={{ padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.02)' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'white' }}>{t('room.enable_speech_captions')}</span>
                    <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '34px', height: '20px' }}>
                      <input 
                        type="checkbox" 
                        checked={isCaptionsEnabled}
                        onChange={(e) => setIsCaptionsEnabled(e.target.checked)}
                        style={{ opacity: 0, width: 0, height: 0 }}
                      />
                      <span style={{
                        position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                        backgroundColor: isCaptionsEnabled ? 'var(--color-accent)' : '#1E293B',
                        transition: '0.3s', borderRadius: '20px'
                      }}>
                        <span style={{
                          position: 'absolute', content: '""', height: '14px', width: '14px', left: '3px', bottom: '3px',
                          backgroundColor: isCaptionsEnabled ? '#07090E' : 'white',
                          transition: '0.3s', borderRadius: '50%',
                          transform: isCaptionsEnabled ? 'translateX(14px)' : 'none'
                        }} />
                      </span>
                    </label>
                  </div>

                  {captionsUnavailable && (
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.4, padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.02)' }}>{captionsUnavailable}</p>
                  )}
                  <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.4 }}>{t('room.captions_are_yours_alone_to')}</p>
                  {/* Phase C1 (36), caption language: ONE language per
                      person (or none), never all three at once. Kinyarwanda
                      captions are English text translated into Kinyarwanda. */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.02)' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'white' }}>{t('room.caption_language')}</span>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {([['none', 'Off'], ['en', 'English'], ['fr', 'French'], ['rw', 'Kinyarwanda']] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => handleCaptionLangChange(value)}
                          style={{
                            padding: '0.4rem 0.75rem',
                            borderRadius: '999px',
                            border: captionLang === value ? '1px solid var(--color-accent)' : '1px solid var(--border-color)',
                            backgroundColor: captionLang === value ? 'rgba(250,189,2,0.15)' : 'transparent',
                            color: 'white',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {translationUnavailable && (
                      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.4 }}>
                        {t('room.translation_is_not_set_up')}
                      </p>
                    )}
                  </div>

                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.5rem' }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.transcript_history')}</span>
                    
                    {transcripts.length === 0 ? (
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.8rem', height: '150px', textAlign: 'center' }}>
                        {isCaptionsEnabled ? 'Listening for speech...' : 'Captions off.'}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        {transcripts.map((t, idx) => (
                          <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                            <div className="flex-between">
                              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-accent)' }}>{t.name}</span>
                              <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>{t.time}</span>
                            </div>
                            <p style={{ fontSize: '0.8rem', color: 'white', margin: 0, lineHeight: 1.4 }}><TranslatedCaption text={t.text} sourceLang={t.sourceLang || 'en'} targetLang={captionLang} meetingId={meetingId} onNoKey={() => setTranslationUnavailable(true)} /></p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', height: '100%' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.ai_meeting_summary')}</span>

                  {isGeneratingSummary ? (
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', height: '200px' }}>
                      <div className="pulse" style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: 'var(--color-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Sparkles size={20} color="black" />
                      </div>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('room.analyzing_transcript_audio')}</span>
                    </div>
                  ) : aiSummary ? (
                    <div className="scroll-refined" style={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column', gap: '1rem', overflowY: 'auto' }}>
                      <div style={{
                        backgroundColor: 'rgba(255,255,255,0.02)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '8px',
                        padding: '1rem',
                        fontSize: '0.8rem',
                        color: 'white',
                        lineHeight: 1.5,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.75rem'
                      }}>
                        <div style={{ color: 'var(--color-accent)', fontWeight: 700, fontSize: '0.9rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>
                          {t('room.giin_meet_ai_copilot_summary')}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          <div>📅 <strong>Date:</strong> {new Date().toLocaleDateString()}</div>
                          <div>📊 <strong>ID:</strong> {meetingId}</div>
                        </div>

                        <div style={{ marginTop: '0.5rem' }}>
                          <div style={{ fontWeight: 700, color: 'white', marginBottom: '0.35rem' }}>{t('room.meeting_facts')}</div>
                          <ul style={{ paddingLeft: '1.2rem', margin: 0, display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            <li>Participants in this call: {participants.length + 1}</li>
                            <li>Chat messages sent: {messages.length}</li>
                            <li>Caption lines captured: {transcripts.length}</li>
                            <li>{t('room.reactions_and_polls_are_shown')}</li>
                          </ul>
                        </div>

                        <div style={{ marginTop: '0.5rem' }}>
                          <div style={{ fontWeight: 700, color: 'white', marginBottom: '0.35rem' }}>{t('room.notes')}</div>
                          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                            {aiSummary}
                          </p>
                        </div>

                        {summaryDecisions.length > 0 && (
                          <div style={{ marginTop: '0.5rem' }}>
                            <div style={{ fontWeight: 700, color: 'white', marginBottom: '0.35rem' }}>{t('room.decisions')}</div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                              {summaryDecisions.map((d, i) => (
                                <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', fontSize: '0.75rem', color: 'white', lineHeight: 1.45 }}>
                                  <span style={{ flexShrink: 0, width: '16px', height: '16px', borderRadius: '50%', backgroundColor: 'var(--color-accent)', color: 'black', fontSize: '0.6rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: '1px' }}>✓</span>
                                  <span>{d}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {summaryActionItems.length > 0 && (
                          <div style={{ marginTop: '0.5rem' }}>
                            <div style={{ fontWeight: 700, color: 'white', marginBottom: '0.35rem' }}>{t('room.action_items')}</div>
                            <div style={{ marginBottom: '0.6rem' }}>
                              <ImpactHiveExport
                                items={summaryActionItems.map(a => ({ title: a.text, assignee: a.owner || 'Unassigned', status: 'open' }))}
                                meetingTitle={meetingTitle}
                                meetingId={meetingId}
                              />
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                              {summaryActionItems.map((a, i) => (
                                <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', justifyContent: 'space-between', fontSize: '0.75rem', color: 'white', lineHeight: 1.45 }}>
                                  <span style={{ flex: '1 1 auto', minWidth: 0 }}>{a.text}</span>
                                  {a.owner && a.owner !== 'Unassigned' && (
                                    <span style={{ flexShrink: 0, backgroundColor: 'rgba(250,189,2,0.15)', border: '1px solid var(--color-accent)', color: 'var(--color-accent)', fontSize: '0.65rem', fontWeight: 700, padding: '1px 7px', borderRadius: '20px', whiteSpace: 'nowrap' }}>{a.owner}</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <button 
                        onClick={() => {
                          navigator.clipboard.writeText(aiSummary);
                          alert(t('room.summary_copied_to_clipboard'));
                        }}
                        className="premium-btn premium-btn-secondary"
                        style={{ width: '100%', justifyContent: 'center', fontSize: '0.75rem', height: '36px' }}
                      >
                        {t('room.copy_summary_text')}
                      </button>
                    </div>
                  ) : (
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', height: '200px', textAlign: 'center' }}>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{summaryNote || 'Summary from transcript.'}</span>
                      <button 
                        onClick={generateAiSummary}
                        className="premium-btn premium-btn-primary"
                        style={{ padding: '0.5rem 1rem', fontSize: '0.8rem', height: '36px', gap: '0.4rem', justifyContent: 'center', width: '100%' }}
                      >
                        <Sparkles size={14} />
                        <span>{summaryStatus === 'done' ? 'Regenerate summary' : 'Generate AI Summary'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {activePanel === 'soundboard' && (
          <div className="meeting-side-panel" style={{
            width: '300px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div className="flex-between" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #1E293B' }}>
              <h4 style={{ color: 'white', fontFamily: 'var(--font-heading)' }}>{t('room.react_soundboard')}</h4>
              <button 
                onClick={() => setActivePanel('none')}
                className="panel-close-btn" aria-label={t('room.close_panel')}
              >
                &times;
              </button>
            </div>

            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.trigger_sound_effects')}</span>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('room.sounds_play_for_everyone_in')}</span>
              <button
                onClick={toggleSoundEffects}
                title={soundEffectsEnabled ? 'Mute sounds for me' : 'Unmute hand-raise and soundboard sounds'}
                style={{
                  padding: '0.5rem 0.75rem',
                  borderRadius: '6px',
                  border: '1px solid #1E293B',
                  backgroundColor: soundEffectsEnabled ? 'rgba(255,255,255,0.04)' : 'rgba(239, 68, 68, 0.12)',
                  color: 'white',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left'
                }}
              >
                {soundEffectsEnabled ? '🔔 Sounds on, tap to mute' : '🔕 Sounds muted, tap to unmute'}
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                {[
                  { id: 'bell', label: t('room.bell_chime') },
                  { id: 'horn', label: t('room.party_horn') },
                  { id: 'alert', label: t('room.warning') },
                  // The waiting-room knock: tap to hear the exact sound
                  // that plays when a guest asks to be admitted.
                  { id: 'admit-request', label: t('room.admit_knock') }
                ].map(s => (
                  <button 
                    key={s.id}
                    onClick={() => triggerSoundboard(s.id)}
                    className="premium-btn premium-btn-secondary"
                    style={{
                      justifyContent: 'center',
                      fontSize: '0.8rem',
                      height: '60px',
                      backgroundColor: 'rgba(255,255,255,0.02)'
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activePanel === 'info' && (
          <div className="meeting-side-panel" style={{
            width: '300px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            <div className="flex-between" style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #1E293B' }}>
              <h4 style={{ color: 'white', fontFamily: 'var(--font-heading)' }}>{t('room.meeting_credentials')}</h4>
              <button 
                onClick={() => setActivePanel('none')}
                className="panel-close-btn" aria-label={t('room.close_panel')}
              >
                &times;
              </button>
            </div>

            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, padding: '1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.meeting_title')}</span>
                <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'white' }}>{meetingTitle}</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.meeting_id_2')}</span>
                <div className="flex-between" style={{ backgroundColor: 'rgba(0,0,0,0.2)', padding: '0.5rem 0.75rem', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                  <code style={{ fontSize: '0.8rem', color: 'var(--color-accent)' }}>{meetingId}</code>
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(meetingId);
                      setCopiedInfo('details');
                      setTimeout(() => setCopiedInfo(null), 2000);
                    }}
                    style={{ background: 'none', border: 'none', color: 'var(--color-accent)', cursor: 'pointer' }}
                  >
                    {copiedInfo === 'details' ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>PASSCODE</span>
                <div className="flex-between" style={{ backgroundColor: 'rgba(0,0,0,0.2)', padding: '0.5rem 0.75rem', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                  <code style={{ fontSize: '0.8rem', color: 'white', letterSpacing: '0.1em' }}>{passcode}</code>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.invitation_link')}</span>
                <button
                  onClick={() => {
                    const inviteUrl = buildJoinLink(meetingId, passcode);
                    navigator.clipboard.writeText(inviteUrl);
                    setCopiedInfo('link');
                    setTimeout(() => setCopiedInfo(null), 2000);
                  }}
                  className="premium-btn premium-btn-accent"
                  style={{ width: '100%', justifyContent: 'center', gap: '0.5rem', fontSize: '0.8rem' }}
                >
                  {copiedInfo === 'link' ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedInfo === 'link' ? 'Copied Link!' : 'Copy Share Link'}</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#F1F5F9' }}>{t('room.invite_by_email')}</span>
                <input
                  type="email"
                  className="premium-input"
                  placeholder="person@example.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  style={{ fontSize: '0.8rem', padding: '0.5rem 0.75rem' }}
                />
                <button
                  onClick={() => {
                    if (!inviteEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) {
                      setInviteNote('Enter a valid email address first.');
                      return;
                    }
                    const link = buildJoinLink(meetingId, passcode);
                    const subject = encodeURIComponent(t('room.invite_subject', { v1: meetingTitle, v2: getLocalBrandName() }));
                    const body = encodeURIComponent(t('room.please_join_my_video_meeting', { v1: getLocalBrandName(), v2: meetingTitle, v3: link, v4: meetingId, v5: passcode || 'none - open link' }));
                    window.location.href = `mailto:${inviteEmail.trim()}?subject=${subject}&body=${body}`;
                    setInviteNote(t('dash.your_mail_app_opened_with', { v1: getLocalBrandName() }));
                  }}
                  className="premium-btn premium-btn-secondary"
                  style={{ width: '100%', justifyContent: 'center', gap: '0.5rem', fontSize: '0.8rem' }}
                >
                  <span>{t('room.email_invite')}</span>
                </button>
                {inviteNote && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{inviteNote}</span>}
              </div>
            </div>
          </div>
        )}
        {activePanel === 'workspace' && (
          <div className="meeting-side-panel" style={{
            width: '350px',
            borderLeft: '1px solid #1E293B',
            backgroundColor: 'rgba(11, 15, 25, 0.95)',
            display: 'flex',
            minHeight: 0,
            flexDirection: 'column',
            animation: 'slide-in 0.2s ease',
            zIndex: 5
          }}>
            {/* Tab Selector */}
            <div style={{ display: 'flex', borderBottom: '1px solid #1E293B' }}>
              <button 
                onClick={() => { setIsAgendaTabActive(false); setShowLiveTools(false); }}
                style={{
                  flex: 1,
                  padding: '1rem',
                  background: (!isAgendaTabActive && !showLiveTools) ? 'rgba(255,255,255,0.05)' : 'none',
                  border: 'none',
                  color: (!isAgendaTabActive && !showLiveTools) ? 'var(--color-accent)' : 'white',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.85rem'
                }}
              >
                {t('room.notes')}
              </button>
              <button 
                onClick={() => { setIsAgendaTabActive(true); setShowLiveTools(false); }}
                style={{
                  flex: 1,
                  padding: '1rem',
                  background: (isAgendaTabActive && !showLiveTools) ? 'rgba(255,255,255,0.05)' : 'none',
                  border: 'none',
                  color: (isAgendaTabActive && !showLiveTools) ? 'var(--color-accent)' : 'white',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.85rem'
                }}
              >
                {t('room.agenda')}
              </button>
              {/* Phase C2b, live tools: shared notes pad, document viewer, interpretation. */}
              <button 
                onClick={() => setShowLiveTools(true)}
                style={{
                  flex: 1,
                  padding: '1rem',
                  background: showLiveTools ? 'rgba(255,255,255,0.05)' : 'none',
                  border: 'none',
                  color: showLiveTools ? 'var(--color-accent)' : 'white',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.85rem'
                }}
              >
                {t('room.live')}
              </button>
            </div>

            {/* Content */}
            {showLiveTools ? (
              <div className="scroll-refined" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '1rem', gap: '0.75rem', overflowY: 'auto' }}>
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  {([['notes', 'Notes pad'], ['docs', 'Document'], ['interpret', 'Interpret']] as const).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setLiveToolsTab(key)}
                      style={{
                        padding: '4px 10px', fontSize: '0.75rem', borderRadius: '20px', border: 'none',
                        backgroundColor: liveToolsTab === key ? 'var(--color-accent)' : 'rgba(255,255,255,0.1)',
                        color: liveToolsTab === key ? 'black' : 'white', cursor: 'pointer', fontWeight: 700,
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {liveToolsTab === 'notes' && <MeetingNotesPanel meetingId={meetingId} myKey={myKey} isHost={isAdmin} />}
                {liveToolsTab === 'docs' && <DocumentViewerPanel meetingId={meetingId} isAdmin={isAdmin} canTurnExtra={amRemoteController} />}
                {liveToolsTab === 'interpret' && (
                  <>
                    <InterpretationPanel
                      meetingId={meetingId}
                      isAdmin={isAdmin}
                      myKey={myKey}
                      participants={[{ key: myKey, name: currentUser?.name || 'You' }, ...participants.map(p => ({ key: p.userId || p.id, name: p.name }))]}
                      state={interpretation}
                      listenMode={listenMode}
                      listenLang={listenLang}
                      onListenModeChange={changeListenMode}
                      onListenLangChange={changeListenLang}
                      onChanged={() => {
                        giinApi.getInterpretation(meetingId).then((res: any) => {
                          if (res?.ok === false) return;
                          const channels = Array.isArray(res.channels) && res.channels.length > 0
                            ? res.channels
                            : (res?.active && res.interpreterKey ? [{ interpreterKey: res.interpreterKey, interpreterName: res.interpreterName, interpreterLang: res.interpreterLang }] : []);
                          setInterpretation(res?.active
                            ? { active: true, interpreterKey: res.interpreterKey, interpreterName: res.interpreterName, interpreterLang: res.interpreterLang, channels }
                            : { active: false, channels: [] });
                        }).catch(() => { /* the 5 s poll refreshes it */ });
                      }}
                    />
                    <SignInterpreterPanel
                      meetingId={meetingId}
                      isAdmin={isAdmin}
                      myKey={myKey}
                      participants={[{ key: myKey, name: currentUser?.name || 'You' }, ...participants.map(p => ({ key: p.userId || p.id, name: p.name }))]}
                      state={signInterpreter}
                      signSpotlightAlways={signSpotlightAlways}
                      onToggleSignSpotlight={toggleSignSpotlight}
                      onChanged={() => {
                        giinApi.getSignInterpreter(meetingId).then((res: any) => {
                          if (res?.ok === false) return;
                          setSignInterpreter(res?.active ? { active: true, interpreterKey: res.interpreterKey, interpreterName: res.interpreterName } : { active: false });
                        }).catch(() => { /* the 5 s poll refreshes it */ });
                      }}
                    />
                  </>
                )}
              </div>
            ) : !isAgendaTabActive ? (
              <WorkspacePanel 
                meetingId={meetingId}
                workspaceUsers={participants.map(p => ({ name: p.name, role: p.role }))}
                initialNotes={initialNotes}
                meetingTitle={meetingTitle}
                onSaveWorkspaceData={(notes, itemsCount) => {
                  if (onSaveWorkspaceData) {
                    onSaveWorkspaceData(notes, itemsCount);
                  }
                  setInitialNotes(notes);
                  setActivePanel('none');
                }}
                onClose={() => setActivePanel('none')}
              />
            ) : (
              <div className="scroll-refined" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '1rem', gap: '0.75rem', overflowY: 'auto' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <ListChecks size={16} color="var(--color-accent)" />
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white' }}>{t('room.meeting_agenda_2')}</span>
                </div>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 }}>
                  {isAdmin ? 'Everyone sees this agenda.' : 'Set by host.'}
                </p>
                {isAdmin && (
                  <form onSubmit={(e) => { e.preventDefault(); handleAddAgendaItem(); }} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <input value={agendaInput} onChange={(e) => setAgendaInput(e.target.value)} placeholder={t('room.add_an_agenda_item')} className="premium-input" style={{ flex: 1, padding: '0.5rem 0.65rem', fontSize: '0.8rem', minWidth: 0 }} />
                      <button type="submit" className="premium-btn premium-btn-primary" style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}><Plus size={14} /> {t('room.add')}</button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>{t('room.start')}
                        <input type="time" value={newAgendaStart} onChange={(e) => setNewAgendaStart(e.target.value)} className="premium-input" style={{ padding: '0.35rem 0.5rem', fontSize: '0.8rem' }} />
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>{t('room.end')}
                        <input type="time" value={newAgendaEnd} onChange={(e) => setNewAgendaEnd(e.target.value)} className="premium-input" style={{ padding: '0.35rem 0.5rem', fontSize: '0.8rem' }} />
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>{t('agenda.duration')}
                        <input type="number" min={1} max={480} value={newAgendaDuration} onChange={(e) => setNewAgendaDuration(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))} className="premium-input" style={{ width: '64px', padding: '0.35rem 0.5rem', fontSize: '0.8rem' }} aria-label={t('agenda.duration')} />
                      </label>
                      <span>{t('room.optional_timed_items_alert_only')}</span>
                    </div>
                  </form>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {agendaItems.length === 0 ? (
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', padding: '1rem 0' }}>{isAdmin ? 'No agenda yet.' : 'No agenda yet.'}</p>
                  ) : agendaItems.map((item, idx) => (
                    <div key={item.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', padding: '0.6rem 0.75rem', border: '1px solid #1E293B', borderRadius: '8px', backgroundColor: 'rgba(250, 189, 2, 0.06)' }}>
                      <span style={{ width: '20px', height: '20px', borderRadius: '50%', backgroundColor: 'var(--color-accent)', color: '#0B0F19', fontSize: '0.7rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{idx + 1}</span>
                      <span style={{ flex: 1, fontSize: '0.85rem', color: 'white', lineHeight: 1.4 }}>
                        {((item.startTime && item.endTime) || item.durationMinutes) && (
                          <span style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center', fontSize: '0.72rem', color: 'var(--color-accent)', fontWeight: 700 }}>
                            {item.startTime && item.endTime ? `${formatAgendaTime(item.startTime)} to ${formatAgendaTime(item.endTime)}` : ''}
                            <AgendaTimerChip item={item} />
                          </span>
                        )}
                        {item.text}
                      </span>
                      {isAdmin && (
                        <button type="button" onClick={() => handleRemoveAgendaItem(item.id)} aria-label={t('room.remove_agenda_item')} style={{ background: 'none', border: 'none', color: '#EF4444', cursor: 'pointer', padding: '0.1rem', flexShrink: 0 }}><Trash2 size={14} /></button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Fix Round 8 (#3): a failed screen share stays visible, not a
          4-second toast that can be missed, with a one-tap retry. */}
      {screenShareError && (
        <div role="alert" style={{ margin: '0 1rem', padding: '0.6rem 0.9rem', backgroundColor: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.45)', borderRadius: '8px', color: '#FCA5A5', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span style={{ flex: 1, minWidth: '200px' }}>{screenShareError}</span>
          <button type="button" onClick={() => { setScreenShareError(null); void handleToggleScreenShare(); }} style={{ padding: '0.4rem 0.9rem', minHeight: '44px', borderRadius: '6px', border: 'none', backgroundColor: '#EF4444', color: 'white', fontWeight: 700, cursor: 'pointer' }}>{t('common.retry')}</button>
          <button type="button" onClick={() => setScreenShareError(null)} className="panel-close-btn" aria-label={t('room.dismiss')}>&times;</button>
        </div>
      )}

      {/* Device picker menus (mic + speaker, camera, speaker alone),
          opened from the chevron beside the mute / video / speaker
          buttons. One menu at a time, tap outside to close, pick a
          device to switch it live. */}
      {deviceMenu && (
        <>
          <div aria-hidden="true" onClick={() => { setDeviceMenu(null); setDeviceMenuAnchor(null); }} style={{ position: 'fixed', inset: 0, zIndex: 14000 }} />
          {/* Anchored to the chevron that opened it, fully opaque, and
              kept inside the viewport: the old centred menu floated over
              the middle of the video and, on glassy UI styles, the video
              showed through its translucent rows. */}
          <div className="scroll-refined device-menu solid-popover" style={{
            position: 'fixed',
            bottom: deviceMenuAnchor ? window.innerHeight - deviceMenuAnchor.top + 8 : 77,
            left: deviceMenuAnchor ? Math.min(Math.max(8, deviceMenuAnchor.left), Math.max(8, window.innerWidth - Math.min(300, window.innerWidth - 16) - 8)) : '50%',
            transform: deviceMenuAnchor ? 'none' : 'translateX(-50%)',
            width: 'min(300px, calc(100vw - 16px))',
            border: '1px solid var(--border-color)',
            borderRadius: '12px',
            padding: '0.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.35rem',
            zIndex: 15000,
            maxHeight: deviceMenuAnchor ? Math.min(340, Math.max(180, deviceMenuAnchor.top - 16)) : 'calc(100dvh - 170px)',
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)'
          }}>
            {deviceMenu === 'audio' && (
              <>
                <div style={{ fontSize: '0.65rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', padding: '0.35rem 0.85rem 0.1rem' }}>MICROPHONE</div>
                {deviceList.filter(d => d.kind === 'audioinput').map(d => (
                  <button key={d.deviceId} type="button" onClick={() => { void changeMicrophone(d.deviceId); setDeviceMenu(null); }} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'none', border: 'none', padding: '0.6rem 0.85rem', width: '100%', minHeight: '44px', borderRadius: '6px', color: 'var(--text-main)', fontSize: '0.85rem', cursor: 'pointer', textAlign: 'left' }}>
                    <Mic size={16} style={{ flexShrink: 0 }} />
                    <span style={{ flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.label || 'Microphone'}</span>
                    {selectedMic === d.deviceId && <Check size={16} style={{ flexShrink: 0, color: 'var(--color-accent)' }} />}
                  </button>
                ))}
                {deviceList.filter(d => d.kind === 'audioinput').length === 0 && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '0.35rem 0.85rem', margin: 0 }}>No microphones found.</p>
                )}
              </>
            )}
            {(deviceMenu === 'audio' || deviceMenu === 'speaker') && (
              <>
                <div style={{ fontSize: '0.65rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', padding: '0.35rem 0.85rem 0.1rem', ...(deviceMenu === 'audio' ? { borderTop: '1px solid var(--border-color)', marginTop: '0.35rem', paddingTop: '0.6rem' } : {}) }}>SPEAKER</div>
                {deviceList.filter(d => d.kind === 'audiooutput').map(d => (
                  <button key={d.deviceId} type="button" onClick={() => { changeSpeaker(d.deviceId); setDeviceMenu(null); }} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'none', border: 'none', padding: '0.6rem 0.85rem', width: '100%', minHeight: '44px', borderRadius: '6px', color: 'var(--text-main)', fontSize: '0.85rem', cursor: 'pointer', textAlign: 'left' }}>
                    <Volume2 size={16} style={{ flexShrink: 0 }} />
                    <span style={{ flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.label || 'Speaker'}</span>
                    {selectedSpeaker === d.deviceId && <Check size={16} style={{ flexShrink: 0, color: 'var(--color-accent)' }} />}
                  </button>
                ))}
                {deviceList.filter(d => d.kind === 'audiooutput').length === 0 && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '0.35rem 0.85rem', margin: 0 }}>No speakers found, using the default speaker.</p>
                )}
              </>
            )}
            {deviceMenu === 'video' && (
              <>
                <div style={{ fontSize: '0.65rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', padding: '0.35rem 0.85rem 0.1rem' }}>CAMERA</div>
                {deviceList.filter(d => d.kind === 'videoinput').map(d => (
                  <button key={d.deviceId} type="button" onClick={() => { void changeCamera(d.deviceId); setDeviceMenu(null); }} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'none', border: 'none', padding: '0.6rem 0.85rem', width: '100%', minHeight: '44px', borderRadius: '6px', color: 'var(--text-main)', fontSize: '0.85rem', cursor: 'pointer', textAlign: 'left' }}>
                    <VideoIcon size={16} style={{ flexShrink: 0 }} />
                    <span style={{ flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.label || 'Camera'}</span>
                    {selectedCamera === d.deviceId && <Check size={16} style={{ flexShrink: 0, color: 'var(--color-accent)' }} />}
                  </button>
                ))}
                {deviceList.filter(d => d.kind === 'videoinput').length === 0 && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '0.35rem 0.85rem', margin: 0 }}>No cameras found.</p>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Phase 7 (E12): visible encryption status banner, above the
          toolbar. The small chip in the toolbar only says "Encrypted
          media"; this banner states plainly what is covered (audio
          and video only) and what is NOT covered (chat, files,
          recordings, transcripts). When media on this device is not
          actually encrypted (no passcode entered), it says so instead
          of pretending. Dismiss is per session only. */}
      {e2eeEnabled && !e2eeBannerDismissed && (
        <div
          role="status"
          style={{
            display: 'flex', alignItems: 'flex-start', gap: '0.75rem',
            margin: '0 1rem 0.5rem', padding: '0.6rem 0.9rem', borderRadius: '8px',
            border: `1px solid ${e2eeActive ? 'rgba(16,185,129,0.5)' : 'rgba(245,158,11,0.5)'}`,
            backgroundColor: e2eeActive ? 'rgba(16,185,129,0.08)' : 'rgba(245,158,11,0.08)',
            color: 'white', fontSize: '0.85rem', lineHeight: 1.5,
          }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong>{t('room.e2ee_banner_title')}: </strong>
            {t('room.e2ee_banner_covered')}{' '}
            <span style={{ color: e2eeActive ? '#A7F3D0' : '#FDE68A' }}>{t('room.e2ee_banner_not_covered')}</span>
            {!e2eeActive && (
              <span style={{ display: 'block', marginTop: '0.25rem' }}>{t('room.e2ee_banner_standard_here')}</span>
            )}
          </span>
          <button
            type="button"
            onClick={() => setE2eeBannerDismissed(true)}
            aria-label={t('room.e2ee_banner_dismiss')}
            title={t('room.e2ee_banner_dismiss')}
            style={{ background: 'none', border: '1px solid #1E293B', borderRadius: '6px', color: 'var(--text-muted)', cursor: 'pointer', padding: '0.3rem 0.5rem', fontSize: '0.8rem', flexShrink: 0, whiteSpace: 'nowrap' }}
          >
            {t('room.e2ee_banner_dismiss')}
          </button>
        </div>
      )}

      {/* Toolbar / Controls */}
      {isDirectCall ? (
        <div className="direct-call-pill" style={{
          position: 'absolute',
          bottom: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          maxWidth: 'calc(100vw - 32px)',
          justifyContent: 'center',
          gap: '1rem',
          padding: '0.75rem 1.5rem',
          borderRadius: '40px',
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          zIndex: 100,
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4)',
          transition: 'all 0.3s ease'
        }}>
          {/* Mute Audio, with a device picker chevron (mic + speaker). */}
          <div style={{ display: 'flex', alignItems: 'center', position: 'relative', flexShrink: 0 }}>
            <button
              onClick={toggleMute} disabled={isAudience} aria-disabled={isAudience}
              style={{
                width: '48px',
                height: '56px',
                borderRadius: '14px 0 0 14px',
                backgroundColor: isMuted ? '#EF4444' : 'rgba(255, 255, 255, 0.1)',
                border: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                color: 'white',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                backdropFilter: 'blur(4px)'
              }}
              title={isMuted ? "Unmute Mic (M)" : "Mute Mic (M)"}
            >
              {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
              <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{isMuted ? t('room.unmute') : t('room.mute')}</span>
            </button>
            <button
              type="button"
              className="device-chevron"
              onClick={(e) => toggleDeviceMenu('audio', e)}
              aria-label="Choose microphone and speaker"
              title="Choose microphone and speaker"
              style={{
                width: '20px',
                height: '56px',
                borderRadius: '0 14px 14px 0',
                backgroundColor: isMuted ? '#EF4444' : 'rgba(255, 255, 255, 0.1)',
                border: 'none',
                borderLeft: '1px solid rgba(255,255,255,0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'white',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              <ChevronUp size={12} />
            </button>
          </div>

          {/* Feature 17: AI noise cleaning toggle, on by default. */}
          <button
            className="mobile-hidden"
            onClick={() => void toggleNoiseSuppression()}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: isNoiseSuppressionOn && noiseSuppressionStatus !== 'unavailable' ? 'var(--color-accent)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: isNoiseSuppressionOn && noiseSuppressionStatus !== 'unavailable' ? 'black' : 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              backdropFilter: 'blur(4px)'
            }}
            title={noiseSuppressionStatus === 'unavailable' ? 'Noise cleaning could not start on this device, your normal microphone is still on' : isNoiseSuppressionOn ? 'Noise cleaning: on, background noise is removed before others hear it' : 'Noise cleaning: off, turn on to remove background noise'}
          >
            <AudioLines size={18} />
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{isNoiseSuppressionOn ? 'Clean' : 'Noise'}</span>
          </button>

          {/* Toggle Video, with a device picker chevron (camera). */}
          <div style={{ display: 'flex', alignItems: 'center', position: 'relative', flexShrink: 0 }}>
            <button
              onClick={toggleVideo} disabled={isAudience} aria-disabled={isAudience}
              style={{
                width: '48px',
                height: '56px',
                borderRadius: '14px 0 0 14px',
                backgroundColor: !isVideoOn ? '#EF4444' : 'rgba(255, 255, 255, 0.1)',
                border: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                color: 'white',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                backdropFilter: 'blur(4px)'
              }}
              title={isVideoOn ? "Turn Camera Off (V)" : "Turn Camera On (V)"}
            >
              {isVideoOn ? <VideoIcon size={18} /> : <VideoOff size={18} />}
              <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{isVideoOn ? 'Cam Off' : 'Cam On'}</span>
            </button>
            <button
              type="button"
              className="device-chevron"
              onClick={(e) => toggleDeviceMenu('video', e)}
              aria-label="Choose camera"
              title="Choose camera"
              style={{
                width: '20px',
                height: '56px',
                borderRadius: '0 14px 14px 0',
                backgroundColor: !isVideoOn ? '#EF4444' : 'rgba(255, 255, 255, 0.1)',
                border: 'none',
                borderLeft: '1px solid rgba(255,255,255,0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'white',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              <ChevronUp size={12} />
            </button>
          </div>

          {/* Toggle Screen Share: hidden for the interview candidate,
              who cannot share their screen in an interview. */}
          <button
            disabled={screenShareStarting}
            onClick={handleToggleScreenShare}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: isScreenSharing ? 'var(--color-accent)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: isInterviewCandidate ? 'none' : 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: isScreenSharing ? 'black' : 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={t('room.share_screen_s')}
          >
            <Monitor size={18} />
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{screenShareStarting ? 'Starting…' : isScreenSharing ? 'Stop Share' : 'Share'}</span>
          </button>

          {/* Phase C2b (5), screen share sound, one clear toggle.
              Sound shares only while the sharer has it on. */}
          <button
            className="mobile-hidden"
            onClick={() => setShareSound(!shareSoundOn)}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: shareSoundOn ? 'var(--color-accent)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: shareSoundOn ? 'black' : 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={shareSoundOn ? 'Screen sound is on, others hear the sound of what you share' : 'Screen sound is off, others hear your voice only'}
          >
            {shareSoundOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{shareSoundOn ? 'Sound On' : 'Sound Off'}</span>
          </button>

          {/* Speakers, one-tap feedback breaker (Fix Round 8 #4) */}
          <button
            className="mobile-hidden"
            onClick={() => setIsSpeakersMuted(!isSpeakersMuted)}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: isSpeakersMuted ? '#EF4444' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={isSpeakersMuted ? 'Unmute speakers' : 'Mute speakers (stops echo / feedback)'}
          >
            {isSpeakersMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{isSpeakersMuted ? 'Unmute' : 'Speakers'}</span>
          </button>

          {/* Record (local, on this device) */}
          <button
            className="mobile-hidden"
            onClick={() => { if (isRecording) { stopRecording(); setConsentRecording(false); } else if (isP2PCall) { requestRecordingConsent(); } else { startRecording(); } }}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: isRecording ? '#EF4444' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              backdropFilter: 'blur(4px)'
            }}
            title={isRecording ? 'Stop recording (saves to this device)' : 'Record on this device'}
          >
            <span style={{ width: '18px', height: '18px', borderRadius: '50%', backgroundColor: isRecording ? 'white' : '#EF4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: isRecording ? '2px' : '50%', backgroundColor: isRecording ? '#EF4444' : 'white' }} />
            </span>
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{isRecording ? formatElapsedTime(recordingSeconds) : 'Record'}</span>
          </button>

          {/* Picture-in-Picture Popout Button */}
          <button
            className="mobile-hidden"
            onClick={handleTogglePictureInPicture}
            aria-label={t('room.pop_out_floating_video_picture')}
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '50%',
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={t('room.pop_out_floating_video_picture')}
          >
            <Maximize2 size={20} />
          </button>

          {/* Phase 3 (A11): pop-out video window, a separate browser window. */}
          <button
            type="button"
            className="mobile-hidden"
            onClick={handleTogglePopOutWindow}
            aria-label={isPopoutOpen ? t('room.close_pop_out_window') : t('room.pop_out_video_window')}
            aria-pressed={isPopoutOpen}
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '50%',
              backgroundColor: isPopoutOpen ? 'var(--color-accent)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: isPopoutOpen ? 'black' : 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={isPopoutOpen ? t('room.close_pop_out_window') : t('room.pop_out_video_window')}
          >
            <ExternalLink size={20} />
          </button>

          {/* Live Interview Mode: interviewer dashboard. Only for
              interviewers; the badge is the live flag count. */}
          {interview && isInterviewViewer && (
            <button
              onClick={() => setActivePanel(activePanel === 'interview' ? 'none' : 'interview')}
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '14px',
                backgroundColor: activePanel === 'interview' ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.1)',
                border: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                color: 'white',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                position: 'relative'
              }}
              title={t('interview.interview_dashboard')}
            >
              <ListChecks size={18} />
              <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{t('interview.interview_short')}</span>
              {interviewFlags.length > 0 && (
                <span style={{
                  position: 'absolute',
                  top: '-4px',
                  right: '-4px',
                  minWidth: '18px',
                  height: '18px',
                  borderRadius: '9px',
                  backgroundColor: '#EF4444',
                  color: 'white',
                  fontSize: '0.65rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 4px'
                }}>{interviewFlags.length > 99 ? '99+' : interviewFlags.length}</span>
              )}
            </button>
          )}

          {/* One Broadcast entry: platform, go live, stage, health.
              The red LIVE mark shows while streaming. */}
          {canControlStage && (
            <button
              onClick={() => setActivePanel(activePanel === 'broadcast' ? 'none' : 'broadcast')}
              aria-label="Broadcast"
              aria-pressed={activePanel === 'broadcast'}
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '14px',
                backgroundColor: activePanel === 'broadcast' ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.1)',
                border: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                color: 'white',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                position: 'relative'
              }}
              title="Broadcast"
            >
              <Radio size={18} />
              <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>Broadcast</span>
              {isStreaming && (
                <span style={{
                  position: 'absolute',
                  top: '-4px',
                  right: '-4px',
                  minWidth: '18px',
                  height: '18px',
                  borderRadius: '9px',
                  backgroundColor: '#EF4444',
                  color: 'white',
                  fontSize: '0.55rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 4px'
                }}>LIVE</span>
              )}
            </button>
          )}

          {/* Phase 3 (A13): backstage green room. */}
          <button
            onClick={() => setActivePanel(activePanel === 'greenroom' ? 'none' : 'greenroom')}
            aria-label={t('greenroom.title')}
            aria-pressed={activePanel === 'greenroom'}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: activePanel === 'greenroom' ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              position: 'relative'
            }}
            title={t('greenroom.title')}
          >
            <DoorOpen size={18} />
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{t('greenroom.title')}</span>
            {greenRoom.enabled && !greenRoom.live && (
              <span style={{
                position: 'absolute',
                top: '-4px',
                right: '-4px',
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                backgroundColor: '#F59E0B',
                border: '2px solid #0B0F19'
              }} />
            )}
          </button>

          {/* Toggle Chat Panel */}
          <button 
            onClick={() => {
              if (activePanel === 'chat') {
                setActivePanel('none');
              } else {
                setActivePanel('chat');
                setChatCenterTab('chat');
                setUnreadChatCount(0);
              }
            }}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: activePanel === 'chat' ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              position: 'relative'
            }}
            title={t('room.chat_c')}
          >
            <MessageSquare size={18} />
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{t('room.chat')}</span>
            {unreadChatCount > 0 && activePanel !== 'chat' && (
              <span style={{
                position: 'absolute',
                top: '-4px',
                right: '-4px',
                minWidth: '20px',
                height: '20px',
                padding: '0 5px',
                borderRadius: '10px',
                backgroundColor: '#EF4444',
                color: 'white',
                fontSize: '0.7rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '2px solid #0B0F19',
                animation: 'pulse-red 1.5s ease-out infinite'
              }}>
                {unreadChatCount > 9 ? '9+' : unreadChatCount}
              </span>
            )}
          </button>

          {/* Toggle Workspace notes Panel */}
          <button 
            className="mobile-hidden"
            onClick={() => setActivePanel(activePanel === 'workspace' ? 'none' : 'workspace')}
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '50%',
              backgroundColor: activePanel === 'workspace' ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={t('room.workspace_notes')}
          >
            <Edit2 size={20} />
          </button>

          {/* Phase B (15): Layout, Grid / Speaker / Side-by-side. Phase C2a (8) adds Focus. The spotlight (host pick, else pin, else speaker) drives speaker, side-by-side and focus. */}
          <button 
            onClick={() => setLayoutMode(nextLayoutMode(layoutMode))}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: (layoutMode === 'speaker' || layoutMode === 'focus') ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={layoutModeHint(layoutMode)}
          >
            {layoutMode === 'grid' ? <LayoutGrid size={18} /> : <LayoutList size={18} />}
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{layoutMode === 'grid' ? t('room.layoutSpeaker') : layoutMode === 'speaker' ? t('room.layoutSide') : layoutMode === 'side' ? t('room.layoutFocus') : t('room.layoutGrid')}</span>
          </button>

          {/* Phase 3 (A6): auto spotlight toggle. When on, the person speaking moves to the big card in speaker, side-by-side and focus views. A host spotlight or your pin always wins over it. */}
          <button
            type="button"
            onClick={toggleAutoSpotlight}
            aria-pressed={autoSpotlight}
            aria-label={t('room.auto_spotlight')}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: autoSpotlight ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={autoSpotlight ? t('room.auto_spotlight_on') : t('room.auto_spotlight_off')}
          >
            <Sparkles size={18} />
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{t('room.auto_spotlight')}</span>
          </button>

          {/* Phase 7 (E4): always show the sign interpreter large, on
              my screen only. A real button, keyboard operable, with a
              pressed state and a label. With no sign interpreter
              designated, tapping it says so. */}
          <button
            type="button"
            onClick={toggleSignSpotlight}
            aria-pressed={signSpotlightAlways}
            aria-label={t('room.sign_interpreter_large')}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: signSpotlightAlways ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={signSpotlightAlways ? t('room.sign_interpreter_spotlight_on') : t('room.sign_interpreter_spotlight_off')}
          >
            <Hand size={18} />
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{t('room.sign_interpreter_large')}</span>
          </button>

          {/* Parity Wave B (Calls, New 27): live call quality meter.
              One tap switches low-data mode on or off, reusing the
              existing low-bandwidth mode. */}
          {(() => {
            const word = connectionQuality === 'excellent' ? t('room.quality_excellent') : connectionQuality === 'good' ? t('room.quality_good') : connectionQuality === 'poor' ? t('room.quality_weak') : connectionQuality === 'lost' ? t('room.quality_poor') : t('room.quality_unknown');
            const color = word === t('room.quality_excellent') || word === t('room.quality_good') ? '#10B981' : word === t('room.quality_weak') ? '#F59E0B' : word === t('room.quality_poor') ? '#EF4444' : '#64748B';
            return (
              <button
                onClick={() => void setLowBandwidthMode(!lowBandwidthRef.current)}
                title={lowBandwidth ? t('room.low_data_on_tap_off') : t('room.quality_tap_low_data')}
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '14px',
                  backgroundColor: lowBandwidth ? 'rgba(250, 189, 2, 0.15)' : 'rgba(255, 255, 255, 0.1)',
                  border: lowBandwidth ? '1px solid #FABD02' : 'none',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '2px',
                  color: 'white',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  backdropFilter: 'blur(4px)'
                }}
              >
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: color }} />
                <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{lowBandwidth ? t('room.low_data') : word}</span>
              </button>
            );
          })()}

          {/* Parity Wave B (Calls, New 26): minimise the 1 to 1 call to
              the floating window, so the call keeps running while the
              user works elsewhere in the app. The floating window has
              its own way back to full screen. */}
          <button
            onClick={() => onMinimizeToggle?.(true)}
            title={t('room.minimize_to_floating_window')}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
              border: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              backdropFilter: 'blur(4px)'
            }}
          >
            <Minimize2 size={18} />
            <span style={{ fontSize: '0.55rem', fontWeight: 600 }}>{t('room.minimize')}</span>
          </button>

          {/* End Call / Hang Up */}
          <button 
            onClick={handleLeaveOrEnd}
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: '#EF4444',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'white',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              boxShadow: '0 8px 20px rgba(239, 68, 68, 0.4)'
            }}
            title={t('room.end_call')}
          >
            <PhoneOff size={24} />
          </button>
        </div>
      ) : (
        <div className="meeting-toolbar" style={{ position: 'relative' }}>
          {/* Left Side details */}
          <div className="meeting-toolbar-left" style={{ gap: '0.5rem' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>ID: </span>
            <span style={{ color: 'var(--text-main)', fontWeight: 600, fontSize: '0.85rem' }}>{meetingId.slice(0, 8)}</span>
            {/* Phase D (37): media encryption state, in plain words. */}
            {e2eeEnabled && (
              <span
                title={e2eeActive
                  ? 'Media encrypted. Chat not covered.'
                  : 'Standard encryption only here.'}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginLeft: '0.5rem', color: e2eeActive ? '#10B981' : '#F59E0B', fontSize: '0.8rem', fontWeight: 600 }}
              >
                {e2eeActive ? 'Encrypted media' : 'Encryption on, standard media here'}
              </span>
            )}
            {e2eeWarning && (
              <span style={{ fontSize: '0.75rem', color: '#FCA5A5', maxWidth: '320px' }}>{e2eeWarning}</span>
            )}
            {/* Fix Round 8 (Evidence 1): the room retries the video
                server on its own while on a direct connection, but the
                host can also force one retry from here. */}
            {engineType === 'P2P' && isAdmin && (
              <Tooltip label={t('room.retry_video')} tapMode="activate">
              <button
                onClick={handleRetryLiveKit}
                className="premium-btn premium-btn-secondary"
                style={{ padding: '0.35rem 0.55rem', fontSize: '0.75rem', borderRadius: '6px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                aria-label={t('room.retry_video')}
              >
                <RotateCcw size={14} />
              </button>
              </Tooltip>
            )}
            {/* Phase A (5): the old "{avg} ms" text lived here, the
                plain-words indicator above replaces it. */}
          </div>

          {/* Center Controls */}
          <div className="meeting-toolbar-center" style={{ gap: '0.75rem', position: 'relative' }}>
            {/* Mute Audio, with a device picker chevron (mic + speaker).
                The round button still mutes with one tap, the chevron
                only opens the device choice. */}
            <div style={{ display: 'flex', alignItems: 'center', position: 'relative', flexShrink: 0 }}>
              <Tooltip label={isMuted ? t('room.unmute_mic') : t('room.mute_mic')} tapMode="activate">
              <button
                className="toolbar-control-btn"
                onClick={toggleMute} disabled={isAudience} aria-disabled={isAudience} aria-label={isMuted ? t('room.unmute_mic') : t('room.mute_mic')}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: isMuted ? '#EF4444' : '#1E293B',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
              >
                {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
              </Tooltip>
              <Tooltip label={t('room.choose_mic_speaker')} tapMode="activate">
              <button
                type="button"
                className="device-chevron"
                onClick={(e) => toggleDeviceMenu('audio', e)}
                aria-label={t('room.choose_mic_speaker')}
                style={{
                  width: '18px',
                  height: '40px',
                  marginLeft: '-7px',
                  borderRadius: '0 20px 20px 0',
                  backgroundColor: isMuted ? '#EF4444' : '#1E293B',
                  border: 'none',
                  borderLeft: '1px solid rgba(255,255,255,0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <ChevronUp size={12} />
              </button>
              </Tooltip>
            </div>

            {/* Noise cleaning lives in the More menu now. */}

            {/* Stop Video, with a device picker chevron (camera).
                The round button still turns video on and off with one
                tap, the chevron only opens the camera choice. */}
            <div style={{ display: 'flex', alignItems: 'center', position: 'relative', flexShrink: 0 }}>
              <Tooltip label={isVideoOn ? t('room.camera_off') : t('room.camera_on')} tapMode="activate">
              <button
                className="toolbar-control-btn"
                onClick={toggleVideo} disabled={isAudience} aria-disabled={isAudience} aria-label={isVideoOn ? t('room.camera_off') : t('room.camera_on')}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: !isVideoOn ? '#EF4444' : '#1E293B',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
              >
                {isVideoOn ? <VideoIcon size={18} /> : <VideoOff size={18} />}
              </button>
              </Tooltip>
              <Tooltip label={t('room.choose_camera')} tapMode="activate">
              <button
                type="button"
                className="device-chevron"
                onClick={(e) => toggleDeviceMenu('video', e)}
                aria-label={t('room.choose_camera')}
                style={{
                  width: '18px',
                  height: '40px',
                  marginLeft: '-7px',
                  borderRadius: '0 20px 20px 0',
                  backgroundColor: !isVideoOn ? '#EF4444' : '#1E293B',
                  border: 'none',
                  borderLeft: '1px solid rgba(255,255,255,0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <ChevronUp size={12} />
              </button>
              </Tooltip>
            </div>

            {/* Speaker output, with a device picker chevron. The
                round button mutes all speakers with one tap (the
                feedback breaker), the chevron only opens the speaker
                choice. Hidden on phones, where the bar is already
                full: the speaker list stays one tap away in the
                microphone chevron menu, and mute lives in More. */}
            <div className="mobile-hidden" style={{ display: 'flex', alignItems: 'center', position: 'relative', flexShrink: 0 }}>
              <Tooltip label={isSpeakersMuted ? t('room.unmute_speakers') : t('room.mute_speakers')} tapMode="activate">
              <button
                className="toolbar-control-btn"
                onClick={() => setIsSpeakersMuted(!isSpeakersMuted)} aria-label={isSpeakersMuted ? t('room.unmute_speakers') : t('room.mute_speakers')}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: isSpeakersMuted ? '#EF4444' : '#1E293B',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
              >
                {isSpeakersMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
              </Tooltip>
              <Tooltip label={t('room.choose_speaker')} tapMode="activate">
              <button
                type="button"
                className="device-chevron"
                onClick={(e) => toggleDeviceMenu('speaker', e)}
                aria-label={t('room.choose_speaker')}
                style={{
                  width: '18px',
                  height: '40px',
                  marginLeft: '-7px',
                  borderRadius: '0 20px 20px 0',
                  backgroundColor: isSpeakersMuted ? '#EF4444' : '#1E293B',
                  border: 'none',
                  borderLeft: '1px solid rgba(255,255,255,0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <ChevronUp size={12} />
              </button>
              </Tooltip>
            </div>

            {/* Screen Share: hidden for the interview candidate,
                who cannot share their screen in an interview. */}
            <Tooltip label={isScreenShareBlockedForGuests && !isAdmin ? t('room.screenshare_blocked') : t('room.toggle_screenshare')} tapMode="activate">
            <button
              className="toolbar-control-btn"
              disabled={screenShareStarting}
              onClick={handleToggleScreenShare} aria-label={isScreenShareBlockedForGuests && !isAdmin ? t('room.screenshare_blocked') : t('room.toggle_screenshare')}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: isScreenSharing ? 'var(--color-accent)' : '#1E293B',
                border: 'none',
                display: isInterviewCandidate ? 'none' : 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: isScreenSharing ? 'black' : 'white',
                cursor: (isScreenShareBlockedForGuests && !isAdmin) ? 'not-allowed' : 'pointer',
                transition: 'all var(--transition-fast)',
                opacity: (isScreenShareBlockedForGuests && !isAdmin) ? 0.5 : 1
              }}
            >
              <Monitor size={18} />
            </button>
            </Tooltip>

            {/* Speakers mute lives in the More menu now. */}

            {/* Device settings live in the More menu now, and as the
                chevron pickers on the mute and video buttons. */}

            {/* Fullscreen lives in the More menu now. */}

            {/* Hand Raise / Lower. Hidden on phones: the button lives in
                the More menu there, so the bottom bar stays one row. */}
            <div ref={handRaiseRef} style={{ position: 'relative' }}>
              <Tooltip label={localHandRaised ? t('room.lower_hand') : t('room.raise_hand')} tapMode="activate">
              <button 
                className="toolbar-control-btn"
                onClick={() => {
                  if (localHandRaised) {
                    toggleHandRaise();
                  } else {
                    setShowHandRaiseMenu(!showHandRaiseMenu);
                  }
                }}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: localHandRaised ? 'var(--color-accent)' : '#1E293B',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: localHandRaised ? 'black' : 'white',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
                aria-label={localHandRaised ? t('room.lower_hand') : t('room.raise_hand')}
              >
                <Hand size={18} />
              </button>
              </Tooltip>
              
              {/* Tap outside the sheet to close it (mobile) */}
            {showHandRaiseMenu && window.innerWidth < 768 && (
              <div
                aria-hidden="true"
                onClick={() => setShowHandRaiseMenu(false)}
                style={{ position: 'fixed', inset: 0, zIndex: 9999 }}
              />
            )}
            {showHandRaiseMenu && (
                <div 
                  className="hand-raise-menu-container scroll-refined"
                  style={{
                    position: window.innerWidth < 768 ? 'fixed' : 'absolute',
                    bottom: window.innerWidth < 768 ? 'calc(65px + env(safe-area-inset-bottom))' : '55px',
                    left: window.innerWidth < 768 ? '0' : '50%',
                    right: window.innerWidth < 768 ? '0' : 'auto',
                    transform: window.innerWidth < 768 ? 'none' : 'translateX(-50%)',
                    width: window.innerWidth < 768 ? '100%' : '320px',
                    backgroundColor: 'rgba(15, 23, 42, 0.98)',
                    border: window.innerWidth < 768 ? 'none' : '1px solid #1E293B',
                    borderTop: window.innerWidth < 768 ? '1px solid #1E293B' : '1px solid #1E293B',
                    borderRadius: window.innerWidth < 768 ? '20px 20px 0 0' : '12px',
                    padding: window.innerWidth < 768 ? '1rem 1rem calc(1.25rem + env(safe-area-inset-bottom))' : '1.5rem',
                    maxHeight: window.innerWidth < 768 ? 'calc(100dvh - 170px)' : 'calc(100dvh - 80px)',
                    overflowY: 'auto',
                    overscrollBehavior: 'contain',
                    zIndex: 10000,
                    boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
                    backdropFilter: 'blur(20px)',
                    animation: window.innerWidth < 768 ? 'slide-up 0.3s ease-out' : 'pop-in 0.2s ease',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '1rem'
                  }}
                >
                  {window.innerWidth < 768 && (
                    <div style={{ width: '40px', height: '4px', backgroundColor: '#475569', borderRadius: '2px', margin: '0 auto', flexShrink: 0 }} />
                  )}
                  
                  <div className="flex-between" style={{ marginBottom: '0.25rem', flexShrink: 0 }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: 800, color: 'white', fontFamily: 'var(--font-heading)' }}>
                      {t('room.raise_hand')}
                    </span>
                    <button 
                      onClick={() => setShowHandRaiseMenu(false)}
                      className="panel-close-btn" aria-label={t('room.close_raise_hand_menu')}
                    >
                      &times;
                    </button>
                  </div>

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gridAutoRows: '1fr',
                    alignItems: 'stretch',
                    flexShrink: 0,
                    gap: '0.75rem',
                    width: '100%'
                  }}>
                    {[
                      { label: t('room.question'), value: 'Question', color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.12)' },
                      { label: t('room.comment'), value: 'Comment', color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)' },
                      { label: t('room.idea'), value: 'Idea', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.12)' },
                      { label: t('room.urgent'), value: 'Urgent', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)' }
                    ].map(r => (
                      <button
                        key={r.value}
                        onClick={() => toggleHandRaise(r.label)}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          minWidth: 0,
                          height: '100%',
                          minHeight: '104px',
                          flexShrink: 0,
                          alignItems: 'flex-start',
                          padding: '0.75rem',
                          borderRadius: '8px',
                          border: `1px solid rgba(255, 255, 255, 0.05)`,
                          backgroundColor: r.bg,
                          cursor: 'pointer',
                          textAlign: 'left',
                          overflowWrap: 'break-word',
                          transition: 'all 0.15s ease'
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'scale(1.03)';
                          e.currentTarget.style.borderColor = r.color;
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'scale(1)';
                          e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.05)';
                        }}
                      >
                        <span style={{ fontSize: '1.25rem', lineHeight: 1, height: '28px', display: 'flex', alignItems: 'center', marginBottom: '0.25rem', flexShrink: 0 }}>{r.label.split(' ')[0]}</span>
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white', lineHeight: 1.25, overflowWrap: 'break-word' }}>{r.label.split(' ')[1]}</span>
                      </button>
                    ))}
                  </div>

                  <hr style={{ border: 'none', borderBottom: '1px solid #1E293B', margin: '0.25rem 0', flexShrink: 0 }} />

                  <button
                    onClick={() => toggleHandRaise()}
                    style={{
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      padding: '0.75rem',
                      borderRadius: '8px',
                      border: '1px dashed var(--color-accent)',
                      background: 'rgba(250, 189, 2, 0.05)',
                      color: 'var(--color-accent)',
                      fontSize: '0.85rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.12)'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'}
                  >
                    {t('room.just_raise_hand')}
                  </button>
                </div>
              )}
            </div>

            {/* Annotate Screen */}
            {isScreenSharing && (
              <Tooltip label={t('room.draw_annotations')} tapMode="activate">
              <button 
                className="toolbar-control-btn"
                onClick={() => setIsAnnotating(!isAnnotating)}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: isAnnotating ? 'var(--color-primary)' : '#1E293B',
                  border: isAnnotating ? '1px solid var(--color-accent)' : 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: isAnnotating ? 'var(--color-accent)' : 'white',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
                aria-label={t('room.draw_annotations')}
              >
                <Edit2 size={18} />
              </button>
              </Tooltip>
            )}

            {/* Phase 1: Q&A Hub on the control bar, next to Reactions.
                Opens the Q&A Hub directly (polls panel, Q&A tab).
                Tapping again while the Hub is open closes the panel.
                On phones this button is hidden and the More menu item
                below opens the same Hub. */}
            <Tooltip label={t('qa.open_q_a_hub')} tapMode="activate">
            <button
              className="toolbar-control-btn mobile-hidden"
              onClick={() => {
                if (activePanel === 'polls' && isQAActive) setActivePanel('none');
                else { setActivePanel('polls'); setIsQAActive(true); }
              }}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: activePanel === 'polls' && isQAActive ? 'var(--color-accent)' : '#1E293B',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: activePanel === 'polls' && isQAActive ? 'black' : 'white',
                cursor: 'pointer',
                transition: 'all var(--transition-fast)'
              }}
              aria-label={t('qa.open_q_a_hub')}
            >
              <HelpCircle size={18} />
            </button>
            </Tooltip>

            {/* Reactions, floating emoji for everyone. The button
                sits in the bar next to raise hand on desktop; on
                phones it is hidden and the More menu item opens the
                same picker. The picker is anchored above this button,
                and falls back to centred when the button is hidden. */}
            <div ref={emojiMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
              <Tooltip label={t('room.reactions')} tapMode="activate">
              <button
                ref={reactionsBtnRef}
                className="toolbar-control-btn mobile-hidden"
                onClick={() => setShowEmojiReactions(v => !v)}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: showEmojiReactions ? 'var(--color-accent)' : '#1E293B',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: showEmojiReactions ? 'black' : 'white',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
                aria-label={t('room.reactions')}
              >
                <Smile size={18} />
              </button>
              </Tooltip>
              {showEmojiReactions && (
                <div style={{
                  position: 'fixed',
                  bottom: reactionsPickerBottom,
                  left: reactionsPickerAnchored ? reactionsPickerLeft : '50%',
                  transform: reactionsPickerAnchored ? 'none' : 'translateX(-50%)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '8px',
                  backgroundColor: '#0F172A',
                  padding: '8px 12px', maxWidth: 'calc(100vw - 16px)',
                  borderRadius: '24px',
                  border: '1px solid #1E293B',
                  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)',
                  zIndex: 9999
                }}>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
                  {['👏', '👍', '❤️', '😂', '😮', '🎉'].map(emoji => (
                    <button
                      key={emoji}
                      onClick={() => sendReaction(emoji)}
                      style={{
                        background: 'none',
                        border: 'none',
                        fontSize: '2rem',
                        cursor: 'pointer',
                        transition: 'transform 0.15s ease',
                        padding: 0,
                        width: '52px',
                        height: '52px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.25)'}
                      onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                    >
                      {emoji}
                    </button>
                  ))}
                  </div>
                  <div style={{ display: 'flex', gap: '6px', borderTop: '1px solid #1E293B', paddingTop: '8px' }}>
                    {([['yes', 'Yes'], ['no', 'No']] as const).map(([kind, label]) => (
                      <button
                        key={kind}
                        onClick={() => sendQuickFeedback(kind)}
                        style={{
                          padding: '0.35rem 0.7rem',
                          borderRadius: '999px',
                          border: '1px solid rgba(250, 189, 2, 0.45)',
                          backgroundColor: 'rgba(250, 189, 2, 0.1)',
                          color: '#FDE68A',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          minHeight: '36px',
                        }}
                      >
                        {label} {quickFeedback[kind] > 0 ? quickFeedback[kind] : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* More Options Dropdown Toggle */}
            <Tooltip label={t('room.more_options')} tapMode="activate">
            <button 
              className="toolbar-control-btn"
              onClick={() => setShowMoreMenu(!showMoreMenu)}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                backgroundColor: showMoreMenu ? 'rgba(255, 255, 255, 0.15)' : '#1E293B',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'white',
                cursor: 'pointer',
                transition: 'all var(--transition-fast)'
              }}
            >
              <MoreHorizontal size={18} />
            </button>
            </Tooltip>

            {/* Floating More Options Menu */}
            {showMoreMenu && (
              <>
                <div 
                  onClick={() => setShowMoreMenu(false)} 
                  style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 14000 }}
                />
                <div className="scroll-refined solid-popover" style={{
                  position: window.innerWidth < 768 ? 'fixed' : 'absolute',
                  // 65px is the phone toolbar (~53px) plus a 12px gap:
                  // the 65px app bottom nav it used to clear is hidden
                  // while inside a live meeting.
                  bottom: window.innerWidth < 768 ? 'calc(65px + env(safe-area-inset-bottom))' : '55px',
                  left: window.innerWidth < 768 ? '16px' : '50%',
                  right: window.innerWidth < 768 ? '16px' : 'auto',
                  transform: window.innerWidth < 768 ? 'none' : 'translateX(-50%)',
                  width: window.innerWidth < 768 ? 'calc(100% - 32px)' : '240px',
                  backgroundColor: 'rgba(15, 23, 42, 0.98)',
                  backdropFilter: 'blur(16px)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '12px',
                  padding: '0.75rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  zIndex: 15000,
                  maxHeight: window.innerWidth < 768 ? 'calc(100dvh - 170px)' : 'calc(100dvh - 140px)',
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                  boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
                  animation: 'pop-in 0.2s ease'
                }}>
                  <div style={{ fontSize: '0.65rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', padding: '0.35rem 0.85rem 0.1rem' }}>MEETING</div>
                  {/* Meeting Info */}
                  <button 
                    onClick={() => {
                      setActivePanel(activePanel === 'info' ? 'none' : 'info');
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: activePanel === 'info' ? 'rgba(255,255,255,0.1)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Info size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.meeting_info')}</span>
                  </button>

                  {/* Workspace / Notes */}
                  <button 
                    onClick={() => {
                      setActivePanel(activePanel === 'workspace' ? 'none' : 'workspace');
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: activePanel === 'workspace' ? 'rgba(255,255,255,0.1)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Edit2 size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.workspace_notes')}</span>
                  </button>

                  <div style={{ fontSize: '0.65rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', padding: '0.35rem 0.85rem 0.1rem', borderTop: '1px solid #1E293B', marginTop: '0.35rem', paddingTop: '0.6rem' }}>ENGAGE</div>
                  {/* Interactive Polls */}
                  <button 
                    onClick={() => {
                      setActivePanel(activePanel === 'polls' ? 'none' : 'polls');
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: activePanel === 'polls' ? 'rgba(255,255,255,0.1)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <BarChart3 size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.interactive_polls')}</span>
                  </button>

                  {/* Phase 1: Q&A Hub, also reachable on phones from this
                      More menu (the control-bar Q&A button is hidden on
                      phones). Opens the Hub directly; tapping again while
                      it is open closes the panel. */}
                  <button
                    onClick={() => {
                      if (activePanel === 'polls' && isQAActive) setActivePanel('none');
                      else { setActivePanel('polls'); setIsQAActive(true); }
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: activePanel === 'polls' && isQAActive ? 'rgba(255,255,255,0.1)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <HelpCircle size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.q_a_hub')}</span>
                  </button>

                  {/* Live Captions */}
                  <button 
                    onClick={() => {
                      setActivePanel(activePanel === 'transcript' ? 'none' : 'transcript');
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: activePanel === 'transcript' ? 'rgba(255,255,255,0.1)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Languages size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.live_captions')}</span>
                  </button>

                  {/* Reactions */}
                  <button
                    onClick={() => {
                      setShowEmojiReactions(true);
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Smile size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.send_reaction')}</span>
                  </button>

                  {/* Raise hand */}
                  <button
                    onClick={() => {
                      if (localHandRaised) toggleHandRaise();
                      else setShowHandRaiseMenu(true);
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: localHandRaised ? 'rgba(250,189,2,0.15)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Hand size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.raise_hand')}</span>
                  </button>

                  {/* Parity Wave G (New 9): mark a moment in this meeting. */}
                  <button
                    onClick={() => {
                      setShowHighlightForm(true);
                      setHighlightSavedMessage(null);
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Sparkles size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('highlights.mark_moment')}{meetingHighlightCount > 0 ? ` (${meetingHighlightCount})` : ''}</span>
                  </button>

                  <div style={{ fontSize: '0.65rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', padding: '0.35rem 0.85rem 0.1rem', borderTop: '1px solid #1E293B', marginTop: '0.35rem', paddingTop: '0.6rem' }}>MEDIA</div>
                  {/* Phase B (21): low-bandwidth mode toggle. */}
                  <button
                    onClick={() => {
                      void setLowBandwidthMode(!lowBandwidth);
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: lowBandwidth ? 'rgba(250,189,2,0.15)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    {lowBandwidth ? <WifiOff size={16} style={{ flexShrink: 0 }} /> : <Wifi size={16} style={{ flexShrink: 0 }} />}
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{lowBandwidth ? 'Low-bandwidth mode: On' : 'Low-bandwidth mode'}</span>
                  </button>

                  {/* Background blur / virtual background, opens the same
                      panel as camera filters, straight from here so it is
                      easy to find. */}
                  <button
                    onClick={() => {
                      setActivePanel('filters');
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: activePanel === 'filters' ? 'rgba(255,255,255,0.1)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <VideoIcon size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>Background</span>
                  </button>

                  {/* Noise cleaning */}
                  <button
                    onClick={() => {
                      void toggleNoiseSuppression();
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: isNoiseSuppressionOn ? 'rgba(250,189,2,0.15)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <AudioLines size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{isNoiseSuppressionOn ? 'Noise cleaning: On' : 'Noise cleaning'}</span>
                  </button>

                  {/* Speakers */}
                  <button
                    onClick={() => {
                      setIsSpeakersMuted(!isSpeakersMuted);
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: isSpeakersMuted ? 'rgba(239,68,68,0.15)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    {isSpeakersMuted ? <VolumeX size={16} style={{ flexShrink: 0 }} /> : <Volume2 size={16} style={{ flexShrink: 0 }} />}
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{isSpeakersMuted ? 'Speakers: Muted' : 'Speakers'}</span>
                  </button>

                  {/* Devices */}
                  <button
                    onClick={() => {
                      setIsDeviceModalOpen(true);
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Settings size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.device_settings')}</span>
                  </button>

                  {/* Fullscreen */}
                  <button
                    onClick={() => {
                      toggleFullscreen();
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    {isFullscreen ? <Minimize2 size={16} style={{ flexShrink: 0 }} /> : <Maximize2 size={16} style={{ flexShrink: 0 }} />}
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
                  </button>

                  {/* Camera Filters */}
                  <button 
                    onClick={() => {
                      setActivePanel(activePanel === 'filters' ? 'none' : 'filters');
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: activePanel === 'filters' ? 'rgba(255,255,255,0.1)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Sliders size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.av_enhancements')}</span>
                  </button>

                  {/* React Soundboard */}
                  <button 
                    onClick={() => {
                      setActivePanel(activePanel === 'soundboard' ? 'none' : 'soundboard');
                      setShowMoreMenu(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      backgroundColor: activePanel === 'soundboard' ? 'rgba(255,255,255,0.1)' : 'transparent',
                      border: 'none',
                      padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                      borderRadius: '6px',
                      color: 'white',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <Volume2 size={16} style={{ flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{t('room.soundboard_reacts')}</span>
                  </button>

                  {/* Host Controls (host) / Moderator Controls (co-host or moderator) */}
                  {canModerate && (
                    <button 
                      onClick={() => {
                        setActivePanel(activePanel === 'host-settings' ? 'none' : 'host-settings');
                        setShowMoreMenu(false);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        backgroundColor: activePanel === 'host-settings' ? 'rgba(255,255,255,0.1)' : 'transparent',
                        border: 'none',
                        borderTop: '1px solid #1E293B',
                        marginTop: '0.35rem',
                        padding: '0.6rem 0.85rem',
                      width: '100%',
                      minHeight: '44px',
                      flexShrink: 0,
                        borderRadius: '6px',
                        color: 'white',
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        textAlign: 'left'
                      }}
                    >
                      <Settings size={16} style={{ flexShrink: 0 }} />
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: '1 1 auto', minWidth: 0 }}>{isAdmin ? 'Host Controls' : 'Moderator Controls'}</span>
                    </button>
                  )}

                  {/* Keyboard Shortcuts, its own collapsible element, so the
                      menu stays short and nothing is cut off; tap to expand. */}
                  <div style={{ borderTop: '1px solid #1E293B', marginTop: '0.25rem', paddingTop: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', flexShrink: 0 }}>
                    <button
                      onClick={() => setShortcutsExpanded(!shortcutsExpanded)}
                      aria-expanded={shortcutsExpanded}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'none', border: 'none', padding: '0.6rem 0.85rem', width: '100%', minHeight: '44px', borderRadius: '6px', color: 'white', fontSize: '0.85rem', cursor: 'pointer', textAlign: 'left' }}
                    >
                      <Keyboard size={16} style={{ flexShrink: 0 }} />
                      <span style={{ flex: '1 1 auto', minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t('room.keyboard_shortcuts')}</span>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', flexShrink: 0 }}>{shortcutsExpanded ? '▲' : '▼'}</span>
                    </button>
                    {shortcutsExpanded && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                        {[
                          { key: 'M', action: 'Mute / unmute mic' },
                          { key: 'V', action: 'Camera on / off' },
                          { key: 'S', action: 'Share / stop sharing screen' },
                          { key: 'H', action: 'Raise / lower hand' },
                          { key: 'C', action: 'Open / close chat' }
                        ].map(s => (
                          <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.15rem 0.85rem', fontSize: '0.8rem', color: 'white' }}>
                            <kbd style={{ backgroundColor: 'rgba(255,255,255,0.1)', border: '1px solid #1E293B', borderRadius: '4px', padding: '1px 6px', fontSize: '0.7rem', fontFamily: 'monospace', minWidth: '22px', textAlign: 'center' }}>{s.key}</kbd>
                            <span>{s.action}</span>
                          </div>
                        ))}
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', padding: '0.15rem 0.85rem' }}>{t('room.shortcuts_are_ignored_while_typing')}</span>
                      </div>
                    )}
                  </div>

                </div>
              </>
            )}

          {/* Parity Wave G (New 9): mark a moment form. The time is
              the live meeting clock; the note is a short line about
              what just happened. No clip is cut here. */}
          {showHighlightForm && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 16000, backgroundColor: 'rgba(2, 6, 23, 0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={() => setShowHighlightForm(false)}>
              <div className="glass-panel solid-popover" style={{ width: '100%', maxWidth: '420px', padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <Sparkles size={18} color="var(--color-accent)" />
                  <h3 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('highlights.mark_moment')}</h3>
                </div>
                <span style={{ fontSize: '1.6rem', fontWeight: 800, fontFamily: 'var(--font-heading)' }}>{formatHighlightClock(elapsedSeconds)}</span>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{t('highlights.mark_moment_hint')}</p>
                <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('highlights.note_label')}</label>
                <textarea value={highlightNote} onChange={(e) => setHighlightNote(e.target.value)} placeholder={t('highlights.note_placeholder')} rows={3} maxLength={500} style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '0.6rem 0.75rem', background: 'transparent', color: 'var(--text-main)', fontSize: '0.9rem', resize: 'vertical' }} />
                {meetingHighlightCount > 0 && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{meetingHighlightCount} {t('highlights.moments_this_meeting')}</p>
                )}
                {highlightSavedMessage && (
                  <p style={{ fontSize: '0.85rem', margin: 0, color: 'var(--color-accent)' }}>{highlightSavedMessage}</p>
                )}
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                  <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }} onClick={() => setShowHighlightForm(false)}>{t('common.cancel')}</button>
                  <button type="button" className="premium-btn" style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }} disabled={highlightSaving} onClick={() => void handleSaveHighlight()}>{highlightSaving ? t('common.loading') : t('highlights.save_moment')}</button>
                </div>
              </div>
            </div>
          )}
          </div>

          {/* Right Side Options & Leave */}
          <div className="meeting-toolbar-right" style={{ gap: '0.5rem' }}>
            {agendaItems.length > 0 && (
              <Tooltip label={t('brief.agenda')} tapMode="activate">
              <button
                onClick={() => setAgendaNoteVisible(prev => !prev)} aria-label={t('brief.agenda')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  backgroundColor: agendaNoteVisible ? 'rgba(250, 189, 2, 0.2)' : 'transparent',
                  border: '1px solid #1E293B',
                  padding: '0.45rem 0.75rem',
                  borderRadius: 'var(--radius-sm)',
                  color: agendaNoteVisible ? 'var(--color-accent)' : 'var(--text-main)',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  height: '36px'
                }}
              >
                <ListChecks size={16} />
                </button>
              </Tooltip>
            )}

            <Tooltip label={t('room.participants')} tapMode="activate">
            <button 
              onClick={() => setActivePanel(activePanel === 'participants' ? 'none' : 'participants')} aria-label={t('room.participants')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                backgroundColor: activePanel === 'participants' ? 'rgba(112, 130, 190, 0.2)' : 'transparent',
                border: '1px solid #1E293B',
                padding: '0.45rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                color: activePanel === 'participants' ? 'var(--color-accent)' : 'var(--text-main)',
                fontSize: '0.8rem',
                cursor: 'pointer',
                height: '36px'
              }}
            >
              <Users size={16} />
            </button>
            </Tooltip>

            {interview && isInterviewViewer && (
              <Tooltip label={t('interview.interview_short')} tapMode="activate">
              <button
                onClick={() => setActivePanel(activePanel === 'interview' ? 'none' : 'interview')} aria-label={t('interview.interview_short')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  backgroundColor: activePanel === 'interview' ? 'rgba(112, 130, 190, 0.2)' : 'transparent',
                  border: '1px solid #1E293B',
                  padding: '0.45rem 0.75rem',
                  borderRadius: 'var(--radius-sm)',
                  color: activePanel === 'interview' ? 'var(--color-accent)' : 'var(--text-main)',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  height: '36px'
                }}
              >
                <ListChecks size={16} />
                  {interviewFlags.length > 0 && (
                  <span style={{ minWidth: '18px', height: '18px', borderRadius: '9px', backgroundColor: '#EF4444', color: 'white', fontSize: '0.65rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}>{interviewFlags.length > 99 ? '99+' : interviewFlags.length}</span>
                )}
              </button>
              </Tooltip>
            )}

            {canControlStage && (
              <Tooltip label="Broadcast" tapMode="activate">
              <button
                onClick={() => setActivePanel(activePanel === 'broadcast' ? 'none' : 'broadcast')}
                aria-label="Broadcast"
                aria-pressed={activePanel === 'broadcast'}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  backgroundColor: activePanel === 'broadcast' ? 'rgba(250, 189, 2, 0.18)' : 'transparent',
                  border: '1px solid #1E293B',
                  padding: '0.45rem 0.75rem',
                  borderRadius: 'var(--radius-sm)',
                  color: stagePanic ? '#FCA5A5' : (activePanel === 'broadcast' ? 'var(--color-accent)' : 'var(--text-main)'),
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  height: '36px'
                }}
              >
                <Clapperboard size={16} />
              </button>
              </Tooltip>
            )}

            <Tooltip label={t('greenroom.title')} tapMode="activate">
            <button
              onClick={() => setActivePanel(activePanel === 'greenroom' ? 'none' : 'greenroom')}
              aria-label={t('greenroom.title')}
              aria-pressed={activePanel === 'greenroom'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                backgroundColor: activePanel === 'greenroom' ? 'rgba(112, 130, 190, 0.2)' : 'transparent',
                border: '1px solid #1E293B',
                padding: '0.45rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                color: activePanel === 'greenroom' ? 'var(--color-accent)' : 'var(--text-main)',
                fontSize: '0.8rem',
                cursor: 'pointer',
                height: '36px'
              }}
            >
              <DoorOpen size={16} />
            </button>
            </Tooltip>

            <Tooltip label="Studio" tapMode="activate">
            <button
              onClick={() => setStudioOpen(!studioOpen)}
              aria-label="Studio"
              aria-pressed={studioOpen}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                flexShrink: 0,
                backgroundColor: studioOpen ? 'rgba(250, 189, 2, 0.18)' : 'transparent',
                border: '1px solid #1E293B',
                padding: '0.45rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                color: studioOpen ? 'var(--color-accent)' : 'var(--text-main)',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                height: '36px'
              }}
            >
              <Sparkles size={16} />
              <span>Studio</span>
            </button>
            </Tooltip>

            <Tooltip label={t('room.chat')} tapMode="activate">
            <button 
              onClick={() => setActivePanel(activePanel === 'chat' ? 'none' : 'chat')} aria-label={t('room.chat')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                backgroundColor: activePanel === 'chat' ? 'rgba(112, 130, 190, 0.2)' : 'transparent',
                border: '1px solid #1E293B',
                padding: '0.45rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                color: activePanel === 'chat' ? 'var(--color-accent)' : 'var(--text-main)',
                fontSize: '0.8rem',
                cursor: 'pointer',
                height: '36px'
              }}
            >
              <MessageSquare size={16} />
            </button>
            </Tooltip>

            <button 
              onClick={handleLeaveOrEnd} aria-label={t('room.leave_call')}
              className="premium-btn premium-btn-danger"
              style={{
                padding: '0.45rem 1rem',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.8rem',
                fontWeight: 600,
                gap: '0.35rem',
                backgroundColor: '#EF4444',
                height: '36px'
              }}
            >
              <PhoneOff size={16} />
              <span className="hide-mobile-text">{isAdmin ? 'End for All' : 'Leave Call'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Leave Meeting Modal for Admin */}
      {/* In-meeting file viewer, view-only. No download button, no link. */}
      {fileViewer && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(2, 6, 23, 0.88)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10001, padding: '1rem' }} onClick={() => setFileViewer(null)}>
          <div style={{ width: 'min(92vw, 760px)', maxHeight: '86dvh', backgroundColor: '#0B0F19', border: '1px solid #1E293B', borderRadius: '12px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.9rem 1.1rem', borderBottom: '1px solid #1E293B' }}>
              <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'white', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📎 {fileViewer.name}</span>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{t('room.view_only_stays_in_this')}</span>
              <button onClick={() => setFileViewer(null)} className="panel-close-btn" aria-label={t('room.close_viewer')}>&times;</button>
            </div>
            <div className="scroll-refined" style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
              {fileViewerGone ? (
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', textAlign: 'center', lineHeight: 1.5 }}>{t('room.this_file_is_no_longer')}</p>
              ) : fileViewer.kind === 'image' ? (
                <img src={fileViewer.url} alt={fileViewer.name} onError={() => setFileViewerGone(true)} style={{ maxWidth: '100%', maxHeight: 'calc(86dvh - 120px)', objectFit: 'contain', borderRadius: '8px' }} />
              ) : fileViewer.kind === 'pdf' ? (
                <iframe src={fileViewer.url} title={fileViewer.name} style={{ width: '100%', height: 'calc(86dvh - 120px)', border: 'none', borderRadius: '8px', backgroundColor: 'white' }} />
              ) : fileViewer.kind === 'text' ? (
                fileViewerText === null ? (
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{t('room.loading_preview')}</p>
                ) : (
                  <pre style={{ margin: 0, width: '100%', maxHeight: 'calc(86dvh - 120px)', overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '0.85rem', color: 'white', fontFamily: 'monospace' }}>{fileViewerText}</pre>
                )
              ) : (
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', textAlign: 'center', maxWidth: '420px', lineHeight: 1.5 }}>{t('room.preview_isnt_available_for_this')}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {showLeaveModal && (
        <div style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          backgroundColor: 'rgba(5, 7, 12, 0.85)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          backdropFilter: 'blur(16px)',
          transition: 'all 0.3s ease'
        }}>
          <div className="glass-panel" style={{
            width: '460px',
            padding: '2.25rem',
            backgroundColor: '#090D16',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.75rem',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.1)',
            animation: 'pop-in 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
            position: 'relative'
          }}>
            {/* Close Icon Button */}
            <button
              onClick={() => {
                setShowLeaveModal(false);
                setLeaveOption(null);
                setSelectedNewAdminId('');
              }}
              style={{
                position: 'absolute',
                top: '1.25rem',
                right: '1.25rem',
                width: '44px',
                height: '44px',
                background: 'none',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                padding: 0,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s ease',
                backgroundColor: 'rgba(255, 255, 255, 0.02)'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'white';
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = 'var(--text-muted)';
                e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.02)';
              }}
            >
              <X size={18} />
            </button>

            <div>
              <h3 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: 'white', fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}>
                {t('room.exit_boardroom')}
              </h3>
              <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                {t('room.as_the_meeting_host_you')}
              </p>
            </div>

            {/* Options List */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              
              {/* Option 1: Transfer Host & Leave */}
              <div 
                onClick={() => setLeaveOption('transfer')}
                style={{
                  cursor: 'pointer',
                  padding: '1.25rem',
                  borderRadius: '12px',
                  border: leaveOption === 'transfer' ? '2px solid var(--color-primary)' : '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: leaveOption === 'transfer' ? 'rgba(99, 102, 241, 0.06)' : 'rgba(255, 255, 255, 0.01)',
                  boxShadow: leaveOption === 'transfer' ? '0 0 20px rgba(99, 102, 241, 0.15)' : 'none',
                  transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem'
                }}
                onMouseEnter={(e) => {
                  if (leaveOption !== 'transfer') {
                    e.currentTarget.style.border = '1px solid rgba(255, 255, 255, 0.2)';
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.03)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (leaveOption !== 'transfer') {
                    e.currentTarget.style.border = '1px solid rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.01)';
                  }
                }}
              >
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
                  <div style={{
                    padding: '0.65rem',
                    borderRadius: '8px',
                    backgroundColor: leaveOption === 'transfer' ? 'rgba(99, 102, 241, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                    color: leaveOption === 'transfer' ? 'var(--color-accent)' : 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'all 0.25s ease'
                  }}>
                    <UserCheck size={20} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'white', marginBottom: '0.2rem' }}>
                      {t('room.transfer_host_leave')}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                      {t('room.designate_an_active_participant_to')}
                    </div>
                  </div>
                </div>

                {/* Participant Dropdown (rendered inline if selected) */}
                {leaveOption === 'transfer' && (
                  <div 
                    onClick={(e) => e.stopPropagation()}
                    style={{ 
                      marginTop: '0.5rem', 
                      display: 'flex', 
                      flexDirection: 'column', 
                      gap: '0.5rem',
                      animation: 'slide-down 0.2s ease'
                    }}
                  >
                    <label style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--color-accent)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {t('room.select_new_host')}
                    </label>
                    <select
                      value={selectedNewAdminId}
                      onChange={(e) => setSelectedNewAdminId(e.target.value)}
                      className="premium-input"
                      style={{
                        width: '100%',
                        height: '40px',
                        backgroundColor: '#07090E',
                        color: 'white',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        borderRadius: '8px',
                        padding: '0 0.75rem',
                        fontSize: '0.85rem',
                        outline: 'none',
                        cursor: 'pointer'
                      }}
                    >
                      <option value="">{t('room.choose_from_active_participants')}</option>
                      {participants.filter(p => !!p.userId).map(p => (
                        <option key={p.id} value={p.userId}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    {participants.length > 0 && participants.filter(p => !!p.userId).length === 0 && (
                      <div style={{ fontSize: '0.8rem', color: '#FCA5A5', lineHeight: 1.4 }}>
                        {t('room.nobody_signed_in_to_take')}
                      </div>
                    )}
                    {participants.some(p => !p.userId) && participants.filter(p => !!p.userId).length > 0 && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                        {t('room.guests_who_joined_without_signing')}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Option 2: End Meeting for All */}
              <div 
                onClick={() => {
                  setLeaveOption('end');
                  setSelectedNewAdminId('');
                }}
                style={{
                  cursor: 'pointer',
                  padding: '1.25rem',
                  borderRadius: '12px',
                  border: leaveOption === 'end' ? '2px solid #EF4444' : '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: leaveOption === 'end' ? 'rgba(239, 68, 68, 0.06)' : 'rgba(255, 255, 255, 0.01)',
                  boxShadow: leaveOption === 'end' ? '0 0 20px rgba(239, 68, 68, 0.15)' : 'none',
                  transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                  display: 'flex',
                  gap: '1rem',
                  alignItems: 'flex-start'
                }}
                onMouseEnter={(e) => {
                  if (leaveOption !== 'end') {
                    e.currentTarget.style.border = '1px solid rgba(255, 255, 255, 0.2)';
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.03)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (leaveOption !== 'end') {
                    e.currentTarget.style.border = '1px solid rgba(255, 255, 255, 0.08)';
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.01)';
                  }
                }}
              >
                <div style={{
                  padding: '0.65rem',
                  borderRadius: '8px',
                  backgroundColor: leaveOption === 'end' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                  color: leaveOption === 'end' ? '#EF4444' : 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.25s ease'
                }}>
                  <LogOut size={20} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'white', marginBottom: '0.2rem' }}>
                    {t('room.end_meeting_for_all')}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                    {t('room.terminate_the_boardroom_call_immediately')}
                  </div>
                </div>
              </div>

            </div>

            {/* Actions Footer */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.25rem' }}>
              {endError && (
                <div style={{ fontSize: '0.85rem', color: '#FCA5A5', backgroundColor: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '8px', padding: '0.6rem 0.75rem', lineHeight: 1.4 }}>
                  {endError}
                </div>
              )}
              {leaveOption === 'transfer' && (
                <button
                  onClick={handleTransferAndLeave}
                  disabled={!selectedNewAdminId || endingInProgress}
                  className="premium-btn premium-btn-primary"
                  style={{
                    width: '100%',
                    justifyContent: 'center',
                    height: '44px',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    borderRadius: '8px',
                    opacity: selectedNewAdminId ? 1 : 0.5,
                    cursor: selectedNewAdminId ? 'pointer' : 'not-allowed',
                    boxShadow: selectedNewAdminId ? '0 4px 12px rgba(99, 102, 241, 0.2)' : 'none',
                    transition: 'all 0.2s ease'
                  }}
                >
                  {endingInProgress ? 'Transferring...' : 'Confirm Transfer & Exit'}
                </button>
              )}

              {leaveOption === 'end' && (
                <button
                  onClick={handleEndForAll}
                  disabled={endingInProgress}
                  className="premium-btn premium-btn-danger"
                  style={{
                    width: '100%',
                    justifyContent: 'center',
                    height: '44px',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    borderRadius: '8px',
                    backgroundColor: '#EF4444',
                    boxShadow: '0 4px 12px rgba(239, 68, 68, 0.2)',
                    transition: 'all 0.2s ease'
                  }}
                >
                  {endingInProgress ? 'Ending meeting...' : 'End Meeting for All'}
                </button>
              )}

              {leaveOption === null && (
                <button
                  disabled
                  className="premium-btn premium-btn-secondary"
                  style={{
                    width: '100%',
                    justifyContent: 'center',
                    height: '44px',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    borderRadius: '8px',
                    opacity: 0.5,
                    cursor: 'not-allowed',
                    border: '1px solid rgba(255,255,255,0.05)',
                    backgroundColor: 'rgba(255,255,255,0.02)',
                    color: 'rgba(255,255,255,0.4)'
                  }}
                >
                  {t('room.select_an_option_above')}
                </button>
              )}

              <button
                onClick={() => {
                  setShowLeaveModal(false);
                  setLeaveOption(null);
                  setSelectedNewAdminId('');
                }}
                style={{
                  width: '100%',
                  height: '40px',
                  backgroundColor: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={(e) => e.currentTarget.style.color = 'white'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
              >
                {t('room.go_back_to_meeting')}
              </button>
            </div>

          </div>
        </div>
      )}

      <DeviceSettingsModal
        isOpen={isDeviceModalOpen}
        onClose={() => setIsDeviceModalOpen(false)}
        selectedCamera={selectedCamera}
        selectedMic={selectedMic}
        selectedSpeaker={selectedSpeaker}
        onCameraChange={changeCamera}
        onMicChange={changeMicrophone}
        onSpeakerChange={changeSpeaker}
      />

      {connectionNotice && (
        <div style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          maxWidth: '480px',
          width: 'calc(100% - 32px)',
          padding: '1.25rem 1.5rem',
          backgroundColor: '#0F172A',
          border: '1px solid #334155',
          borderRadius: 'var(--radius-md)',
          color: 'white',
          fontSize: '0.9rem',
          lineHeight: 1.5,
          zIndex: 9999,
          boxShadow: '0 20px 40px rgba(0,0,0,0.5)'
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
            <span style={{ flex: 1 }}>{connectionNotice}</span>
            <button
              onClick={() => setConnectionNotice(null)}
              style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', fontSize: '1.25rem', lineHeight: 1, flexShrink: 0 }}
              aria-label={t('room.dismiss')}
            >
              &times;
            </button>
          </div>
          {(engineType === 'P2P' || breakoutRoom !== null) && (
            <button
              onClick={handleRetryLiveKit}
              style={{ marginTop: '1rem', backgroundColor: 'var(--color-accent)', color: 'black', border: 'none', borderRadius: '6px', padding: '0.5rem 1rem', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer' }}
              title={t('room.try_joining_the_video_again')}
            >
              {t('room.retry')}
            </button>
          )}
        </div>
      )}

      {/* Timed-agenda end popup, ADMIN ONLY. A short message that the
          part has ended, so the admin knows to move to the next part.
          Dismiss with the × or the Dismiss button. Nobody else sees it. */}
      {isAdmin && agendaEndPopup && (
        <div style={{
          position: 'fixed',
          bottom: '88px',
          right: '24px',
          maxWidth: '360px',
          padding: '0.9rem 1rem',
          backgroundColor: '#0B0F19',
          border: '1px solid var(--color-accent)',
          borderRadius: 'var(--radius-md)',
          color: 'white',
          fontSize: '0.9rem',
          zIndex: 9999,
          boxShadow: '0 10px 25px rgba(0,0,0,0.45)'
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
            <span style={{ fontSize: '1.1rem' }}>✅</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700 }}>{t('room.that_part_has_ended')}</div>
              <div style={{ color: 'rgba(255,255,255,0.75)', marginTop: '0.2rem' }}>
                "{agendaEndPopup.text}" ended at {agendaEndPopup.endLabel}, time to move to the next part.
              </div>
              <button onClick={() => setAgendaEndPopup(null)} style={{ marginTop: '0.6rem', padding: '0.35rem 0.9rem', borderRadius: 'var(--radius-md)', border: 'none', backgroundColor: 'var(--color-accent)', color: 'var(--color-on-accent, #000)', fontWeight: 700, cursor: 'pointer', fontSize: '0.8rem' }}>
                {t('room.dismiss')}
              </button>
            </div>
            <button onClick={() => setAgendaEndPopup(null)} aria-label={t('room.dismiss')} style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', fontSize: '1.1rem', lineHeight: 1 }}>&times;</button>
          </div>
        </div>
      )}

      {/* Broadcast stage view for TikTok Live, portrait 9:16 */}
      {stageOpen && (
        <BroadcastStage
          meetingTitle={meetingTitle}
          people={stageKeys.map((key): StagePerson | null => {
            if (key === 'self') {
              return {
                key,
                name: currentUser?.name || 'You',
                title: isAdmin ? 'Host' : isCoHost ? 'Co-host' : undefined,
                track: localVideoTrackRef.current,
                isMuted,
                isVideoOn,
                avatarUrl: currentUser?.avatar_url || undefined,
                verified: !!currentUser,
              };
            }
            const participant = participants.find(pp => (pp.userId || pp.id) === key);
            if (!participant) return null;
            const tile = getRemoteTileState(key);
            const ps = peerStates[key];
            return {
              key,
              name: participant.name,
              title: participant.role && participant.role !== 'Participant' ? participant.role : undefined,
              stream: tile.activeStreamObj || null,
              isMuted: ps ? ps.isMuted : participant.isMuted,
              isSpeaking: ps ? ps.isSpeaking : participant.isSpeaking,
              isVideoOn: tile.showVideo,
              avatarUrl: participant.avatarUrl || ps?.avatarUrl,
              verified: !!participant.userId,
            };
          }).filter((person): person is StagePerson => person !== null)}
          shareStream={isScreenSharing && screenStream ? screenStream : stageShareApproved ? (Object.values(remoteScreenStreams)[0] || null) : null}
          shareLabel={isScreenSharing ? 'Host screen' : 'Guest screen, approved'}
          scene={stageScene}
          panic={stagePanic}
          banner={stageBanner}
          featuredComment={featuredComment}
          isHost={canControlStage}
          onClose={() => setStageOpen(false)}
          onPanic={toggleStagePanic}
          orientation={stageOrientation}
          watermarkText={stageWatermark ? `${currentUser?.name || 'GIINMeet'} · ${meetingTitle}` : ''}
          luckyDraw={luckyDraw}
        />
      )}

      {/* Celebration confetti burst */}
      {confettiBurstAt > 0 && (
        <div key={confettiBurstAt} style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 16000, overflow: 'hidden' }} aria-hidden="true">
          {Array.from({ length: 60 }).map((_, i) => {
            const colors = ['#FABD02', '#6A5BA4', '#F07D2B', '#10B981', '#38BDF8', '#F472B6'];
            const left = (i * 37) % 100;
            const delay = (i % 12) * 0.12;
            const size = 6 + (i % 4) * 3;
            return (
              <span
                key={i}
                style={{
                  position: 'absolute',
                  top: '-20px',
                  left: `${left}%`,
                  width: `${size}px`,
                  height: `${size * 0.5}px`,
                  backgroundColor: colors[i % colors.length],
                  borderRadius: '2px',
                  animation: `giin-confetti-fall 3.2s ease-in ${delay}s forwards`,
                  transform: `rotate(${(i * 53) % 360}deg)`,
                }}
              />
            );
          })}
          <style>{`@keyframes giin-confetti-fall { 0% { transform: translateY(0) rotate(0deg); opacity: 1; } 100% { transform: translateY(105vh) rotate(720deg); opacity: 0.6; } }`}</style>
        </div>
      )}

      <Wave81Tools
        open={studioOpen}
        onOpenChange={setStudioOpen}
        participants={participants.map(p => ({ id: p.id, name: p.name, isSpeaking: !!(peerStates[p.userId || p.id]?.isSpeaking), avatarUrl: p.avatarUrl }))}
        messages={messages}
        handCount={handRaises.length}
        applauseLevel={applauseLevel}
        isHost={isHost}
        meetingTitle={meetingTitle}
        meetingId={meetingId}
        currentUserId={currentUser?.id}
        rainTrigger={rainTrigger}
        onCelebrate={() => { sigChannelRef.current?.send({ type: 'broadcast', event: 'applause-rain', payload: {} }); }}
        onInstantPoll={(question: string) => {
          const poll = { id: 'poll-' + Math.random().toString(36).substring(2, 9), question, options: ['Yes', 'No'], votes: [0, 0], creatorId: currentUser?.id || myKey, isQuiz: false, correctOption: null, isClosed: false, timeLimitSeconds: null, launchedAt: null, closesAt: null };
          setPolls(prev => [...prev, poll]);
          sigChannelRef.current?.send({ type: 'broadcast', event: 'launch-poll', payload: { poll } });
          triggerToast('Poll launched from chat.');
        }}
      />

      {/* Applause meter for the host and presenter (feature 61) */}
      {(canControlStage || isScreenSharing) && applauseLevel > 1 && (
        <div style={{
          position: 'fixed', top: '64px', left: '16px', zIndex: 15000,
          padding: '0.6rem 0.85rem', borderRadius: '14px',
          backgroundColor: 'rgba(11,30,58,0.94)',
          border: '1px solid rgba(250,189,2,0.45)',
          boxShadow: '0 14px 34px rgba(0,0,0,0.45)',
          pointerEvents: 'none',
        }}>
          <ApplauseMeter level={applauseLevel} compact />
        </div>
      )}

      {/* Lucky draw announcement in the room (feature 60) */}
      {(luckyDraw.spinning || luckyDraw.winner) && !stageOpen && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 15500, pointerEvents: 'none',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem',
        }}>
          <div style={{
            textAlign: 'center', padding: '1.3rem 2rem', borderRadius: '20px',
            background: 'linear-gradient(160deg, rgba(11,30,58,0.97), rgba(18,41,77,0.95))',
            border: '2px solid rgba(250,189,2,0.75)',
            boxShadow: '0 30px 80px rgba(0,0,0,0.6)', maxWidth: '88vw',
          }}>
            <div style={{ color: '#FABD02', fontWeight: 900, fontSize: '0.8rem', letterSpacing: '0.28em', marginBottom: '0.45rem' }}>
              {luckyDraw.spinning ? 'LUCKY DRAW' : 'LUCKY DRAW WINNER'}
            </div>
            <div style={{ color: 'white', fontWeight: 900, fontSize: '2rem', lineHeight: 1.15, overflowWrap: 'anywhere' }}>
              {luckyDraw.spinning ? (luckyDraw.current || 'Spinning') : luckyDraw.winner}
            </div>
            {!luckyDraw.spinning && luckyDraw.winner && (
              <div style={{ color: '#FDE68A', fontWeight: 700, marginTop: '0.5rem' }}>Congratulations, {luckyDraw.winner}</div>
            )}
          </div>
        </div>
      )}

      {/* Quick feedback counts for the presenter */}
      {Date.now() - quickFeedback.lastAt < 60000 && (quickFeedback.yes + quickFeedback.no) > 0 && (
        <div style={{
          position: 'fixed',
          top: '64px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 15000,
          display: 'flex',
          gap: '0.9rem',
          padding: '0.45rem 1rem',
          borderRadius: '999px',
          backgroundColor: 'rgba(15, 23, 42, 0.95)',
          border: '1px solid rgba(250, 189, 2, 0.45)',
          color: '#F1F5F9',
          fontSize: '0.78rem',
          fontWeight: 700,
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
        }}>
          <span>Yes {quickFeedback.yes}</span>
          <span>No {quickFeedback.no}</span>
        </div>
      )}

      {toastMessage && (
        <div style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          maxWidth: '360px',
          pointerEvents: 'none',
          padding: '0.75rem 1.5rem',
          backgroundColor: '#1E293B',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          color: 'white',
          fontSize: '0.85rem',
          zIndex: 9999,
          boxShadow: '0 10px 15px -3px rgba(0,0,0,0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          animation: 'fadeInUp 0.2s ease-out'
        }}>
          <Sparkles size={16} color="var(--color-primary)" />
          <span>{toastMessage}</span>
          <button
            onClick={() => setToastMessage(null)}
            style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', fontSize: '1rem', lineHeight: 1, marginLeft: 'auto', pointerEvents: 'auto', flexShrink: 0 }}
            aria-label={t('room.dismiss')}
          >
            &times;
          </button>
        </div>
      )}
    </div>
  );
};
