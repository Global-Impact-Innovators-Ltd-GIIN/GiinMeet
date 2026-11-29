// Live Interview Mode — post-interview integrity report.
//
// Title, date, duration, candidate, interviewers. Counts by event
// type and severity. The full event log with exact times. A short
// plain-worded summary at the top. The recording link (signed URL,
// only when a recording was uploaded) and the transcript link (only
// when live captions captured one; otherwise the report says plainly
// that no transcript was captured). Interviewers' notes and scores,
// with the score comparison across interviewers. Candidate feedback.
// Download as PDF (jsPDF, generated on this device) or print.
//
// The report also states, plainly: "Second screen use cannot be
// detected by the browser." No claim is made that the browser cannot
// support.
//
// Resend and identity confirmation live here too, because this is
// where the host sees the full participant list.
import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import { ArrowLeft, Download, Printer, ShieldCheck, Mail, Loader2, Video, FileText, X, Plus, Check } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { InterviewTranscriptWithFlags, parseStoredTranscript } from './InterviewTranscriptWithFlags';
import { t } from '../i18n';

interface InterviewReportProps {
  interviewId: string;
  onBack: () => void;
}


function plainSummary(counts: { byType: Record<string, number>; longestAwaySeconds: number }): string {
  const parts: string[] = [];
  const tabSwitches = counts.byType['tab-hidden'] || 0;
  if (tabSwitches > 0) parts.push(tabSwitches === 1 ? '1 tab switch' : `${tabSwitches} tab switches`);
  const fsExits = counts.byType['fullscreen-exit'] || 0;
  if (fsExits > 0) parts.push(fsExits === 1 ? '1 full screen exit' : `${fsExits} full screen exits`);
  const pastes = counts.byType['paste'] || 0;
  if (pastes > 0) parts.push(pastes === 1 ? '1 paste' : `${pastes} pastes`);
  const codePastes = counts.byType['code-paste'] || 0;
  if (codePastes > 0) parts.push(codePastes === 1 ? '1 large code paste' : `${codePastes} large code pastes`);
  // Wave F: screenshot attempts are counted by type, so they read
  // in the summary like every other flag.
  const shots = counts.byType['screenshot-attempt'] || 0;
  if (shots > 0) parts.push(shots === 1 ? '1 screenshot attempt' : `${shots} screenshot attempts`);
  const blurs = counts.byType['window-blur'] || 0;
  if (blurs > 0) parts.push(blurs === 1 ? '1 window blur' : `${blurs} window blurs`);
  if (counts.longestAwaySeconds > 0) parts.push(`longest absence ${counts.longestAwaySeconds} seconds`);
  if (parts.length === 0) return 'No flags were recorded during this interview.';
  return parts.join(', ') + '.';
}

