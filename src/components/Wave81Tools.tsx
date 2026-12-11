import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Shield, Sun, Gauge, PartyPopper, X, Volume2, Share2, HeartPulse, Stamp, Zap, ListChecks } from 'lucide-react';

// Features 81 to 95 (Suku approved all, 2026-12-11). Self contained
// studio tools panel mounted once in the meeting room. View effects
// use body classes styled in index.css so tiles stay untouched.

interface P { id: string; name: string; isSpeaking: boolean; avatarUrl?: string }
interface Msg { sender: string; text: string; time: string }
interface Props {
  participants: P[];
  messages: Msg[];
  handCount: number;
  applauseLevel: number;
  isHost: boolean;
  meetingTitle: string;
  meetingId: string;
  currentUserId?: string;
  rainTrigger: number;
  onCelebrate: () => void;
  onInstantPoll: (question: string) => void;
}

const tile: React.CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '14px 6px', borderRadius: 14, border: '1px solid #334155', background: '#16213A', color: '#F1F5F9', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, minHeight: 76 };
const tileOn: React.CSSProperties = { ...tile, border: '2px solid #FABD02', background: '#24304D', color: '#FABD02' };
const head: React.CSSProperties = { color: '#FABD02', fontWeight: 800, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '16px 0 8px' };

