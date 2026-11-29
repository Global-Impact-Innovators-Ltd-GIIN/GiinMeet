// Parity Wave D, New 32: publish a lesson in three steps.
// Step 1 basics, step 2 content (video, slides, files), step 3
// settings and review. Settings cover release timing, prerequisite,
// completion rule, end quiz with pass mark, captions language,
// downloads and certificate, matching prototype scr-lesson-add3.
import React, { useState } from 'react';
import { ChevronLeft, Plus, Trash2 } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import { loadLessons, newId, saveLessons, type Lesson, type LessonQuizQuestion, type LessonSlide } from '../utils/learningStore';

interface LessonCreateFlowProps {
  classes: string[];
  lessons: Lesson[];
  onCancel: () => void;
  onCreated: (lesson: Lesson) => void;
}

const emptyLesson = (): Lesson => ({
  id: newId(), title: '', description: '', className: '', subject: '', kind: 'slides',
  videoUrl: '', videoMinutes: 0, slides: [], notes: '', files: [],
  release: 'now', releaseAt: '', prerequisiteId: '', completionRule: 'open-all',
  quiz: [], passMark: 60, captionsLanguage: 'auto', allowDownloads: true,
  certificateOnComplete: false, allowQuestions: true,
  createdAt: new Date().toISOString(), serverSaved: false,
});

