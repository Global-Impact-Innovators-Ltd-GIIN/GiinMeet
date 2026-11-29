// Parity Wave D, New 32: Lesson library.
// Your decks and videos in one place, organised by class or subject.
// Each lesson opens into the whole lesson: playable video, every slide
// openable with Previous/Next, notes, files, mark complete. Lessons
// can be linked to a class or team chat, and their assignments open
// from here too. Server copy via giinApi when
// giinmeet_parity_learning.sql has run; until then the panel says so
// plainly and uses the on-device copy.
import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, FileText, Play, Plus, Search, Video, Award, Download, MessageSquare } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import {
  loadAssignments, loadCompletedLessons, loadLessons, markLessonCompleteLocal,
  type Assignment, type Lesson,
} from '../utils/learningStore';
import { LessonCreateFlow } from './LessonCreateFlow';
import { AssignmentsPanel } from './AssignmentsPanel';

interface LessonsPanelProps {
  initialClass?: string;
  onClose?: () => void;
}

export const LessonsPanel: React.FC<LessonsPanelProps> = ({ initialClass, onClose }) => {
  const [lessons, setLessons] = useState<Lesson[]>(() => loadLessons());
  const [assignments, setAssignments] = useState<Assignment[]>(() => loadAssignments());
  const [completed, setCompleted] = useState<string[]>(() => loadCompletedLessons());
  const [serverState, setServerState] = useState<'unknown' | 'ok' | 'not-configured' | 'no-session'>('unknown');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState(initialClass || '');
  const [openLessonId, setOpenLessonId] = useState<string | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [showAssignments, setShowAssignments] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res: any = await giinApi.listLessons();
      if (cancelled) return;
      if (res?.ok && Array.isArray(res.lessons)) {
        setServerState('ok');
        if (res.lessons.length > 0) setLessons(res.lessons);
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
    lessons.forEach((l) => { if (l.className) set.add(l.className); });
    return [...set].sort();
  }, [lessons]);

  const visible = useMemo(() => lessons.filter((l) => {
    if (classFilter && l.className !== classFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!`${l.title} ${l.description} ${l.subject}`.toLowerCase().includes(q)) return false;
    }
    return true;
  }), [lessons, classFilter, search]);

  const openLesson = openLessonId ? lessons.find((l) => l.id === openLessonId) || null : null;
  const lessonAssignments = openLesson ? assignments.filter((a) => a.lessonId === openLesson.id || a.className === openLesson.className) : [];

  const handleComplete = async (lesson: Lesson) => {
    const done = markLessonCompleteLocal(lesson.id);
    setCompleted(done);
    const res: any = await giinApi.completeLesson(lesson.id);
    if (res?.ok) {
      setNotice(t('lessons.complete_saved'));
    } else {
      setNotice(t('lessons.complete_saved_device'));
    }
  };

  if (showAssignments) {
    return <AssignmentsPanel initialClass={classFilter || initialClass} onClose={() => { setShowAssignments(false); setAssignments(loadAssignments()); }} onBackToLessons={() => setShowAssignments(false)} />;
  }

  if (showCreate) {
    return (
      <LessonCreateFlow
        classes={classes}
        lessons={lessons}
        onCancel={() => setShowCreate(false)}
        onCreated={(lesson) => { setLessons(loadLessons()); setShowCreate(false); setOpenLessonId(lesson.id); setSlideIndex(0); }}
      />
    );
  }

  if (openLesson) {
    const slides = openLesson.slides || [];
    const slide = slides[slideIndex] || null;
    const isDone = completed.includes(openLesson.id);
    const locked = !!openLesson.prerequisiteId && !completed.includes(openLesson.prerequisiteId);
    const prereq = locked ? lessons.find((l) => l.id === openLesson.prerequisiteId) : null;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.6rem' }} onClick={() => { setOpenLessonId(null); setSlideIndex(0); }}>
            <ChevronLeft size={15} /> {t('common.back')}
          </button>
          <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{openLesson.title}</h2>
          {onClose && (
            <button type="button" className="premium-btn premium-btn-secondary" style={{ marginLeft: 'auto', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={onClose}>{t('common.close')}</button>
          )}
        </div>
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
          {openLesson.className} {openLesson.subject ? `, ${openLesson.subject}` : ''} {openLesson.videoMinutes ? `, ${openLesson.videoMinutes} min` : ''} {slides.length ? `, ${slides.length} ${t('lessons.slides')}` : ''}
        </p>
        {locked && prereq && (
          <div className="glass-panel" style={{ padding: '1rem 1.25rem' }}>
            <p style={{ fontSize: '0.9rem', margin: 0 }}>{t('lessons.locked_until', { v1: prereq.title })}</p>
          </div>
        )}
        {openLesson.videoUrl ? (
          <video controls src={openLesson.videoUrl} style={{ width: '100%', maxHeight: '420px', borderRadius: 'var(--radius-md)', background: '#000' }} />
        ) : openLesson.kind === 'video' ? (
          <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Video size={18} color="var(--color-accent)" />
            <p style={{ fontSize: '0.9rem', margin: 0 }}>{t('lessons.video_coming', { v1: String(openLesson.videoMinutes || 0) })}</p>
          </div>
        ) : null}
        {slides.length > 0 && (
          <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
            <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('lessons.slides_in_lesson')}</h3>
            {slide && (
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '1.25rem', minHeight: '140px' }}>
                <p style={{ fontSize: '1.05rem', fontWeight: 700, margin: '0 0 0.5rem' }}>{slide.title}</p>
                <p style={{ fontSize: '0.95rem', lineHeight: 1.6, margin: 0 }}>{slide.body}</p>
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
              <button type="button" className="premium-btn premium-btn-secondary" disabled={slideIndex <= 0} onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}>
                <ChevronLeft size={14} /> {t('lessons.previous')}
              </button>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('lessons.slide_of', { v1: String(slideIndex + 1), v2: String(slides.length) })}</span>
              <button type="button" className="premium-btn premium-btn-secondary" disabled={slideIndex >= slides.length - 1} onClick={() => setSlideIndex((i) => Math.min(slides.length - 1, i + 1))}>
                {t('lessons.next')} <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
          <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('lessons.notes')}</h3>
          <p style={{ fontSize: '0.9rem', lineHeight: 1.6, margin: 0, whiteSpace: 'pre-wrap' }}>{openLesson.notes || t('lessons.no_notes')}</p>
        </div>
        <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
          <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('lessons.files')}</h3>
          {(openLesson.files || []).length === 0 ? (
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('lessons.no_files')}</p>
          ) : (
            (openLesson.files || []).map((f) => (
              <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0', fontSize: '0.9rem' }}>
                <FileText size={15} /> {f.name} <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{f.kind}</span>
                {openLesson.allowDownloads && <Download size={14} color="var(--text-muted)" />}
              </div>
            ))
          )}
          {!openLesson.allowDownloads && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('lessons.downloads_off')}</p>}
        </div>
        {openLesson.quiz && openLesson.quiz.length > 0 && (
          <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
            <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('lessons.end_quiz')}</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('lessons.quiz_pass_mark', { v1: String(openLesson.passMark) })}</p>
            {openLesson.quiz.map((q) => (
              <p key={q.id} style={{ fontSize: '0.9rem', margin: '0.5rem 0 0' }}>{q.question}</p>
            ))}
          </div>
        )}
        {lessonAssignments.length > 0 && (
          <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
            <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: '0 0 0.5rem' }}>{t('lessons.assignments')}</h3>
            {lessonAssignments.map((a) => (
              <button key={a.id} type="button" className="premium-btn premium-btn-secondary" style={{ margin: '0.25rem 0.5rem 0.25rem 0', padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={() => setShowAssignments(true)}>
                {a.title}
              </button>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="premium-btn premium-btn-primary" disabled={isDone || locked} onClick={() => void handleComplete(openLesson)}>
            {isDone ? t('lessons.completed') : t('lessons.mark_complete')}
          </button>
          {openLesson.certificateOnComplete && (
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Award size={15} /> {t('lessons.certificate_on_complete')}
            </span>
          )}
          {openLesson.allowQuestions && (
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <MessageSquare size={15} /> {t('lessons.questions_open')}
            </span>
          )}
        </div>
        {notice && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{notice}</p>}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px' }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <BookOpen size={20} color="var(--color-accent)" />
          <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('lessons.title')}</h2>
          {onClose && (
            <button type="button" className="premium-btn premium-btn-secondary" style={{ marginLeft: 'auto', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={onClose}>{t('common.close')}</button>
          )}
        </div>
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: '0.5rem 0 0', lineHeight: 1.5 }}>{t('lessons.hint')}</p>
        {serverState === 'not-configured' && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('lessons.server_not_configured')}</p>
        )}
      </div>
      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: '1 1 220px', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '0.4rem 0.75rem' }}>
          <Search size={15} color="var(--text-muted)" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('lessons.search')} aria-label={t('lessons.search')} style={{ border: 'none', outline: 'none', background: 'transparent', flex: 1, fontSize: '0.9rem', color: 'inherit' }} />
        </div>
        <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} aria-label={t('lessons.filter_class')} className="premium-input" style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem', maxWidth: '220px' }}>
          <option value="">{t('lessons.all_classes')}</option>
          {classes.map((c) => (<option key={c} value={c}>{c}</option>))}
        </select>
        <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setShowCreate(true)}>
          <Plus size={15} /> {t('lessons.add')}
        </button>
        <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setShowAssignments(true)}>
          {t('lessons.assignments')}
        </button>
      </div>
      {visible.length === 0 ? (
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('lessons.no_lessons')}</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {visible.map((lesson) => {
            const isDone = completed.includes(lesson.id);
            return (
              <button key={lesson.id} type="button" onClick={() => { setOpenLessonId(lesson.id); setSlideIndex(0); }} className="glass-panel" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '1rem 1.25rem', textAlign: 'left', cursor: 'pointer', width: '100%' }}>
                {lesson.kind === 'video' || lesson.videoUrl ? <Video size={18} color="var(--color-accent)" /> : <BookOpen size={18} color="var(--color-accent)" />}
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: '0.95rem', fontWeight: 700 }}>{lesson.title}</span>
                  <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {lesson.kind === 'video' ? t('lessons.video_lesson') : t('lessons.slides_lesson')} {lesson.videoMinutes ? `, ${lesson.videoMinutes} min` : ''} {lesson.slides.length ? `, ${lesson.slides.length} ${t('lessons.slides')}` : ''} {lesson.className ? `, ${lesson.className}` : ''}
                  </span>
                </span>
                {isDone && <span style={{ fontSize: '0.8rem', color: '#6EE7B7', fontWeight: 700 }}>{t('lessons.completed')}</span>}
                <Play size={15} color="var(--text-muted)" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
