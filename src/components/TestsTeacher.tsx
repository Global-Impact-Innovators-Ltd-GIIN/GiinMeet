// GiinMeet Online Tests — teacher and host tools (parity build, Wave A).
//
// Test dashboard (who started, finished, still writing, average
// score), live monitoring of each student's progress, extend time for
// one student while running, private message to a student during the
// test, reopen a test for a student who had a problem, manual grading
// with rubrics, integrity reports, and export (CSV and PDF via the
// hub). Test 39, pause the test for everyone, was NOT picked and is
// deliberately not built.

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, BarChart3, ChevronLeft, Clock, Download, Eye, FileText,
  Flag, MessageSquare, RotateCcw, Send, ShieldCheck, Timer, Users,
} from 'lucide-react';
import { t } from '../i18n';
import {
  gradeAttempt, integritySummary, newId, scorePercent, totalMarks,
} from '../utils/tests';
import type { TestAttempt, TestDef, TestMessage } from '../utils/tests';
import { syncToServer } from '../utils/testsStore';
import type { TestsData } from '../utils/testsStore';

interface Props {
  data: TestsData;
  setData: React.Dispatch<React.SetStateAction<TestsData>>;
  test: TestDef;
  onBack: () => void;
  onExportCsv: () => void;
  onExportPdf: () => void;
}

type Screen = 'dashboard' | 'monitor' | 'grade' | 'integrity';

const btnPrimary: React.CSSProperties = {
  height: '40px', padding: '0 1.1rem', borderRadius: '8px', border: 'none',
  background: 'var(--color-primary, #1a2a4a)', color: '#fff', fontWeight: 600,
  cursor: 'pointer', fontSize: '0.9rem',
};
const btnSecondary: React.CSSProperties = {
  height: '40px', padding: '0 1rem', borderRadius: '8px',
  border: '1px solid var(--hatch-widget-border, #ccc)', background: 'transparent',
  color: 'inherit', fontWeight: 600, cursor: 'pointer', fontSize: '0.9rem',
};
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '0.6rem 0.75rem', borderRadius: '8px',
  border: '1px solid var(--hatch-widget-border, #ccc)', background: 'transparent',
  color: 'inherit', fontSize: '0.95rem', boxSizing: 'border-box',
};
const cardStyle: React.CSSProperties = {
  border: '1px solid var(--hatch-widget-border, #ddd)', borderRadius: '12px',
  padding: '1rem', background: 'var(--hatch-widget-surface, transparent)',
};