export const InterviewReport: React.FC<InterviewReportProps> = ({ interviewId, onBack }) => {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [record, setRecord] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [counts, setCounts] = useState<{ byType: Record<string, number>; bySeverity: Record<string, number>; total: number; longestAwaySeconds: number } | null>(null);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const [busyId, setBusyId] = useState('');
  // Phase 5 (C7): the rubric in use, editable by the lead. It starts
  // from the role rubric when this interview has one, otherwise from
  // the simple criteria list on the interview row.
  const [rubricCriteria, setRubricCriteria] = useState<string[]>([]);
  const [rubricSaved, setRubricSaved] = useState(false);
  const [rubricBusy, setRubricBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const token = await giinApi.interviewSessionToken();
        if (!token) throw new Error(t('interview.sign_in_to_see_interviews'));
        const res: any = await giinApi.interviewPost('get', { accessToken: token, interviewId });
        setRecord(res);
        const ev: any = await giinApi.getInterviewEvents(interviewId);
        setEvents(ev.events || []);
        setCounts(ev.counts);
      } catch (e: any) {
        setErrorMsg(e?.message || t('interview.could_not_load_the_report'));
      } finally {
        setLoading(false);
      }
    })();
  }, [interviewId]);

  useEffect(() => {
    if (!record?.interview) return;
    const list = (record.rubricRole && record.roleRubrics?.[record.rubricRole])
      || record.interview.criteria
      || [];
    setRubricCriteria(Array.isArray(list) ? [...list] : []);
  }, [record]);

  // Phase 5 (C7): save the edited rubric for this interview's role.
  // Other roles' rubrics are kept as they are.
  const saveRubric = async () => {
    setRubricBusy(true);
    try {
      const token = await giinApi.interviewSessionToken();
      if (!token) return;
      const roleRubrics = { ...(record.roleRubrics || {}) };
      const role = record.rubricRole || record.interview.role_title || '';
      if (role) roleRubrics[role] = rubricCriteria.filter((c) => c.trim());
      await giinApi.interviewPost('rubrics-save', { accessToken: token, interviewId, roleRubrics });
      setRubricSaved(true);
      setTimeout(() => setRubricSaved(false), 2000);
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_save_rubric'));
    } finally {
      setRubricBusy(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.9rem', padding: '2rem' }}>
        <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> {t('interview.loading_report')}
      </div>
    );
  }

  if (errorMsg || !record) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '2rem', maxWidth: '640px' }}>
        <span style={{ color: '#EF4444', fontSize: '0.9rem' }}>{errorMsg || t('interview.could_not_load_the_report')}</span>
        <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ alignSelf: 'flex-start', height: '42px' }}>
          <ArrowLeft size={16} /> {t('interview.back_to_interviews')}
        </button>
      </div>
    );
  }

  const iv = record.interview;
  const participants: any[] = record.participants || [];
  const questions: any[] = record.questions || [];
  const notes: any[] = record.notes || [];
  const scores: any[] = record.scores || [];
  const feedback: any[] = record.feedback || [];
  const candidate = participants.find((p) => p.role === 'candidate');
  const interviewers = participants.filter((p) => p.role !== 'candidate');
  const criteria: string[] = record.interview.criteria || [];
  const started = iv.started_at ? new Date(iv.started_at) : (iv.scheduled_at ? new Date(iv.scheduled_at) : null);
  const ended = iv.ended_at ? new Date(iv.ended_at) : null;
  const durationMin = started && ended ? Math.max(1, Math.round((ended.getTime() - started.getTime()) / 60000)) : iv.duration_minutes;
  const summary = counts ? plainSummary(counts) : '';
  // Phase 5 (C8): timed lines when the transcript was saved by the
  // transcript-save action, null for older plain-text transcripts.
  const storedTranscriptLines = iv.transcript_text ? parseStoredTranscript(iv.transcript_text) : null;
  const storedTranscriptPlain = iv.transcript_text && !storedTranscriptLines ? iv.transcript_text.split('\n').map((text: string) => ({ text })) : [];
  // Phase 5 (C6): every round of this candidate's journey, with the
  // scores carried forward. The carried-forward average is the mean
  // of the rounds that have scores, so the panel sees the whole
  // journey instead of starting from zero each round.
  const rounds: any[] = record.rounds || [];
  const carriedForwardAverage = (() => {
    const avgs = rounds.map((r) => r.overallAverage).filter((a: any) => typeof a === 'number');
    if (avgs.length === 0) return null;
    return (avgs.reduce((a: number, b: number) => a + b, 0) / avgs.length).toFixed(1);
  })();

  // Phase 2 (C4): recording chapters, computed from the stored event
  // log only, never invented. One chapter per question asked, starting
  // at its question-asked event, holding the flags that happened while
  // that question was live. A flag here is a medium or high severity
  // event that is not a question-asked event; low return events (tab
  // back, window back, full screen back) stay in the full log only.
  // Flags raised before the first question get their own opening
  // chapter. A chapter with no flags still shows, so the recording can
  // be skipped to each question even when nothing was flagged there.
  const isFlagEvent = (e: any) => e.event_type !== 'question-asked' && (e.severity === 'medium' || e.severity === 'high');
  const chapters: { key: string; title: string; startedAt: string; flags: any[] }[] = (() => {
    const ordered = [...events].sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
    const list: { key: string; title: string; startedAt: string; flags: any[] }[] = [];
    let current: { key: string; title: string; startedAt: string; flags: any[] } | null = null;
    let askedCount = 0;
    for (const e of ordered) {
      if (e.event_type === 'question-asked') {
        askedCount += 1;
        const qIndex = e.question_id ? questions.findIndex((qq) => qq.id === e.question_id) : -1;
        const num = qIndex >= 0 ? qIndex + 1 : askedCount;
        current = { key: `q-${e.id || askedCount}`, title: `Q${num}: ${e.detail || ''}`, startedAt: e.occurred_at, flags: [] };
        list.push(current);
      } else if (isFlagEvent(e)) {
        if (!current) {
          current = { key: 'before-first', title: t('interview.before_first_question'), startedAt: e.occurred_at, flags: [] };
          list.push(current);
        }
        current.flags.push(e);
      }
    }
    return list;
  })();

  // Phase 2 (C1): the question live when a flag happened, for the
  // event log rows. Prefers the stored question id, falls back to the
  // latest question-asked event at or before the flag. Returns null
  // for question-asked events themselves and for flags raised before
  // any question was asked.
  const pinnedQuestionForEvent = (e: any): { label: string; text: string } | null => {
    if (e.event_type === 'question-asked') return null;
    const asked = events.filter((ev) => ev.event_type === 'question-asked');
    if (e.question_id) {
      const qIndex = questions.findIndex((qq) => qq.id === e.question_id);
      if (qIndex >= 0) return { label: `Q${qIndex + 1}`, text: questions[qIndex].question_text };
      const aIndex = asked.findIndex((ev) => ev.question_id === e.question_id);
      if (aIndex >= 0) return { label: `Q${aIndex + 1}`, text: asked[aIndex].detail || '' };
    }
    let current: any = null;
    let currentIndex = -1;
    for (let i = 0; i < asked.length; i += 1) {
      if (String(asked[i].occurred_at) <= String(e.occurred_at)) { current = asked[i]; currentIndex = i; }
    }
    if (!current) return null;
    const qIndex = current.question_id ? questions.findIndex((qq) => qq.id === current.question_id) : -1;
    return { label: `Q${qIndex >= 0 ? qIndex + 1 : currentIndex + 1}`, text: current.detail || '' };
  };

  const openRecording = async () => {
    setRecordingBusy(true);
    try {
      const token = await giinApi.interviewSessionToken();
      if (!token) return;
      const res: any = await giinApi.interviewPost('recording-link', { accessToken: token, interviewId });
      if (res.url) {
        setRecordingUrl(res.url);
        window.open(res.url, '_blank', 'noopener');
      }
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.no_recording_yet'));
    } finally {
      setRecordingBusy(false);
    }
  };

  const resend = async (participantId: string) => {
    setBusyId(participantId);
    try {
      const token = await giinApi.interviewSessionToken();
      if (!token) return;
      await giinApi.interviewPost('resend-link', { accessToken: token, interviewId, participantId });
      setCopied(`resend-${participantId}`);
      setTimeout(() => setCopied(''), 2000);
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_resend_the_link'));
    } finally {
      setBusyId('');
    }
  };

  const confirmIdentity = async (participantId: string) => {
    setBusyId(participantId);
    try {
      const token = await giinApi.interviewSessionToken();
      if (!token) return;
      await giinApi.interviewPost('confirm-identity', { accessToken: token, interviewId, participantId });
      const res: any = await giinApi.interviewPost('get', { accessToken: token, interviewId });
      setRecord(res);
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_confirm_identity'));
    } finally {
      setBusyId('');
    }
  };

  const downloadPdf = () => {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    let y = 16;
    const line = (text: string, size = 11, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(text, 178);
      for (const ln of lines) {
        if (y > 280) { doc.addPage(); y = 16; }
        doc.text(ln, 16, y);
        y += 6;
      }
      y += 2;
    };
    line(`Interview integrity report: ${iv.title}`, 16, true);
    line(`${t('interview.candidate')}: ${candidate?.name || ''}`, 11);
    line(`Date: ${started ? started.toLocaleString() : ''}  Duration: ${durationMin} minutes`, 11);
    line(`Interviewers: ${interviewers.map((p) => p.name).join(', ')}`, 11);
    line(`Summary: ${summary}`, 11, true);
    line(`Identity: ${candidate?.identity_confirmed ? `Confirmed (${candidate.identity_method || ''})` : 'Not confirmed'}`, 11);
    line('Counts', 12, true);
    if (counts) {
      for (const [type, n] of Object.entries(counts.byType)) line(`  ${type}: ${n}`, 11);
      line(`  Low: ${counts.bySeverity.low}  Medium: ${counts.bySeverity.medium}  High: ${counts.bySeverity.high}`, 11);
      line(`  Longest absence: ${counts.longestAwaySeconds} seconds`, 11);
    }
    line('Recording chapters', 12, true);
    if (chapters.length === 0) {
      line('No chapters yet. Chapters appear when a question is asked or a flag is recorded.', 11);
    }
    for (const ch of chapters) {
      line(`${ch.title} (${new Date(ch.startedAt).toLocaleTimeString()}, ${ch.flags.length === 1 ? '1 flag' : `${ch.flags.length} flags`})`, 11, true);
      for (const f of ch.flags) {
        line(`${new Date(f.occurred_at).toLocaleTimeString()}  ${f.event_type} (${f.severity})  ${f.detail || ''}${f.away_seconds ? `  Away ${f.away_seconds}s` : ''}`, 10);
      }
    }
    line('Event log', 12, true);
    for (const e of events) {
      const pinned = pinnedQuestionForEvent(e);
      line(`${new Date(e.occurred_at).toLocaleTimeString()}  ${e.event_type} (${e.severity})  ${e.detail || ''}${e.away_seconds ? `  Away ${e.away_seconds}s` : ''}${pinned ? `  During ${pinned.label}: ${pinned.text}` : ''}`, 10);
    }
    // Phase 5 (C8): transcript with flag markers in the PDF. Timed
    // lines get the flag written at the line it falls on; a plain-text
    // transcript has no line times, so the flags follow it as a list.
    line('Transcript with flag markers', 12, true);
    if (storedTranscriptLines) {
      const timed = storedTranscriptLines.map((l: any) => ({ ...l, ms: l.at ? new Date(l.at).getTime() : null }));
      const flagList = events.filter((e: any) => e.event_type !== 'question-asked' && (e.severity === 'medium' || e.severity === 'high'));
      for (const l of timed) {
        for (const f of flagList.filter((f: any) => {
          const fms = new Date(f.occurred_at).getTime();
          return l.ms !== null && fms <= l.ms && !f._printed;
        })) {
          line(`FLAG ${new Date(f.occurred_at).toLocaleTimeString()} ${f.event_type} (${f.severity}) ${f.detail || ''}`, 10, true);
          f._printed = true;
        }
        line(`${l.at ? new Date(l.at).toLocaleTimeString() : (l.time || '')} ${l.name ? `${l.name}: ` : ''}${l.text}`, 10);
      }
      for (const f of flagList.filter((f: any) => !f._printed)) {
        line(`FLAG ${new Date(f.occurred_at).toLocaleTimeString()} ${f.event_type} (${f.severity}) ${f.detail || ''}`, 10, true);
      }
    } else if (iv.transcript_text) {
      line(iv.transcript_text, 10);
      for (const f of events.filter((e: any) => e.event_type !== 'question-asked' && (e.severity === 'medium' || e.severity === 'high'))) {
        line(`FLAG ${new Date(f.occurred_at).toLocaleTimeString()} ${f.event_type} (${f.severity}) ${f.detail || ''}`, 10, true);
      }
    } else {
      line('No transcript was captured for this interview.', 10);
    }
    line('Second screen use cannot be detected by the browser.', 10);
    if (rounds.length > 0) {
      line('Rounds', 12, true);
      for (const r of rounds) {
        line(`  Round ${r.roundNumber}: ${r.status}${r.overallAverage !== null && r.overallAverage !== undefined ? `, average ${r.overallAverage}/5` : ', no scores yet'}`, 11);
        for (const [c, a] of Object.entries(r.averageByCriterion || {})) line(`    ${c}: ${a}/5`, 11);
      }
      if (carriedForwardAverage !== null) line(`  Carried forward overall average: ${carriedForwardAverage}/5`, 11, true);
    }
    if (record.rubricRole) line(`Scoring rubric for ${record.rubricRole}: ${(record.roleRubrics?.[record.rubricRole] || []).join(', ')}`, 11);
    if (scores.length > 0) {
      line('Scores', 12, true);
      for (const s of scores) line(`  ${s.interviewer_name}: ${s.criterion} ${s.score}/5`, 11);
    }
    doc.save(`interview-report-${iv.title.replace(/[^a-z0-9]/gi, '-').toLowerCase()}.pdf`);
  };

  const severityColor = (s: string) => (s === 'high' ? '#EF4444' : s === 'medium' ? '#D97706' : '#6B7280');

  const roundStatusLabel = (status: string) => {
    if (status === 'live') return t('interview.live');
    if (status === 'paused') return t('interview.paused');
    if (status === 'ended') return t('interview.ended');
    if (status === 'cancelled') return t('interview.cancelled');
    return t('interview.scheduled');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '760px', width: '100%' }}>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ height: '40px' }}>
          <ArrowLeft size={16} /> {t('interview.back_to_interviews')}
        </button>
        <button type="button" onClick={downloadPdf} className="premium-btn premium-btn-secondary" style={{ height: '40px' }}>
          <Download size={16} /> {t('interview.download_pdf')}
        </button>
        <button type="button" onClick={() => window.print()} className="premium-btn premium-btn-secondary" style={{ height: '40px' }}>
          <Printer size={16} /> {t('interview.print')}
        </button>
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h3 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>
          {t('interview.integrity_report')}: {iv.title}
        </h3>
        <div style={{ fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.6 }}>
          <div>{t('interview.candidate')}: {candidate?.name || ''}</div>
          <div>{t('interview.interviewers')}: {interviewers.map((p) => p.name).join(', ')}</div>
          <div>{t('interview.date')}: {started ? started.toLocaleString() : ''} · {t('interview.duration')}: {durationMin} {t('interview.minutes')}</div>
          <div>
            {t('interview.identity')}: {candidate?.identity_confirmed
              ? <span style={{ color: '#10B981', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><ShieldCheck size={14} /> {t('interview.identity_confirmed')} ({candidate.identity_method || ''})</span>
              : <span style={{ color: '#D97706', fontWeight: 600 }}>{t('interview.identity_not_confirmed')}</span>}
          </div>
        </div>
        <div style={{ padding: '0.9rem 1rem', borderRadius: '8px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', fontSize: '0.95rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
          <strong>{t('interview.summary')}:</strong> {summary}
        </div>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
          {t('interview.second_screen_note')}
        </p>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
          <strong style={{ color: 'var(--text-main)' }}>{t('screenshot.note_title')}:</strong> {t('screenshot.note_text')}
        </p>
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.interview_rounds')}</h4>
        {rounds.length === 0 ? (
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('interview.no_earlier_rounds')}</p>
        ) : (
          <>
            <table style={{ borderCollapse: 'collapse', fontSize: '0.9rem', color: 'var(--text-main)', width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.round')}</th>
                  <th style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.date')}</th>
                  <th style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.status')}</th>
                  <th style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.average_score')}</th>
                </tr>
              </thead>
              <tbody>
                {rounds.map((r) => (
                  <tr key={r.id}>
                    <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.round_number', { v1: r.roundNumber })}</td>
                    <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{r.startedAt ? new Date(r.startedAt).toLocaleString() : r.scheduledAt ? new Date(r.scheduledAt).toLocaleString() : ''}</td>
                    <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{roundStatusLabel(r.status)}</td>
                    <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{r.overallAverage !== null && r.overallAverage !== undefined ? `${r.overallAverage} / 5` : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rounds.map((r) => Object.keys(r.averageByCriterion || {}).length > 0 && (
              <div key={r.id} style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                {t('interview.round_number', { v1: r.roundNumber })}: {Object.entries(r.averageByCriterion).map(([c, a]) => `${c} ${a}`).join(' · ')}
              </div>
            ))}
            {rounds.length > 1 && carriedForwardAverage !== null && (
              <div style={{ fontSize: '0.9rem', color: 'var(--text-main)' }}>
                {t('interview.scores_carried_forward')}: <strong>{carriedForwardAverage} / 5</strong>
              </div>
            )}
          </>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>
          {record.rubricRole ? t('interview.rubric_for_role', { v1: record.rubricRole }) : t('interview.scoring_rubric')}
        </h4>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {rubricCriteria.map((c, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.35rem 0.6rem', borderRadius: '999px', border: '1px solid var(--border-color)', fontSize: '0.85rem', color: 'var(--text-main)' }}>
              {c}
              {record.myRole === 'lead' && (
                <button type="button" onClick={() => setRubricCriteria((prev) => prev.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'inline-flex', color: 'var(--text-muted)' }} aria-label={t('interview.remove')}>
                  <X size={13} />
                </button>
              )}
            </span>
          ))}
          {record.myRole === 'lead' && (
            <button
              type="button"
              onClick={() => {
                const next = window.prompt(t('interview.new_criterion'));
                if (next && next.trim()) setRubricCriteria((prev) => [...prev, next.trim().slice(0, 120)]);
              }}
              className="premium-btn premium-btn-secondary" style={{ height: '32px', padding: '0 0.7rem', fontSize: '0.8rem' }}
            >
              <Plus size={14} /> {t('interview.add_criterion')}
            </button>
          )}
        </div>
        {rubricCriteria.length === 0 && (
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('interview.no_scores_yet')}</p>
        )}
        {record.myRole === 'lead' && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <button type="button" onClick={saveRubric} disabled={rubricBusy} className="premium-btn premium-btn-primary" style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem' }}>
              {rubricBusy ? <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> : <Check size={15} />} {t('common.save')}
            </button>
            {rubricSaved && <span style={{ fontSize: '0.8rem', color: '#10B981' }}>{t('interview.rubric_saved')}</span>}
          </div>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.counts')}</h4>
        {counts ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.9rem', color: 'var(--text-main)' }}>
            <div>{t('interview.low')}: {counts.bySeverity.low} · {t('interview.medium')}: {counts.bySeverity.medium} · {t('interview.high')}: {counts.bySeverity.high} · {t('interview.total')}: {counts.total}</div>
            {Object.entries(counts.byType).map(([type, n]) => (
              <div key={type}>{type}: {n}</div>
            ))}
            <div>{t('interview.longest_absence')}: {counts.longestAwaySeconds} {t('interview.seconds')}</div>
          </div>
        ) : (
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('interview.no_events_yet')}</p>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.recording_chapters')}</h4>
        {chapters.length === 0 ? (
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('interview.no_chapters_yet')}</p>
        ) : (
          chapters.map((ch) => (
            <div key={ch.key} style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', paddingBottom: '0.6rem', borderBottom: '1px solid var(--border-color)' }}>
              <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)', lineHeight: 1.45 }}>{ch.title}</span>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{new Date(ch.startedAt).toLocaleTimeString()} · {t('interview.flags_count', { v1: ch.flags.length })}</span>
              {ch.flags.map((f) => (
                <div key={f.id} style={{ display: 'flex', gap: '0.6rem', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45, paddingLeft: '0.6rem' }}>
                  <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{new Date(f.occurred_at).toLocaleTimeString()}</span>
                  <span style={{ fontWeight: 700, color: severityColor(f.severity), whiteSpace: 'nowrap' }}>{f.severity}</span>
                  <span>{f.detail || f.event_type}{f.away_seconds ? ` (${t('interview.away')} ${f.away_seconds}s)` : ''}</span>
                </div>
              ))}
            </div>
          ))
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.event_log')}</h4>
        {events.length === 0 ? (
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('interview.no_events_yet')}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '320px', overflowY: 'auto' }}>
            {events.map((e) => {
              const pinned = pinnedQuestionForEvent(e);
              return (
                <div key={e.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                  <div style={{ display: 'flex', gap: '0.75rem', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45, alignItems: 'baseline' }}>
                    <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{new Date(e.occurred_at).toLocaleTimeString()}</span>
                    <span style={{ fontWeight: 700, color: severityColor(e.severity), whiteSpace: 'nowrap' }}>{e.severity}</span>
                    <span>{e.detail || e.event_type}{e.away_seconds ? ` (${t('interview.away')} ${e.away_seconds}s)` : ''}</span>
                  </div>
                  {pinned && (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', paddingLeft: '0.6rem' }}>
                      {t('interview.during_question', { v1: pinned.label, v2: pinned.text.length > 80 ? `${pinned.text.slice(0, 80)}...` : pinned.text })}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.recording_and_transcript')}</h4>
        {iv.recording_path ? (
          <button type="button" onClick={openRecording} disabled={recordingBusy} className="premium-btn premium-btn-secondary" style={{ alignSelf: 'flex-start', height: '40px' }}>
            {recordingBusy ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <Video size={16} />}
            <span>{t('interview.open_recording')}</span>
          </button>
        ) : (
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('interview.no_recording_yet')}</p>
        )}
        {recordingUrl && (
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('interview.recording_link_expires_in_one_hour')}</span>
        )}
        <InterviewTranscriptWithFlags
          lines={storedTranscriptLines || storedTranscriptPlain}
          flags={events
            .filter((e: any) => e.event_type !== 'question-asked' && (e.severity === 'medium' || e.severity === 'high'))
            .map((e: any) => {
              const pinned = pinnedQuestionForEvent(e);
              return {
                occurredAt: e.occurred_at,
                type: e.event_type,
                severity: e.severity,
                detail: e.detail || '',
                questionLabel: pinned ? `${pinned.label}: ${pinned.text}` : null,
              };
            })}
          emptyText={t('interview.no_transcript_captured')}
        />
      </div>

      {scores.length > 0 && (
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.scores')}</h4>
          <table style={{ borderCollapse: 'collapse', fontSize: '0.9rem', color: 'var(--text-main)', width: '100%' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.interviewer')}</th>
                <th style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.criterion')}</th>
                <th style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.score')}</th>
              </tr>
            </thead>
            <tbody>
              {scores.map((s, i) => (
                <tr key={i}>
                  <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{s.interviewer_name}</td>
                  <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{s.criterion}</td>
                  <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{s.score} / 5</td>
                </tr>
              ))}
            </tbody>
          </table>
          {criteria.length > 0 && (
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              {t('interview.average_by_criterion')}: {criteria.map((c) => {
                const mine = scores.filter((s) => s.criterion === c);
                const avg = mine.length > 0 ? (mine.reduce((a: number, s: any) => a + s.score, 0) / mine.length).toFixed(1) : '-';
                return `${c} ${avg}`;
              }).join(' · ')}
            </div>
          )}
        </div>
      )}

      {notes.length > 0 && (
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.notes')}</h4>
          {notes.map((n, i) => {
            const q = questions.find((qq) => qq.id === n.question_id);
            return (
              <div key={i} style={{ fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
                <strong>{n.interviewer_name}</strong>{q ? ` — ${q.question_text}` : ''}: {n.note_text}
              </div>
            );
          })}
        </div>
      )}

      {feedback.length > 0 && (
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.candidate_feedback')}</h4>
          {feedback.map((f, i) => (
            <div key={i} style={{ fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
              {f.rating ? `${t('interview.rating')}: ${f.rating}/5. ` : ''}{f.comment}
            </div>
          ))}
        </div>
      )}

      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <h4 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>{t('interview.participants')}</h4>
        {participants.map((p) => (
          <div key={p.id} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', fontSize: '0.9rem', color: 'var(--text-main)' }}>
            <span><strong>{p.name}</strong> ({p.role}){p.email ? ` · ${p.email}` : ''}</span>
            {p.role === 'candidate' && (
              p.identity_confirmed
                ? <span style={{ color: '#10B981', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><ShieldCheck size={14} /> {t('interview.identity_confirmed')}</span>
                : <>
                    <span style={{ color: '#D97706', fontWeight: 600 }}>{t('interview.identity_not_confirmed')}</span>
                    {p.id_shown_at && (
                      <button type="button" onClick={() => confirmIdentity(p.id)} disabled={busyId === p.id} className="premium-btn premium-btn-secondary" style={{ height: '34px', padding: '0 0.8rem', fontSize: '0.8rem' }}>
                        <ShieldCheck size={14} /> {t('interview.confirm_identity')}
                      </button>
                    )}
                  </>
            )}
            {p.email && (
              <button type="button" onClick={() => resend(p.id)} disabled={busyId === p.id} className="premium-btn premium-btn-secondary" style={{ height: '34px', padding: '0 0.8rem', fontSize: '0.8rem' }}>
                <Mail size={14} /> {copied === `resend-${p.id}` ? t('interview.link_resent') : t('interview.resend_link')}
              </button>
            )}
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
        <FileText size={15} /> {t('interview.ai_summary_not_available')}
      </div>
    </div>
  );
};
