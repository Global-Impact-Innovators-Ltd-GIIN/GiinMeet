import React, { useEffect, useState } from 'react';
import { Download, Mail, FileText, RefreshCw } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { downloadMinutes, downloadRecap } from '../utils/meetingRecap';
import type { RecapData } from '../utils/meetingRecap';
import { downloadSavedChat } from '../utils/savedChat';

// Phase 6 (D1 + D8), meeting recap and plain minutes.
//
// One panel in the dashboard meeting record that pulls the record
// together: the recording link, the transcript, attendance, the
// questions that were asked, the saved chat, the polls, and the plain
// minutes. Every section says plainly when its piece is missing, so
// an empty section is an honest gap, never a blank space. The recap
// can be downloaded as one text file, or emailed to everyone who was
// in the meeting (host only, the server enforces it). Minutes are
// plain only: quotes from the transcript, no AI, no rewriting, and
// no decision is ever invented.
interface Props {
  meetingId: string;
  meetingTitle: string;
}

export const MeetingRecap: React.FC<Props> = ({ meetingId, meetingTitle }) => {
  const [recap, setRecap] = useState<RecapData | null>(null);
  const [minutes, setMinutes] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [extraEmails, setExtraEmails] = useState('');
  const [sending, setSending] = useState(false);
  const [sendNote, setSendNote] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [minutesNote, setMinutesNote] = useState<string | null>(null);
  const [downloadingChat, setDownloadingChat] = useState(false);

  const load = async () => {
    setLoading(true);
    const [r, m]: any[] = await Promise.all([
      giinApi.getMeetingRecap(meetingId),
      giinApi.getMeetingMinutes(meetingId),
    ]);
    setLoading(false);
    if (r?.ok && r.recap) setRecap(r.recap as RecapData);
    else setNote(r?.message || t('recap.could_not_be_loaded'));
    if (m?.ok) setMinutes(m.minutes || null);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const handleSend = async () => {
    setSending(true);
    const extras = extraEmails.split(/[,\n;]+/).map((e) => e.trim()).filter(Boolean);
    const result: any = await giinApi.sendMeetingRecap(meetingId, extras);
    setSending(false);
    if (result?.ok) {
      setSendNote(t('recap.sent_to', { v1: result.sent, v2: result.sent === 1 ? 'person' : 'people' }));
    } else {
      setSendNote(result?.message || t('recap.could_not_be_sent'));
    }
  };

  const handleGenerateMinutes = async () => {
    setGenerating(true);
    const result: any = await giinApi.generateMeetingMinutes(meetingId);
    setGenerating(false);
    if (result?.ok && result.minutes) {
      setMinutes(result.minutes);
      setMinutesNote(null);
      const fresh: any = await giinApi.getMeetingRecap(meetingId);
      if (fresh?.ok && fresh.recap) setRecap(fresh.recap as RecapData);
    } else {
      setMinutesNote(result?.message || t('recap.minutes_could_not_be_generated'));
    }
  };

  const handleDownloadChat = async () => {
    setDownloadingChat(true);
    const result: any = await giinApi.getSavedChat(meetingId);
    setDownloadingChat(false);
    const messages: any[] = result?.ok
      ? ((result.saved?.messages?.length ? result.saved.messages : result.messages) || [])
      : [];
    if (messages.length === 0) {
      setNote(t('recap.no_saved_chat_to_download'));
      return;
    }
    downloadSavedChat(meetingTitle, messages.map((m: any) => ({
      sender: m.senderName || m.sender_name || 'Participant',
      text: m.text || '',
      time: m.createdAt ? new Date(m.createdAt).toLocaleString() : (m.time || ''),
    })));
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('recap.loading_the_recap')}</p>;
  }
  if (!recap) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note || t('recap.could_not_be_loaded')}</p>;
  }

  const fmtTime = (iso: string | null) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  };
  const fmtDuration = (joined: string | null, left: string | null) => {
    if (!joined) return '';
    const mins = Math.max(0, Math.round(((left ? new Date(left).getTime() : Date.now()) - new Date(joined).getTime()) / 60000));
    return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {note && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note}</p>}
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
        {t('recap.pulls_together_the_recording')}
      </p>

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('recap.recording')}</span>
        {recap.recordings.length === 0 ? (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.35rem 0 0' }}>{t('recap.no_recording_was_registered')}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.35rem' }}>
            {recap.recordings.map((r, i) => (
              <p key={i} style={{ fontSize: '0.8rem', margin: 0, lineHeight: 1.45 }}>
                {r.url ? (
                  <a href={r.url} target="_blank" rel="noreferrer" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{r.name}</a>
                ) : (
                  <span style={{ fontWeight: 600 }}>{r.name}</span>
                )}
                {r.note ? <span style={{ color: 'var(--text-muted)' }}> {t('recap.kept', { v1: r.note })}</span> : null}
              </p>
            ))}
          </div>
        )}
      </div>

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('recap.transcript')}</span>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.35rem 0 0' }}>
          {recap.transcriptAvailable
            ? t('recap.lines_saved', { v1: recap.transcriptLineCount })
            : t('recap.no_transcript_was_saved')}
        </p>
      </div>

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('recap.attendance')}</span>
        {!recap.attendanceAvailable || recap.attendance.length === 0 ? (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.35rem 0 0' }}>{t('recap.no_attendance_was_recorded')}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.35rem' }}>
            {recap.attendance.map((a, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.8rem' }}>
                <span style={{ fontWeight: 600 }}>{a.name}{a.isLate ? ` (${t('recap.late')})` : ''}</span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {t('recap.joined', { v1: fmtTime(a.joinedAt) })} · {a.leftAt ? t('recap.left', { v1: fmtTime(a.leftAt) }) : t('recap.still_in_room')} · {fmtDuration(a.joinedAt, a.leftAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('recap.questions_asked')}</span>
        {!recap.questionsAvailable || recap.questions.length === 0 ? (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.35rem 0 0' }}>{t('recap.no_questions_were_recorded')}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.35rem' }}>
            {recap.questions.map((q, i) => (
              <div key={i} style={{ fontSize: '0.8rem', lineHeight: 1.45 }}>
                <span>{q.text}</span>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>
                  {t('recap.asked_by', { v1: q.author })}
                  {q.upvotes ? ` · ${t('recap.upvotes', { v1: q.upvotes })}` : ''}
                  {q.answered ? ` · ${t('recap.answered')}` : ` · ${t('recap.not_answered_yet')}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('recap.saved_chat')}</span>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.35rem 0 0.5rem' }}>
          {recap.savedChatAvailable
            ? t('recap.messages_saved', { v1: recap.savedChatMessageCount })
            : t('recap.no_saved_chat_for_this')}
        </p>
        {recap.savedChatAvailable && recap.savedChatMessageCount > 0 && (
          <button
            type="button"
            className="premium-btn premium-btn-secondary"
            style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
            disabled={downloadingChat}
            onClick={() => void handleDownloadChat()}
          >
            <Download size={13} /> {t('recap.download_chat')}
          </button>
        )}
      </div>

      {recap.polls.length > 0 && (
        <div>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('recap.polls')}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.35rem' }}>
            {recap.polls.map((p, i) => (
              <p key={i} style={{ fontSize: '0.8rem', margin: 0, lineHeight: 1.45 }}>
                {p.question} <span style={{ color: 'var(--text-muted)' }}>({p.options.join(', ')}){p.isClosed ? ` · ${t('recap.closed')}` : ''}</span>
              </p>
            ))}
          </div>
        </div>
      )}

      <div>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('recap.minutes_plain')}</span>
        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0.35rem 0 0.5rem', lineHeight: 1.5 }}>
          {t('recap.minutes_built_only_from_the')}
        </p>
        {minutesNote && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0 0 0.5rem' }}>{minutesNote}</p>}
        {minutes ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
              {t('recap.minutes_from_lines', { v1: minutes.sourceLineCount || 0 })}
              {minutes.generatedAt ? ` · ${new Date(minutes.generatedAt).toLocaleString()}` : ''}
            </p>
            {minutes.decisions?.length > 0 && (
              <div>
                <span style={{ fontSize: '0.75rem', fontWeight: 700 }}>{t('recap.decisions_stated')}</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.25rem' }}>
                  {minutes.decisions.map((d: any, i: number) => (
                    <p key={i} style={{ fontSize: '0.8rem', margin: 0, lineHeight: 1.45 }}>
                      <span style={{ fontWeight: 600 }}>{d.speaker}</span>
                      {d.time ? <span style={{ color: 'var(--text-muted)' }}> ({d.time})</span> : null}: {d.text}
                    </p>
                  ))}
                </div>
              </div>
            )}
            {minutes.decisions?.length === 0 && (
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('recap.no_decision_was_stated')}</p>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="premium-btn premium-btn-secondary"
                style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                onClick={() => downloadMinutes(meetingTitle, String(minutes.minutesText || ''))}
              >
                <FileText size={13} /> {t('recap.download_minutes')}
              </button>
              <button
                type="button"
                className="premium-btn premium-btn-secondary"
                style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                disabled={generating}
                onClick={() => void handleGenerateMinutes()}
              >
                <RefreshCw size={13} /> {generating ? t('recap.generating') : t('recap.regenerate_minutes')}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-start' }}>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('recap.no_minutes_yet')}</p>
            <button
              type="button"
              className="premium-btn premium-btn-secondary"
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
              disabled={generating || !recap.transcriptAvailable || recap.transcriptLineCount === 0}
              title={!recap.transcriptAvailable ? t('recap.no_transcript_was_saved') : undefined}
              onClick={() => void handleGenerateMinutes()}
            >
              <FileText size={13} /> {generating ? t('recap.generating') : t('recap.generate_minutes')}
            </button>
          </div>
        )}
      </div>

      <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="premium-btn premium-btn-secondary"
            style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
            onClick={() => downloadRecap(recap)}
          >
            <Download size={13} /> {t('recap.download_recap')}
          </button>
          <button
            type="button"
            className="premium-btn premium-btn-secondary"
            style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
            onClick={() => void load()}
          >
            <RefreshCw size={13} /> {t('recap.refresh')}
          </button>
        </div>
        <label htmlFor={`recap-emails-${meetingId}`} style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>
          {t('recap.email_the_recap')}
        </label>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            id={`recap-emails-${meetingId}`}
            type="text"
            value={extraEmails}
            onChange={(e) => setExtraEmails(e.target.value)}
            placeholder={t('recap.extra_email_addresses_optional')}
            style={{ flex: '1 1 220px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.8rem' }}
          />
          <button
            type="button"
            className="premium-btn premium-btn-primary"
            style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
            disabled={sending}
            onClick={() => void handleSend()}
          >
            <Mail size={13} /> {sending ? t('recap.sending') : t('recap.send_recap_email')}
          </button>
        </div>
        {sendNote && <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>{sendNote}</p>}
        <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>{t('recap.only_the_host_can_send')}</p>
      </div>
    </div>
  );
};
