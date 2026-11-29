// Parity Wave D, New 33: set an assignment in four steps.
// Step 1 basics, step 2 rubric builder (per-criterion marks, auto
// total), step 3 advanced settings, step 4 review and publish to the
// class chat. Matches prototype scr-assign-create, scr-assign-rubric,
// scr-assign-advanced and scr-assign-review.
import React, { useState } from 'react';
import { ChevronLeft, Plus, Trash2 } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import { loadAssignments, newId, rubricTotal, saveAssignments, type Assignment, type RubricCriterion } from '../utils/learningStore';

interface AssignmentCreateFlowProps {
  classes: string[];
  onCancel: () => void;
  onCreated: (assignment: Assignment) => void;
}

const emptyAssignment = (): Assignment => ({
  id: newId(), title: '', instructions: '', className: '', lessonId: '', dueAt: '',
  rubric: [], handInFormat: 'any', attempts: 'once', markRelease: 'as-marked',
  allowLate: true, latePenalty: '10-day', similarityCheck: false, anonymousMarking: false,
  groupWork: false, reminders: true, maxFileMb: 25,
  createdAt: new Date().toISOString(), serverSaved: false,
});

export const AssignmentCreateFlow: React.FC<AssignmentCreateFlowProps> = ({ classes, onCancel, onCreated }) => {
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<Assignment>(emptyAssignment);
  const [criterionLabel, setCriterionLabel] = useState('');
  const [criterionMarks, setCriterionMarks] = useState('5');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (patch: Partial<Assignment>) => setDraft((d) => ({ ...d, ...patch }));
  const total = rubricTotal(draft.rubric);

  const addCriterion = () => {
    if (!criterionLabel.trim()) return;
    const marks = Math.max(0, parseInt(criterionMarks, 10) || 0);
    const c: RubricCriterion = { id: newId(), label: criterionLabel.trim(), marks };
    set({ rubric: [...draft.rubric, c] });
    setCriterionLabel('');
    setCriterionMarks('5');
  };

  const publish = async () => {
    if (!draft.title.trim()) { setError(t('assign.title_needed')); setStep(1); return; }
    setSaving(true);
    setError('');
    const assignment: Assignment = { ...draft, title: draft.title.trim() };
    const res: any = await giinApi.createAssignment(assignment);
    const all = loadAssignments();
    if (res?.ok && res.assignment) {
      assignment.serverSaved = true;
      saveAssignments([res.assignment, ...all]);
    } else {
      assignment.serverSaved = false;
      saveAssignments([assignment, ...all]);
    }
    setSaving(false);
    onCreated(assignment);
  };

  const stepLabel = step === 1 ? t('assign.step_basics') : step === 2 ? t('assign.step_rubric') : step === 3 ? t('assign.step_advanced') : t('assign.step_review');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.6rem' }} onClick={step === 1 ? onCancel : () => setStep(step - 1)}>
          <ChevronLeft size={15} /> {t('common.back')}
        </button>
        <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('assign.set_assignment')}</h2>
      </div>
      <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('assign.step_of', { v1: String(step), v2: '4' })}: {stepLabel}</p>

      {step === 1 && (
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.title_label')}</label>
          <input className="premium-input" value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('assign.title_placeholder')} />
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.instructions')}</label>
          <textarea className="premium-input" value={draft.instructions} onChange={(e) => set({ instructions: e.target.value })} rows={4} placeholder={t('assign.instructions_placeholder')} />
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.class_label')}</label>
          <select className="premium-input" value={draft.className} onChange={(e) => set({ className: e.target.value })}>
            <option value="">{t('lessons.pick_class')}</option>
            {classes.map((c) => (<option key={c} value={c}>{c}</option>))}
            <option value="S4 Networking">S4 Networking</option>
            <option value="S5 Networking">S5 Networking</option>
            <option value="S6 Networking">S6 Networking</option>
          </select>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.due_label')}</label>
          <input type="datetime-local" className="premium-input" value={draft.dueAt} onChange={(e) => set({ dueAt: e.target.value })} />
          <button type="button" className="premium-btn premium-btn-primary" disabled={!draft.title.trim()} onClick={() => setStep(2)}>{t('common.continue')}</button>
        </div>
      )}

      {step === 2 && (
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('assign.rubric_hint')}</p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input className="premium-input" value={criterionLabel} onChange={(e) => setCriterionLabel(e.target.value)} placeholder={t('assign.criterion_placeholder')} style={{ flex: '1 1 200px' }} />
            <input className="premium-input" value={criterionMarks} onChange={(e) => setCriterionMarks(e.target.value)} placeholder="5" inputMode="numeric" style={{ width: '90px' }} aria-label={t('assign.criterion_marks')} />
            <button type="button" className="premium-btn premium-btn-secondary" disabled={!criterionLabel.trim()} onClick={addCriterion}><Plus size={14} /> {t('assign.add_criterion')}</button>
          </div>
          {draft.rubric.map((c) => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
              <span style={{ flex: 1 }}>{c.label}</span>
              <input className="premium-input" type="number" min={0} value={String(c.marks)} onChange={(e) => set({ rubric: draft.rubric.map((x) => (x.id === c.id ? { ...x, marks: Math.max(0, parseInt(e.target.value, 10) || 0) } : x)) })} style={{ width: '80px', padding: '0.3rem 0.5rem' }} aria-label={t('assign.criterion_marks')} />
              <button type="button" aria-label={t('common.remove')} className="premium-btn premium-btn-secondary" style={{ padding: '0.3rem 0.5rem' }} onClick={() => set({ rubric: draft.rubric.filter((x) => x.id !== c.id) })}><Trash2 size={13} /></button>
            </div>
          ))}
          <p style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0 }}>{t('assign.total_marks', { v1: String(total) })}</p>
          <button type="button" className="premium-btn premium-btn-primary" onClick={() => setStep(3)}>{t('common.continue')}</button>
        </div>
      )}

      {step === 3 && (
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('assign.advanced_hint')}</p>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.hand_in_format_label')}</label>
          <select className="premium-input" value={draft.handInFormat} onChange={(e) => set({ handInFormat: e.target.value as Assignment['handInFormat'] })}>
            <option value="any">{t('assign.format_any')}</option>
            <option value="files">{t('assign.format_files')}</option>
            <option value="photos">{t('assign.format_photos')}</option>
            <option value="text">{t('assign.format_text')}</option>
          </select>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.attempts_label2')}</label>
          <select className="premium-input" value={draft.attempts} onChange={(e) => set({ attempts: e.target.value as Assignment['attempts'] })}>
            <option value="once">{t('assign.attempts_once')}</option>
            <option value="twice">{t('assign.attempts_twice')}</option>
            <option value="unlimited">{t('assign.attempts_unlimited')}</option>
          </select>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.mark_release_label')}</label>
          <select className="premium-input" value={draft.markRelease} onChange={(e) => set({ markRelease: e.target.value as Assignment['markRelease'] })}>
            <option value="as-marked">{t('assign.release_as_marked')}</option>
            <option value="after-all">{t('assign.release_after_all')}</option>
            <option value="manual">{t('assign.release_manual')}</option>
          </select>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.late_penalty_label')}</label>
          <select className="premium-input" value={draft.latePenalty} onChange={(e) => set({ latePenalty: e.target.value as Assignment['latePenalty'] })}>
            <option value="none">{t('assign.penalty_none')}</option>
            <option value="10-day">{t('assign.penalty_10')}</option>
            <option value="25-day">{t('assign.penalty_25')}</option>
            <option value="half-cap">{t('assign.penalty_half')}</option>
          </select>
          {([
            ['allowLate', t('assign.allow_late')],
            ['similarityCheck', t('assign.similarity_check')],
            ['anonymousMarking', t('assign.anonymous_marking')],
            ['groupWork', t('assign.group_work')],
            ['reminders', t('assign.reminders')],
          ] as ['allowLate' | 'similarityCheck' | 'anonymousMarking' | 'groupWork' | 'reminders', string][]).map(([key, label]) => (
            <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
              <input type="checkbox" checked={draft[key]} onChange={(e) => set({ [key]: e.target.checked } as Partial<Assignment>)} /> {label}
            </label>
          ))}
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('assign.max_file_label')}</label>
          <select className="premium-input" value={String(draft.maxFileMb)} onChange={(e) => set({ maxFileMb: parseInt(e.target.value, 10) || 25 })}>
            {[10, 25, 50, 100].map((m) => (<option key={m} value={String(m)}>{m} MB</option>))}
          </select>
          <button type="button" className="premium-btn premium-btn-primary" onClick={() => setStep(4)}>{t('common.continue')}</button>
        </div>
      )}

      {step === 4 && (
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0 }}>{draft.title || t('assign.untitled')}</p>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0, whiteSpace: 'pre-wrap' }}>{draft.instructions}</p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
            {draft.className || t('lessons.no_class')} {draft.dueAt ? `, ${t('assign.due')} ${draft.dueAt}` : ''} {`, ${t('assign.total_marks', { v1: String(total) })}`}
          </p>
          <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0.5rem 0 0' }}>{t('assign.rubric_title', { v1: String(total) })}</h3>
          {draft.rubric.map((c) => (
            <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', padding: '0.25rem 0' }}>
              <span>{c.label}</span><span style={{ fontWeight: 700 }}>{c.marks}</span>
            </div>
          ))}
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
            {t('assign.hand_in_format', { v1: draft.handInFormat })} {t('assign.attempts_label', { v1: draft.attempts })} {t('assign.max_file', { v1: String(draft.maxFileMb) })}
          </p>
          {error && <p role="alert" style={{ fontSize: '0.85rem', color: '#FCA5A5', margin: 0 }}>{error}</p>}
          <button type="button" className="premium-btn premium-btn-primary" disabled={saving} onClick={() => void publish()}>
            {saving ? t('common.loading') : t('assign.publish_to_chat')}
          </button>
        </div>
      )}
    </div>
  );
};
