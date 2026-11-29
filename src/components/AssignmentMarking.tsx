// Parity Wave D, New 33: marking screen.
// Scores one submission row by row against the rubric the teacher
// built, with feedback. Total is automatic and capped at each
// criterion's marks. Matches prototype scr-assign-mark.
import React, { useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import { rubricTotal, type Assignment, type AssignmentSubmission, type SubmissionScore } from '../utils/learningStore';

interface AssignmentMarkingProps {
  assignment: Assignment;
  submission: AssignmentSubmission;
  onBack: () => void;
  onSaved: (submission: AssignmentSubmission) => void;
}

export const AssignmentMarking: React.FC<AssignmentMarkingProps> = ({ assignment, submission, onBack, onSaved }) => {
  const total = rubricTotal(assignment.rubric);
  const [scores, setScores] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    assignment.rubric.forEach((c) => { initial[c.id] = 0; });
    if (submission.score !== null && assignment.rubric.length > 0) {
      // A saved total with no per-row breakdown spreads evenly; the
      // teacher can still fix each row before saving again.
      const each = Math.floor(submission.score / assignment.rubric.length);
      assignment.rubric.forEach((c, i) => { initial[c.id] = i === 0 ? submission.score as number - each * (assignment.rubric.length - 1) : each; });
    }
    return initial;
  });
  const [feedback, setFeedback] = useState(submission.feedback || '');
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');

  const given = useMemo(() => Object.values(scores).reduce((s, v) => s + (Number(v) || 0), 0), [scores]);

  const setScore = (criterionId: string, max: number, raw: string) => {
    const n = parseInt(raw, 10);
    const clamped = Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
    setScores((prev) => ({ ...prev, [criterionId]: clamped }));
  };

  const save = async () => {
    setSaving(true);
    const rows: SubmissionScore[] = assignment.rubric.map((c) => ({ criterionId: c.id, marks: scores[c.id] || 0 }));
    const updated: AssignmentSubmission = { ...submission, score: given, feedback: feedback.trim() };
    const res: any = await giinApi.markSubmission(updated.id, assignment.id, rows, feedback.trim(), given);
    setSaving(false);
    setNote(res?.ok ? t('assign.mark_saved_server') : t('assign.mark_saved_device'));
    onSaved(updated);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.6rem' }} onClick={onBack}>
          <ChevronLeft size={15} /> {t('common.back')}
        </button>
        <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('assign.marking_title')}</h2>
      </div>
      <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
        <p style={{ fontSize: '1rem', fontWeight: 700, margin: '0 0 0.25rem' }}>{assignment.anonymousMarking ? t('assign.anonymous_student') : submission.studentName}</p>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
          {submission.format} {submission.pages ? `, ${submission.pages}` : ''} {submission.fileName ? `, ${submission.fileName}` : ''} {submission.late ? `, ${t('assign.late')}` : ''}
        </p>
        <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '1rem 0 0.5rem' }}>{t('assign.their_work')}</h3>
        <p style={{ fontSize: '0.9rem', lineHeight: 1.6, margin: 0, whiteSpace: 'pre-wrap' }}>{submission.text}</p>
      </div>
      <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
        <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('assign.score_rows')}</h3>
        {assignment.rubric.length === 0 ? (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('assign.no_rubric')}</p>
        ) : (
          assignment.rubric.map((c) => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.5rem 0', borderBottom: '1px solid var(--border-color)' }}>
              <span style={{ flex: 1, fontSize: '0.9rem' }}>{c.label}</span>
              <input
                className="premium-input" type="number" min={0} max={c.marks} value={String(scores[c.id] || 0)}
                onChange={(e) => setScore(c.id, c.marks, e.target.value)}
                aria-label={`${c.label}, ${t('assign.marks')}`} style={{ width: '80px', padding: '0.3rem 0.5rem' }}
              />
              <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)', minWidth: '44px', textAlign: 'right' }}>/ {c.marks}</span>
            </div>
          ))
        )}
        <p style={{ fontSize: '1rem', fontWeight: 700, margin: '0.75rem 0 0' }}>{t('assign.total_marks', { v1: `${given} / ${total}` })}</p>
      </div>
      <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
        <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.feedback_label')}</label>
        <textarea className="premium-input" value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={3} placeholder={t('assign.feedback_placeholder')} />
        <button type="button" className="premium-btn premium-btn-primary" disabled={saving} onClick={() => void save()}>
          {saving ? t('common.loading') : t('assign.save_mark')}
        </button>
        {note && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{note}</p>}
      </div>
    </div>
  );
};
