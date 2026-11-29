// Parity Wave B (Calls): the Calls tab.
// Recent calls with name, direction, time and duration; favourites
// with one tap to call back; a working dial pad; group calls; call
// links with passcode and expiry; voicemail on missed calls; and a
// schedule-a-call flow. Every entry leads to a real call or a real
// screen, never a dead button or a toast only.
//
// History and favourites live on the device first (see
// src/utils/callHistory.ts) and sync to the server when
// giinmeet_parity_calls.sql has run. Call links and voicemail need
// the server tables; until then links fall back to the normal meeting
// join link with the same passcode and expiry, and the app says so.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Calendar, Check, ChevronLeft, Copy, Link2, Mic, Pause, Phone, Play, Plus, Send, Star, Trash2, Users, Video,
} from 'lucide-react';
import { buildJoinLink, giinApi } from '../supabaseClient';
import { t } from '../i18n';
import type { ChatThread } from './Chats';
import { CallPeoplePicker, type PickablePerson } from './CallPeoplePicker';
import {
  formatCallDuration,
  formatCallTime,
  isFavourite,
  loadCallFavourites,
  loadCallHistory,
  mergeServerHistory,
  toggleFavouriteLocal,
  type CallFavourite,
  type CallHistoryEntry,
} from '../utils/callHistory';

export interface VoicemailOffer {
  targetUserId: string;
  targetUserName: string;
  threadId?: string;
  meetingId?: string;
}

interface CallsProps {
  user: { id: string; email: string; name: string; domain: string } | null;
  threads: ChatThread[];
  onStartMeeting: (title: string, dmThreadId?: string, isVideo?: boolean, existingMeetingId?: string) => void;
  onStartGroupCall: (title: string, userIds: string[], names: string[], isVideo: boolean, threadId?: string) => void;
  onJoinCall: (meetingId: string, passcode: string) => void;
  onSendCallCard: (threadId: string, text: string) => void;
  onNavigateToChat: (threadId: string) => void;
  initialScreen: 'hub' | 'links' | 'schedule';
  initialThreadId: string | null;
  voicemailOffer: VoicemailOffer | null;
  onClearVoicemailOffer: () => void;
}

type Screen = 'hub' | 'links' | 'schedule' | 'booked';
type HubTab = 'recents' | 'favs' | 'pad';

interface ServerLink {
  code: string;
  meetingId: string;
  title: string;
  hasPasscode: boolean;
  passcode: string;
  expiresAt: string | null;
  waitingRoom: boolean;
  createdAt: string;
}

interface ServerVoicemail {
  id: string;
  senderId: string;
  senderName: string;
  callId: string;
  url: string;
  durationSeconds: number;
  played: boolean;
  createdAt: string;
  self: boolean;
}

function dmThreadIdFor(me: string, other: string): string {
  return `dm_${[me, other].sort().join('_')}`;
}

function randomPasscode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function initials(name: string): string {
  return name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase() || '?';
}

const btnPrimary: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
  backgroundColor: 'var(--color-primary)', color: 'white', border: 'none',
  borderRadius: '10px', padding: '0.65rem 1rem', fontWeight: 600, cursor: 'pointer', fontSize: '0.9rem',
};
const btnSoft: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
  backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)',
  borderRadius: '10px', padding: '0.65rem 1rem', fontWeight: 600, cursor: 'pointer', fontSize: '0.9rem',
};
const cardStyle: React.CSSProperties = {
  backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)',
  borderRadius: '14px', padding: '1rem', marginBottom: '0.9rem',
};

// --- Voicemail recorder: tap to record, tap to stop, then send. ---
function VoicemailRecorder({ receiverId, receiverName, callId, onSent, onCancel }: {
  receiverId: string;
  receiverName: string;
  callId?: string;
  onSent: () => void;
  onCancel: () => void;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<any>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      try { streamRef.current?.getTracks().forEach((tr) => tr.stop()); } catch (e) { /* already stopped */ }
    };
  }, []);

  const start = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
      const rec = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = () => {
        setBlob(new Blob(chunksRef.current, { type: 'audio/webm' }));
        try { stream.getTracks().forEach((tr) => tr.stop()); } catch (e) { /* already stopped */ }
      };
      rec.start(250);
      recorderRef.current = rec;
      setSeconds(0);
      setRecording(true);
      timerRef.current = setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= 60) {
            void stop();
            return 60;
          }
          return s + 1;
        });
      }, 1000);
    } catch (e) {
      setError(t('calls.mic_not_available'));
    }
  };

  const stop = async () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    setRecording(false);
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    } catch (e) { /* already stopped */ }
  };

  const send = async () => {
    if (!blob) return;
    setSending(true);
    setError('');
    try {
      const minted = await giinApi.requestVoicemailUpload(receiverId, blob.size, Math.max(1, seconds));
      if (!minted) {
        setError(t('calls.voicemail_needs_setup'));
        setSending(false);
        return;
      }
      const put = await fetch(minted.uploadUrl, { method: 'PUT', body: blob, headers: { 'Content-Type': 'audio/webm' } });
      if (!put.ok) throw new Error('upload failed');
      const saved = await giinApi.confirmVoicemail({ storagePath: minted.storagePath, receiverId, durationSeconds: Math.max(1, seconds), callId });
      if (!saved) {
        setError(t('calls.voicemail_needs_setup'));
        setSending(false);
        return;
      }
      onSent();
    } catch (e: any) {
      setError(e?.message || t('calls.voicemail_send_failed'));
      setSending(false);
    }
  };

  return (
    <div style={{ ...cardStyle, borderColor: 'var(--color-primary)' }}>
      <div style={{ fontWeight: 700, marginBottom: '0.25rem' }}>{t('calls.leave_voicemail_for', { v1: receiverName })}</div>
      <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.voicemail_hint')}</p>
      {!blob && (
        <button onClick={() => (recording ? void stop() : void start())} style={{ ...btnPrimary, backgroundColor: recording ? '#EF4444' : 'var(--color-primary)' }}>
          <Mic size={16} /> {recording ? `${t('calls.stop_recording')} (${seconds}s)` : t('calls.start_recording')}
        </button>
      )}
      {blob && !recording && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button onClick={() => void send()} disabled={sending} style={{ ...btnPrimary, opacity: sending ? 0.6 : 1 }}>
            <Send size={16} /> {sending ? t('calls.sending_voicemail') : t('calls.send_voicemail')}
          </button>
          <button onClick={() => { setBlob(null); setSeconds(0); }} style={btnSoft}>{t('calls.record_again')}</button>
        </div>
      )}
      {error && <p style={{ fontSize: '0.85rem', color: '#EF4444', margin: '0.6rem 0 0' }}>{error}</p>}
      <button onClick={onCancel} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.85rem', marginTop: '0.6rem', padding: 0 }}>
        {t('common.cancel')}
      </button>
    </div>
  );
}