export const Wave81Tools: React.FC<Props> = (props) => {
  const [open, setOpen] = useState(false);
  const [smartFrame, setSmartFrame] = useState(false);
  const [focusShield, setFocusShield] = useState(false);
  const [lowLight, setLowLight] = useState(false);
  const [dataSaver, setDataSaver] = useState(false);
  const [rain, setRain] = useState(0);
  const [note, setNote] = useState('');
  const [stamps, setStamps] = useState<any[]>([]);
  const speakRef = useRef<Record<string, number>>({});
  const joinedRef = useRef(Date.now());
  const [tick, setTick] = useState(0);

  // 82: sample speaking time each second for the health score.
  useEffect(() => {
    const id = window.setInterval(() => {
      props.participants.forEach(p => { if (p.isSpeaking) speakRef.current[p.name] = (speakRef.current[p.name] || 0) + 1; });
      setTick(t => t + 1);
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.participants]);

  // 94: rain when host triggers locally or by broadcast.
  useEffect(() => { if (props.rainTrigger > 0) setRain(props.rainTrigger); }, [props.rainTrigger]);
  useEffect(() => { if (!rain) return; const id = window.setTimeout(() => setRain(0), 4200); return () => window.clearTimeout(id); }, [rain]);

  // 95: passport stamp, stored on this device, labelled honestly.
  useEffect(() => {
    if (!props.currentUserId) return;
    try {
      const key = `giin_passport_${props.currentUserId}`;
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      if (!list.some((s: any) => s.meetingId === props.meetingId)) {
        list.unshift({ meetingId: props.meetingId, title: props.meetingTitle, date: new Date().toISOString() });
        localStorage.setItem(key, JSON.stringify(list.slice(0, 100)));
      }
      setStamps(list);
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setBody = (cls: string, on: boolean) => document.body.classList.toggle(cls, on);
  useEffect(() => () => { ['giin-smart-frame', 'giin-focus-shield', 'giin-low-light', 'giin-data-saver'].forEach(c => document.body.classList.remove(c)); }, []);

  // 91: auto suggest data saver on a poor connection.
  const poorConn = typeof navigator !== 'undefined' && ((navigator as any).connection?.effectiveType === '2g' || (navigator as any).connection?.saveData);

  const health = useMemo(() => {
    const speakers = Object.entries(speakRef.current);
    const totalSpeak = speakers.reduce((a, [, v]) => a + v, 0);
    const chatters = new Set(props.messages.map(m => m.sender)).size;
    const people = Math.max(1, props.participants.length);
    const participation = Math.min(100, Math.round((chatters / people) * 100));
    const top = speakers.length ? Math.max(...speakers.map(([, v]) => v)) : 0;
    const balance = totalSpeak ? Math.max(0, Math.round(100 - ((top / totalSpeak) * 100 - 100 / Math.max(1, speakers.length)))) : 0;
    const minutes = Math.max(1, Math.round((Date.now() - joinedRef.current) / 60000));
    const score = Math.round((participation + Math.min(100, balance) + Math.min(100, minutes * 10)) / 3);
    return { score, participation, balance: Math.min(100, balance), minutes, speakers: speakers.sort((a, b) => b[1] - a[1]).slice(0, 5) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, props.messages, props.participants]);

  // 87: energy from reactions, hands and recent chat.
  const energy = Math.min(100, Math.round(props.applauseLevel + props.handCount * 12 + Math.min(30, props.messages.length)));

  const recap = async () => {
    const highlights = props.messages.filter(m => m.text && !m.text.startsWith('📎')).slice(-8).map(m => `${m.sender}: ${m.text}`).join('\n');
    const text = `${props.meetingTitle}\nGiinMeet recap, ${new Date().toLocaleDateString()}\nPeople: ${props.participants.map(p => p.name).join(', ')}\n${highlights || 'No chat highlights yet.'}`;
    try {
      if ((navigator as any).share) await (navigator as any).share({ title: props.meetingTitle, text });
      else { await navigator.clipboard.writeText(text); setNote('Recap copied. Paste it anywhere to share.'); }
    } catch { setNote('Recap ready in chat highlights. Copy was blocked by the browser.'); }
  };

  const pronounce = (name: string) => {
    try { const u = new SpeechSynthesisUtterance(name); u.rate = 0.85; window.speechSynthesis.speak(u); } catch { /* no speech */ }
  };

  const questions = props.messages.filter(m => m.text?.includes('?')).slice(-3).reverse();

  return (
    <>
      <button type="button" onClick={() => setOpen(!open)} aria-label="Studio tools"
        style={{ position: 'fixed', right: 14, bottom: 96, zIndex: 1200, display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderRadius: 999, border: 'none', background: '#FABD02', color: '#111827', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer', boxShadow: '0 6px 20px rgba(0,0,0,0.45)' }}>
        <Sparkles size={16} /> Studio
      </button>

      {focusShield && (
        <button type="button" onClick={() => { setFocusShield(false); setBody('giin-focus-shield', false); }}
          style={{ position: 'fixed', top: 14, left: '50%', transform: 'translateX(-50%)', zIndex: 1300, padding: '8px 16px', borderRadius: 999, border: '2px solid #FABD02', background: '#0F172A', color: '#FABD02', fontWeight: 800, cursor: 'pointer' }}>
          Focus shield on. Tap to exit
        </button>
      )}

      {rain > 0 && (
        <div aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 1400, pointerEvents: 'none', overflow: 'hidden' }}>
          {Array.from({ length: 60 }).map((_, i) => (
            <span key={i} className="giin-rain-drop" style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 12) * 0.18}s`, background: ['#FABD02', '#38BDF8', '#F472B6', '#34D399'][i % 4] }} />
          ))}
          <div style={{ position: 'absolute', top: '38%', width: '100%', textAlign: 'center', color: '#FABD02', fontWeight: 900, fontSize: '2rem', textShadow: '0 2px 16px rgba(0,0,0,0.7)' }}>Celebration</div>
        </div>
      )}

      {open && (
        <div role="dialog" aria-label="Studio tools" style={{ position: 'fixed', right: 12, bottom: 150, zIndex: 1250, width: 'min(360px, calc(100vw - 24px))', maxHeight: '72vh', overflowY: 'auto', background: '#0F172A', border: '1px solid #334155', borderRadius: 18, padding: 16, color: '#F1F5F9', boxShadow: '0 18px 50px rgba(0,0,0,0.6)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '1rem' }}>Studio tools</strong>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close studio tools" style={{ background: 'none', border: 'none', color: '#F1F5F9', cursor: 'pointer' }}><X size={20} /></button>
          </div>

          <div style={head}>View</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            <button type="button" style={smartFrame ? tileOn : tile} onClick={() => { const v = !smartFrame; setSmartFrame(v); setBody('giin-smart-frame', v); }}><Sparkles size={20} />Smart frame</button>
            <button type="button" style={focusShield ? tileOn : tile} onClick={() => { const v = !focusShield; setFocusShield(v); setBody('giin-focus-shield', v); if (v) setOpen(false); }}><Shield size={20} />Focus shield</button>
            <button type="button" style={lowLight ? tileOn : tile} onClick={() => { const v = !lowLight; setLowLight(v); setBody('giin-low-light', v); }}><Sun size={20} />Low light</button>
            <button type="button" style={dataSaver ? tileOn : tile} onClick={() => { const v = !dataSaver; setDataSaver(v); setBody('giin-data-saver', v); }}><Gauge size={20} />Data saver</button>
          </div>
          {poorConn && !dataSaver && <p style={{ color: '#FABD02', fontSize: '0.8rem' }}>Weak connection detected. Data saver keeps audio clear with still tiles.</p>}
          {dataSaver && <p style={{ color: '#B6C2D6', fontSize: '0.8rem' }}>Audio first. Video tiles pause as stills on your screen to save data.</p>}

          <div style={head}>Audience energy</div>
          <div style={{ height: 14, borderRadius: 999, background: '#1E293B', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${energy}%`, background: 'linear-gradient(90deg,#38BDF8,#FABD02)', transition: 'width 0.5s ease' }} />
          </div>
          <p style={{ color: '#B6C2D6', fontSize: '0.8rem', margin: '6px 0 0' }}>{energy}% from reactions, raised hands and chat.</p>

          {props.isHost && (
            <>
              <div style={head}>Celebrate</div>
              <button type="button" style={{ ...tile, width: '100%', flexDirection: 'row', justifyContent: 'center', minHeight: 52 }} onClick={() => { setRain(Date.now()); props.onCelebrate(); }}>
                <PartyPopper size={20} /> Applause rain for everyone
              </button>
              <div style={head}>Instant poll from chat</div>
              {questions.length === 0 ? <p style={{ color: '#B6C2D6', fontSize: '0.82rem' }}>When someone asks a question in chat, turn it into a poll here in one tap.</p>
                : questions.map((q, i) => (
                  <button key={i} type="button" onClick={() => props.onInstantPoll(q.text)} style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', textAlign: 'left', padding: '10px 12px', marginBottom: 6, borderRadius: 10, border: '1px solid #334155', background: '#16213A', color: '#F1F5F9', cursor: 'pointer', fontSize: '0.82rem' }}>
                    <ListChecks size={16} color="#FABD02" /> {q.text}
                  </button>
                ))}
            </>
          )}

          <div style={head}>Names, tap to hear</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {props.participants.map(p => (
              <button key={p.id} type="button" onClick={() => pronounce(p.name)} style={{ display: 'flex', gap: 5, alignItems: 'center', padding: '7px 11px', borderRadius: 999, border: '1px solid #334155', background: '#16213A', color: '#F1F5F9', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700 }}>
                <Volume2 size={14} color="#38BDF8" /> {p.name}
              </button>
            ))}
          </div>

          <div style={head}>Meeting health</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <HeartPulse size={30} color="#FABD02" />
            <strong style={{ fontSize: '1.6rem' }}>{health.score}</strong>
            <span style={{ color: '#B6C2D6', fontSize: '0.8rem' }}>Participation {health.participation}% · Speaking balance {health.balance}% · {health.minutes} min in</span>
          </div>
          {health.speakers.map(([name, secs]) => <div key={name} style={{ fontSize: '0.8rem', color: '#E2E8F0' }}>{name}: {secs}s speaking</div>)}

          <div style={head}>Recap</div>
          <button type="button" onClick={recap} style={{ ...tile, width: '100%', flexDirection: 'row', justifyContent: 'center', minHeight: 52 }}>
            <Share2 size={18} /> One tap recap, share highlights
          </button>
          <p style={{ color: '#B6C2D6', fontSize: '0.78rem' }}>Shareable recap card from chat highlights. A video recap needs meeting recording switched on.</p>
          {note && <p style={{ color: '#FABD02', fontSize: '0.8rem' }}>{note}</p>}

          <div style={head}>Meeting passport</div>
          {props.currentUserId ? (
            <>
              <p style={{ color: '#B6C2D6', fontSize: '0.78rem', marginTop: 0 }}>Attendance stamps saved on this device for your account.</p>
              {stamps.slice(0, 6).map((s: any, i: number) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.82rem', padding: '6px 0', borderBottom: '1px solid #1E293B' }}>
                  <Stamp size={16} color="#FABD02" /> {s.title} <span style={{ color: '#94A3B8' }}>{new Date(s.date).toLocaleDateString()}</span>
                </div>
              ))}
            </>
          ) : <p style={{ color: '#B6C2D6', fontSize: '0.82rem' }}>Sign in to collect attendance stamps.</p>}
          <p style={{ color: '#64748B', fontSize: '0.72rem', display: 'flex', gap: 5, alignItems: 'center' }}><Zap size={12} /> Co-presenter: when two people share, both screens show side by side. Sign language window: pin the interpreter from Participants.</p>
        </div>
      )}
    </>
  );
};