export const TestsTeacher: React.FC<Props> = ({ data, setData, test, onBack, onExportCsv, onExportPdf }) => {
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
  const [extendMinutes, setExtendMinutes] = useState(10);
  const [messageText, setMessageText] = useState('');
  const [messageAttemptId, setMessageAttemptId] = useState<string | null>(null);
  const [manualScores, setManualScores] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState('');

  const attempts = useMemo(
    () => data.attempts.filter((a) => a.testId === test.id),
    [data.attempts, test.id],
  );
  const invited = data.invitations.filter((i) => i.testId === test.id).length;
  const started = attempts.length;
  const writing = attempts.filter((a) => a.status === 'in_progress').length;
  const finished = attempts.filter((a) => a.status !== 'in_progress');
  const graded = finished.filter((a) => a.totalScore !== null);
  const avg = graded.length > 0
    ? Math.round(graded.reduce((s, a) => s + scorePercent(a.totalScore || 0, totalMarks(a.paper)), 0) / graded.length)
    : 0;
  const flagsToReview = attempts.reduce((s, a) => s + a.flags.length, 0);
  const selected = attempts.find((a) => a.id === selectedAttemptId) || null;

  const updateAttempt = (next: TestAttempt) => {
    setData({ ...data, attempts: data.attempts.map((a) => (a.id === next.id ? next : a)) });
    void syncToServer('attempt-update', { attempt: { ...next, startPhoto: undefined } });
  };

  const extendTime = (att: TestAttempt) => {
    const mins = Number(extendMinutes) || 10;
    const endsAt = new Date(new Date(att.endsAt).getTime() + mins * 60 * 1000).toISOString();
    updateAttempt({ ...att, endsAt, extraTimeMinutes: att.extraTimeMinutes + mins });
    setNotice(t('tests.time_extended').replace('{v1}', att.candidateName).replace('{v2}', String(mins)));
  };

  const sendMessage = (att: TestAttempt) => {
    if (!messageText.trim()) return;
    const msg: TestMessage = {
      id: newId('msg'), testId: test.id, attemptId: att.id,
      fromHost: true, text: messageText.trim(), at: new Date().toISOString(),
    };
    setData({ ...data, messages: [...data.messages, msg] });
    setMessageText('');
    setMessageAttemptId(null);
    setNotice(t('tests.message_sent').replace('{v1}', att.candidateName));
  };

  const reopenAttempt = (att: TestAttempt) => {
    const endsAt = new Date(Date.now() + test.timeLimitMinutes * 60 * 1000).toISOString();
    updateAttempt({ ...att, status: 'in_progress', submittedAt: null, endsAt, totalScore: null, passed: null });
    setNotice(t('tests.reopened').replace('{v1}', att.candidateName));
  };

  const saveManualGrade = (att: TestAttempt) => {
    const g = gradeAttempt(att.paper, att.answers);
    let manualTotal = 0;
    for (const q of g.needsManual) {
      const given = manualScores[`${att.id}:${q.id}`];
      manualTotal += given === undefined ? 0 : Math.max(0, Math.min(q.marks, given));
    }
    const totalScore = g.autoScore + manualTotal;
    const passed = scorePercent(totalScore, g.possible) >= test.passMark;
    updateAttempt({ ...att, status: 'graded', manualScore: manualTotal, totalScore, passed });
    setNotice(t('tests.grade_saved').replace('{v1}', att.candidateName));
  };

  const releaseScore = (att: TestAttempt) => {
    updateAttempt({ ...att, released: true });
    setNotice(t('tests.score_released').replace('{v1}', att.candidateName));
  };

  const progressOf = (att: TestAttempt) => {
    const answered = att.paper.filter((q) => {
      const a = att.answers[q.id];
      return a !== undefined && a !== null && a !== '';
    }).length;
    return { answered, total: att.paper.length };
  };

  // ---------- grading ----------
  if (screen === 'grade' && selected) {
    const g = gradeAttempt(selected.paper, selected.answers);
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setScreen('dashboard')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_dashboard')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.mark_answers')} · {selected.candidateName}</h2>
        <p style={{ color: 'var(--text-muted)' }}>
          {t('tests.auto_score_line').replace('{v1}', String(g.autoScore)).replace('{v2}', String(g.possible))}
          {' · '}{t('tests.paper_id')}: {selected.paperId}
        </p>
        {notice && <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.75rem', borderRadius: '8px' }}>{notice}</p>}
        {g.needsManual.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.nothing_to_mark')}</p>}
        {g.needsManual.map((q) => {
          const key = `${selected.id}:${q.id}`;
          const val = manualScores[key];
          return (
            <div key={q.id} style={cardStyle}>
              <p style={{ marginTop: 0 }}><strong>{q.text}</strong> <small>({q.marks} {t('tests.marks_short')})</small></p>
              <p style={{ color: 'var(--text-muted)' }}>{t('tests.student_answer')}: {String((selected.answers[q.id] as { name?: string })?.name || selected.answers[q.id] || '')}</p>
              {q.rubric && <p><strong>{t('tests.rubric')}:</strong> {q.rubric}</p>}
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.3rem' }}>{t('tests.marks_awarded')}</label>
              <input style={{ ...inputStyle, maxWidth: '160px' }} type="number" min={0} max={q.marks}
                value={val === undefined ? '' : val}
                onChange={(e) => setManualScores((m) => ({ ...m, [key]: Number(e.target.value) || 0 }))} />
            </div>
          );
        })}
        {g.needsManual.length > 0 && (
          <button type="button" style={btnPrimary} onClick={() => saveManualGrade(selected)}>{t('tests.save_grade')}</button>
        )}
        {selected.totalScore !== null && !selected.released && (
          <button type="button" style={btnSecondary} onClick={() => releaseScore(selected)}>{t('tests.release_score')}</button>
        )}
        {selected.totalScore !== null && (
          <p>{t('tests.total_score_line').replace('{v1}', String(selected.totalScore)).replace('{v2}', String(g.possible))} · {selected.passed ? t('tests.passed') : t('tests.failed')}</p>
        )}
      </div>
    );
  }

  // ---------- integrity report ----------
  if (screen === 'integrity' && selected) {
    const sum = integritySummary(selected.flags);
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setScreen('dashboard')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_dashboard')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.integrity_report')} · {selected.candidateName}</h2>
        <div style={cardStyle}>
          <p style={{ marginTop: 0 }}>{t('tests.paper_id')}: <strong>{selected.paperId}</strong></p>
          <p style={{ color: 'var(--text-muted)' }}>{t('tests.paper_unique_note')}</p>
          <p>{t('tests.flags_summary').replace('{v1}', String(sum.high)).replace('{v2}', String(sum.medium)).replace('{v3}', String(sum.low))}</p>
          <p>{t('tests.time_away_total').replace('{v1}', String(selected.timeAwaySeconds))}</p>
          <p>{t('tests.face_check')}: {selected.faceCheckNote}</p>
          {selected.startPhoto && <img src={selected.startPhoto} alt={t('tests.start_photo_alt')} style={{ width: '180px', borderRadius: '8px' }} />}
        </div>
        {selected.flags.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.no_flags')}</p>}
        {selected.flags.map((f) => (
          <div key={f.id} style={{ ...cardStyle, borderLeft: `4px solid ${f.severity === 'high' ? '#b00020' : f.severity === 'medium' ? '#8a6d00' : '#888'}` }}>
            <p style={{ margin: '0.25rem 0' }}><strong>{f.severity.toUpperCase()}</strong> · {t('tests.flag_' + f.kind)} · {new Date(f.at).toLocaleTimeString()}</p>
            <p style={{ margin: '0.25rem 0', color: 'var(--text-muted)' }}>{f.detail}{f.awaySeconds ? ` · ${t('tests.away_for').replace('{v1}', String(f.awaySeconds))}` : ''}</p>
          </div>
        ))}
        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('tests.integrity_honest_note')}</p>
      </div>
    );
  }

  // ---------- live monitoring ----------
  if (screen === 'monitor') {
    const live = attempts.filter((a) => a.status === 'in_progress');
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setScreen('dashboard')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_dashboard')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.live_monitoring')}</h2>
        <p style={{ color: 'var(--text-muted)' }}>{t('tests.monitor_help')}</p>
        {notice && <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.75rem', borderRadius: '8px' }}>{notice}</p>}
        {live.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.no_live_writers')}</p>}
        {live.map((att) => {
          const p = progressOf(att);
          const leftMin = Math.max(0, Math.round((new Date(att.endsAt).getTime() - Date.now()) / 60000));
          return (
            <div key={att.id} style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div>
                  <strong>{att.candidateName}</strong> · {att.candidateEmail} · {att.paperId}
                  <div style={{ color: 'var(--text-muted)' }}>
                    {p.answered}/{p.total} {t('tests.answered')} · <Clock size={14} style={{ verticalAlign: '-2px' }} /> {leftMin} {t('tests.minutes_left')} · <Flag size={14} style={{ verticalAlign: '-2px' }} /> {att.flags.length} {t('tests.flags_short')}
                    {att.paymentStatus !== 'free' ? ` · ${t('tests.payment_' + att.paymentStatus)}` : ''}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.75rem', alignItems: 'center' }}>
                <input style={{ ...inputStyle, width: '90px' }} type="number" min={1} value={extendMinutes} onChange={(e) => setExtendMinutes(Number(e.target.value) || 10)} aria-label={t('tests.extend_minutes')} />
                <button type="button" style={btnSecondary} onClick={() => extendTime(att)}><Timer size={14} /> {t('tests.extend_time')}</button>
                <button type="button" style={btnSecondary} onClick={() => setMessageAttemptId(messageAttemptId === att.id ? null : att.id)}><MessageSquare size={14} /> {t('tests.message_student')}</button>
                <button type="button" style={btnSecondary} onClick={() => { setSelectedAttemptId(att.id); setScreen('integrity'); }}><Eye size={14} /> {t('tests.integrity_report')}</button>
              </div>
              {messageAttemptId === att.id && (
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                  <input style={inputStyle} value={messageText} onChange={(e) => setMessageText(e.target.value)} placeholder={t('tests.private_message_placeholder')} />
                  <button type="button" style={btnPrimary} onClick={() => sendMessage(att)}><Send size={16} /></button>
                </div>
              )}
            </div>
          );
        })}
        <h3>{t('tests.finished_students')}</h3>
        {finished.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.no_finished_yet')}</p>}
        {finished.map((att) => {
          const g = gradeAttempt(att.paper, att.answers);
          const earned = (att.totalScore ?? g.autoScore) || 0;
          return (
            <div key={att.id} style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span>
                <strong>{att.candidateName}</strong> · {scorePercent(earned, g.possible)}% · {att.paperId} · {t('tests.flags_short')}: {att.flags.length}
              </span>
              <span style={{ display: 'flex', gap: '0.4rem' }}>
                <button type="button" style={btnSecondary} onClick={() => reopenAttempt(att)}><RotateCcw size={14} /> {t('tests.reopen')}</button>
                <button type="button" style={btnSecondary} onClick={() => { setSelectedAttemptId(att.id); setScreen('grade'); }}>{t('tests.mark_answers')}</button>
                <button type="button" style={btnSecondary} onClick={() => { setSelectedAttemptId(att.id); setScreen('integrity'); }}>{t('tests.integrity_report')}</button>
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  // ---------- dashboard ----------
  return (
    <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={onBack}>
        <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_tests')}
      </button>
      <h2 style={{ margin: 0 }}>{t('tests.dashboard')} · {test.title}</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.75rem' }}>
        {([
          [invited, 'tests.invited_count'],
          [started, 'tests.started_count'],
          [writing, 'tests.still_writing'],
          [finished.length, 'tests.finished_count'],
          [`${avg}%`, 'tests.average_score'],
          [flagsToReview, 'tests.flags_to_review'],
        ] as [number | string, string][]).map(([value, labelKey]) => (
          <div key={labelKey} style={cardStyle}>
            <div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{value}</div>
            <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t(labelKey)}</div>
          </div>
        ))}
      </div>
      {notice && <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.75rem', borderRadius: '8px' }}>{notice}</p>}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button type="button" style={btnPrimary} onClick={() => setScreen('monitor')}><Eye size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.live_monitoring')}</button>
        <button type="button" style={btnSecondary} onClick={onExportCsv}><Download size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.export_csv')}</button>
        <button type="button" style={btnSecondary} onClick={onExportPdf}><FileText size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.export_pdf')}</button>
      </div>
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}><BarChart3 size={18} style={{ verticalAlign: '-3px' }} /> {t('tests.grade_per_section')}</h3>
        {finished.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.no_finished_yet')}</p>}
        {(() => {
          const agg: Record<string, { earned: number; possible: number; n: number }> = {};
          finished.forEach((a) => {
            Object.entries(a.sectionScores).forEach(([sec, s]) => {
              if (!agg[sec]) agg[sec] = { earned: 0, possible: 0, n: 0 };
              agg[sec].earned += s.earned;
              agg[sec].possible += s.possible;
              agg[sec].n += 1;
            });
          });
          return Object.entries(agg).map(([sec, s]) => (
            <p key={sec} style={{ margin: '0.25rem 0' }}>
              {sec}: {s.possible > 0 ? scorePercent(s.earned, s.possible) : 0}% {t('tests.average')} ({s.n} {t('tests.candidates_short')})
            </p>
          ));
        })()}
      </div>
      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}><Users size={18} style={{ verticalAlign: '-3px' }} /> {t('tests.all_attempts')}</h3>
        {attempts.length === 0 && <p style={{ color: 'var(--text-muted)' }}>{t('tests.no_attempts_yet')}</p>}
        {attempts.map((att) => {
          const g = gradeAttempt(att.paper, att.answers);
          const earned = (att.totalScore ?? g.autoScore) || 0;
          const p = progressOf(att);
          return (
            <div key={att.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', padding: '0.5rem 0', borderTop: '1px solid var(--hatch-widget-border, #eee)' }}>
              <span>
                <strong>{att.candidateName}</strong> · {att.status === 'in_progress' ? `${t('tests.still_writing')} (${p.answered}/${p.total})` : `${scorePercent(earned, g.possible)}% · ${att.passed === null ? t('tests.not_graded') : att.passed ? t('tests.passed') : t('tests.failed')}`}
                {' · '}{att.paperId}
                {att.flags.length > 0 && <span> · <AlertTriangle size={14} style={{ verticalAlign: '-2px' }} /> {att.flags.length}</span>}
              </span>
              <span style={{ display: 'flex', gap: '0.4rem' }}>
                {att.status !== 'in_progress' && (
                  <>
                    <button type="button" style={btnSecondary} onClick={() => { setSelectedAttemptId(att.id); setScreen('grade'); }}>{t('tests.mark_answers')}</button>
                    <button type="button" style={btnSecondary} onClick={() => reopenAttempt(att)}><RotateCcw size={14} /> {t('tests.reopen')}</button>
                  </>
                )}
                <button type="button" style={btnSecondary} onClick={() => { setSelectedAttemptId(att.id); setScreen('integrity'); }}><ShieldCheck size={14} /> {t('tests.integrity_report')}</button>
              </span>
            </div>
          );
        })}
      </div>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('tests.no_pause_note')}</p>
    </div>
  );
};