export const Calls: React.FC<CallsProps> = ({
  user, threads, onStartMeeting, onStartGroupCall, onSendCallCard, onNavigateToChat,
  initialScreen, initialThreadId, voicemailOffer, onClearVoicemailOffer,
}) => {
  const [screen, setScreen] = useState<Screen>(initialScreen || 'hub');
  const [tab, setTab] = useState<HubTab>('recents');
  const [history, setHistory] = useState<CallHistoryEntry[]>(() => (user ? loadCallHistory(user.id) : []));
  const [favourites, setFavourites] = useState<CallFavourite[]>(() => (user ? loadCallFavourites(user.id) : []));
  const [voicemails, setVoicemails] = useState<ServerVoicemail[]>([]);
  const [voicemailUnavailable, setVoicemailUnavailable] = useState(false);
  const [links, setLinks] = useState<ServerLink[]>([]);
  const [linksUnavailable, setLinksUnavailable] = useState(false);
  const [contacts, setContacts] = useState<PickablePerson[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [dialNumber, setDialNumber] = useState('');
  const [dialPicked, setDialPicked] = useState<PickablePerson | null>(null);
  const [showVmRecorder, setShowVmRecorder] = useState(false);
  const [vmTarget, setVmTarget] = useState<{ id: string; name: string; callId?: string } | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Link form
  const [linkTitle, setLinkTitle] = useState('');
  const [linkExpiryHours, setLinkExpiryHours] = useState(24);
  const [linkPasscodeOn, setLinkPasscodeOn] = useState(true);
  const [linkPasscode, setLinkPasscode] = useState(randomPasscode());
  const [linkWaitingRoom, setLinkWaitingRoom] = useState(true);
  const [createdLink, setCreatedLink] = useState<{ url: string; code: string; passcode: string; expiresAt: string | null; meetingId: string; server: boolean } | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);

  // Schedule form
  const [schedTitle, setSchedTitle] = useState('');
  const [schedDate, setSchedDate] = useState(() => new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10));
  const [schedTime, setSchedTime] = useState('15:00');
  const [schedDuration, setSchedDuration] = useState(30);
  const [schedIsVideo, setSchedIsVideo] = useState(true);
  const [schedRemind, setSchedRemind] = useState(true);
  const [schedAudioFirst, setSchedAudioFirst] = useState(false);
  const [schedGuests, setSchedGuests] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [booked, setBooked] = useState<{ title: string; when: string; link: string; meetingId: string; passcode: string; threadId: string | null; guestNotes: string[] } | null>(null);

  const originThread = threads.find((th) => th.id === initialThreadId) || null;

  useEffect(() => {
    setScreen(initialScreen || 'hub');
  }, [initialScreen]);

  useEffect(() => {
    if (!user) return;
    setHistory(loadCallHistory(user.id));
    setFavourites(loadCallFavourites(user.id));
    void giinApi.listCallHistory().then((rows) => {
      if (rows) setHistory(mergeServerHistory(user.id, rows));
    });
    void giinApi.listCallFavourites().then((rows) => {
      if (rows && rows.length > 0) {
        const merged: CallFavourite[] = rows.map((r: any) => ({ contactUserId: r.contactUserId || undefined, contactName: r.contactName, contactPhone: r.contactPhone || '' }));
        const local = loadCallFavourites(user.id);
        for (const f of local) {
          if (!merged.some((m) => m.contactName === f.contactName)) merged.push(f);
        }
        setFavourites(merged);
      }
    });
    void giinApi.listVoicemails().then((rows) => {
      if (rows) setVoicemails(rows as ServerVoicemail[]);
      else setVoicemailUnavailable(true);
    });
    void giinApi.listCallLinks().then((rows) => {
      if (rows) setLinks(rows as ServerLink[]);
      else setLinksUnavailable(true);
    });
    void giinApi.getContacts(user.domain).then((rows: any[]) => {
      setContacts(
        (rows || [])
          .filter((r) => r.id && r.id !== user.id)
          .map((r) => ({ id: String(r.id), name: String(r.name || r.email || 'Contact'), email: r.email || '', phone: r.phone || '' })),
      );
    }).catch(() => { /* dial pad still works by typing */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const callContact = (person: PickablePerson, isVideo: boolean) => {
    if (!user) return;
    // The app records the real call in history once the meeting
    // exists, with its real meeting id. Recording here would leave a
    // phantom entry that can never complete.
    onStartMeeting(t('chat.video_meet', { v1: person.name }), dmThreadIdFor(user.id, person.id), isVideo);
  };

  const callBack = (entry: CallHistoryEntry) => {
    if (!user) return;
    if (entry.kind === 'group') {
      setPickerOpen(true);
      return;
    }
    if (entry.otherUserId) {
      callContact({ id: entry.otherUserId, name: entry.otherName }, entry.kind !== 'voice');
    } else {
      setTab('pad');
      setDialNumber('');
      setNotice(t('calls.no_number_for_callback'));
    }
  };

  const toggleFav = (entry: CallHistoryEntry) => {
    if (!user) return;
    setFavourites(toggleFavouriteLocal(user.id, { contactUserId: entry.otherUserId, contactName: entry.otherName }));
  };

  const dialDigits = dialNumber.replace(/\D/g, '');
  const dialMatches = useMemo(() => {
    if (dialDigits.length < 2 && dialNumber.trim().length < 2) return [];
    const q = dialNumber.trim().toLowerCase();
    return contacts.filter((c) => {
      const phoneDigits = (c.phone || '').replace(/\D/g, '');
      return (phoneDigits && dialDigits.length >= 2 && (phoneDigits.includes(dialDigits) || dialDigits.includes(phoneDigits.slice(-9)))) ||
        c.name.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q);
    }).slice(0, 5);
  }, [contacts, dialNumber, dialDigits]);

  const dialCall = (isVideo: boolean) => {
    if (!user) return;
    const target = dialPicked || dialMatches[0];
    if (!target) {
      setNotice(t('calls.dial_no_match'));
      return;
    }
    callContact(target, isVideo);
  };

  const playVoicemail = (vm: ServerVoicemail) => {
    if (playingId === vm.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) audioRef.current.pause();
    const audio = new Audio(vm.url);
    audioRef.current = audio;
    audio.onended = () => setPlayingId(null);
    void audio.play();
    setPlayingId(vm.id);
    void giinApi.markVoicemailPlayed(vm.id);
    setVoicemails((prev) => prev.map((v) => (v.id === vm.id ? { ...v, played: true } : v)));
  };

  const unplayedCount = voicemails.filter((v) => !v.played).length;

  // --- Create a call link ---
  const createLink = async () => {
    if (!user) return;
    setCreatingLink(true);
    setNotice('');
    setCreatedLink(null);
    try {
      const title = linkTitle.trim() || t('calls.call_with', { v1: user.name });
      const expiresAt = new Date(Date.now() + linkExpiryHours * 3600 * 1000).toISOString();
      const passcode = linkPasscodeOn ? linkPasscode.trim() || randomPasscode() : '';
      const meeting = await giinApi.createMeeting({
        user_id: user.id,
        title,
        time: new Date().toISOString(),
        duration: 'Active now',
        status: 'Scheduled',
        host: user.name || 'You',
        require_waiting_room: linkWaitingRoom,
        passcode: passcode || null,
        link_expiry_mode: 'until',
        link_expires_at: expiresAt,
      });
      if (!meeting?.id) throw new Error(t('calls.could_not_create_call'));
      const created: any = await giinApi.createCallLink({ meetingId: meeting.id, title, passcode, expiryHours: linkExpiryHours, waitingRoom: linkWaitingRoom });
      if (created?.ok && created.link) {
        const url = `${window.location.origin}/#/call/${created.link.code}`;
        setCreatedLink({ url, code: created.link.code, passcode, expiresAt, meetingId: meeting.id, server: true });
        setLinks((prev) => [created.link as ServerLink, ...prev]);
      } else {
        // Server tables not set up yet: the meeting itself already
        // carries the same passcode and expiry, so its normal join
        // link is a real call link, and the app says so.
        const url = buildJoinLink(meeting.id, passcode || undefined);
        setCreatedLink({ url, code: '', passcode, expiresAt, meetingId: meeting.id, server: false });
        setNotice(t('calls.link_fallback_note'));
      }
    } catch (e: any) {
      setNotice(e?.message || t('calls.could_not_create_call'));
    } finally {
      setCreatingLink(false);
    }
  };

  const sendLinkInChat = () => {
    if (!createdLink || !initialThreadId) return;
    const text = createdLink.server
      ? `📞 CALL_LINK:${createdLink.code}:${linkTitle.trim() || t('calls.call')}`
      : `📞 CALL_INVITE:${createdLink.meetingId}:${createdLink.passcode}:${user?.name || 'You'}`;
    onSendCallCard(initialThreadId, text);
    setNotice(t('calls.link_sent_in_chat'));
  };

  // --- Schedule a call ---
  const scheduleCall = async () => {
    if (!user) return;
    const title = schedTitle.trim() || t('calls.call_with', { v1: user.name });
    if (!schedDate) {
      setNotice(t('calls.pick_a_date'));
      return;
    }
    const when = new Date(`${schedDate}T${schedTime || '15:00'}:00`);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
      setNotice(t('calls.pick_a_future_time'));
      return;
    }
    setScheduling(true);
    setNotice('');
    try {
      const passcode = randomPasscode();
      const meeting = await giinApi.createMeeting({
        user_id: user.id,
        title,
        time: when.toISOString(),
        duration: `${schedDuration} min`,
        status: 'Scheduled',
        host: user.name || 'You',
        require_waiting_room: true,
        passcode,
        link_expiry_mode: 'until',
        link_expires_at: new Date(when.getTime() + 7 * 24 * 3600 * 1000).toISOString(),
        reminder_enabled: schedRemind,
        reminder_minutes_before: 15,
      });
      if (!meeting?.id) throw new Error(t('calls.could_not_schedule_call'));
      const expiryHours = Math.max(1, Math.round((when.getTime() - Date.now()) / 3600000) + 1);
      const created: any = await giinApi.createCallLink({ meetingId: meeting.id, title, passcode, expiryHours, waitingRoom: true });
      const link = created?.ok && created.link ? `${window.location.origin}/#/call/${created.link.code}` : buildJoinLink(meeting.id, passcode);
      const guestNotes: string[] = [];
      const guestLines = schedGuests.split('\n').map((l) => l.trim()).filter(Boolean);
      for (const line of guestLines) {
        const found: any = await giinApi.searchProfile(line).catch(() => ({ data: [] }));
        const person = (found?.data || [])[0];
        if (person?.id) {
          onSendCallCard(dmThreadIdFor(user.id, String(person.id)), `📞 CALL_INVITE:${meeting.id}:${passcode}:${user.name}`);
        } else {
          guestNotes.push(t('calls.guest_not_found', { v1: line }));
        }
      }
      if (initialThreadId) {
        onSendCallCard(initialThreadId, `📞 CALL_INVITE:${meeting.id}:${passcode}:${user.name}`);
      }
      setBooked({
        title,
        when: when.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        link,
        meetingId: meeting.id,
        passcode,
        threadId: initialThreadId,
        guestNotes,
      });
      setScreen('booked');
    } catch (e: any) {
      setNotice(e?.message || t('calls.could_not_schedule_call'));
    } finally {
      setScheduling(false);
    }
  };

  const [copiedKey, setCopiedKey] = useState('');

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (err) { /* clipboard unavailable */ }
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const renderHistoryRow = (entry: CallHistoryEntry) => {
    const vm = voicemails.find((v) => v.callId === entry.meetingId);
    const missed = entry.status === 'missed' || entry.status === 'declined';
    const fav = user ? isFavourite(user.id, entry.otherUserId, entry.otherName) : false;
    return (
      <div key={entry.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 0', borderBottom: '1px solid var(--border-color)' }}>
        <span style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: missed ? '#FEE2E2' : 'var(--color-primary)', color: missed ? '#B91C1C' : 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.8rem', flexShrink: 0 }}>
          {initials(entry.otherName)}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.otherName}</span>
          <span style={{ display: 'block', fontSize: '0.75rem', color: missed ? '#B91C1C' : 'var(--text-muted)' }}>
            {entry.direction === 'incoming' ? t('calls.incoming') : t('calls.outgoing')} · {entry.kind === 'voice' ? t('calls.voice') : entry.kind === 'group' ? t('calls.group') : t('calls.video')} · {formatCallTime(entry.startedAt)}
            {missed ? ` · ${t('calls.missed')}` : entry.durationSeconds ? ` · ${formatCallDuration(entry.durationSeconds)}` : ''}
            {vm && !vm.played ? ` · ${t('calls.voicemail_waiting')}` : ''}
          </span>
        </span>
        {vm && (
          <button onClick={() => playVoicemail(vm)} style={{ ...btnSoft, padding: '0.35rem 0.7rem', fontSize: '0.8rem' }}>
            {playingId === vm.id ? <Pause size={14} /> : <Play size={14} />} {t('calls.listen')}
          </button>
        )}
        <button onClick={() => toggleFav(entry)} aria-label={t('calls.toggle_favourite')} title={t('calls.toggle_favourite')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: fav ? '#F59E0B' : 'var(--text-muted)', padding: '0.3rem' }}>
          <Star size={18} fill={fav ? '#F59E0B' : 'none'} />
        </button>
        <button onClick={() => callBack(entry)} style={{ ...btnSoft, padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>
          <Video size={14} /> {t('calls.call_back')}
        </button>
      </div>
    );
  };

  return (
    <div style={{ maxWidth: '720px', margin: '0 auto', paddingBottom: '2rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1rem' }}>
        {screen !== 'hub' && (
          <button onClick={() => setScreen('hub')} aria-label={t('common.back')} style={{ background: 'none', border: 'none', color: 'var(--text-main)', cursor: 'pointer' }}>
            <ChevronLeft size={22} />
          </button>
        )}
        <h2 style={{ margin: 0, fontSize: '1.3rem', fontFamily: 'var(--font-heading)' }}>
          {screen === 'links' ? t('calls.call_links') : screen === 'schedule' ? t('calls.schedule_a_call') : screen === 'booked' ? t('calls.call_scheduled') : t('calls.calls')}
        </h2>
      </div>
      {originThread && screen !== 'hub' && (
        <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.for_chat', { v1: originThread.name })}</p>
      )}
      {notice && (
        <p style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-main)' }}>{notice}</p>
      )}

      {screen === 'hub' && (
        <>
          {voicemailOffer && !showVmRecorder && (
            <div style={{ ...cardStyle, borderColor: 'var(--color-primary)' }}>
              <div style={{ fontWeight: 700, marginBottom: '0.25rem' }}>{t('calls.call_not_answered', { v1: voicemailOffer.targetUserName })}</div>
              <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.call_not_answered_hint')}</p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  onClick={() => { setVmTarget({ id: voicemailOffer.targetUserId, name: voicemailOffer.targetUserName, callId: voicemailOffer.meetingId }); setShowVmRecorder(true); }}
                  style={btnPrimary}
                >
                  <Mic size={16} /> {t('calls.leave_a_voice_message')}
                </button>
                <button onClick={onClearVoicemailOffer} style={btnSoft}>{t('common.dismiss')}</button>
              </div>
            </div>
          )}
          {showVmRecorder && vmTarget && (
            <VoicemailRecorder
              receiverId={vmTarget.id}
              receiverName={vmTarget.name}
              callId={vmTarget.callId}
              onSent={() => { setShowVmRecorder(false); setVmTarget(null); onClearVoicemailOffer(); setNotice(t('calls.voicemail_sent')); }}
              onCancel={() => { setShowVmRecorder(false); setVmTarget(null); }}
            />
          )}

          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }} role="group" aria-label={t('calls.calls')}>
            {(['recents', 'favs', 'pad'] as HubTab[]).map((tb) => (
              <button
                key={tb}
                onClick={() => setTab(tb)}
                style={{ ...btnSoft, flex: 1, backgroundColor: tab === tb ? 'var(--color-primary)' : undefined, color: tab === tb ? 'white' : undefined, borderColor: tab === tb ? 'var(--color-primary)' : undefined }}
              >
                {tb === 'recents' ? t('calls.recent_calls') : tb === 'favs' ? t('calls.favourites') : t('calls.keypad')}
              </button>
            ))}
          </div>

          {tab === 'recents' && (
            <>
              <div style={cardStyle}>
                {history.length === 0 && <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('calls.no_calls_yet')}</p>}
                {history.map(renderHistoryRow)}
              </div>

              <h3 style={{ fontSize: '0.95rem', margin: '1.25rem 0 0.5rem' }}>{t('calls.group_calls')}</h3>
              <div style={cardStyle}>
                <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.group_calls_hint')}</p>
                <button onClick={() => setPickerOpen(true)} style={btnPrimary}><Users size={16} /> {t('calls.start_a_group_call')}</button>
              </div>

              <h3 style={{ fontSize: '0.95rem', margin: '1.25rem 0 0.5rem' }}>{t('calls.call_links')}</h3>
              <div style={cardStyle}>
                <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.call_links_hint')}</p>
                {links.slice(0, 2).map((l) => (
                  <div key={l.code} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0', borderTop: '1px solid var(--border-color)' }}>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.85rem' }}>
                      {window.location.origin}/#/call/{l.code} {l.hasPasscode && <span style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '0.1rem 0.4rem', fontSize: '0.75rem' }}>{l.passcode}</span>}
                    </span>
                    <button onClick={() => void copyText(`link-${l.code}`, `${window.location.origin}/#/call/${l.code}`)} style={{ ...btnSoft, padding: '0.35rem 0.7rem', fontSize: '0.8rem' }}>
                      <Copy size={14} /> {copiedKey === `link-${l.code}` ? t('common.copied') : t('common.copy')}
                    </button>
                  </div>
                ))}
                {linksUnavailable && <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('calls.links_need_setup')}</p>}
                <button onClick={() => setScreen('links')} style={{ ...btnSoft, marginTop: links.length > 0 ? '0.75rem' : 0 }}><Link2 size={16} /> {t('calls.new_call_link')}</button>
              </div>

              <h3 style={{ fontSize: '0.95rem', margin: '1.25rem 0 0.5rem' }}>{t('calls.voicemail')}</h3>
              <div style={cardStyle}>
                <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.voicemail_hint_list')}</p>
                {unplayedCount > 0 && (
                  <p style={{ margin: '0 0 0.75rem', fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-primary)' }}>
                    {t('calls.you_have_voicemail', { v1: unplayedCount })}
                  </p>
                )}
                {voicemailUnavailable && <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.voicemail_needs_setup')}</p>}
                {!voicemailUnavailable && voicemails.length === 0 && <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.no_voicemail_yet')}</p>}
                {voicemails.map((vm) => (
                  <div key={vm.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.5rem 0', borderTop: '1px solid var(--border-color)' }}>
                    <span style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.75rem', flexShrink: 0 }}>
                      {initials(vm.senderName)}
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem' }}>{vm.senderName}</span>
                      <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' }}>{formatCallTime(vm.createdAt)} · {formatCallDuration(vm.durationSeconds)} {vm.played ? '' : `· ${t('calls.new_label')}`}</span>
                    </span>
                    <button onClick={() => playVoicemail(vm)} style={{ ...btnSoft, padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>
                      {playingId === vm.id ? <Pause size={14} /> : <Play size={14} />} {t('calls.listen')}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'favs' && (
            <div style={cardStyle}>
              {favourites.length === 0 && <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('calls.no_favourites_yet')}</p>}
              {favourites.map((f) => (
                <div key={f.contactUserId || f.contactName} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 0', borderBottom: '1px solid var(--border-color)' }}>
                  <span style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.8rem', flexShrink: 0 }}>
                    {initials(f.contactName)}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.contactName}</span>
                    <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' }}>{f.contactPhone || ''}</span>
                  </span>
                  <button
                    onClick={() => {
                      if (!user) return;
                      if (f.contactUserId) callContact({ id: f.contactUserId, name: f.contactName, phone: f.contactPhone }, true);
                      else setPickerOpen(true);
                    }}
                    style={{ ...btnSoft, padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                  >
                    <Video size={14} /> {t('calls.call_back')}
                  </button>
                  <button
                    onClick={() => { if (user) setFavourites(toggleFavouriteLocal(user.id, f)); }}
                    aria-label={t('calls.remove_favourite')}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: '0.3rem' }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'pad' && (
            <div style={cardStyle}>
              <input
                value={dialNumber}
                onChange={(e) => { setDialNumber(e.target.value); setDialPicked(null); }}
                placeholder={t('calls.dial_placeholder')}
                aria-label={t('calls.number_to_call')}
                style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.75rem 1rem', fontSize: '1.2rem', textAlign: 'center', background: 'transparent', color: 'var(--text-main)', marginBottom: '0.75rem' }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', marginBottom: '0.75rem' }}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((k) => (
                  <button key={k} onClick={() => { setDialNumber((d) => d + k); setDialPicked(null); }} style={{ ...btnSoft, padding: '0.9rem 0', fontSize: '1.2rem' }}>{k}</button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <button onClick={() => { setDialNumber((d) => d.slice(0, -1)); setDialPicked(null); }} style={{ ...btnSoft, flex: 1 }}>{t('calls.delete')}</button>
                <button onClick={() => dialCall(false)} style={{ ...btnPrimary, flex: 2 }}><Phone size={16} /> {t('chat.call_voice')}</button>
                <button onClick={() => dialCall(true)} style={{ ...btnPrimary, flex: 2 }}><Video size={16} /> {t('chat.call_video')}</button>
              </div>
              {dialMatches.length > 0 && (
                <div>
                  {dialMatches.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => { setDialPicked(m); setDialNumber(m.phone || m.name); }}
                      style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%', textAlign: 'left', background: dialPicked?.id === m.id ? 'rgba(11, 35, 65, 0.08)' : 'transparent', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.55rem 0.65rem', cursor: 'pointer', marginBottom: '0.4rem' }}
                    >
                      <span style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.7rem', flexShrink: 0 }}>{initials(m.name)}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem' }}>{m.name}</span>
                        <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' }}>{m.phone || m.email || ''}</span>
                      </span>
                      {dialPicked?.id === m.id && <Check size={18} color="var(--color-primary)" />}
                    </button>
                  ))}
                </div>
              )}
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('calls.dial_note')}</p>
            </div>
          )}
        </>
      )}

      {screen === 'links' && (
        <>
          <div style={cardStyle}>
            <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.call_links_page_hint')}</p>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>{t('calls.link_title')}</label>
            <input
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
              placeholder={t('calls.link_title_placeholder')}
              style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.65rem 0.75rem', fontSize: '0.9rem', background: 'transparent', color: 'var(--text-main)', marginBottom: '1rem' }}
            />
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>{t('calls.link_expires_after')}</label>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
              {([1, 24, 168] as const).map((h) => (
                <button
                  key={h}
                  onClick={() => setLinkExpiryHours(h)}
                  style={{ ...btnSoft, flex: 1, backgroundColor: linkExpiryHours === h ? 'var(--color-primary)' : undefined, color: linkExpiryHours === h ? 'white' : undefined, borderColor: linkExpiryHours === h ? 'var(--color-primary)' : undefined }}
                >
                  {h === 1 ? t('calls.expire_1h') : h === 24 ? t('calls.expire_24h') : t('calls.expire_7d')}
                </button>
              ))}
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.9rem', fontWeight: 600, marginBottom: '0.75rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={linkPasscodeOn} onChange={(e) => setLinkPasscodeOn(e.target.checked)} />
              {t('calls.require_passcode')}
            </label>
            {linkPasscodeOn && (
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
                <input
                  value={linkPasscode}
                  onChange={(e) => setLinkPasscode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
                  aria-label={t('calls.passcode')}
                  style={{ flex: 1, border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.65rem 0.75rem', fontSize: '1.1rem', letterSpacing: '0.3rem', textAlign: 'center', background: 'transparent', color: 'var(--text-main)' }}
                />
                <button onClick={() => setLinkPasscode(randomPasscode())} style={btnSoft}>{t('calls.new_code')}</button>
              </div>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.9rem', fontWeight: 600, marginBottom: '1rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={linkWaitingRoom} onChange={(e) => setLinkWaitingRoom(e.target.checked)} />
              {t('calls.waiting_room')}
            </label>
            <button onClick={() => void createLink()} disabled={creatingLink} style={{ ...btnPrimary, width: '100%', opacity: creatingLink ? 0.6 : 1 }}>
              <Link2 size={16} /> {creatingLink ? t('calls.creating_link') : t('calls.create_call_link')}
            </button>
          </div>

          {createdLink && (
            <div style={{ ...cardStyle, borderColor: 'var(--color-primary)' }}>
              <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>{t('calls.your_call_link')}</div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.85rem' }}>{createdLink.url}</span>
                <button onClick={() => void copyText('created-link', createdLink.url)} style={{ ...btnSoft, padding: '0.35rem 0.7rem', fontSize: '0.8rem' }}>
                  <Copy size={14} /> {copiedKey === 'created-link' ? t('common.copied') : t('common.copy')}
                </button>
              </div>
              <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                {createdLink.passcode ? `${t('calls.passcode')}: ${createdLink.passcode} · ` : ''}{t('calls.expires')}: {createdLink.expiresAt ? new Date(createdLink.expiresAt).toLocaleString() : '-'}
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {initialThreadId && (
                  <button onClick={sendLinkInChat} style={btnPrimary}><Send size={16} /> {t('calls.send_link_in_chat')}</button>
                )}
                <button onClick={() => onStartMeeting(linkTitle.trim() || t('calls.call'), undefined, true, createdLink.meetingId)} style={btnSoft}>
                  <Video size={16} /> {t('calls.open_the_call')}
                </button>
              </div>
            </div>
          )}

          {links.length > 0 && (
            <div style={cardStyle}>
              <div style={{ fontWeight: 700, marginBottom: '0.5rem' }}>{t('calls.my_call_links')}</div>
              {links.map((l) => (
                <div key={l.code} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0', borderTop: '1px solid var(--border-color)' }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem' }}>{l.title}</span>
                    <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {window.location.origin}/#/call/{l.code} · {l.expiresAt ? `${t('calls.expires')}: ${new Date(l.expiresAt).toLocaleString()}` : ''}
                    </span>
                  </span>
                  <button onClick={() => void copyText(`mylink-${l.code}`, `${window.location.origin}/#/call/${l.code}`)} style={{ ...btnSoft, padding: '0.35rem 0.7rem', fontSize: '0.8rem' }}>
                    <Copy size={14} /> {copiedKey === `mylink-${l.code}` ? t('common.copied') : t('common.copy')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {screen === 'schedule' && (
        <div style={cardStyle}>
          <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.schedule_hint')}</p>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>{t('calls.call_title')}</label>
          <input
            value={schedTitle}
            onChange={(e) => setSchedTitle(e.target.value)}
            placeholder={t('calls.call_title_placeholder')}
            style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.65rem 0.75rem', fontSize: '0.9rem', background: 'transparent', color: 'var(--text-main)', marginBottom: '1rem' }}
          />
          <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>{t('calls.date')}</label>
              <input type="date" value={schedDate} onChange={(e) => setSchedDate(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.6rem', background: 'transparent', color: 'var(--text-main)' }} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>{t('calls.time')}</label>
              <input type="time" value={schedTime} onChange={(e) => setSchedTime(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.6rem', background: 'transparent', color: 'var(--text-main)' }} />
            </div>
          </div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>{t('calls.duration')}</label>
          <select value={schedDuration} onChange={(e) => setSchedDuration(Number(e.target.value))} style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.65rem 0.75rem', fontSize: '0.9rem', background: 'var(--bg-card)', color: 'var(--text-main)', marginBottom: '1rem' }}>
            {[15, 30, 45, 60].map((d) => (
              <option key={d} value={d}>{d === 60 ? t('calls.one_hour') : t('calls.minutes', { v1: d })}</option>
            ))}
          </select>
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
            <button onClick={() => setSchedIsVideo(false)} style={{ ...btnSoft, flex: 1, backgroundColor: !schedIsVideo ? 'var(--color-primary)' : undefined, color: !schedIsVideo ? 'white' : undefined }}>
              <Phone size={16} /> {t('chat.call_voice')}
            </button>
            <button onClick={() => setSchedIsVideo(true)} style={{ ...btnSoft, flex: 1, backgroundColor: schedIsVideo ? 'var(--color-primary)' : undefined, color: schedIsVideo ? 'white' : undefined }}>
              <Video size={16} /> {t('chat.call_video')}
            </button>
          </div>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>{t('calls.guests')}</label>
          <textarea
            value={schedGuests}
            onChange={(e) => setSchedGuests(e.target.value)}
            placeholder={t('calls.guests_placeholder')}
            rows={3}
            style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.65rem 0.75rem', fontSize: '0.9rem', background: 'transparent', color: 'var(--text-main)', marginBottom: '1rem' }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.9rem', marginBottom: '0.6rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={schedRemind} onChange={(e) => setSchedRemind(e.target.checked)} />
            {t('calls.remind_before')}
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.9rem', marginBottom: '1rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={schedAudioFirst} onChange={(e) => setSchedAudioFirst(e.target.checked)} />
            {t('calls.audio_first')}
          </label>
          <button onClick={() => void scheduleCall()} disabled={scheduling} style={{ ...btnPrimary, width: '100%', opacity: scheduling ? 0.6 : 1 }}>
            <Calendar size={16} /> {scheduling ? t('calls.scheduling') : t('calls.schedule_call_button')}
          </button>
          {schedAudioFirst && <p style={{ margin: '0.6rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('calls.audio_first_note')}</p>}
        </div>
      )}

      {screen === 'booked' && booked && (
        <div style={cardStyle}>
          <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0.5rem auto 1rem' }}>
            <Check size={32} />
          </div>
          <h3 style={{ textAlign: 'center', margin: '0 0 0.5rem' }}>{t('calls.call_scheduled')}</h3>
          <p style={{ textAlign: 'center', margin: '0 0 1rem', fontSize: '0.9rem', color: 'var(--text-muted)' }}>{booked.title} · {booked.when}</p>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>{t('calls.share_link')}</label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '1rem' }}>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.85rem' }}>{booked.link}</span>
            <button onClick={() => void copyText('booked-link', booked.link)} style={{ ...btnSoft, padding: '0.35rem 0.7rem', fontSize: '0.8rem' }}>
              <Copy size={14} /> {copiedKey === 'booked-link' ? t('common.copied') : t('common.copy')}
            </button>
          </div>
          {booked.guestNotes.map((n, i) => (
            <p key={i} style={{ margin: '0 0 0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{n}</p>
          ))}
          {booked.threadId && (
            <button onClick={() => { onSendCallCard(booked.threadId as string, `📞 CALL_INVITE:${booked.meetingId}:${booked.passcode}:${user?.name || 'You'}`); setNotice(t('calls.invites_sent')); }} style={{ ...btnPrimary, width: '100%', marginBottom: '0.6rem' }}>
              <Send size={16} /> {t('calls.send_invites_again')}
            </button>
          )}
          {booked.threadId && (
            <button onClick={() => onNavigateToChat(booked.threadId as string)} style={{ ...btnSoft, width: '100%', marginBottom: '0.6rem' }}>
              <ArrowLeft size={16} /> {t('calls.back_to_chat')}
            </button>
          )}
          <button onClick={() => setScreen('schedule')} style={{ ...btnSoft, width: '100%' }}><Plus size={16} /> {t('calls.schedule_another_call')}</button>
        </div>
      )}

      {pickerOpen && user && (
        <CallPeoplePicker
          userId={user.id}
          domain={user.domain}
          title={t('calls.select_people_to_call')}
          onClose={() => setPickerOpen(false)}
          onConfirm={(people, isVideo) => {
            setPickerOpen(false);
            const names = people.map((p) => p.name);
            const title = names.length === 1 ? t('calls.call_with', { v1: names[0] }) : t('calls.group_call_with', { v1: names.join(', ') });
            onStartGroupCall(title, people.map((p) => p.id), names, isVideo, initialThreadId || undefined);
          }}
        />
      )}
    </div>
  );
};

// --- Join by call link: resolves the code, enforces passcode and expiry. ---
export const CallLinkGate: React.FC<{
  code: string;
  onJoin: (meetingId: string, passcode: string) => void;
  onCancel: () => void;
}> = ({ code, onJoin, onCancel }) => {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [resolved, setResolved] = useState<{ meetingId: string; title: string; requiresPasscode: boolean; expiresAt: string | null; expired: boolean } | null>(null);
  const [error, setError] = useState('');
  const [passcode, setPasscode] = useState('');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const data: any = await giinApi.resolveCallLink(code);
      if (cancelled) return;
      if (!data?.ok) {
        setError(data?.message || t('calls.link_not_found'));
        setState('error');
        return;
      }
      setResolved({ meetingId: data.meetingId, title: data.title, requiresPasscode: data.requiresPasscode, expiresAt: data.expiresAt, expired: data.expired });
      setState('ready');
    })();
    return () => { cancelled = true; };
  }, [code]);

  const join = async () => {
    if (!resolved) return;
    setVerifying(true);
    setError('');
    const data: any = await giinApi.verifyCallLink(code, passcode);
    setVerifying(false);
    if (!data?.ok) {
      setError(data?.message || t('calls.link_not_found'));
      return;
    }
    onJoin(data.meetingId, data.passcode || '');
  };

  return (
    <div style={{ maxWidth: '480px', margin: '0 auto', padding: '2rem 0' }}>
      <div style={cardStyle}>
        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.2rem', fontFamily: 'var(--font-heading)' }}>{t('calls.join_by_call_link')}</h2>
        {state === 'loading' && <p style={{ color: 'var(--text-muted)' }}>{t('common.loading')}</p>}
        {state === 'error' && (
          <>
            <p style={{ color: '#EF4444' }}>{error}</p>
            <button onClick={onCancel} style={btnSoft}>{t('common.back')}</button>
          </>
        )}
        {state === 'ready' && resolved && (
          <>
            <p style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>{resolved.title}</p>
            {resolved.expired ? (
              <>
                <p style={{ color: '#EF4444' }}>{t('calls.link_expired')}</p>
                <button onClick={onCancel} style={btnSoft}>{t('common.back')}</button>
              </>
            ) : (
              <>
                <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  {resolved.expiresAt ? `${t('calls.expires')}: ${new Date(resolved.expiresAt).toLocaleString()}` : t('calls.no_expiry')}
                </p>
                {resolved.requiresPasscode && (
                  <input
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
                    placeholder={t('calls.passcode')}
                    aria-label={t('calls.passcode')}
                    style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.65rem 0.75rem', fontSize: '1.1rem', letterSpacing: '0.3rem', textAlign: 'center', background: 'transparent', color: 'var(--text-main)', marginBottom: '1rem' }}
                  />
                )}
                {error && <p style={{ color: '#EF4444', fontSize: '0.85rem' }}>{error}</p>}
                <button onClick={() => void join()} disabled={verifying || (resolved.requiresPasscode && !passcode)} style={{ ...btnPrimary, width: '100%', opacity: verifying ? 0.6 : 1, marginBottom: '0.6rem' }}>
                  <Video size={16} /> {t('common.join')}
                </button>
                <button onClick={onCancel} style={{ ...btnSoft, width: '100%' }}>{t('common.cancel')}</button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
