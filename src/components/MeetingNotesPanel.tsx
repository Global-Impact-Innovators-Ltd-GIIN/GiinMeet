import React, { useEffect, useRef, useState } from 'react';
import { StickyNote, Lock, Users, Trash2, Plus } from 'lucide-react';
import { supabase, giinApi } from '../supabaseClient';
import { LiveNotesPad } from './C2bTools';
import { t } from '../i18n';

// Meeting room notes: private notes and shared notes in one panel.
//
// Private: only the person who wrote the note can see it, never the
// host, never anyone else. The server enforces that, this panel only
// shows what the server returns. Shared: everyone in the meeting can
// read the notes, and the writer or the host can edit and delete them.
// Every note saves itself as you type (debounced, no save button).
// Shared edits travel live on a Supabase broadcast channel, the same
// pattern as the shared notes pad, with the API as the durable copy.
// Last write wins per note, full conflict-free merging is out of
// scope, and every note shows who edited it last and when.
// No AI anywhere: plain text rows, CRUD, WebSockets.
interface Props {
  meetingId: string;
  myKey: string;
  isHost: boolean;
}

interface NoteItem {
  id: string;
  body: string;
  visibility: 'private' | 'shared';
  author_name: string | null;
  updated_by_name: string | null;
  created_at: string;
  updated_at: string;
  mine: boolean;
}

type SaveState = 'saved' | 'saving' | 'typing';

