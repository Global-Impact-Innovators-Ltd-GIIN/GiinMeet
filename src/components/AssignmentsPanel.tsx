// Parity Wave D, New 33: Assignments inside a class chat.
// Set it, collect it, mark it. The list lives in the class chat (via
// Teams and Chats) and in the lesson library. Students submit from the
// assignment screen and the teacher marks there. Server copy via
// giinApi when giinmeet_parity_learning.sql has run; until then the
// panel says so plainly and uses the on-device copy.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ClipboardList, Plus } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import {
  fmtDue, loadAssignments, loadSubmissions, newId, rubricTotal, saveSubmissions,
  type Assignment, type AssignmentSubmission,
} from '../utils/learningStore';
import { AssignmentCreateFlow } from './AssignmentCreateFlow';
import { AssignmentMarking } from './AssignmentMarking';

interface AssignmentsPanelProps {
  initialClass?: string;
  teamId?: string;
  onClose?: () => void;
  onBackToLessons?: () => void;
}

export const AssignmentsPanel: React.FC<AssignmentsPanelProps> = ({ initialClass, onClose, onBackToLessons }) => {
  const [assignments, setAssignments] = useState<Assignment[]>(() => loadAssignments());
  const [submissions, setSubmissions] = useState<AssignmentSubmission[]>(() => loadSubmissions());
  const [serverState, setServerState] = useState<'unknown' | 'ok' | 'not-configured' | 'no-session'>('unknown');
  const [classFilter, setClassFilter] = useState(initialClass || '');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [submitName, setSubmitName] = useState('');
  const [submitText, setSubmitText] = useState('');
  const [submitFormat, setSubmitFormat] = useState('Files');
  const [submitNote, setSubmitNote] = useState('');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res: any = await giinApi.listAssignments();
      if (cancelled) return;
      if (res?.ok && Array.isArray(res.assignments)) {
        setServerState('ok');
        if (res.assignments.length > 0) setAssignments(res.assignments);
      } else if (res?.error === 'NOT_CONFIGURED' || res?.reason === 'NOT_CONFIGURED') {
        setServerState('not-configured');
      } else if (res?.reason === 'NO_SESSION') {
        setServerState('no-session');
      } else {
        setServerState('not-configured');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const classes = useMemo(() => {
    const set = new Set<string>();
    assignments.forEach((a) => { if (a.className) set.add(a.className); });
    return [...set].sort();
  }, [assignments]);

  const visible = useMemo(() => assignments.filter((a) => !classFilter || a.className === classFilter), [assignments, classFilter]);
  const open = openId ? assignments.find((a) => a.id === openId) || null : null;
  const openSubmissions = open ? submissions.filter((s) => s.assignmentId === open.id) : [];
  const markingSubmission = markingId ? submissions.find((s) => s.id === markingId) || null : null;

  const handleSubmit = async () => {
    if (!open || !submitName.trim() || !submitText.trim()) return;
    const sub: AssignmentSubmission = {
      id: newId(), assignmentId: open.id, studentName: submitName.trim(), submittedAt: new Date().toISOString(),
      format: submitFormat, pages: '', text: submitText.trim(), fileName: '', late: false, score: null, feedback: '',
    };
    const res: any = await giinApi.submitAssignment(sub);
    const all = [...loadSubmissions(), sub];
    saveSubmissions(all);
    setSubmissions(all);
    setSubmitText('');
    setSubmitNote(res?.ok ? t('assign.submitted_server') : t('assign.submitted_device'));
  };

  if (showCreate) {
    return (
      <AssignmentCreateFlow
        classes={classes}
        onCancel={() => setShowCreate(false)}
        onCreated={(a) => { setAssignments(loadAssignments()); setShowCreate(false); setOpenId(a.id); }}
      />
    );
  }

  if (markingSubmission && open) {
    return (
      <AssignmentMarking
        assignment={open}
        submission={markingSubmission}
        onBack={() => setMarkingId(null)}
        onSaved={(updated) => {
          const all = loadSubmissions().map((s) => (s.id === updated.id ? updated : s));
          saveSubmissions(all);
          setSubmissions(all);
          setMarkingId(null);
        }}
      />
    );
  }

  if (open) {
    const total = rubricTotal(open.rubric);
    const handedIn = openSubmissions.length;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.6rem' }} onClick={() => setOpenId(null)}>
            <ChevronLeft size={15} /> {t('common.back')}
          </button>
          <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{open.title}</h2>
          {onClose && (
            <button type="button" className="premium-btn premium-btn-secondary" style={{ marginLeft: 'auto', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={onClose}>{t('common.close')}</button>
          )}
        </div>
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>
          {open.className} {open.dueAt ? `, ${t('assign.due')} ${fmtDue(open.dueAt)}` : `, ${t('assign.no_due')}`} {`, ${handedIn} ${t('assign.handed_in')}`}
        </p>
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
          <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('assign.instructions')}</h3>
          <p style={{ fontSize: '0.9rem', lineHeight: 1.6, margin: 0, whiteSpace: 'pre-wrap' }}>{open.instructions}</p>
        </div>
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
          <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('assign.rubric_title', { v1: String(total) })}</h3>
          {open.rubric.length === 0 ? (
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('assign.no_rubric')}</p>
          ) : (
            open.rubric.map((c) => (
              <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', padding: '0.4rem 0', fontSize: '0.9rem', borderBottom: '1px solid var(--border-color)' }}>
                <span>{c.label}</span><span style={{ fontWeight: 700 }}>{c.marks}</span>
              </div>
            ))
          )}
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.75rem 0 0' }}>
            {t('assign.hand_in_format', { v1: open.handInFormat })} {t('assign.attempts_label', { v1: open.attempts })} {t('assign.max_file', { v1: String(open.maxFileMb) })}
            {open.allowLate ? ` ${t('assign.late_allowed')}` : ` ${t('assign.late_not_allowed')}`}
            {open.similarityCheck ? ` ${t('assign.similarity_on')}` : ''}
            {open.anonymousMarking ? ` ${t('assign.anonymous_on')}` : ''}
            {open.groupWork ? ` ${t('assign.group_on')}` : ''}
          </p>
        </div>
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
          <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('assign.submissions')}</h3>
          {openSubmissions.length === 0 ? (
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('assign.no_submissions')}</p>
          ) : (
            openSubmissions.map((s) => (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.6rem 0', borderBottom: '1px solid var(--border-color)' }}>
                <span style={{ flex: '1 1 180px', minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: '0.9rem', fontWeight: 700 }}>{open.anonymousMarking ? t('assign.anonymous_student') : s.studentName}</span>
                  <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{s.format} {s.pages ? `, ${s.pages}` : ''} {s.late ? `, ${t('assign.late')}` : ''}</span>
                </span>
                <span style={{ fontSize: '0.9rem', fontWeight: 700 }}>{s.score === null ? t('assign.not_marked') : `${s.score} / ${total}`}</span>
                <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => setMarkingId(s.id)}>
                  {s.score === null ? t('assign.mark') : t('assign.review_mark')}
                </button>
              </div>
            ))
          )}
        </div>
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('assign.hand_in')}</h3>
          <input className="premium-input" value={submitName} onChange={(e) => setSubmitName(e.target.value)} placeholder={t('assign.your_name')} />
          <select className="premium-input" value={submitFormat} onChange={(e) => setSubmitFormat(e.target.value)}>
            <option value="Files">{t('assign.format_files')}</option>
            <option value="Photos">{t('assign.format_photos')}</option>
            <option value="Text">{t('assign.format_text')}</option>
          </select>
          <textarea className="premium-input" value={submitText} onChange={(e) => setSubmitText(e.target.value)} rows={3} placeholder={t('assign.hand_in_placeholder')} />
          <button type="button" className="premium-btn premium-btn-primary" disabled={!submitName.trim() || !submitText.trim()} onClick={() => void handleSubmit()}>
            {t('assign.hand_in_button')}
          </button>
          {submitNote && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{submitNote}</p>}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px' }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <ClipboardList size={20} color="var(--color-accent)" />
          <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('assign.title')}</h2>
          {onBackToLessons && (
            <button type="button" className="premium-btn premium-btn-secondary" style={{ marginLeft: 'auto', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={onBackToLessons}>{t('lessons.title')}</button>
          )}
          {onClose && !onBackToLessons && (
            <button type="button" className="premium-btn premium-btn-secondary" style={{ marginLeft: 'auto', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={onClose}>{t('common.close')}</button>
          )}
        </div>
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: '0.5rem 0 0', lineHeight: 1.5 }}>{t('assign.hint')}</p>
        {serverState === 'not-configured' && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('assign.server_not_configured')}</p>
        )}
      </div>
      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} aria-label={t('lessons.filter_class')} className="premium-input" style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem', maxWidth: '220px' }}>
          <option value="">{t('lessons.all_classes')}</option>
          {classes.map((c) => (<option key={c} value={c}>{c}</option>))}
        </select>
        <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setShowCreate(true)}>
          <Plus size={15} /> {t('assign.set_assignment')}
        </button>
      </div>
      {visible.length === 0 ? (
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('assign.no_assignments')}</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {visible.map((a) => {
            const handedIn = submissions.filter((s) => s.assignmentId === a.id).length;
            const marked = submissions.filter((s) => s.assignmentId === a.id && s.score !== null).length;
            return (
              <button key={a.id} type="button" onClick={() => setOpenId(a.id)} className="glass-panel" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '1rem 1.25rem', textAlign: 'left', cursor: 'pointer', width: '100%' }}>
                <ClipboardList size={18} color="var(--color-accent)" />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700 }}>{a.title}</span>
                  <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {a.className} {a.dueAt ? `, ${t('assign.due')} ${fmtDue(a.dueAt)}` : ''} {`, ${handedIn} ${t('assign.handed_in')}`} {marked > 0 ? `, ${marked} ${t('assign.marked')}` : ''}
                  </span>
                </span>
                <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>{rubricTotal(a.rubric)} {t('assign.marks')}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
