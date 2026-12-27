import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Send, ShieldAlert, Sparkles, Square, Trash2 } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { authHeader } from '../utils/authHeader';

// Owen, the GiinMeet AI assistant. Flag OFF first: while the workspace
// flag is off the API answers owen off, no state is created, and this
// panel only says so plainly. Identity comes from the signed in
// session token in the Authorization header, never from the body.
// Everyone in the meeting sees the Owen pill while he is live, paused
// or in sensitive mode, late joiners included, because OwenMount is
// always mounted in the room and polls status. The transcript feed
// runs only on the host device, only while Owen is live, and lines
// spoken while paused, sensitive, off or ended are skipped for good.

export interface OwenTranscriptLine { name: string; text: string; time: string }

type OwenResponse = {
  ok?: boolean; owen?: string; status?: string; announcement?: string;
  message?: string; result?: unknown;
};
async function owenApi(meetingId: string, action: string, extra: Record<string, unknown> = {}): Promise<OwenResponse> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { ok: false, owen: 'off', message: 'Sign in to use Owen.' };
  const res = await fetch('/api/owen', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader(session.access_token) },
    body: JSON.stringify({ meetingId, action, ...extra }),
  });
  return res.json().catch(() => ({ ok: false, message: 'Owen could not be reached.' }));
}

const pillStyle: React.CSSProperties = {
  position: 'absolute', top: '0.75rem', left: '50%', transform: 'translateX(-50%)',
  zIndex: 40, display: 'flex', alignItems: 'center', gap: '0.45rem',
  padding: '0.45rem 0.9rem', borderRadius: '999px', pointerEvents: 'none',
  backgroundColor: 'rgba(10, 26, 58, 0.92)', color: '#FFFFFF',
  border: '1px solid rgba(217, 168, 33, 0.65)', fontSize: '0.8rem', fontWeight: 700,
  backdropFilter: 'blur(10px)', maxWidth: '92vw', textAlign: 'center',
};

export const OwenMount: React.FC<{
  meetingId: string;
  isHost: boolean;
  transcripts: OwenTranscriptLine[];
}> = ({ meetingId, isHost, transcripts }) => {
  const [status, setStatus] = useState<string>('off');
  const [announcement, setAnnouncement] = useState('');
  const cursorRef = useRef<number | null>(null);
  const statusRef = useRef('off');
  statusRef.current = status;

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const res = await owenApi(meetingId, 'status').catch(() => null);
      if (!alive || !res) return;
      if (res.owen === 'off') { setStatus('off'); setAnnouncement(''); return; }
      setStatus(res.status || (typeof res.result === 'object' && res.result !== null ? (res.result as { status?: string }).status : undefined) || 'off');
      setAnnouncement(res.announcement || '');
    };
    void poll();
    const id = setInterval(poll, 10000);
    return () => { alive = false; clearInterval(id); };
  }, [meetingId]);

  // Transcript feed, host device only. The cursor starts at the
  // moment Owen goes live, so earlier talk is never fed in. While
  // Owen is not live the cursor keeps moving, so paused and
  // sensitive talk is skipped and never noted later.
  useEffect(() => {
    if (!isHost) return;
    if (cursorRef.current === null) { cursorRef.current = transcripts.length; return; }
    if (status !== 'live') { cursorRef.current = transcripts.length; return; }
    const fresh = transcripts.slice(cursorRef.current);
    if (fresh.length === 0) return;
    cursorRef.current = transcripts.length;
    void owenApi(meetingId, 'ingestBatch', {
      lines: fresh.map((l) => ({ speaker: l.name, time: l.time, text: l.text })),
    }).catch(() => { /* next poll and summary show the honest state */ });
  }, [transcripts, status, isHost, meetingId]);

  if (status !== 'live' && status !== 'paused' && status !== 'sensitive') return null;
  return (
    <div style={pillStyle} role="status" aria-live="polite">
      <Sparkles size={15} color="#D9A821" />
      <span>{announcement || 'Owen is taking notes. Everyone can see this. Nothing is recorded.'}</span>
    </div>
  );
};

interface SpeechRec {
  lang: string; interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null; start: () => void;
}
interface NoteItem { summary: string; speaker: string; time: string; owner?: string | null; due?: string | null; needsHostChoice?: boolean }
interface Summary { decisions: NoteItem[]; actions: NoteItem[]; openQuestions: NoteItem[] }

