// Live Interview Mode, host interview list.
//
// Shows the host's interviews with status, candidate, identity
// state and flag counts. Interviews are grouped by candidate journey:
// every round of one candidate sits in one card, so the panel sees
// the whole journey instead of one round at a time (Phase 5, C6).
// From here the host can: open the integrity report, copy the
// candidate and interviewer links (built from the stored tokens),
// resend an invite email, confirm a candidate's ID after they showed
// it to the camera, end a live interview, open the interview room,
// and invite the same candidate to the next round in one click
// (Phase 5, C12): one tap creates the next-round interview with the
// same candidate, role and panel, and sends the invite links.
import React, { useEffect, useState } from 'react';
import { Plus, FileText, Copy, Check, ShieldCheck, Video, XCircle, Loader2, Send, Mail, MailX, BarChart3, Calendar } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { InterviewAnalytics } from './InterviewAnalytics';
import { InterviewSlotPicker } from './InterviewSlotPicker';

interface InterviewListProps {
  onNew: () => void;
  onOpenReport: (interviewId: string) => void;
  onOpenRoom: (meetingId: string) => void;
}

interface NextRoundResult {
  roundNumber: number;
  candidateName: string;
  links: { candidate: string | null; interviewers: { name: string; link: string }[] };
  mail: { candidate: boolean; interviewers: boolean[] };
  emailConfigured: boolean;
}

