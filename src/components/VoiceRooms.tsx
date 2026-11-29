// Wave C, New 21 - Voice rooms: drop-in audio hangouts, no video.
// Prototype: scr-voicerooms, scr-vr-create, scr-vr-prejoin, scr-vr-live,
// scr-vr-invite. A voice room is audio-only by design: mic on or off,
// raise a hand to speak, host tools to bring people up and mute.
// Live captions use the browser speech recognition when it exists.
// Until giinmeet_parity_social.sql runs, rooms are saved on this
// device only and the banner says so.
//
// Honest limit: this room runs on the device microphone. Remote audio
// needs a LiveKit token, and the token route only mints one for a real
// meeting row, so other people who join from their own devices see
// the room and the speaker list but their voices do not travel yet.
// That wiring (one meeting row per voice room) is still owed.
import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Plus, ArrowLeft, Users, Hand, UserPlus, Check, LogOut, Volume2, Captions, Crown, X } from 'lucide-react';
import { t } from '../i18n';
import {
  SOCIAL_NOT_SET_UP_MESSAGE, initials,
  loadLocal, saveLocal, uid, timeAgo,
  probeSocialSupport, socialGet, socialPost,
  type VoiceRoom,
} from '../utils/social';

const LS_ROOMS = 'giin_social_voice_rooms';

interface VoiceRoomsProps {
  user: { id: string; email: string; name: string } | null;
}

const btnPrimary: React.CSSProperties = { background: 'var(--color-primary, #2563EB)', color: '#fff', border: 'none', borderRadius: 8, padding: '0.6rem 1rem', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600 };
const btnGhost: React.CSSProperties = { background: 'transparent', color: 'var(--text-primary, #111)', border: '1px solid var(--border-color, #ddd)', borderRadius: 8, padding: '0.6rem 1rem', cursor: 'pointer', fontSize: '0.9rem' };
const cardStyle: React.CSSProperties = { background: 'var(--bg-card, #fff)', border: '1px solid var(--border-color, #e5e7eb)', borderRadius: 12, padding: '1rem' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '0.6rem 0.75rem', borderRadius: 8, border: '1px solid var(--border-color, #ddd)', fontSize: '0.95rem', background: 'var(--bg-card, #fff)', color: 'var(--text-primary, #111)' };