const btn: React.CSSProperties = {
  padding: '0.55rem 0.8rem', borderRadius: '10px', border: '1px solid #24365E',
  backgroundColor: '#16213A', color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700,
  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
};
const goldBtn: React.CSSProperties = { ...btn, backgroundColor: '#D9A821', color: '#0A1A3A', border: '1px solid #D9A821' };

export const OwenPanel: React.FC<{ meetingId: string; isHost: boolean }> = ({ meetingId, isHost }) => {
  const [flagOff, setFlagOff] = useState<boolean | null>(null);
  const [status, setStatus] = useState('off');
  const [announcement, setAnnouncement] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [draft, setDraft] = useState('');
  const startedRef = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const res = await owenApi(meetingId, 'status').catch(() => null);
    if (!res) return;
    if (res.owen === 'off') { setFlagOff(true); return; }
    setFlagOff(false);
    setStatus(res.status || (typeof res.result === 'object' && res.result !== null ? (res.result as { status?: string }).status : undefined) || 'off');
    setAnnouncement(res.announcement || '');
    if (res.status && ['live', 'paused', 'ended'].includes(res.status)) {
      const sum = await owenApi(meetingId, 'summary').catch(() => null);
      if (sum?.result) setSummary(sum.result as Summary);
    }
  }, [meetingId]);

  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 10000);
    return () => clearInterval(id);
  }, [refresh]);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true); setError(null);
    try {
      const res = await owenApi(meetingId, action, extra);
      if (res?.owen === 'off') { setFlagOff(true); return null; }
      if (!res?.ok) { setError(res?.message || 'Owen refused that.'); return null; }
      if (action === 'start') startedRef.current = Date.now();
      await refresh();
      return res.result;
    } catch {
      setError('Owen could not be reached.');
      return null;
    } finally { setBusy(false); }
  };

  const ask = async () => {
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    const result = await act('ask', { question: q });
    if (typeof result === 'string') setAnswer(result);
  };

  const speakQuestion = () => {
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) { setError('Voice questions need a browser with speech recognition. Type instead.'); return; }
    const rec = new Rec();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = true;
    rec.onresult = (e) => {
      const text = Array.from(e.results).map((r) => r[0].transcript).join(' ');
      setQuestion(text);
    };
    rec.onerror = () => setError('Owen could not hear that. Type instead.');
    rec.start();
  };

  if (flagOff === null) return <p style={{ color: '#FFFFFF', fontSize: '0.85rem' }}>Checking Owen.</p>;
  if (flagOff) {
    return (
      <div style={{ color: '#FFFFFF', fontSize: '0.85rem', lineHeight: 1.6 }}>
        <p style={{ fontWeight: 800, display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <Sparkles size={16} color="#D9A821" /> Owen, the GiinMeet AI assistant
        </p>
        <p>Owen is off for this workspace. Nothing is noted and nothing is recorded.</p>
      </div>
    );
  }

  const section = (title: string, items: NoteItem[]) => (
    <div>
      <p style={{ fontWeight: 800, color: '#D9A821', fontSize: '0.8rem', margin: '0.7rem 0 0.3rem' }}>{title}</p>
      {items.length === 0
        ? <p style={{ color: '#CBD5E1', fontSize: '0.8rem', margin: 0 }}>None noted yet.</p>
        : items.map((n, i) => (
          <p key={i} style={{ color: '#FFFFFF', fontSize: '0.82rem', margin: '0.25rem 0', lineHeight: 1.5 }}>
            {n.summary} <span style={{ color: '#CBD5E1' }}>({n.speaker}, {n.time})</span>
            {n.owner !== undefined && (
              <span style={{ color: '#CBD5E1' }}> Owner: {n.owner || 'host to choose'}. Due: {n.due || 'host to choose'}.</span>
            )}
          </p>
        ))}
    </div>
  );

  return (
    <div style={{ color: '#FFFFFF', fontSize: '0.85rem', lineHeight: 1.6 }}>
      <p style={{ fontWeight: 800, display: 'flex', gap: '0.4rem', alignItems: 'center', marginTop: 0 }}>
        <Sparkles size={16} color="#D9A821" /> Owen, the GiinMeet AI assistant
      </p>
      <p style={{ color: '#E2E8F0' }}>{announcement || 'Owen is off. Nothing is recorded.'}</p>
      {error && <p role="alert" style={{ color: '#FCA5A5' }}>{error}</p>}

      {isHost && status === 'off' && (
        <>
          <p style={{ color: '#E2E8F0' }}>
            Before Owen joins: he takes live notes only, everyone sees he is listening,
            recording stays off unless you turn it on separately, notes go to invited
            people only and are kept 30 days. Owen never joins quietly.
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" style={goldBtn} disabled={busy} onClick={() => void act('start')}>
              <Play size={14} /> Start with Owen
            </button>
            <button type="button" style={btn} disabled={busy} onClick={() => void act('sensitive')}>
              <ShieldAlert size={14} /> Sensitive meeting
            </button>
          </div>
        </>
      )}

      {isHost && (status === 'live' || status === 'paused') && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {status === 'live'
            ? <button type="button" style={btn} disabled={busy} onClick={() => void act('pause')}><Pause size={14} /> Pause Owen</button>
            : <button type="button" style={goldBtn} disabled={busy} onClick={() => void act('resume')}><Play size={14} /> Resume Owen</button>}
          <button type="button" style={btn} disabled={busy} onClick={() => void act('sensitive')}>
            <ShieldAlert size={14} /> Sensitive, Owen out
          </button>
          <button type="button" style={btn} disabled={busy} onClick={() => void act('end', {
            minutesNoted: startedRef.current ? Math.round((Date.now() - startedRef.current) / 60000) : 0,
          })}>
            <Square size={14} /> End notes
          </button>
        </div>
      )}

      {status === 'sensitive' && (
        <p style={{ color: '#E2E8F0' }}>Sensitive meeting. Owen is out and recording is off. Start a new meeting to use Owen.</p>
      )}

      {summary && (status === 'live' || status === 'paused' || status === 'ended') && (
        <>
          {section('Decisions', summary.decisions)}
          {section('Action items', summary.actions)}
          {section('Open questions', summary.openQuestions)}
        </>
      )}

      {(status === 'live' || status === 'paused' || status === 'ended') && (
        <>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.9rem', alignItems: 'center' }}>
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void ask(); }}
              placeholder="Ask Owen about this meeting"
              aria-label="Ask Owen about this meeting"
              style={{
                flex: 1, minWidth: 0, padding: '0.6rem 0.8rem', borderRadius: '999px',
                border: '1px solid #24365E', backgroundColor: '#0B1526', color: '#FFFFFF', fontSize: '0.85rem',
              }}
            />
            {question.trim()
              ? (
                <button type="button" style={{ ...goldBtn, borderRadius: '999px', padding: '0.6rem' }} disabled={busy} onClick={() => void ask()} aria-label="Send question">
                  <Send size={16} />
                </button>
              )
              : (
                <button type="button" style={{ ...btn, borderRadius: '999px', padding: '0.6rem' }} disabled={busy} onClick={speakQuestion} aria-label="Speak your question">
                  <Mic size={16} />
                </button>
              )}
          </div>
          {answer && <p style={{ whiteSpace: 'pre-line', color: '#E2E8F0' }}>{answer}</p>}
        </>
      )}

      {isHost && status === 'ended' && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.9rem' }}>
          <button type="button" style={goldBtn} disabled={busy} onClick={async () => {
            const r = await act('approve', { what: 'tasks' }) as { tasks?: unknown[] } | null;
            if (r?.tasks) setDraft(`Approved tasks draft. ${r.tasks.length} task${r.tasks.length === 1 ? '' : 's'} ready for the host to create. Owen creates nothing alone.`);
          }}>Approve tasks</button>
          <button type="button" style={btn} disabled={busy} onClick={async () => {
            const r = await act('emailDraft') as { subject?: string; body?: string } | null;
            if (r?.body) setDraft(`${r.subject}\n\n${r.body}\n\nDraft only. Nothing sent.`);
          }}>Follow up draft</button>
          <button type="button" style={btn} disabled={busy} onClick={async () => {
            const r = await act('formDraft', { kind: 'feedback' }) as { title?: string; questionCount?: number; questions?: unknown[] } | null;
            if (r?.questions) setDraft(`${r.title}. ${r.questionCount} questions. Draft only in GiinForms, publish is a human tap. Sources shown with the form.`);
          }}>Build form draft</button>
          <button type="button" style={btn} disabled={busy} onClick={() => void act('delete')}>
            <Trash2 size={14} /> Delete notes
          </button>
        </div>
      )}
      {draft && <p style={{ whiteSpace: 'pre-line', color: '#E2E8F0' }}>{draft}</p>}
      {!isHost && status === 'off' && (
        <p style={{ color: '#E2E8F0' }}>Only the host can turn Owen on. Everyone is told when he is listening.</p>
      )}
    </div>
  );
};