export const InterviewList: React.FC<InterviewListProps> = ({ onNew, onOpenReport, onOpenRoom }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState('');
  const [busyId, setBusyId] = useState('');
  const [nextRound, setNextRound] = useState<NextRoundResult | null>(null);
  // Phase 5 (C11): analytics view for the hiring team, opened from here.
  const [showAnalytics, setShowAnalytics] = useState(false);
  // Parity Wave J, New 29: host slot panel for one interview, showing
  // the offered times and the candidate's pick.
  const [slotsForId, setSlotsForId] = useState<string | null>(null);

  if (showAnalytics) {
    return <InterviewAnalytics onBack={() => setShowAnalytics(false)} />;
  }

  const load = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const token = await giinApi.interviewSessionToken();
      if (!token) throw new Error(t('interview.sign_in_to_see_interviews'));
      const res: any = await giinApi.interviewPost('list', { accessToken: token });
      setRows(res.interviews || []);
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_load_interviews'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const copyLinks = async (interviewId: string) => {
    setBusyId(interviewId);
    try {
      const token = await giinApi.interviewSessionToken();
      if (!token) return;
      const res: any = await giinApi.interviewPost('get', { accessToken: token, interviewId });
      const lines: string[] = [];
      for (const p of res.participants || []) {
        lines.push(`${p.name} (${p.role}): ${origin}/#/join?interview=${interviewId}&token=${p.token}`);
      }
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(interviewId);
      setTimeout(() => setCopied(''), 2000);
    } catch (e) { /* clipboard unavailable */ } finally {
      setBusyId('');
    }
  };

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 2000);
    } catch (e) { /* clipboard unavailable: the link is selectable */ }
  };

  const endInterview = async (interviewId: string) => {
    setBusyId(interviewId);
    try {
      const token = await giinApi.interviewSessionToken();
      if (!token) return;
      await giinApi.interviewPost('end', { accessToken: token, interviewId });
      await load();
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_end_the_interview'));
    } finally {
      setBusyId('');
    }
  };

  // Phase 5 (C12): one click creates the next round for the same
  // candidate, role and panel, and sends the invite links. Nothing
  // is re-entered. The reply carries the new links, shown below so
  // the host can copy them when email is not configured.
  const inviteNextRound = async (row: any) => {
    setBusyId(`next-${row.id}`);
    setErrorMsg('');
    setNextRound(null);
    try {
      const token = await giinApi.interviewSessionToken();
      if (!token) throw new Error(t('interview.sign_in_to_see_interviews'));
      const res: any = await giinApi.interviewPost('next-round', { accessToken: token, interviewId: row.id });
      setNextRound({
        roundNumber: res.interview?.round_number || (row.roundNumber || 1) + 1,
        candidateName: row.candidateName || '',
        links: res.links,
        mail: res.mail,
        emailConfigured: res.emailConfigured,
      });
      await load();
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_create_next_round'));
    } finally {
      setBusyId('');
    }
  };

  const statusLabel = (status: string) => {
    if (status === 'live') return t('interview.live');
    if (status === 'paused') return t('interview.paused');
    if (status === 'ended') return t('interview.ended');
    if (status === 'cancelled') return t('interview.cancelled');
    return t('interview.scheduled');
  };

  const statusStyle = (status: string): React.CSSProperties => ({
    fontSize: '0.75rem', fontWeight: 700, padding: '0.3rem 0.7rem', borderRadius: '999px',
    backgroundColor: status === 'live' ? 'rgba(16, 185, 129, 0.15)' : status === 'ended' ? 'rgba(107, 114, 128, 0.15)' : 'rgba(59, 130, 246, 0.12)',
    color: status === 'live' ? '#10B981' : status === 'ended' ? '#6B7280' : 'var(--color-secondary)',
  });

  // Phase 5 (C6): group the rows by candidate journey
  // (round_group_id). A row with no group is a journey of one.
  // Groups keep the order of their newest round; rounds inside a
  // group run 1, 2, 3.
  const groups: { key: string; rows: any[] }[] = (() => {
    const map = new Map<string, any[]>();
    for (const row of rows) {
      const key = row.round_group_id || row.id;
      const list = map.get(key) || [];
      list.push(row);
      map.set(key, list);
    }
    return [...map.entries()].map(([key, list]) => ({
      key,
      rows: [...list].sort((a, b) => (a.roundNumber || 1) - (b.roundNumber || 1)),
    }));
  })();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '720px', width: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
        <h3 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>
          {t('interview.live_interviews')}
        </h3>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setShowAnalytics(true)} className="premium-btn premium-btn-secondary" style={{ height: '42px' }}>
            <BarChart3 size={16} /> {t('interview.analytics')}
          </button>
          <button type="button" onClick={onNew} className="premium-btn premium-btn-primary" style={{ height: '42px' }}>
            <Plus size={16} /> {t('interview.new_interview')}
          </button>
        </div>
      </div>

      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
          <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> {t('interview.loading_interviews')}
        </div>
      )}
      {errorMsg && <span style={{ fontSize: '0.85rem', color: '#EF4444' }}>{errorMsg}</span>}
      {!loading && rows.length === 0 && (
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('interview.no_interviews_yet')}
        </p>
      )}

      {nextRound && (
        <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>
            {t('interview.next_round_created', { v1: nextRound.roundNumber })}
          </div>
          {nextRound.candidateName && (
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              {t('interview.candidate')}: {nextRound.candidateName}
            </div>
          )}
          {!nextRound.emailConfigured && (
            <p style={{ fontSize: '0.85rem', color: '#D97706', margin: 0, lineHeight: 1.5 }}>
              {t('interview.email_is_not_configured_copy_the_links')}
            </p>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
              {t('interview.candidate_link')} {nextRound.links.candidate && nextRound.mail.candidate
                ? <span style={{ color: '#10B981', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><Mail size={13} /> {t('interview.email_sent')}</span>
                : <span style={{ color: '#D97706', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><MailX size={13} /> {t('interview.email_not_sent')}</span>}
            </span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input readOnly value={nextRound.links.candidate || ''} className="premium-input" style={{ flex: 1, fontSize: '0.8rem', height: '40px' }} onFocus={(e) => e.target.select()} aria-label={t('interview.candidate_link')} />
              <button type="button" onClick={() => nextRound.links.candidate && copyText('next-candidate', nextRound.links.candidate)} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 0.9rem' }} aria-label={t('interview.copy_links')}>
                {copied === 'next-candidate' ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>
          </div>
          {nextRound.links.interviewers.map((iv, i) => (
            <div key={iv.name + i} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
                {iv.name} {nextRound.mail.interviewers[i]
                  ? <span style={{ color: '#10B981', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><Mail size={13} /> {t('interview.email_sent')}</span>
                  : <span style={{ color: '#D97706', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><MailX size={13} /> {t('interview.email_not_sent')}</span>}
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input readOnly value={iv.link} className="premium-input" style={{ flex: 1, fontSize: '0.8rem', height: '40px' }} onFocus={(e) => e.target.select()} aria-label={iv.name} />
                <button type="button" onClick={() => copyText(`next-iv-${i}`, iv.link)} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 0.9rem' }} aria-label={t('interview.copy_links')}>
                  {copied === `next-iv-${i}` ? <Check size={16} /> : <Copy size={16} />}
                </button>
              </div>
            </div>
          ))}
          <button type="button" onClick={() => setNextRound(null)} className="premium-btn premium-btn-primary" style={{ alignSelf: 'flex-start', height: '40px', padding: '0 1rem' }}>
            {t('interview.done')}
          </button>
        </div>
      )}

      {groups.map((group) => {
        const first = group.rows[0];
        const latest = group.rows[group.rows.length - 1];
        const total = first.roundsTotal || group.rows.length;
        return (
          <div key={group.key} className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>{first.title}</div>
                {first.role_title && <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{first.role_title}</div>}
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                  {t('interview.candidate')}: {first.candidateName || t('interview.not_set')}
                  {total > 1 && <> · {t('interview.round_of', { v1: latest.roundNumber || 1, v2: total })}</>}
                </div>
              </div>
              <span style={statusStyle(latest.status)}>
                {statusLabel(latest.status)}
              </span>
            </div>

            {group.rows.map((row) => (
              <div key={row.id} style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '0.9rem', color: 'var(--text-main)' }}>
                    <strong>{t('interview.round_number', { v1: row.roundNumber || 1 })}</strong>
                    {' · '}
                    <span style={{ color: 'var(--text-muted)' }}>
                      {row.scheduled_at ? new Date(row.scheduled_at).toLocaleString() : ''} · {row.duration_minutes} {t('interview.minutes')}
                    </span>
                  </div>
                  {group.rows.length > 1 && (
                    <span style={statusStyle(row.status)}>{statusLabel(row.status)}</span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--text-muted)', alignItems: 'center' }}>
                  {row.identityConfirmed ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: '#10B981', fontWeight: 600 }}>
                      <ShieldCheck size={14} /> {t('interview.identity_confirmed')}
                    </span>
                  ) : (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      <ShieldCheck size={14} /> {t('interview.identity_not_confirmed')}
                    </span>
                  )}
                  <span>·</span>
                  <span>{t('interview.flags_count', { v1: row.eventCount || 0 })}</span>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {(row.status === 'scheduled' || row.status === 'live' || row.status === 'paused') && (
                    <button type="button" onClick={() => onOpenRoom(row.meeting_id)} className="premium-btn premium-btn-primary" style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem' }}>
                      <Video size={15} /> {t('interview.open_room')}
                    </button>
                  )}
                  <button type="button" onClick={() => onOpenReport(row.id)} className="premium-btn premium-btn-secondary" style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem' }}>
                    <FileText size={15} /> {t('interview.report')}
                  </button>
                  <button type="button" onClick={() => setSlotsForId((prev) => (prev === row.id ? null : row.id))} className="premium-btn premium-btn-secondary" style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem' }} aria-expanded={slotsForId === row.id}>
                    <Calendar size={15} /> {t('interview.interview_slots')}
                  </button>
                  <button type="button" onClick={() => copyLinks(row.id)} disabled={busyId === row.id} className="premium-btn premium-btn-secondary" style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem' }}>
                    {copied === row.id ? <Check size={15} /> : <Copy size={15} />} {t('interview.copy_links')}
                  </button>
                  {row.status !== 'cancelled' && (
                    <button type="button" onClick={() => inviteNextRound(row)} disabled={busyId === `next-${row.id}`} className="premium-btn premium-btn-secondary" style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem' }}>
                      {busyId === `next-${row.id}` ? <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> : <Send size={15} />} {t('interview.invite_to_next_round')}
                    </button>
                  )}
                  {(row.status === 'live' || row.status === 'paused') && (
                    <button type="button" onClick={() => endInterview(row.id)} disabled={busyId === row.id} className="premium-btn premium-btn-secondary" style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem', color: '#EF4444' }}>
                      <XCircle size={15} /> {t('interview.end_interview')}
                    </button>
                  )}
                </div>

                {slotsForId === row.id && (
                  <InterviewSlotPicker
                    interviewId={row.id}
                    interviewTitle={row.title}
                    roleTitle={row.role_title}
                    durationMinutes={row.duration_minutes || 60}
                    mode="host"
                  />
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
};
