// Live Interview Mode, Phase 2 (C2) , interviewer whisper channel.
//
// A private chat only the interview panel sees, so the panel stops
// opening WhatsApp or another app to talk during an interview.
//
// Mounted ONLY inside InterviewPanel, which MeetingRoom renders only
// for interviewers (lead + interviewers). The candidate never mounts
// this component, and the API route below refuses the candidate's
// token with 403, so the candidate cannot read or send whispers even
// if they guessed the endpoint.
//
// Transport, and why it is not the LiveKit data channel: the LiveKit
// room object lives in MeetingRoom (a private ref) and is not passed
// to InterviewPanel, and MeetingRoom is out of scope for this build,
// so the panel cannot publish or subscribe on the data channel. The
// live path here is the second established fabric, Supabase Realtime
// broadcast, the same pattern as the meeting chat channel: sending
// posts the message to the service-role API route (durable, in the
// interview_whispers table), then broadcasts a ping with NO content
// on `interview-whisper-<interviewId>`; receivers refetch the list
// through the API, so message text never travels over the broadcast
// channel. A 4 second poll backs both paths up, the same rhythm as
// the meeting chat and whispers. A later change that opens up
// MeetingRoom could carry whispers on the LiveKit data channel
// instead, with this API route kept as the durable store.
//
// Existing meeting whispers (participant to participant, Phase C2b)
// are untouched: different table, different route, different channel.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { giinApi, supabase } from '../supabaseClient';
import { t } from '../i18n';

interface WhisperMessage {
  id: string;
  sender_name: string;
  text: string;
  created_at: string;
}

interface InterviewWhisperProps {
  interviewId: string;
  token: string | null;
  // Accepted for the panel contract; the sender name is taken from
  // the server-verified participant row, never from this client value.
  myId: string;
  myName: string;
}

export const InterviewWhisper: React.FC<InterviewWhisperProps> = ({ interviewId, token, myName }) => {
  const [messages, setMessages] = useState<WhisperMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loadError, setLoadError] = useState('');
  const [sendError, setSendError] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const lastIdRef = useRef<string | null>(null);
  const channelRef = useRef<any>(null);

  // The credential for the whispers route: the invite token for a
  // guest interviewer, the signed-in session token for the host.
  // The server decides the role from the credential, never from
  // anything this client claims.
  const authParams = useCallback(async (): Promise<Record<string, string>> => {
    if (token) return { token };
    const sessionToken = await giinApi.interviewSessionToken();
    if (sessionToken) return { accessToken: sessionToken };
    return {};
  }, [token]);

  const load = useCallback(async () => {
    try {
      const auth = await authParams();
      const params = new URLSearchParams({ interviewId, ...auth });
      const res = await fetch(`/api/interviews/whispers?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.message || data.error || 'load failed');
      if (Array.isArray(data.whispers)) {
        setMessages(data.whispers);
        setLoadError('');
      }
    } catch (e) {
      // The poll below retries: a dropped request shows the error
      // once and recovers on its own.
      setLoadError(t('interview.whisper_could_not_load'));
    }
  }, [interviewId, authParams]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => { void load(); }, 4000);
    return () => window.clearInterval(id);
  }, [load]);

  // Live ping: a broadcast with no content, only "something new,
  // refetch". Content always comes through the API route, which
  // enforces the interviewer role server side.
  useEffect(() => {
    const channel = supabase
      .channel(`interview-whisper-${interviewId}`)
      .on('broadcast', { event: 'new-whisper' }, () => { void load(); })
      .subscribe();
    channelRef.current = channel;
    return () => { channelRef.current = null; void supabase.removeChannel(channel); };
  }, [interviewId, load]);

  // Keep the newest message in view.
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (last && last.id !== lastIdRef.current) {
      lastIdRef.current = last.id;
      const el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setSendError('');
    try {
      const auth = await authParams();
      const res = await fetch('/api/interviews/whispers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interviewId, text, ...auth }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.message || data.error || 'send failed');
      setDraft('');
      // Optimistic row, replaced by the refetch (deduped by id).
      if (data.whisper) {
        setMessages((prev) => (prev.some((m) => m.id === data.whisper.id) ? prev : [...prev, data.whisper]));
      }
      // Tell the other interviewers to refetch, on the subscribed
      // channel. The ping carries no message text, only the fact
      // that a new whisper exists.
      try {
        await channelRef.current?.send({ type: 'broadcast', event: 'new-whisper', payload: {} });
      } catch (e) { /* the 4 second poll delivers it instead */ }
      void load();
    } catch (e) {
      setSendError(t('interview.whisper_could_not_send'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', minHeight: 0, flex: 1 }}>
      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('interview.whisper_private_only')}
      </span>
      {loadError && <span style={{ fontSize: '0.8rem', color: '#EF4444' }}>{loadError}</span>}

      <div
        ref={listRef}
        style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', overflowY: 'auto', minHeight: '180px', maxHeight: '320px', paddingRight: '0.25rem' }}
      >
        {messages.length === 0 && !loadError && (
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('interview.whisper_empty')}</span>
        )}
        {messages.map((m) => {
          const mine = m.sender_name === myName;
          return (
            <div key={m.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', alignItems: mine ? 'flex-end' : 'flex-start' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                {mine ? myName : m.sender_name} · {new Date(m.created_at).toLocaleTimeString()}
              </span>
              <span style={{ fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.45, padding: '0.5rem 0.75rem', borderRadius: '10px', backgroundColor: mine ? 'rgba(59, 130, 246, 0.12)' : 'var(--bg-app)', border: '1px solid var(--border-color)', maxWidth: '90%', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {m.text}
              </span>
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
          maxLength={1000}
          placeholder={t('interview.whisper_placeholder')}
          className="premium-input"
          style={{ flex: 1, height: '38px', fontSize: '0.85rem' }}
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={!draft.trim() || sending}
          className="premium-btn premium-btn-secondary"
          style={{ height: '38px', padding: '0 0.8rem' }}
          aria-label={t('interview.whisper')}
        >
          <Send size={15} />
        </button>
      </div>
      {sendError && <span style={{ fontSize: '0.8rem', color: '#EF4444' }}>{sendError}</span>}
    </div>
  );
};
