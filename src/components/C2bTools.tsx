// Phase C2b, shared room tools: live notes pad, document viewer,
// interpretation panel, remote control panel, organisation badge,
// voice note recorder, translated chat text.
//
// Each piece is small and self-contained; MeetingRoom places them in
// the right panel or menu and owns the two pieces of state that other
// parts of the room need (the interpretation channel, for audio
// muting, and the remote control grant, for the LiveKit data channel).
// No em dashes in any user-facing copy here: commas and periods only.
import { useEffect, useRef, useState } from 'react';
import {
  Building2, ChevronLeft, ChevronRight, FileText, Globe, Hand, Headphones,
  Languages, Lock, Mic, Square, StickyNote, Volume2, X,
} from 'lucide-react';
import { giinApi, supabase } from '../supabaseClient';
import { LANGUAGES, t } from '../i18n';

export const LANG_LABEL: Record<string, string> = { en: 'English', fr: 'French', rw: 'Kinyarwanda' };

// ---------------------------------------------------------------------------
// 11. Organisation badge: small and calm, never invented.
// ---------------------------------------------------------------------------
export function OrgBadge({ org }: { org?: string | null }) {
  if (!org || !org.trim()) return null;
  return (
    <span
      title={org}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '3px',
        fontSize: '0.62rem', fontWeight: 700, lineHeight: 1,
        color: '#CBD5E1', backgroundColor: 'rgba(255,255,255,0.08)',
        border: '1px solid rgba(255,255,255,0.14)',
        borderRadius: '20px', padding: '3px 7px', marginLeft: '6px',
        maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis',
        whiteSpace: 'nowrap', verticalAlign: 'middle', flexShrink: 0,
      }}
    >
      <Building2 size={10} style={{ flexShrink: 0 }} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{org}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// 2. Shared live notes pad. Everyone types in the same page; the text