export const VoiceRooms: React.FC<VoiceRoomsProps> = ({ user }) => {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [rooms, setRooms] = useState<VoiceRoom[]>(() => loadLocal<VoiceRoom[]>(LS_ROOMS, []));
  const [screen, setScreen] = useState<'hub' | 'create' | 'prejoin' | 'live'>('hub');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  // Create flow.
  const [rTitle, setRTitle] = useState('');
  const [rTopic, setRTopic] = useState('');
  const [rRules, setRRules] = useState('');
  const [rLanguage, setRLanguage] = useState('English');

  // Prejoin.
  const [joinMode, setJoinMode] = useState<'listener' | 'speaker' | 'ask'>('listener');
  const [micTested, setMicTested] = useState(false);
  const [micError, setMicError] = useState('');

  // Live room.
  const [micOn, setMicOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [amSpeaker, setAmSpeaker] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(false);
  const [captionLines, setCaptionLines] = useState<string[]>([]);
  const [captionsSupported, setCaptionsSupported] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [invites, setInvites] = useState<string[]>([]);
  const [mutedAll, setMutedAll] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const recognitionRef = useRef<any>(null);

  const selected = rooms.find((r) => r.id === selectedId) || null;
  const isHost = !!selected && !!user && selected.hostId === user.id;
  const myName = user?.name || 'You';
  const myId = user?.id || 'local-user';

  useEffect(() => {
    let alive = true;
    (async () => {
      const ok = await probeSocialSupport();
      if (!alive) return;
      setSupported(ok);
      if (ok) {
        const res = await socialGet('/api/voice-rooms');
        if (alive && res.ok && res.data && Array.isArray(res.data.rooms)) setRooms(res.data.rooms);
      }
    })();
    setCaptionsSupported(!!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition));
    return () => { alive = false; stopMic(); stopCaptions(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { saveLocal(LS_ROOMS, rooms); }, [rooms]);

  const stopMic = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    analyserRef.current = null;
    setMicLevel(0);
  };

  const startMic = async (): Promise<boolean> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setMicLevel(Math.min(100, Math.round(avg * 2)));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
      setMicOn(true);
      return true;
    } catch {
      setMicError(t('social.mic_blocked'));
      return false;
    }
  };

  const startCaptions = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    try {
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = selected?.language === 'Kinyarwanda' ? 'rw-RW' : selected?.language === 'Francais' ? 'fr-FR' : 'en-US';
      rec.onresult = (e: any) => {
        const last = e.results[e.results.length - 1];
        const text = last[0]?.transcript?.trim();
        if (text) setCaptionLines((prev) => [...prev.slice(-4), `${myName}: ${text}`]);
      };
      rec.start();
      recognitionRef.current = rec;
      setCaptionsOn(true);
    } catch {
      setCaptionsOn(false);
    }
  };

  const stopCaptions = () => {
    try { recognitionRef.current?.stop(); } catch { /* already stopped */ }
    recognitionRef.current = null;
    setCaptionsOn(false);
  };

  const updateSelected = (patch: Partial<VoiceRoom>) => {
    if (!selected) return;
    setRooms((prev) => prev.map((r) => r.id === selected.id ? { ...r, ...patch } : r));
  };

  const createRoom = async () => {
    const title = rTitle.trim();
    if (!title) { setNotice({ kind: 'error', text: t('social.room_title_needed') }); return; }
    if (!user) { setNotice({ kind: 'error', text: t('social.sign_in_first') }); return; }
    setBusy(true);
    const local: VoiceRoom = {
      id: uid('vr'), title, topic: rTopic.trim(), rules: rRules.trim() || t('social.default_room_rules'),
      language: rLanguage, hostId: user.id, hostName: myName, live: true, listenerCount: 1,
      speakers: [{ id: user.id, name: myName }], listeners: [], raisedHands: [],
      createdAt: new Date().toISOString(), savedOnDevice: !supported,
    };
    if (supported) {
      const res = await socialPost('/api/voice-rooms', { action: 'create', title, topic: rTopic.trim(), rules: local.rules, language: rLanguage });
      setBusy(false);
      if (!res.ok || !res.data?.room) { setNotice({ kind: 'error', text: t('social.create_failed') }); return; }
      setRooms((prev) => [res.data.room, ...prev]);
      setSelectedId(res.data.room.id);
    } else {
      setBusy(false);
      setRooms((prev) => [local, ...prev]);
      setSelectedId(local.id);
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
    setAmSpeaker(true);
    setHandRaised(false);
    setScreen('live');
    setRTitle(''); setRTopic(''); setRRules('');
  };

  const enterRoom = async () => {
    if (!selected || !user) return;
    if (joinMode === 'speaker' || joinMode === 'ask') {
      const ok = await startMic();
      if (!ok) return;
    }
    const speaker = joinMode === 'speaker' || isHost;
    setAmSpeaker(speaker);
    if (joinMode === 'ask') {
      setHandRaised(true);
      updateSelected({ raisedHands: [...selected.raisedHands.filter((h) => h.id !== myId), { id: myId, name: myName }] });
    }
    if (joinMode === 'listener') {
      updateSelected({ listeners: [...selected.listeners.filter((l) => l.id !== myId), { id: myId, name: myName }], listenerCount: selected.listenerCount + 1 });
    }
    if (supported) await socialPost('/api/voice-rooms', { action: 'join', roomId: selected.id, mode: joinMode });
    setMicTested(false);
    setScreen('live');
  };

  const leaveRoom = async () => {
    stopMic();
    stopCaptions();
    if (selected) {
      if (supported) await socialPost('/api/voice-rooms', { action: 'leave', roomId: selected.id });
      if (isHost) {
        updateSelected({ live: false });
      } else {
        updateSelected({
          listeners: selected.listeners.filter((l) => l.id !== myId),
          speakers: selected.speakers.filter((s) => s.id !== myId),
          raisedHands: selected.raisedHands.filter((h) => h.id !== myId),
        });
      }
    }
    setMicOn(false);
    setAmSpeaker(false);
    setHandRaised(false);
    setCaptionLines([]);
    setScreen('hub');
    setSelectedId(null);
  };

  const endRoom = async () => {
    if (!selected || !isHost) return;
    stopMic();
    stopCaptions();
    if (supported) await socialPost('/api/voice-rooms', { action: 'end', roomId: selected.id });
    updateSelected({ live: false });
    setScreen('hub');
    setSelectedId(null);
  };

  const toggleHand = () => {
    if (!selected) return;
    const raised = !handRaised;
    setHandRaised(raised);
    updateSelected({ raisedHands: raised ? [...selected.raisedHands.filter((h) => h.id !== myId), { id: myId, name: myName }] : selected.raisedHands.filter((h) => h.id !== myId) });
  };

  const bringUp = (personId: string, personName: string) => {
    if (!selected) return;
    updateSelected({
      speakers: [...selected.speakers.filter((s) => s.id !== personId), { id: personId, name: personName }],
      listeners: selected.listeners.filter((l) => l.id !== personId),
      raisedHands: selected.raisedHands.filter((h) => h.id !== personId),
    });
    if (personId === myId) setAmSpeaker(true);
  };

  const toggleMic = async () => {
    if (micOn) {
      streamRef.current?.getAudioTracks().forEach((tr) => { tr.enabled = false; });
      setMicOn(false);
      setMicLevel(0);
    } else {
      const ok = await startMic();
      if (ok) streamRef.current?.getAudioTracks().forEach((tr) => { tr.enabled = true; });
    }
  };

  const copyLink = async (id: string) => {
    const link = `giinmeet.app/room/${id}`;
    try { await navigator.clipboard.writeText(link); } catch { /* clipboard blocked, the link is shown */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const liveRooms = rooms.filter((r) => r.live);

  return (
    <div style={{ maxWidth: 860, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {supported === false && (
        <div style={{ ...cardStyle, borderColor: '#D97706', background: 'rgba(217, 119, 6, 0.08)' }}>
          <strong>{t('social.not_set_up_title')}</strong>
          <p style={{ margin: '0.4rem 0 0', fontSize: '0.9rem' }}>{SOCIAL_NOT_SET_UP_MESSAGE}</p>
        </div>
      )}
      {notice && (
        <div style={{ ...cardStyle, borderColor: notice.kind === 'error' ? '#EF4444' : '#059669' }}>
          {notice.text}
          <button onClick={() => setNotice(null)} style={{ float: 'right', background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.1rem' }} aria-label="Dismiss">×</button>
        </div>
      )}

      {screen === 'hub' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Volume2 size={22} /> {t('nav.voicerooms')}</h2>
            <span style={{ color: 'var(--text-muted, #666)', fontSize: '0.9rem' }}>{t('social.voicerooms_hint')}</span>
            <button style={{ ...btnPrimary, marginLeft: 'auto' }} onClick={() => setScreen('create')}>
              <Plus size={16} style={{ verticalAlign: '-3px', marginRight: 4 }} />{t('social.start_voice_room')}
            </button>
          </div>
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.voice_audio_note')}</p>
          {liveRooms.length === 0 ? (
            <div style={cardStyle}>
              <p style={{ margin: 0 }}>{t('social.no_live_rooms')}</p>
              <p style={{ color: 'var(--text-muted, #666)', fontSize: '0.9rem' }}>{t('social.no_live_rooms_hint')}</p>
              <button style={btnPrimary} onClick={() => setScreen('create')}>{t('social.start_voice_room')}</button>
            </div>
          ) : liveRooms.map((r) => (
            <div key={r.id} style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }} onClick={() => { setSelectedId(r.id); setJoinMode('listener'); setMicError(''); setScreen('prejoin'); }}>
              <span style={{ width: 48, height: 48, borderRadius: '50%', background: '#059669', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{initials(r.title)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{r.title} <span style={{ color: '#059669', fontSize: '0.8rem' }}>● {t('social.live')}</span></div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{r.topic || r.hostName} · {r.language}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted, #666)' }}><Users size={12} style={{ verticalAlign: '-1px' }} /> {r.listenerCount} {t('social.listening')} · {r.speakers.length} {t('social.speakers')} · {timeAgo(r.createdAt)}</div>
              </div>
              <span style={{ fontSize: '0.9rem', color: 'var(--color-primary, #2563EB)' }}>{t('social.join_room')}</span>
            </div>
          ))}
          {rooms.filter((r) => !r.live).length > 0 && (
            <div style={cardStyle}>
              <strong>{t('social.ended_rooms')}</strong>
              {rooms.filter((r) => !r.live).map((r) => <p key={r.id} style={{ margin: '0.4rem 0 0', fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{r.title} · {t('social.ended')}</p>)}
            </div>
          )}
        </>
      )}

      {screen === 'create' && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('hub')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.start_voice_room')}</h2>
          <p style={{ color: 'var(--text-muted, #666)' }}>{t('social.voice_create_hint')}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <label>{t('social.room_title')}<input value={rTitle} onChange={(e) => setRTitle(e.target.value)} placeholder={t('social.room_title_placeholder')} style={inputStyle} /></label>
            <label>{t('social.topic')}<input value={rTopic} onChange={(e) => setRTopic(e.target.value)} placeholder={t('social.topic_placeholder')} style={inputStyle} /></label>
            <label>{t('social.room_rules')}<textarea value={rRules} onChange={(e) => setRRules(e.target.value)} placeholder={t('social.rules_placeholder')} style={{ ...inputStyle, minHeight: 70 }} /></label>
            <label>{t('social.language')}
              <select value={rLanguage} onChange={(e) => setRLanguage(e.target.value)} style={inputStyle}>
                <option value="English">English</option>
                <option value="Francais">Français</option>
                <option value="Kinyarwanda">Kinyarwanda</option>
              </select>
            </label>
            <button style={btnPrimary} onClick={createRoom} disabled={busy || !rTitle.trim()}>{busy ? t('social.creating') : t('social.start_room_and_enter')}</button>
          </div>
        </div>
      )}

      {screen === 'prejoin' && selected && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('hub')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{selected.title}</h2>
          <p style={{ color: 'var(--text-muted, #666)' }}>{selected.listenerCount} {t('social.listening')} · {selected.speakers.length} {t('social.speakers')} · {selected.language}</p>
          <p><strong>{t('social.speakers')}:</strong> {selected.speakers.map((s) => s.name).join(', ') || t('social.none_yet')}</p>
          <h3>{t('social.how_you_join')}</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="radio" checked={joinMode === 'listener'} onChange={() => setJoinMode('listener')} /> {t('social.join_as_listener')}
            </label>
            <p style={{ margin: '0 0 0 26px', fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.join_as_listener_hint')}</p>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="radio" checked={joinMode === 'speaker'} onChange={() => setJoinMode('speaker')} /> {t('social.join_as_speaker')}
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="radio" checked={joinMode === 'ask'} onChange={() => setJoinMode('ask')} /> {t('social.ask_to_speak')}
            </label>
            <p style={{ margin: '0 0 0 26px', fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.ask_to_speak_hint')}</p>
          </div>
          <h3>{t('social.microphone')}</h3>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{t('social.mic_step_hint')}</p>
          <button style={btnGhost} onClick={async () => { const ok = await startMic(); setMicTested(ok); if (ok) setTimeout(() => { stopMic(); setMicOn(false); }, 3000); }}>{t('social.test_microphone')}</button>
          {micTested && <span style={{ marginLeft: 8, color: '#059669' }}>{t('social.mic_works')} {t('social.mic_level')}: {micLevel}%</span>}
          {micError && <p style={{ color: '#EF4444' }}>{micError}</p>}
          <h3>{t('social.room_rules')}</h3>
          <p>{selected.rules}</p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.recording_note')}</p>
          <button style={btnPrimary} onClick={enterRoom}>{t('social.enter_room')}</button>
        </div>
      )}

      {screen === 'live' && selected && (
        <>
          <div style={{ ...cardStyle, borderTop: '6px solid #059669' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, flex: 1 }}>{selected.title} <span style={{ color: '#059669', fontSize: '0.85rem' }}>● {t('social.live')}</span></h2>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.host')}: {selected.hostName}</span>
            </div>
            <p style={{ margin: '0.5rem 0 0', color: 'var(--text-muted, #666)' }}>{selected.topic} · {selected.language}</p>
            <p style={{ margin: '0.5rem 0 0', fontSize: '0.85rem', color: '#D97706' }}>{t('social.voice_audio_note')}</p>
          </div>

          <div style={cardStyle}>
            <h3 style={{ margin: '0 0 0.5rem' }}>{t('social.speakers')} ({selected.speakers.length})</h3>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {selected.speakers.map((s) => (
                <div key={s.id} style={{ textAlign: 'center', width: 76 }}>
                  <span style={{ width: 56, height: 56, borderRadius: '50%', background: s.id === selected.hostId ? '#D97706' : '#2563EB', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1.1rem', border: s.id === myId && micOn ? '3px solid #059669' : '3px solid transparent' }}>
                    {initials(s.name)}
                  </span>
                  <div style={{ fontSize: '0.8rem', marginTop: 4 }}>{s.name}{s.id === selected.hostId ? ` (${t('social.host')})` : ''}</div>
                  {s.id === myId && micOn && <div style={{ fontSize: '0.75rem', color: '#059669' }}>{t('social.mic_level')}: {micLevel}%</div>}
                </div>
              ))}
            </div>
            <h3 style={{ margin: '1rem 0 0.5rem' }}>{t('social.listeners')} ({selected.listeners.length})</h3>
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{selected.listeners.length === 0 ? t('social.no_listeners_yet') : selected.listeners.map((l) => l.name).join(', ')}</p>
            {selected.raisedHands.length > 0 && (
              <div style={{ marginTop: '0.75rem' }}>
                <strong>{t('social.raised_hands')}:</strong>
                {selected.raisedHands.map((h) => (
                  <div key={h.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                    <Hand size={16} color="#D97706" /> {h.name}
                    {isHost && <button style={btnGhost} onClick={() => bringUp(h.id, h.name)}>{t('social.bring_up')}</button>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={cardStyle}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button style={amSpeaker ? btnPrimary : btnGhost} onClick={toggleMic} disabled={!amSpeaker && !isHost}>
                {micOn ? <><Mic size={16} style={{ verticalAlign: '-3px' }} /> {t('social.mic_on')}</> : <><MicOff size={16} style={{ verticalAlign: '-3px' }} /> {t('social.mic_off')}</>}
              </button>
              {!amSpeaker && (
                <button style={btnGhost} onClick={toggleHand}><Hand size={16} style={{ verticalAlign: '-3px' }} /> {handRaised ? t('social.lower_hand') : t('social.raise_hand')}</button>
              )}
              <button style={btnGhost} onClick={() => { if (captionsOn) stopCaptions(); else startCaptions(); }}><Captions size={16} style={{ verticalAlign: '-3px' }} /> {captionsOn ? t('social.captions_on') : t('social.captions_off')}</button>
              <button style={btnGhost} onClick={() => copyLink(selected.id)}>{copied ? <><Check size={14} /> {t('social.copied')}</> : <><UserPlus size={14} style={{ verticalAlign: '-3px' }} /> {t('social.invite_people')}</>}</button>
              <button style={{ ...btnGhost, color: '#EF4444', borderColor: '#EF4444', marginLeft: 'auto' }} onClick={leaveRoom}><LogOut size={14} style={{ verticalAlign: '-2px' }} /> {t('social.leave_room')}</button>
            </div>
            {!amSpeaker && !isHost && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)', margin: '0.5rem 0 0' }}>{t('social.listener_note')}</p>}
            {captionsOn ? (
              <div style={{ marginTop: '0.75rem', borderTop: '1px solid var(--border-color, #eee)', paddingTop: '0.5rem' }}>
                <strong>{t('social.live_captions')}</strong>
                {captionLines.length === 0 ? <p style={{ fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{t('social.captions_listening')}</p> : captionLines.map((l, i) => <p key={i} style={{ margin: '0.25rem 0', fontSize: '0.9rem' }}>{l}</p>)}
              </div>
            ) : !captionsSupported ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)', margin: '0.5rem 0 0' }}>{t('social.captions_unsupported')}</p>
            ) : null}
          </div>

          <div style={cardStyle}>
            <h3 style={{ margin: '0 0 0.5rem' }}>{t('social.invite_people')}</h3>
            <p style={{ fontSize: '0.9rem', margin: '0 0 0.5rem' }}>{t('social.room_link')}: giinmeet.app/room/{selected.id}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder={t('social.invite_email_placeholder')} style={inputStyle} onKeyDown={(e) => { if (e.key === 'Enter' && inviteEmail.trim()) { setInvites((p) => [...p, inviteEmail.trim()]); setInviteEmail(''); } }} />
              <button style={btnGhost} onClick={() => { if (inviteEmail.trim()) { setInvites((p) => [...p, inviteEmail.trim()]); setInviteEmail(''); } }}>{t('social.add')}</button>
            </div>
            {invites.map((e) => <div key={e} style={{ marginTop: 6, fontSize: '0.9rem' }}>{e} <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444' }} onClick={() => setInvites((p) => p.filter((x) => x !== e))}><X size={14} /></button></div>)}
            {invites.length > 0 && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.invites_saved_note')}</p>}
          </div>

          {isHost && (
            <div style={cardStyle}>
              <h3 style={{ margin: '0 0 0.5rem', display: 'flex', gap: 6, alignItems: 'center' }}><Crown size={18} /> {t('social.host_tools')}</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button style={btnGhost} onClick={() => { setMutedAll((v) => !v); if (!mutedAll && micOn) { streamRef.current?.getAudioTracks().forEach((tr) => { tr.enabled = false; }); setMicOn(false); } }}>{mutedAll ? t('social.unmute_all') : t('social.mute_all_speakers')}</button>
                <button style={{ ...btnGhost, color: '#EF4444', borderColor: '#EF4444' }} onClick={endRoom}>{t('social.end_room')}</button>
              </div>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.host_tools_hint')}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
};