export const MeetingNotesPanel: React.FC<Props> = ({ meetingId, myKey, isHost }) => {
  const [view, setView] = useState<'private' | 'shared'>('shared');
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [bodies, setBodies] = useState<Record<string, string>>({});
  const [saveStates, setSaveStates] = useState<Record<string, SaveState>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newNote, setNewNote] = useState('');
  const [adding, setAdding] = useState(false);
  const channelRef = useRef<any>(null);
  const timersRef = useRef<Record<string, any>>({});
  const bodiesRef = useRef<Record<string, string>>({});
  bodiesRef.current = bodies;

  const load = async () => {
    const res: any = await giinApi.getMeetingNotes(meetingId);
    if (res?.ok) {
      const list: NoteItem[] = res.notes || [];
      setNotes(list);
      const nextBodies: Record<string, string> = {};
      for (const n of list) nextBodies[n.id] = n.body;
      setBodies(nextBodies);
      setError(null);
    } else {
      setError(
        res?.reason === 'NOT_CONFIGURED'
          ? t('notes.notes_need_setup')
          : (res?.message || t('notes.could_not_load_notes')),
      );
    }
    setLoading(false);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void load().then(() => { if (alive) setLoading(false); });
    const channel = supabase
      .channel(`meeting-notes-${meetingId}`)
      .on('broadcast', { event: 'notes-changed' }, (payload: any) => {
        if (!payload?.payload || payload.payload.by === myKey) return;
        void load();
      })
      .subscribe();
    channelRef.current = channel;
    return () => {
      alive = false;
      channelRef.current = null;
      for (const timer of Object.values(timersRef.current)) clearTimeout(timer);
      timersRef.current = {};
      try { supabase.removeChannel(channel); } catch (e) { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId, myKey]);

  const notify = () => {
    try {
      if (channelRef.current) {
        channelRef.current.send({ type: 'broadcast', event: 'notes-changed', payload: { by: myKey } });
      }
    } catch (e) { /* broadcast is best effort, the API is the durable copy */ }
  };

  const setSaveState = (id: string, state: SaveState) => {
    setSaveStates((prev) => ({ ...prev, [id]: state }));
  };

  const handleBodyChange = (id: string, value: string) => {
    setBodies((prev) => ({ ...prev, [id]: value }));
    setSaveState(id, 'typing');
    if (timersRef.current[id]) clearTimeout(timersRef.current[id]);
    timersRef.current[id] = setTimeout(async () => {
      setSaveState(id, 'saving');
      const res: any = await giinApi.updateMeetingNote(meetingId, id, bodiesRef.current[id] || '');
      if (res?.ok && res.note) {
        setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, body: res.note.body, updated_at: res.note.updated_at, updated_by_name: res.note.updated_by_name } : n)));
        setSaveState(id, 'saved');
        notify();
      } else {
        setSaveState(id, 'typing');
        setError(res?.message || t('notes.could_not_save_note'));
      }
    }, 1500);
  };

  const handleAdd = async () => {
    const text = newNote.trim();
    if (!text) return;
    setAdding(true);
    const res: any = await giinApi.addMeetingNote(meetingId, text, view);
    setAdding(false);
    if (res?.ok && res.note) {
      setNotes((prev) => [...prev, res.note]);
      setBodies((prev) => ({ ...prev, [res.note.id]: res.note.body }));
      setNewNote('');
      setError(null);
      notify();
    } else {
      setError(res?.message || t('notes.could_not_save_note'));
    }
  };

  const handleDelete = async (id: string) => {
    const res: any = await giinApi.deleteMeetingNote(meetingId, id);
    if (res?.ok) {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      setBodies((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      notify();
    } else {
      setError(res?.message || t('notes.could_not_delete_note'));
    }
  };

  const fmtTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const visibleNotes = notes.filter((n) => n.visibility === view);
  const saveLabel = (id: string) => {
    const s = saveStates[id] || 'saved';
    if (s === 'saving') return t('notes.saving');
    if (s === 'typing') return t('notes.typing');
    return t('notes.saved');
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '0.5rem 0' }}>{t('notes.loading_notes')}</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', minHeight: 0, flex: 1 }}>
      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }} role="tablist" aria-label={t('notes.notes')}>
        {([['private', t('notes.private')], ['shared', t('notes.shared')]] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={view === key}
            onClick={() => setView(key)}
            style={{
              padding: '4px 12px', fontSize: '0.75rem', borderRadius: '20px', border: 'none',
              backgroundColor: view === key ? 'var(--color-accent)' : 'rgba(255,255,255,0.1)',
              color: view === key ? 'black' : 'white', cursor: 'pointer', fontWeight: 700,
              display: 'flex', alignItems: 'center', gap: '4px',
            }}
          >
            {key === 'private' ? <Lock size={12} /> : <Users size={12} />} {label}
          </button>
        ))}
      </div>

      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
        {view === 'private' ? t('notes.only_you_can_see') : t('notes.everyone_can_see')}
      </p>

      {error && <p style={{ fontSize: '0.8rem', color: '#F87171', margin: 0 }}>{error}</p>}

      {visibleNotes.length === 0 ? (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
          {view === 'private' ? t('notes.no_private_notes_yet') : t('notes.no_shared_notes_yet')}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          {visibleNotes.map((n) => {
            const canEdit = n.mine || isHost;
            const editor = n.updated_by_name || n.author_name || '';
            return (
              <div key={n.id} style={{ border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.6rem 0.75rem', backgroundColor: 'var(--bg-card)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.35rem' }}>
                  <StickyNote size={13} color="var(--color-accent)" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                    {editor ? t('notes.edited_by', { v1: editor, v2: fmtTime(n.updated_at) }) : fmtTime(n.updated_at)}
                  </span>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>{saveLabel(n.id)}</span>
                  {canEdit && (
                    <button
                      type="button"
                      className="premium-btn premium-btn-secondary"
                      style={{ padding: '0.2rem 0.45rem', fontSize: '0.7rem', color: '#EF4444' }}
                      title={t('notes.delete_note')}
                      aria-label={t('notes.delete_note')}
                      onClick={() => void handleDelete(n.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                {canEdit ? (
                  <textarea
                    value={bodies[n.id] ?? n.body}
                    onChange={(e) => handleBodyChange(n.id, e.target.value)}
                    rows={3}
                    maxLength={5000}
                    aria-label={t('notes.note')}
                    style={{
                      width: '100%', resize: 'vertical', padding: '0.5rem 0.6rem', borderRadius: '6px',
                      border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)',
                      color: 'var(--text-primary)', fontSize: '0.85rem', lineHeight: 1.5, boxSizing: 'border-box',
                    }}
                  />
                ) : (
                  <p style={{ margin: 0, fontSize: '0.85rem', lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.body}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <textarea
          value={newNote}
          onChange={(e) => setNewNote(e.target.value)}
          placeholder={view === 'private' ? t('notes.write_a_private_note') : t('notes.write_a_shared_note')}
          maxLength={5000}
          rows={2}
          style={{
            flex: '1 1 200px', minWidth: 0, padding: '0.5rem 0.75rem', borderRadius: '8px',
            border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)',
            color: 'var(--text-primary)', fontSize: '0.85rem', resize: 'vertical',
          }}
        />
        <button
          type="button"
          className="premium-btn premium-btn-primary"
          style={{ padding: '0.5rem 0.9rem', fontSize: '0.8rem' }}
          disabled={adding || !newNote.trim()}
          onClick={() => void handleAdd()}
        >
          <Plus size={13} /> {adding ? t('notes.adding') : t('notes.add_note')}
        </button>
      </div>

      {view === 'shared' && (
        <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
          <LiveNotesPad meetingId={meetingId} myKey={myKey} />
        </div>
      )}
    </div>
  );
};
