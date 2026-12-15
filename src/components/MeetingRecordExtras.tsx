import React, { useEffect, useRef, useState } from 'react';
import { StickyNote, Film, Trash2, Plus, Download } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { downloadSavedChat } from '../utils/savedChat';
import { talkTimeReport, talkTimeTable, formatSpeakingTime, classifyTranscriptRecord, type TalkTimeReport } from '../utils/talkTime';
import { TableDownloadMenu } from './TableDownloadMenu';
import { t } from '../i18n';

// Phase C1 (28), notes and files inside one meeting's Record panel.
//
// Two quiet sub-sections, not a wall of controls: "Notes" (shared notes
// for the meeting, add one, delete your own) and "Recordings and files"
// (register a local recording or a shared file so it can be found again).
// GiinMeet has no cloud recording, so a local recording is registered
// with its name, length and where it is kept, and the video itself stays
// on the host's device.
interface Props {
  meetingId: string;
  meetingTitle?: string;
}

export const MeetingRecordExtras: React.FC<Props> = ({ meetingId, meetingTitle = 'Meeting' }) => {
  // Item 38: talk-time balance, read from the saved transcript on request.
  const [talk, setTalk] = useState<{ state: 'idle' | 'loading' | 'none' | 'error' | 'done'; report?: TalkTimeReport }>({ state: 'idle' });
  const loadTalkTime = async () => {
    setTalk({ state: 'loading' });
    try {
      const rec: any = await giinApi.getMeetingRecord(meetingId);
      const result = classifyTranscriptRecord(rec);
      if (result.kind === 'lines') setTalk({ state: 'done', report: talkTimeReport(result.lines) });
      else setTalk({ state: result.kind });
    } catch (e) {
      setTalk({ state: 'error' });
    }
  };
  const [notes, setNotes] = useState<any[]>([]);
  const [files, setFiles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [newNote, setNewNote] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  // Meeting notes: private and shared. One body and one save state per
  // note, so each note saves itself as it is typed. isHost decides
  // whether a shared note written by someone else can be edited here.
  const [noteBodies, setNoteBodies] = useState<Record<string, string>>({});
  const [noteSaveStates, setNoteSaveStates] = useState<Record<string, string>>({});
  const [newVisibility, setNewVisibility] = useState<'private' | 'shared'>('shared');
  const [isHost, setIsHost] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const noteTimersRef = useRef<Record<string, any>>({});
  const noteBodiesRef = useRef<Record<string, string>>({});
  noteBodiesRef.current = noteBodies;
  // Phase 4 (B3), the saved chat for this meeting, viewable after it ends.
  const [savedChat, setSavedChat] = useState<any | null>(null);
  const [savedChatNote, setSavedChatNote] = useState<string | null>(null);
  const [savingChat, setSavingChat] = useState(false);
  const [showFileForm, setShowFileForm] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileMinutes, setFileMinutes] = useState('');
  const [fileSizeMb, setFileSizeMb] = useState('');
  const [fileWhere, setFileWhere] = useState('');
  const [addingFile, setAddingFile] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [n, f, s]: any[] = await Promise.all([
        giinApi.getMeetingNotes(meetingId),
        giinApi.getMeetingFiles(meetingId),
        giinApi.getSavedChat(meetingId),
      ]);
      if (cancelled) return;
      setLoading(false);
      if (n?.ok) {
        setNotes(n.notes || []);
        const nextBodies: Record<string, string> = {};
        for (const nt of n.notes || []) nextBodies[nt.id] = nt.body;
        setNoteBodies(nextBodies);
        setIsHost(!!n.isHost);
      }
      if (f?.ok) setFiles(f.files || []);
      if (s?.ok) setSavedChat(s);
      else if (s?.reason === 'NOT_CONFIGURED') setSavedChatNote(t('room.saved_chat_needs_setup'));
      if (!n?.ok && !f?.ok) {
        setNote(
          n?.reason === 'NOT_CONFIGURED' || f?.reason === 'NOT_CONFIGURED'
            ? 'Notes and files need the Phase C1 database setup first (run giinmeet_phaseC1.sql).'
            : 'Notes and files could not be loaded right now.',
        );
      }
    })();
    return () => {
      cancelled = true;
      for (const timer of Object.values(noteTimersRef.current)) clearTimeout(timer);
      noteTimersRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const handleAddNote = async () => {
    if (!newNote.trim()) return;
    setAddingNote(true);
    const result: any = await giinApi.addMeetingNote(meetingId, newNote.trim(), newVisibility);
    setAddingNote(false);
    if (result?.ok && result.note) {
      setNotes((prev) => [...prev, result.note]);
      setNoteBodies((prev) => ({ ...prev, [result.note.id]: result.note.body }));
      setNewNote('');
      setNote(null);
    } else {
      setNote(result?.message || 'That note could not be saved.');
    }
  };

  const handleNoteBodyChange = (id: string, value: string) => {
    setNoteBodies((prev) => ({ ...prev, [id]: value }));
    setNoteSaveStates((prev) => ({ ...prev, [id]: 'typing' }));
    if (noteTimersRef.current[id]) clearTimeout(noteTimersRef.current[id]);
    noteTimersRef.current[id] = setTimeout(async () => {
      setNoteSaveStates((prev) => ({ ...prev, [id]: 'saving' }));
      const result: any = await giinApi.updateMeetingNote(meetingId, id, noteBodiesRef.current[id] || '');
      if (result?.ok && result.note) {
        setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, body: result.note.body, updated_at: result.note.updated_at, updated_by_name: result.note.updated_by_name } : n)));
        setNoteSaveStates((prev) => ({ ...prev, [id]: 'saved' }));
      } else {
        setNoteSaveStates((prev) => ({ ...prev, [id]: 'typing' }));
        setNote(result?.message || t('notes.could_not_save_note'));
      }
    }, 1500);
  };

  const handleDeleteNote = async (id: string) => {
    const result: any = await giinApi.deleteMeetingNote(meetingId, id);
    if (result?.ok) {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      setNoteBodies((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } else setNote(t('record.that_note_could_not_be'));
  };

  // Meeting notes email, the manual fallback: the caller emails their
  // own private notes plus the shared notes to themselves. The
  // automatic send already ran when the host ended the meeting; this
  // button covers the case where it did not go through.
  const handleEmailMyNotes = async () => {
    setEmailing(true);
    setEmailStatus(null);
    const result: any = await giinApi.emailMyNotes(meetingId);
    setEmailing(false);
    if (result?.ok) {
      setEmailStatus(t('notes.notes_emailed'));
    } else {
      setEmailStatus(result?.message || 'The notes could not be emailed.');
    }
  };

  const fmtNoteTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  // Phase 4 (B3): freeze the chat with the meeting record. Only the
  // host can save (the server enforces it); everyone who can read the
  // record can download the chat once it is there.
  const savedChatMessages: any[] = savedChat
    ? ((savedChat.saved?.messages?.length ? savedChat.saved.messages : savedChat.messages) || [])
    : [];
  const handleSaveChat = async () => {
    setSavingChat(true);
    const result: any = await giinApi.saveMeetingChat(meetingId);
    setSavingChat(false);
    if (result?.ok) {
      setSavedChatNote(t('room.chat_saved_with_the_meeting'));
      const fresh: any = await giinApi.getSavedChat(meetingId);
      if (fresh?.ok) setSavedChat(fresh);
    } else {
      setSavedChatNote(result?.message || t('room.saved_chat_needs_setup'));
    }
  };
  const handleDownloadSavedChat = () => {
    downloadSavedChat('', savedChatMessages.map((m: any) => ({
      sender: m.senderName || m.sender_name || 'Participant',
      text: m.text || '',
      time: m.createdAt ? new Date(m.createdAt).toLocaleString() : (m.time || ''),
    })));
  };

  const handleAddFile = async () => {
    if (!fileName.trim()) return;
    setAddingFile(true);
    const mins = parseFloat(fileMinutes);
    const mb = parseFloat(fileSizeMb);
    const result: any = await giinApi.registerMeetingFile(meetingId, {
      kind: 'local-recording',
      name: fileName.trim(),
      durationSeconds: Number.isFinite(mins) && mins > 0 ? Math.round(mins * 60) : null,
      sizeBytes: Number.isFinite(mb) && mb > 0 ? Math.round(mb * 1024 * 1024) : null,
      recordedAt: new Date().toISOString(),
      note: fileWhere.trim() || null,
    });
    setAddingFile(false);
    if (result?.ok && result.file) {
      setFiles((prev) => [result.file, ...prev]);
      setFileName('');
      setFileMinutes('');
      setFileSizeMb('');
      setFileWhere('');
      setShowFileForm(false);
      setNote(null);
    } else {
      setNote(result?.message || 'That recording could not be registered.');
    }
  };

  const handleDeleteFile = async (id: string) => {
    const result: any = await giinApi.deleteMeetingFile(meetingId, id);
    if (result?.ok) setFiles((prev) => prev.filter((f) => f.id !== id));
    else setNote(t('record.that_file_could_not_be'));
  };

  const fmtDuration = (secs: number | null) => {
    if (!secs) return '';
    const m = Math.floor(secs / 60);
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  };

  const fmtSize = (bytes: number | null) => {
    if (!bytes) return '';
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('record.loading_notes_and_files')}</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {note && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note}</p>}

      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>NOTES</span>
          <button
            type="button"
            className="premium-btn premium-btn-secondary"
            style={{ padding: '0.3rem 0.7rem', fontSize: '0.75rem', marginLeft: 'auto' }}
            disabled={emailing}
            title={t('notes.email_notes_hint')}
            onClick={() => void handleEmailMyNotes()}
          >
            {emailing ? t('notes.emailing_notes') : t('notes.email_my_notes')}
          </button>
        </div>
        {emailStatus && <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0.35rem 0 0' }}>{emailStatus}</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
          {notes.length === 0 && (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('record.no_notes_yet_add_one')}</p>
          )}
          {notes.map((n) => {
            const isPrivate = (n.visibility || 'shared') === 'private';
            const canEdit = n.mine || (isHost && !isPrivate);
            const editor = n.updated_by_name || n.author_name || '';
            const saveState = noteSaveStates[n.id] || 'saved';
            return (
              <div key={n.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.6rem 0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <StickyNote size={14} color="var(--color-accent)" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: isPrivate ? '#F59E0B' : 'var(--color-accent)' }}>
                    {isPrivate ? t('notes.private') : t('notes.shared')}
                  </span>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                    {editor ? t('notes.edited_by', { v1: editor, v2: fmtNoteTime(n.updated_at) }) : fmtNoteTime(n.updated_at)}
                  </span>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
                    {saveState === 'saving' ? t('notes.saving') : saveState === 'typing' ? t('notes.typing') : t('notes.saved')}
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      className="premium-btn premium-btn-secondary"
                      style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', color: '#EF4444', flexShrink: 0 }}
                      title={t('record.delete_this_note')}
                      onClick={() => void handleDeleteNote(n.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                {canEdit ? (
                  <textarea
                    value={noteBodies[n.id] ?? n.body}
                    onChange={(e) => handleNoteBodyChange(n.id, e.target.value)}
                    rows={2}
                    maxLength={5000}
                    aria-label={t('notes.note')}
                    style={{ width: '100%', resize: 'vertical', padding: '0.5rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem', lineHeight: 1.45, boxSizing: 'border-box' }}
                  />
                ) : (
                  <span style={{ fontSize: '0.8rem', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{n.body}</span>
                )}
              </div>
            );
          })}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <textarea
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder={t('record.add_a_note_for_this')}
              maxLength={5000}
              rows={2}
              style={{ flex: '1 1 220px', minWidth: 0, padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem', resize: 'vertical' }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <div style={{ display: 'flex', gap: '4px' }} role="group" aria-label={t('notes.notes')}>
                {([['private', t('notes.private')], ['shared', t('notes.shared')]] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={newVisibility === key}
                    onClick={() => setNewVisibility(key)}
                    style={{
                      padding: '0.3rem 0.7rem', fontSize: '0.75rem', borderRadius: '20px', border: 'none',
                      backgroundColor: newVisibility === key ? 'var(--color-accent)' : 'rgba(128,128,128,0.2)',
                      color: newVisibility === key ? 'black' : 'var(--text-primary)', cursor: 'pointer', fontWeight: 700,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="premium-btn premium-btn-primary"
                style={{ padding: '0.5rem 0.9rem', fontSize: '0.8rem' }}
                disabled={addingNote || !newNote.trim()}
                onClick={() => void handleAddNote()}
              >
                {addingNote ? 'Adding…' : 'Add note'}
              </button>
            </div>
          </div>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
            {t('notes.email_notes_hint')}
          </p>
        </div>
      </div>

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('record.talk_time')}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }} data-testid="talk-time">
          {talk.state === 'idle' && (
            <button type="button" className="premium-btn premium-btn-secondary" style={{ alignSelf: 'flex-start', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => void loadTalkTime()}>
              {t('record.talk_time_show')}
            </button>
          )}
          {talk.state === 'loading' && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('record.talk_time_loading')}</p>}
          {talk.state === 'none' && (
            <>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('record.talk_time_none')}</p>
              <button type="button" className="premium-btn premium-btn-secondary" style={{ alignSelf: 'flex-start', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={loadTalkTime}>{t('record.talk_time_retry')}</button>
            </>
          )}
          {talk.state === 'error' && (
            <>
              <p role="alert" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('record.talk_time_error')}</p>
              <button type="button" className="premium-btn premium-btn-secondary" style={{ alignSelf: 'flex-start', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={loadTalkTime}>{t('record.talk_time_retry')}</button>
            </>
          )}
          {talk.state === 'done' && talk.report && (
            <>
              {!talk.report.enoughData ? (
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('record.talk_time_too_little')}</p>
              ) : (
                <>
                  {talk.report.rows.map((r) => (
                    <div key={r.name} style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.8rem' }}>
                        <span style={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                        <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{r.sharePct}% · {formatSpeakingTime(r.seconds)}</span>
                      </div>
                      <div style={{ height: '6px', borderRadius: '3px', backgroundColor: 'rgba(255,255,255,0.08)' }} role="img" aria-label={r.name + ' ' + r.sharePct + '%'}>
                        <div style={{ width: r.sharePct + '%', height: '100%', borderRadius: '3px', backgroundColor: 'var(--color-accent, #FABD02)' }} />
                      </div>
                    </div>
                  ))}
                  {talk.report.dominated && <p style={{ fontSize: '0.8rem', margin: 0 }}>{t('record.talk_time_dominated')}</p>}
                  {talk.report.quiet.length > 0 && <p style={{ fontSize: '0.8rem', margin: 0 }}>{t('record.talk_time_quiet', { v1: talk.report.quiet.join(', ') })}</p>}
                  <div>
                    <TableDownloadMenu
                      label={t('record.talk_time_download')}
                      variant="secondary"
                      getData={() => talkTimeTable(talk.report as TalkTimeReport, { meetingTitle, meetingId, dateLabel: new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) })}
                    />
                  </div>
                </>
              )}
              <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)', margin: 0 }}>{t('record.talk_time_note')}</p>
            </>
          )}
        </div>
      </div>

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('record.saved_chat')}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
          {savedChatNote && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{savedChatNote}</p>}
          {!savedChat && !savedChatNote && (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('room.no_saved_chat_messages_yet')}</p>
          )}
          {savedChat && (
            <>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
                {t('room.message_count', { v1: savedChatMessages.length })}
                {savedChat.saved?.savedAt ? ` · ${new Date(savedChat.saved.savedAt).toLocaleString()}` : ''}
              </p>
              {savedChatMessages.length > 0 && (
                <div className="scroll-refined" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '220px', overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.6rem 0.75rem' }}>
                  {savedChatMessages.map((m: any, i: number) => (
                    <div key={m.id || `saved-${i}`} style={{ fontSize: '0.8rem', lineHeight: 1.45 }}>
                      <span style={{ fontWeight: 700 }}>{m.senderName || m.sender_name || 'Participant'}</span>
                      <span style={{ color: 'var(--text-muted)' }}> · {m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                      <span style={{ display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</span>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="premium-btn premium-btn-secondary"
                  style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                  disabled={savedChatMessages.length === 0}
                  onClick={handleDownloadSavedChat}
                >
                  <Download size={13} /> {t('room.download_chat')}
                </button>
                <button
                  type="button"
                  className="premium-btn premium-btn-secondary"
                  style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                  disabled={savingChat}
                  onClick={() => void handleSaveChat()}
                >
                  {savingChat ? 'Saving…' : t('room.save_chat_now')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('record.recordings_and_files')}</span>
        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0.35rem 0 0.5rem', lineHeight: 1.5 }}>
          {t('record.giinmeet_does_not_store_cloud')}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {files.length === 0 && !showFileForm && (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('record.no_recordings_or_files_registered')}</p>
          )}
          {files.map((f) => (
            <div key={f.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', fontSize: '0.8rem', lineHeight: 1.45 }}>
              <Film size={14} color="var(--color-accent)" style={{ flexShrink: 0, marginTop: '2px' }} />
              <span style={{ flex: '1 1 auto', minWidth: 0 }}>
                <span style={{ fontWeight: 600 }}>
                  {f.url ? (
                    <a href={f.url} target="_blank" rel="noreferrer" style={{ color: 'var(--text-primary)' }}>{f.name}</a>
                  ) : f.name}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {' '}· {f.kind === 'local-recording' ? 'Local recording' : 'File'}
                  {fmtDuration(f.duration_seconds) ? ` · ${fmtDuration(f.duration_seconds)}` : ''}
                  {fmtSize(f.size_bytes) ? ` · ${fmtSize(f.size_bytes)}` : ''}
                  {f.note ? ` · kept: ${f.note}` : ''}
                </span>
              </span>
              <button
                type="button"
                className="premium-btn premium-btn-secondary"
                style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', color: '#EF4444', flexShrink: 0 }}
                title={t('record.remove_this_entry')}
                onClick={() => void handleDeleteFile(f.id)}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          {showFileForm ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.75rem' }}>
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder={t('record.recording_file_name_e_g')}
                maxLength={300}
                style={{ padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
              />
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <input
                  type="number"
                  min={0}
                  value={fileMinutes}
                  onChange={(e) => setFileMinutes(e.target.value)}
                  placeholder={t('record.length_minutes')}
                  style={{ flex: '1 1 120px', minWidth: 0, padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                />
                <input
                  type="number"
                  min={0}
                  value={fileSizeMb}
                  onChange={(e) => setFileSizeMb(e.target.value)}
                  placeholder={t('record.size_mb')}
                  style={{ flex: '1 1 120px', minWidth: 0, padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                />
              </div>
              <input
                type="text"
                value={fileWhere}
                onChange={(e) => setFileWhere(e.target.value)}
                placeholder={t('record.where_it_is_kept_e')}
                maxLength={500}
                style={{ padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
              />
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="premium-btn premium-btn-primary"
                  style={{ padding: '0.45rem 0.9rem', fontSize: '0.8rem' }}
                  disabled={addingFile || !fileName.trim()}
                  onClick={() => void handleAddFile()}
                >
                  {addingFile ? 'Registering…' : 'Register recording'}
                </button>
                <button
                  type="button"
                  className="premium-btn premium-btn-secondary"
                  style={{ padding: '0.45rem 0.9rem', fontSize: '0.8rem' }}
                  onClick={() => setShowFileForm(false)}
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="premium-btn premium-btn-secondary"
              style={{ alignSelf: 'flex-start', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
              onClick={() => setShowFileForm(true)}
            >
              <Plus size={13} /> {t('record.register_a_local_recording')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