// is saved to the library when the meeting ends (or from the Save
// button). Live keystrokes travel on a Supabase broadcast channel;
// the API route is the durable copy, saved a few seconds after typing.
// ---------------------------------------------------------------------------
export function LiveNotesPad({ meetingId, myKey }: { meetingId: string; myKey: string }) {
  const [body, setBody] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [notConfigured, setNotConfigured] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [libraryState, setLibraryState] = useState('');
  const versionRef = useRef(0);
  const lastLocalEditRef = useRef(0);
  const bodyRef = useRef('');
  const saveTimerRef = useRef<any>(null);
  const channelRef = useRef<any>(null);
  bodyRef.current = body;

  useEffect(() => {
    let alive = true;
    giinApi.getNotesPad(meetingId).then((res: any) => {
      if (!alive) return;
      if (res?.ok === false && res?.reason === 'NOT_CONFIGURED') { setNotConfigured(true); setLoaded(true); return; }
      if (typeof res?.body === 'string') setBody(res.body);
      setLoaded(true);
    }).catch(() => { if (alive) setLoaded(true); });
    const channel = supabase
      .channel(`live-notes-${meetingId}`)
      .on('broadcast', { event: 'notes-edit' }, (payload: any) => {
        const data = payload?.payload;
        if (!data || data.by === myKey) return;
        if (typeof data.version !== 'number' || data.version <= versionRef.current) return;
        if (Date.now() - lastLocalEditRef.current < 1000) return;
        versionRef.current = data.version;
        setBody(typeof data.body === 'string' ? data.body : '');
        setSaveState('saved');
      })
      .subscribe();
    channelRef.current = channel;
    return () => { alive = false; channelRef.current = null; try { supabase.removeChannel(channel); } catch (e) { /* ignore */ } };
  }, [meetingId, myKey]);

  const handleChange = (value: string) => {
    setBody(value);
    lastLocalEditRef.current = Date.now();
    versionRef.current += 1;
    setSaveState('unsaved');
    try {
      if (channelRef.current) {
        channelRef.current.send({
          type: 'broadcast', event: 'notes-edit',
          payload: { body: value, version: versionRef.current, by: myKey },
        });
      }
    } catch (e) { /* broadcast is best effort, the API save is the durable copy */ }
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveState('saving');
    saveTimerRef.current = setTimeout(() => {
      giinApi.saveNotesPad(meetingId, bodyRef.current).then((res: any) => {
        if (res?.ok !== false) setSaveState('saved');
      }).catch(() => { /* next edit retries */ });
    }, 2500);
  };

  const handleSaveToLibrary = async () => {
    setLibraryState('Saving to the library...');
    try {
      await giinApi.saveNotesPad(meetingId, bodyRef.current);
      const res: any = await giinApi.saveNotesToLibrary(meetingId);
      setLibraryState(res?.saved ? 'Saved to the library.' : (res?.message || 'Saved to the library.'));
    } catch (e: any) {
      setLibraryState(e?.message || 'Could not save to the library.');
    }
  };

  if (!loaded) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '0.5rem 0' }}>{t('c2b.loading_the_shared_notes')}</p>;
  }
  if (notConfigured) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '0.5rem 0' }}>{t('c2b.shared_notes_need_the_phase')}</p>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', minHeight: 0, flex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <StickyNote size={15} color="var(--color-accent)" />
        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white' }}>{t('c2b.shared_notes_pad')}</span>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
          {saveState === 'saving' ? 'Saving...' : saveState === 'unsaved' ? 'Typing...' : 'Saved'}
        </span>
      </div>
      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
        {t('c2b.everyone_in_the_meeting_types')}
      </p>
      <textarea
        value={body}
        onChange={(e) => handleChange(e.target.value)}
        placeholder={t('c2b.type_the_shared_notes_here')}
        aria-label={t('c2b.shared_notes_pad_2')}
        style={{
          flex: 1, minHeight: '220px', resize: 'vertical',
          padding: '0.75rem', borderRadius: '8px',
          backgroundColor: '#090D16', border: '1px solid #1E293B',
          color: 'white', fontSize: '0.85rem', lineHeight: 1.5,
        }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <button onClick={handleSaveToLibrary} className="premium-btn premium-btn-secondary" style={{ fontSize: '0.8rem', padding: '0.45rem 0.7rem' }}>
          {t('c2b.save_to_library_now')}
        </button>
        {libraryState && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{libraryState}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 7. Document viewer. PDF and images; the host turns the pages and
// everyone sees the same page. Slide decks need a PDF export first.
// ---------------------------------------------------------------------------
export function DocumentViewerPanel({ meetingId, isAdmin, canTurnExtra }: { meetingId: string; isAdmin: boolean; canTurnExtra: boolean }) {
  const [doc, setDoc] = useState<any>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [turning, setTurning] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => {
      giinApi.getDocViewer(meetingId).then((res: any) => {
        if (!alive) return;
        if (res?.ok === false && res?.reason === 'NOT_CONFIGURED') { setNotConfigured(true); return; }
        setDoc(res?.open ? res : null);
      }).catch(() => { /* keep last known state, next poll retries */ });
    };
    load();
    const interval = setInterval(load, 3000);
    return () => { alive = false; clearInterval(interval); };
  }, [meetingId]);

  const estimatePdfPages = async (url: string): Promise<number> => {
    try {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      const text = new TextDecoder('latin1').decode(buf);
      const matches = text.match(/\/Type\s*\/Page[^s]/g);
      return matches && matches.length > 0 ? matches.length : 1;
    } catch (e) {
      return 1;
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const isPdf = ext === 'pdf';
    const isImage = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext);
    if (!isPdf && !isImage) {
      setError(t('c2b.that_file_cannot_be_shown'));
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setError(t('c2b.that_file_is_larger_than'));
      return;
    }
    setError('');
    setUploading(true);
    try {
      const { name, path, url } = await giinApi.uploadChatFile(meetingId, file);
      const pageCount = isPdf ? await estimatePdfPages(url) : 1;
      await giinApi.openDocViewer(meetingId, path, name, isPdf ? 'pdf' : 'image', pageCount);
      const res: any = await giinApi.getDocViewer(meetingId);
      if (res?.open) setDoc(res);
    } catch (err: any) {
      setError(err?.message || 'The document could not be opened.');
    } finally {
      setUploading(false);
    }
  };

  const turnPage = async (page: number) => {
    if (!doc || turning) return;
    setTurning(true);
    try {
      const res: any = await giinApi.setDocPage(meetingId, page);
      if (res?.ok) setDoc((d: any) => d ? { ...d, currentPage: res.currentPage } : d);
    } catch (err: any) {
      setError(err?.message || 'The page could not be turned.');
    } finally {
      setTurning(false);
    }
  };

  if (notConfigured) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('c2b.the_document_viewer_needs_the')}</p>;
  }
  if (!doc) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <FileText size={15} color="var(--color-accent)" />
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white' }}>{t('c2b.document_viewer')}</span>
        </div>
        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {t('c2b.show_slides_or_a_pdf')}
        </p>
        {isAdmin ? (
          <label className="premium-btn premium-btn-primary" style={{ fontSize: '0.8rem', padding: '0.5rem 0.7rem', cursor: 'pointer', justifyContent: 'center' }}>
            {uploading ? 'Uploading...' : 'Open a PDF or slides'}
            <input type="file" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp" onChange={handleUpload} disabled={uploading} style={{ display: 'none' }} />
          </label>
        ) : (
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('c2b.no_document_is_open_right')}</p>
        )}
        <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('c2b.slide_decks_powerpoint_keynote_need')}</p>
        {error && <p style={{ margin: 0, fontSize: '0.75rem', color: '#F87171' }}>{error}</p>}
      </div>
    );
  }

  const canTurn = isAdmin || !!doc.viewersCanTurn || canTurnExtra;
  const pageUrl = doc.kind === 'pdf' ? `${doc.url}#page=${doc.currentPage}` : doc.url;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', minHeight: 0, flex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <FileText size={15} color="var(--color-accent)" />
        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{doc.title}</span>
        {isAdmin && (
          <button onClick={() => { giinApi.closeDocViewer(meetingId).then(() => setDoc(null)).catch(() => {}); }} aria-label={t('c2b.close_document')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}>
            <X size={15} />
          </button>
        )}
      </div>
      <div style={{ border: '1px solid #1E293B', borderRadius: '8px', overflow: 'hidden', backgroundColor: '#090D16', minHeight: '220px', flex: 1 }}>
        {doc.kind === 'pdf' ? (
          <iframe key={`${doc.url}#page=${doc.currentPage}`} src={pageUrl} title={doc.title} style={{ width: '100%', height: '100%', minHeight: '220px', border: 'none', backgroundColor: 'white' }} />
        ) : (
          <img src={doc.url} alt={doc.title} style={{ width: '100%', height: 'auto', display: 'block' }} />
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <button onClick={() => turnPage(doc.currentPage - 1)} disabled={!canTurn || doc.currentPage <= 1 || turning} className="premium-btn premium-btn-secondary" style={{ fontSize: '0.8rem', padding: '0.4rem 0.6rem', opacity: (!canTurn || doc.currentPage <= 1) ? 0.5 : 1 }}>
          <ChevronLeft size={14} /> {t('c2b.prev')}
        </button>
        <span style={{ fontSize: '0.8rem', color: 'white', flex: 1, textAlign: 'center' }}>Page {doc.currentPage} of {doc.pageCount}</span>
        <button onClick={() => turnPage(doc.currentPage + 1)} disabled={!canTurn || doc.currentPage >= doc.pageCount || turning} className="premium-btn premium-btn-secondary" style={{ fontSize: '0.8rem', padding: '0.4rem 0.6rem', opacity: (!canTurn || doc.currentPage >= doc.pageCount) ? 0.5 : 1 }}>
          {t('c2b.next')} <ChevronRight size={14} />
        </button>
      </div>
      {!canTurn && <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('c2b.the_host_turns_the_pages')}</p>}
      {isAdmin && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={!!doc.viewersCanTurn}
            onChange={async (e) => {
              const res: any = await giinApi.setDocViewerAllowTurn(meetingId, e.target.checked);
              if (res?.ok) setDoc((d: any) => d ? { ...d, viewersCanTurn: e.target.checked } : d);
            }}
          />
          {t('c2b.let_viewers_turn_pages_too')}
        </label>
      )}
      {error && <p style={{ margin: 0, fontSize: '0.75rem', color: '#F87171' }}>{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 3. Interpretation panel. Human interpreters only, no AI service.
// Phase 7 (E3): one channel per language (Kinyarwanda, French,
// English). The host assigns one interpreter per language, each
// listener picks the language channel they hear, and every
// interpreter always hears the original room.
// ---------------------------------------------------------------------------
export interface InterpretationChannel {
  interpreterKey: string;
  interpreterName: string;
  interpreterLang: string;
}

export interface InterpretationState {
  active: boolean;
  interpreterKey?: string;
  interpreterName?: string;
  interpreterLang?: string;
  channels?: InterpretationChannel[];
}

export function InterpretationPanel({ meetingId, isAdmin, myKey, participants, state, listenMode, listenLang, onListenModeChange, onListenLangChange, onChanged }: {
  meetingId: string;
  isAdmin: boolean;
  myKey: string;
  participants: { key: string; name: string }[];
  state: InterpretationState | null;
  listenMode: 'original' | 'interpretation';
  listenLang: string;
  onListenModeChange: (mode: 'original' | 'interpretation') => void;
  onListenLangChange: (lang: string) => void;
  onChanged: () => void;
}) {
  const [pickKey, setPickKey] = useState('');
  const [pickLang, setPickLang] = useState('rw');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Channels, with the old single channel as one channel when the
  // new table has not been read yet.
  const channels: InterpretationChannel[] = (state?.channels && state.channels.length > 0)
    ? state.channels
    : (state?.active && state.interpreterKey
      ? [{ interpreterKey: state.interpreterKey, interpreterName: state.interpreterName || 'Interpreter', interpreterLang: state.interpreterLang || 'rw' }]
      : []);
  const myChannels = channels.filter((c) => c.interpreterKey === myKey);
  const amInterpreter = myChannels.length > 0;
  const busyKeys = new Set(channels.map((c) => c.interpreterKey));
  const busyLangs = new Set(channels.map((c) => c.interpreterLang));
  const others = participants.filter((p) => p.key !== myKey && !busyKeys.has(p.key));

  const handleAddChannel = async () => {
    if (!pickKey) { setError(t('c2b.pick_who_will_interpret')); return; }
    if (busyLangs.has(pickLang)) { setError(t('c2b.language_already_has_interpreter')); return; }
    setBusy(true);
    setError('');
    try {
      await giinApi.setInterpretationChannel(meetingId, pickKey, pickLang);
      setPickKey('');
      onChanged();
    } catch (e: any) {
      setError(e?.message || 'Interpretation could not be started.');
    } finally {
      setBusy(false);
    }
  };

  const handleStopChannel = async (lang: string) => {
    setBusy(true);
    setError('');
    try {
      await giinApi.stopInterpretationChannel(meetingId, lang);
      onChanged();
    } catch (e: any) {
      setError(e?.message || 'Interpretation could not be stopped.');
    } finally {
      setBusy(false);
    }
  };

  const handleStopAll = async () => {
    setBusy(true);
    setError('');
    try {
      await giinApi.stopAllInterpretation(meetingId);
      onChanged();
    } catch (e: any) {
      setError(e?.message || 'Interpretation could not be stopped.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Languages size={15} color="var(--color-accent)" />
        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white' }}>{t('c2b.live_interpretation')}</span>
      </div>
      <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
        {t('c2b.a_human_interpreter_speaks_on')}
      </p>
      {channels.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('c2b.no_interpretation_channels_yet')}</p>
      ) : (
        <>
          <div role="group" aria-label={t('c2b.listen_in_your_language')} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'white' }}>{t('c2b.listen_in_your_language')}</span>
            {channels.map((c) => (
              <p key={c.interpreterLang} style={{ margin: 0, fontSize: '0.8rem', color: 'white' }}>
                {t('c2b.interpreting_into', { v1: c.interpreterName, v2: LANG_LABEL[c.interpreterLang] || 'Kinyarwanda' })}
              </p>
            ))}
            {amInterpreter ? (
              <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-accent)' }}>
                {t('c2b.you_are_the_interpreter_you')}
              </p>
            ) : (
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => onListenModeChange('original')}
                  aria-pressed={listenMode === 'original'}
                  className="premium-btn premium-btn-secondary"
                  style={{ flex: 1, justifyContent: 'center', fontSize: '0.8rem', padding: '0.45rem', backgroundColor: listenMode === 'original' ? 'var(--color-primary)' : undefined, color: listenMode === 'original' ? 'white' : undefined }}
                >
                  <Volume2 size={14} /> {t('c2b.original_room')}
                </button>
                {channels.map((c) => (
                  <button
                    key={c.interpreterLang}
                    type="button"
                    onClick={() => { onListenLangChange(c.interpreterLang); onListenModeChange('interpretation'); }}
                    aria-pressed={listenMode === 'interpretation' && listenLang === c.interpreterLang}
                    aria-label={t('c2b.listen_to_interpreter_in', { v1: LANG_LABEL[c.interpreterLang] || 'Kinyarwanda' })}
                    className="premium-btn premium-btn-secondary"
                    style={{ flex: 1, justifyContent: 'center', fontSize: '0.8rem', padding: '0.45rem', backgroundColor: listenMode === 'interpretation' && listenLang === c.interpreterLang ? 'var(--color-primary)' : undefined, color: listenMode === 'interpretation' && listenLang === c.interpreterLang ? 'white' : undefined }}
                  >
                    <Headphones size={14} /> {LANG_LABEL[c.interpreterLang] || 'Kinyarwanda'}
                  </button>
                ))}
              </div>
            )}
          </div>
          {listenMode === 'interpretation' && !amInterpreter && (
            <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('c2b.you_hear_the_interpreter_only_lang', { v1: LANG_LABEL[listenLang] || 'Kinyarwanda' })}</p>
          )}
          {isAdmin && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              {channels.map((c) => (
                <div key={c.interpreterLang} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span style={{ flex: 1, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{LANG_LABEL[c.interpreterLang] || 'Kinyarwanda'}: {c.interpreterName}</span>
                  <button type="button" onClick={() => handleStopChannel(c.interpreterLang)} disabled={busy} className="premium-btn premium-btn-secondary" style={{ fontSize: '0.75rem', padding: '0.35rem 0.6rem' }}>
                    {t('c2b.stop_channel')}
                  </button>
                </div>
              ))}
              <button type="button" onClick={handleStopAll} disabled={busy} className="premium-btn premium-btn-secondary" style={{ fontSize: '0.8rem', padding: '0.45rem 0.7rem', alignSelf: 'flex-start' }}>
                {t('c2b.stop_all_interpretation')}
              </button>
            </div>
          )}
        </>
      )}
      {isAdmin && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', borderTop: '1px solid #1E293B', paddingTop: '0.6rem' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('c2b.host_pick_an_interpreter')}</span>
          <select value={pickKey} onChange={(e) => setPickKey(e.target.value)} aria-label={t('c2b.pick_an_interpreter')} style={{ height: '30px', fontSize: '0.8rem', backgroundColor: 'rgba(255,255,255,0.1)', color: 'white', border: '1px solid #1E293B', borderRadius: '4px' }}>
            <option value="" style={{ color: 'black' }}>{t('c2b.choose_a_person')}</option>
            {others.map((p) => (
              <option key={p.key} value={p.key} style={{ color: 'black' }}>{p.name}</option>
            ))}
          </select>
          <select value={pickLang} onChange={(e) => setPickLang(e.target.value)} aria-label={t('c2b.interpret_into_language')} style={{ height: '30px', fontSize: '0.8rem', backgroundColor: 'rgba(255,255,255,0.1)', color: 'white', border: '1px solid #1E293B', borderRadius: '4px' }}>
            {Object.entries(LANG_LABEL).map(([code, label]) => (
              <option key={code} value={code} disabled={busyLangs.has(code)} style={{ color: 'black' }}>{label}{busyLangs.has(code) ? ` (${t('c2b.channel_live')})` : ''}</option>
            ))}
          </select>
          <button type="button" onClick={handleAddChannel} disabled={busy || !pickKey} className="premium-btn premium-btn-primary" style={{ fontSize: '0.8rem', padding: '0.5rem', justifyContent: 'center' }}>
            {channels.length === 0 ? t('c2b.start_interpretation') : t('c2b.add_interpretation_channel')}
          </button>
        </div>
      )}
      {error && <p role="alert" style={{ margin: 0, fontSize: '0.75rem', color: '#F87171' }}>{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Phase 7 (E4). Sign language interpreter panel. The host designates
// one person as the sign language interpreter; each viewer decides
// for themself whether that person always stays large on their own
// screen. The toggle is per viewer, saved on this device, and it
// never changes what anyone else sees.
// ---------------------------------------------------------------------------
export interface SignInterpreterState {
  active: boolean;
  interpreterKey?: string;
  interpreterName?: string;
}

export function SignInterpreterPanel({ meetingId, isAdmin, myKey, participants, state, signSpotlightAlways, onToggleSignSpotlight, onChanged }: {
  meetingId: string;
  isAdmin: boolean;
  myKey: string;
  participants: { key: string; name: string }[];
  state: SignInterpreterState | null;
  signSpotlightAlways: boolean;
  onToggleSignSpotlight: () => void;
  onChanged: () => void;
}) {
  const [pickKey, setPickKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const amSignInterpreter = !!state?.active && state.interpreterKey === myKey;

  const handleStart = async () => {
    if (!pickKey) { setError(t('c2b.pick_a_sign_interpreter')); return; }
    setBusy(true);
    setError('');
    try {
      await giinApi.setSignInterpreter(meetingId, pickKey);
      setPickKey('');
      onChanged();
    } catch (e: any) {
      setError(e?.message || 'Sign interpretation could not be started.');
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    setError('');
    try {
      await giinApi.stopSignInterpreter(meetingId);
      onChanged();
    } catch (e: any) {
      setError(e?.message || 'Sign interpretation could not be stopped.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', borderTop: '1px solid #1E293B', paddingTop: '0.6rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Hand size={15} color="var(--color-accent)" />
        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white' }}>{t('c2b.sign_language_interpreter')}</span>
      </div>
      {!state?.active ? (
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('c2b.no_sign_interpreter_yet')}</p>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'white' }}>
            {t('c2b.sign_interpreter_is', { v1: state.interpreterName || 'Interpreter' })}
          </p>
          {amSignInterpreter && (
            <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-accent)' }}>
              {t('c2b.you_are_the_sign_interpreter')}
            </p>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={signSpotlightAlways}
            aria-label={t('c2b.always_show_sign_interpreter_large')}
            onClick={onToggleSignSpotlight}
            className="premium-btn premium-btn-secondary"
            style={{ justifyContent: 'flex-start', gap: '0.5rem', fontSize: '0.8rem', padding: '0.5rem 0.7rem', backgroundColor: signSpotlightAlways ? 'var(--color-primary)' : undefined, color: signSpotlightAlways ? 'white' : undefined }}
          >
            <span aria-hidden="true" style={{ display: 'inline-flex', width: '32px', height: '18px', borderRadius: '10px', backgroundColor: signSpotlightAlways ? 'white' : 'rgba(255,255,255,0.25)', alignItems: 'center', padding: '2px', flexShrink: 0 }}>
              <span style={{ width: '14px', height: '14px', borderRadius: '50%', backgroundColor: signSpotlightAlways ? 'var(--color-primary)' : 'white', marginLeft: signSpotlightAlways ? '14px' : '0', transition: 'margin-left 0.15s ease' }} />
            </span>
            {t('c2b.always_show_sign_interpreter_large')}
          </button>
          {isAdmin && (
            <button type="button" onClick={handleStop} disabled={busy} className="premium-btn premium-btn-secondary" style={{ fontSize: '0.8rem', padding: '0.45rem 0.7rem', alignSelf: 'flex-start' }}>
              {t('c2b.stop_sign_interpreting')}
            </button>
          )}
        </>
      )}
      {isAdmin && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', borderTop: '1px solid #1E293B', paddingTop: '0.6rem' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('c2b.host_pick_a_sign_interpreter')}</span>
          <select value={pickKey} onChange={(e) => setPickKey(e.target.value)} aria-label={t('c2b.pick_a_sign_interpreter')} style={{ height: '30px', fontSize: '0.8rem', backgroundColor: 'rgba(255,255,255,0.1)', color: 'white', border: '1px solid #1E293B', borderRadius: '4px' }}>
            <option value="" style={{ color: 'black' }}>{t('c2b.choose_a_person')}</option>
            {participants.map((p) => (
              <option key={p.key} value={p.key} style={{ color: 'black' }}>{p.name}{p.key === myKey ? ` (${t('room.you')})` : ''}</option>
            ))}
          </select>
          <button type="button" onClick={handleStart} disabled={busy || !pickKey} className="premium-btn premium-btn-primary" style={{ fontSize: '0.8rem', padding: '0.5rem', justifyContent: 'center' }}>
            {t('c2b.start_sign_interpreting')}
          </button>
        </div>
      )}
      {error && <p role="alert" style={{ margin: 0, fontSize: '0.75rem', color: '#F87171' }}>{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Remote control panel: ask, allow, deny, revoke. The pointer and
// key events themselves travel on the LiveKit data channel (MeetingRoom
// owns that part); this panel is the permission UI around it.
// ---------------------------------------------------------------------------
export interface RemoteControlStatus {
  requests: { id: string; controller_key: string; controller_name: string }[];
  grant: { controller_key: string; controller_name: string; sharer_key: string } | null;
  declinedAt?: string | null;
}

export function RemoteControlPanel({ meetingId, myKey, sharerKey, sharerName, status, onRefresh, canModerateControl = false }: {
  meetingId: string;
  myKey: string;
  sharerKey: string | null;
  sharerName: string;
  status: RemoteControlStatus | null;
  onRefresh: () => void;
  // Host, co-host or delegated moderator. Only they and the sharer
  // ever see that someone asked to control (Suku, 2026-12-11).
  canModerateControl?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asked, setAsked] = useState(false);
  const [declined, setDeclined] = useState(false);
  const askedAtRef = useRef(0);
  // Entries dismissed locally the moment Allow, Deny or X is tapped,
  // so the pop-up always goes away at once (Suku, 2026-12-11).
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  // The requester is told when their ask is declined, and can ask
  // again. Only a decline newer than this ask counts.
  useEffect(() => {
    if (asked && status?.declinedAt && Date.parse(status.declinedAt) > askedAtRef.current) {
      setAsked(false);
      setDeclined(true);
    }
  }, [asked, status?.declinedAt]);

  if (!sharerKey) return null;
  const amSharer = sharerKey === myKey;
  const canSeeRequests = amSharer || canModerateControl;
  const myGrant = status?.grant && status.grant.controller_key === myKey ? status.grant : null;
  // One entry per person, even if duplicate rows ever arrive.
  const pendingForMe = canSeeRequests
    ? Array.from(new Map((status?.requests || []).map((r) => [r.controller_key, r])).values())
        .filter((r) => !dismissed.has(r.controller_key))
    : [];
  const showGrantLine = canSeeRequests && !!status?.grant && !myGrant;

  const act = async (fn: () => Promise<any>) => {
    setBusy(true);
    setError('');
    try { await fn(); onRefresh(); } catch (e: any) { setError(e?.message || 'That did not go through.'); } finally { setBusy(false); }
  };
  const answer = (controllerKey: string, action: 'grant' | 'deny') => {
    setDismissed((prev) => new Set(prev).add(controllerKey));
    void act(async () => {
      try {
        await giinApi.remoteControl(meetingId, action, { controllerKey });
      } catch (e) {
        setDismissed((prev) => { const next = new Set(prev); next.delete(controllerKey); return next; });
        throw e;
      }
    });
  };

  // Suku, 2026-12-11: just the button, nothing else to read. One
  // short line per request, Allow, Deny, and X to dismiss with Deny.
  if (canSeeRequests && pendingForMe.length === 0 && !showGrantLine && !error && (amSharer || myGrant)) {
    if (amSharer) return null;
  }
  if (amSharer && pendingForMe.length === 0 && !showGrantLine && !error) return null;

  const smallBtn = { fontSize: '0.72rem', padding: '0.28rem 0.55rem' } as const;
  return (
    <div className="solid-popover" style={{ display: 'inline-flex', flexDirection: 'column', gap: '0.35rem', padding: '0.4rem 0.5rem', borderRadius: '10px', maxWidth: '100%' }}>
      {pendingForMe.map((r) => (
        <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.75rem', color: 'white' }}>{r.controller_name} asks to control</span>
          <button onClick={() => answer(r.controller_key, 'grant')} disabled={busy} className="premium-btn premium-btn-primary" style={smallBtn}>{t('c2b.allow')}</button>
          <button onClick={() => answer(r.controller_key, 'deny')} disabled={busy} className="premium-btn premium-btn-secondary" style={smallBtn}>{t('c2b.deny')}</button>
          <button
            onClick={() => answer(r.controller_key, 'deny')}
            disabled={busy}
            aria-label="Dismiss and deny"
            title="Dismiss"
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: '2px', marginLeft: 'auto' }}
          >
            <X size={13} />
          </button>
        </div>
      ))}
      {showGrantLine && status?.grant && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.75rem', color: 'white' }}>{status.grant.controller_name} is controlling</span>
          <button onClick={() => act(() => giinApi.remoteControl(meetingId, 'revoke', { controllerKey: status.grant!.controller_key }))} disabled={busy} className="premium-btn premium-btn-secondary" style={smallBtn}>
            {t('c2b.take_control_back')}
          </button>
        </div>
      )}
      {!amSharer && (myGrant ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }} title="Arrow keys turn document pages in GiinMeet">
          <span style={{ fontSize: '0.75rem', color: 'white' }}>Controlling</span>
          <button onClick={() => act(() => giinApi.remoteControl(meetingId, 'revoke'))} disabled={busy} className="premium-btn premium-btn-secondary" style={smallBtn}>
            Stop
          </button>
        </div>
      ) : pendingForMe.length === 0 && (
        <>
          {declined && !asked && <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Request declined</span>}
          <button
            onClick={() => act(async () => { askedAtRef.current = Date.now(); setDeclined(false); await giinApi.remoteControl(meetingId, 'request', { sharerKey }); setAsked(true); })}
            disabled={busy || asked}
            className="premium-btn premium-btn-primary"
            style={{ fontSize: '0.78rem', padding: '0.4rem 0.65rem', justifyContent: 'center' }}
            title="Arrow keys turn document pages in GiinMeet"
          >
            <Hand size={14} /> {asked ? 'Waiting for approval' : 'Ask to control'}
          </button>
        </>
      ))}
      {error && <p style={{ margin: 0, fontSize: '0.72rem', color: '#F87171' }}>{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 9. Voice note recorder: click to record, click Send or Cancel, up to
// 60 seconds. Nobody holds (Suku, 2026-12-11). Playback is
// private, on the listener's own device only.
// ---------------------------------------------------------------------------
export function VoiceNoteButton({ meetingId, disabled, onSent }: { meetingId: string; disabled?: boolean; onSent: (note: any) => void }) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const startRef = useRef(0);

  const stopAndSend = async () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    setRecording(false);
    if (timerRef.current) clearInterval(timerRef.current);
    const done = new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' }));
    });
    try { rec.stop(); } catch (e) { return; }
    const blob = await done;
    const duration = Math.min(60, Math.max(1, Math.round((Date.now() - startRef.current) / 1000)));
    if (blob.size === 0) { setError(t('c2b.nothing_was_recorded')); return; }
    setBusy(true);
    setError('');
    try {
      const req: any = await giinApi.requestVoiceNoteUpload(meetingId, blob.size, duration);
      const res = await fetch(req.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'audio/webm' }, body: blob });
      if (!res.ok) throw new Error(t('c2b.the_voice_note_upload_did'));
      const confirmed: any = await giinApi.confirmVoiceNote(meetingId, req.storagePath, duration);
      if (confirmed?.note) onSent(confirmed.note);
    } catch (e: any) {
      setError(e?.message || 'The voice note could not be sent.');
    } finally {
      setBusy(false);
      chunksRef.current = [];
    }
  };

  const cancelRecording = () => {
    const rec = recorderRef.current;
    setRecording(false);
    if (timerRef.current) clearInterval(timerRef.current);
    chunksRef.current = [];
    if (rec && rec.state !== 'inactive') {
      rec.onstop = () => { try { rec.stream?.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ } };
      try { rec.stop(); } catch (e) { /* ignore */ }
    }
    setSeconds(0);
  };

  const startRecording = async () => {
    if (disabled || recording || busy) return;
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : undefined });
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = () => { try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ } };
      recorderRef.current = rec;
      startRef.current = Date.now();
      setSeconds(0);
      setRecording(true);
      rec.start(250);
      timerRef.current = setInterval(() => {
        const s = Math.floor((Date.now() - startRef.current) / 1000);
        setSeconds(s);
        if (s >= 60) void stopAndSend();
      }, 500);
    } catch (e) {
      setError(t('c2b.microphone_access_is_needed_to'));
    }
  };

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  const rowBtn: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: '0.65rem', width: '100%',
    minHeight: '48px', padding: '0.65rem 0.8rem', borderRadius: '10px',
    background: 'transparent', border: 'none', color: '#F1F5F9',
    fontSize: '0.92rem', fontWeight: 700, cursor: disabled || busy ? 'not-allowed' : 'pointer',
    opacity: disabled || busy ? 0.6 : 1, textAlign: 'left',
  };
  if (recording || busy) {
    return (
      <span style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.65rem 0.8rem' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#F1F5F9', fontSize: '0.92rem', fontWeight: 800 }}>
          <span aria-hidden="true" style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#EF4444', flexShrink: 0 }} />
          {busy ? 'Sending voice note' : `Recording ${seconds}s / 60s`}
        </span>
        {!busy && (
          <span style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" onClick={() => void stopAndSend()} style={{ flex: 1, minHeight: '44px', borderRadius: '10px', border: 'none', background: 'linear-gradient(90deg, #B8860B, #FABD02)', color: '#1A1202', fontWeight: 900, cursor: 'pointer' }}>Send</button>
            <button type="button" onClick={cancelRecording} style={{ flex: 1, minHeight: '44px', borderRadius: '10px', border: '1px solid #334155', background: '#1E293B', color: '#F1F5F9', fontWeight: 800, cursor: 'pointer' }}>Cancel</button>
          </span>
        )}
        {error && <span style={{ fontSize: '0.75rem', color: '#F87171' }}>{error}</span>}
      </span>
    );
  }
  return (
    <span style={{ display: 'block' }}>
      <button type="button" disabled={!!disabled} onClick={() => void startRecording()} aria-label="Record a voice note" style={rowBtn}>
        <Mic size={19} aria-hidden="true" /> Voice note
      </button>
      {error && <span style={{ display: 'block', padding: '0 0.8rem 0.5rem', fontSize: '0.75rem', color: '#F87171' }}>{error}</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------
// 4. Chat auto-translation: one message rendered in the reader's chosen
// language, with the original one tap away. Results are cached per
// message and language for the life of the page. When no translation
// server is configured the original text shows, with a plain note.
// ---------------------------------------------------------------------------
const chatTranslationCache = new Map<string, string>();
const chatTranslationFailed = new Set<string>();

export function TranslatedChatText({ messageId, text, lang, meetingId, onUnavailable }: {
  messageId?: string;
  text: string;
  lang: 'en' | 'fr' | 'rw';
  meetingId?: string;
  onUnavailable: (reason: string) => void;
}) {
  const [translated, setTranslated] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setTranslated(null);
    setShowOriginal(false);
    setFailed(false);
    const key = `${messageId || text}:${lang}`;
    if (chatTranslationCache.has(key)) {
      setTranslated(chatTranslationCache.get(key) || null);
      return;
    }
    let alive = true;
    const freeFallback = async (): Promise<string | null> => {
      // Free path from the reader's own browser (MyMemory, no key):
      // used only when the GiinMeet translation server is not set
      // up, so choosing French still translates the messages.
      try {
        const pair = lang === 'en' ? 'fr|en' : `en|${lang}`;
        const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${encodeURIComponent(pair)}`);
        const data = await r.json().catch(() => null);
        const out = data?.responseData?.translatedText;
        if (typeof out === 'string' && out && !out.includes('MYMEMORY WARNING') && !out.includes('QUERY LENGTH LIMIT')) return out;
      } catch (e) { /* fall through to original */ }
      return null;
    };
    giinApi.translateCaption(text, 'auto', lang, meetingId).then(async (res: any) => {
      if (!alive) return;
      if (res?.ok && res?.translatedText) {
        chatTranslationCache.set(key, res.translatedText);
        setTranslated(res.translatedText);
      } else if (res?.sameLanguage) {
        chatTranslationCache.set(key, text);
        setTranslated(text);
      } else {
        const free = await freeFallback();
        if (!alive) return;
        if (free) {
          chatTranslationCache.set(key, free);
          setTranslated(free);
        } else {
          onUnavailable(res?.reason || 'NO_TRANSLATE_KEY');
          setFailed(true);
        }
      }
    }).catch(async () => {
      const free = await freeFallback();
      if (!alive) return;
      if (free) { chatTranslationCache.set(key, free); setTranslated(free); }
      else setFailed(true);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageId, text, lang]);

  if (failed || !translated || translated === text) return <>{text}</>;
  return (
    <span>
      {showOriginal ? text : translated}
      <span
        onClick={() => setShowOriginal(!showOriginal)}
        style={{ display: 'block', marginTop: '0.25rem', fontSize: '0.65rem', color: 'var(--color-accent)', cursor: 'pointer', fontWeight: 600 }}
      >
        {showOriginal ? 'Show translation' : 'Translated, show original'}
      </span>
    </span>
  );
}

// Small lock note used wherever a private item is shown.
export function PrivateNote({ text }: { text: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.65rem', color: '#FBBF24', fontWeight: 700 }}>
      <Lock size={10} /> {text}
    </span>
  );
}

export function GlobeIcon() {
  return <Globe size={14} />;
}