export const LessonCreateFlow: React.FC<LessonCreateFlowProps> = ({ classes, lessons, onCancel, onCreated }) => {
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<Lesson>(emptyLesson);
  const [slideTitle, setSlideTitle] = useState('');
  const [slideBody, setSlideBody] = useState('');
  const [videoMinutesText, setVideoMinutesText] = useState('');
  const [fileName, setFileName] = useState('');
  const [quizQuestion, setQuizQuestion] = useState('');
  const [quizAnswer, setQuizAnswer] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState('');

  const set = (patch: Partial<Lesson>) => setDraft((d) => ({ ...d, ...patch }));

  const addSlide = () => {
    if (!slideTitle.trim()) { setError(t('lessons.slide_title_needed')); return; }
    const slide: LessonSlide = { id: newId(), title: slideTitle.trim(), body: slideBody.trim() };
    set({ slides: [...draft.slides, slide] });
    setSlideTitle('');
    setSlideBody('');
    setError('');
  };

  const addQuizQuestion = () => {
    if (!quizQuestion.trim()) return;
    const q: LessonQuizQuestion = { id: newId(), question: quizQuestion.trim(), answer: quizAnswer.trim() };
    set({ quiz: [...draft.quiz, q] });
    setQuizQuestion('');
    setQuizAnswer('');
  };

  const publish = async () => {
    if (!draft.title.trim()) { setError(t('lessons.title_needed')); setStep(1); return; }
    setSaving(true);
    setError('');
    const lesson: Lesson = { ...draft, title: draft.title.trim(), kind: draft.videoUrl || draft.videoMinutes > 0 ? (draft.slides.length > 0 ? 'mixed' : 'video') : 'slides' };
    const res: any = await giinApi.createLesson(lesson);
    const all = loadLessons();
    if (res?.ok && res.lesson) {
      lesson.serverSaved = true;
      saveLessons([res.lesson, ...all]);
      setSavedNote(t('lessons.published_server'));
    } else {
      lesson.serverSaved = false;
      saveLessons([lesson, ...all]);
      setSavedNote(t('lessons.published_device'));
    }
    setSaving(false);
    onCreated(lesson);
  };

  const stepLabel = step === 1 ? t('lessons.step_basics') : step === 2 ? t('lessons.step_content') : t('lessons.step_settings');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.6rem' }} onClick={step === 1 ? onCancel : () => setStep(step - 1)}>
          <ChevronLeft size={15} /> {t('common.back')}
        </button>
        <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('lessons.add')}</h2>
      </div>
      <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('lessons.step_of', { v1: String(step), v2: '3' })}: {stepLabel}</p>

      {step === 1 && (
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.title_label')}</label>
          <input className="premium-input" value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('lessons.title_placeholder')} />
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.class_label')}</label>
          <select className="premium-input" value={draft.className} onChange={(e) => set({ className: e.target.value })}>
            <option value="">{t('lessons.pick_class')}</option>
            {classes.map((c) => (<option key={c} value={c}>{c}</option>))}
            <option value="S4 Networking">S4 Networking</option>
            <option value="S5 Networking">S5 Networking</option>
            <option value="S6 Networking">S6 Networking</option>
          </select>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.subject_label')}</label>
          <input className="premium-input" value={draft.subject} onChange={(e) => set({ subject: e.target.value })} placeholder={t('lessons.subject_placeholder')} />
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.covers_label')}</label>
          <textarea className="premium-input" value={draft.description} onChange={(e) => set({ description: e.target.value })} rows={3} placeholder={t('lessons.covers_placeholder')} />
          <button type="button" className="premium-btn premium-btn-primary" disabled={!draft.title.trim()} onClick={() => setStep(2)}>{t('common.continue')}</button>
        </div>
      )}

      {step === 2 && (
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('lessons.content_hint')}</p>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.video_url')}</label>
          <input className="premium-input" value={draft.videoUrl} onChange={(e) => set({ videoUrl: e.target.value })} placeholder="https://" inputMode="url" />
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.video_minutes')}</label>
          <input className="premium-input" value={videoMinutesText} onChange={(e) => { setVideoMinutesText(e.target.value); const n = parseInt(e.target.value, 10); set({ videoMinutes: Number.isFinite(n) ? n : 0 }); }} placeholder="11" inputMode="numeric" />
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.add_slide')}</label>
          <input className="premium-input" value={slideTitle} onChange={(e) => setSlideTitle(e.target.value)} placeholder={t('lessons.slide_title_placeholder')} />
          <textarea className="premium-input" value={slideBody} onChange={(e) => setSlideBody(e.target.value)} rows={2} placeholder={t('lessons.slide_body_placeholder')} />
          <button type="button" className="premium-btn premium-btn-secondary" onClick={addSlide}><Plus size={14} /> {t('lessons.add_slide')}</button>
          {draft.slides.map((s, i) => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
              <span style={{ flex: 1 }}>{i + 1}. {s.title}</span>
              <button type="button" aria-label={t('common.remove')} className="premium-btn premium-btn-secondary" style={{ padding: '0.3rem 0.5rem' }} onClick={() => set({ slides: draft.slides.filter((x) => x.id !== s.id) })}><Trash2 size={13} /></button>
            </div>
          ))}
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.add_file')}</label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input className="premium-input" value={fileName} onChange={(e) => setFileName(e.target.value)} placeholder={t('lessons.file_placeholder')} style={{ flex: 1 }} />
            <button type="button" className="premium-btn premium-btn-secondary" disabled={!fileName.trim()} onClick={() => { set({ files: [...draft.files, { id: newId(), name: fileName.trim(), kind: 'File' }] }); setFileName(''); }}><Plus size={14} /> {t('common.add')}</button>
          </div>
          {draft.files.map((f) => (
            <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
              <span style={{ flex: 1 }}>{f.name}</span>
              <button type="button" aria-label={t('common.remove')} className="premium-btn premium-btn-secondary" style={{ padding: '0.3rem 0.5rem' }} onClick={() => set({ files: draft.files.filter((x) => x.id !== f.id) })}><Trash2 size={13} /></button>
            </div>
          ))}
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.notes')}</label>
          <textarea className="premium-input" value={draft.notes} onChange={(e) => set({ notes: e.target.value })} rows={3} placeholder={t('lessons.notes_placeholder')} />
          <button type="button" className="premium-btn premium-btn-primary" onClick={() => setStep(3)}>{t('common.continue')}</button>
        </div>
      )}

      {step === 3 && (
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.release')}</label>
          <select className="premium-input" value={draft.release} onChange={(e) => set({ release: e.target.value as 'now' | 'scheduled' })}>
            <option value="now">{t('lessons.release_now')}</option>
            <option value="scheduled">{t('lessons.release_scheduled')}</option>
          </select>
          {draft.release === 'scheduled' && (
            <input type="datetime-local" className="premium-input" value={draft.releaseAt} onChange={(e) => set({ releaseAt: e.target.value })} />
          )}
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.prerequisite')}</label>
          <select className="premium-input" value={draft.prerequisiteId} onChange={(e) => set({ prerequisiteId: e.target.value })}>
            <option value="">{t('lessons.prerequisite_none')}</option>
            {lessons.map((l) => (<option key={l.id} value={l.id}>{l.title}</option>))}
          </select>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.completion_rule')}</label>
          <select className="premium-input" value={draft.completionRule} onChange={(e) => set({ completionRule: e.target.value as Lesson['completionRule'] })}>
            <option value="open-all">{t('lessons.complete_open_all')}</option>
            <option value="watch-video">{t('lessons.complete_watch_video')}</option>
            <option value="pass-quiz">{t('lessons.complete_pass_quiz')}</option>
          </select>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.end_quiz')}</label>
          <input className="premium-input" value={quizQuestion} onChange={(e) => setQuizQuestion(e.target.value)} placeholder={t('lessons.quiz_question_placeholder')} />
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input className="premium-input" value={quizAnswer} onChange={(e) => setQuizAnswer(e.target.value)} placeholder={t('lessons.quiz_answer_placeholder')} style={{ flex: 1 }} />
            <button type="button" className="premium-btn premium-btn-secondary" disabled={!quizQuestion.trim()} onClick={addQuizQuestion}><Plus size={14} /> {t('common.add')}</button>
          </div>
          {draft.quiz.map((q) => (
            <div key={q.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
              <span style={{ flex: 1 }}>{q.question}</span>
              <button type="button" aria-label={t('common.remove')} className="premium-btn premium-btn-secondary" style={{ padding: '0.3rem 0.5rem' }} onClick={() => set({ quiz: draft.quiz.filter((x) => x.id !== q.id) })}><Trash2 size={13} /></button>
            </div>
          ))}
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.quiz_pass_mark')}</label>
          <select className="premium-input" value={String(draft.passMark)} onChange={(e) => set({ passMark: parseInt(e.target.value, 10) || 60 })}>
            {[50, 60, 70, 80].map((m) => (<option key={m} value={String(m)}>{m}%</option>))}
          </select>
          <label style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('lessons.captions_language')}</label>
          <select className="premium-input" value={draft.captionsLanguage} onChange={(e) => set({ captionsLanguage: e.target.value as Lesson['captionsLanguage'] })}>
            <option value="auto">{t('lessons.captions_auto')}</option>
            <option value="en">English</option>
            <option value="fr">Francais</option>
            <option value="rw">Kinyarwanda</option>
          </select>
          {([
            ['allowDownloads', t('lessons.allow_downloads')],
            ['certificateOnComplete', t('lessons.certificate_on_complete')],
            ['allowQuestions', t('lessons.questions_open')],
          ] as ['allowDownloads' | 'certificateOnComplete' | 'allowQuestions', string][]).map(([key, label]) => (
            <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
              <input type="checkbox" checked={draft[key]} onChange={(e) => set({ [key]: e.target.checked } as Partial<Lesson>)} /> {label}
            </label>
          ))}
          <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
            <p style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.25rem' }}>{draft.title || t('lessons.untitled')}</p>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
              {draft.className || t('lessons.no_class')} {draft.slides.length ? `, ${draft.slides.length} ${t('lessons.slides')}` : ''} {draft.videoUrl || draft.videoMinutes ? `, ${t('lessons.video_lesson')}` : ''} {draft.files.length ? `, ${draft.files.length} ${t('lessons.files')}` : ''}
            </p>
          </div>
          {error && <p role="alert" style={{ fontSize: '0.85rem', color: '#FCA5A5', margin: 0 }}>{error}</p>}
          {savedNote && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{savedNote}</p>}
          <button type="button" className="premium-btn premium-btn-primary" disabled={saving} onClick={() => void publish()}>
            {saving ? t('common.loading') : t('lessons.publish')}
          </button>
        </div>
      )}
    </div>
  );
};
