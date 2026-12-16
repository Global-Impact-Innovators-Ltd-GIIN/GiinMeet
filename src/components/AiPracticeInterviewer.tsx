// Practice interview: self-guided questions with instant structure
// feedback on device. No AI key is connected, so nothing is sent
// anywhere and no score is faked: feedback checks answer length,
// example, result and clarity signals only, and says so plainly.
import React, { useMemo, useState } from 'react';
import { Bot, CheckCircle2, ArrowLeft, ArrowRight, RotateCcw, Video } from 'lucide-react';
import { t } from '../i18n';

interface Props { interviewTitle: string; candidateName: string; onOpenDevicePractice: () => void; onBack: () => void; onStartRealInterview: () => void; }

const QUESTIONS = [
  'Tell me about yourself and why this role fits you.',
  'Describe a difficult problem you solved. What did you do, step by step?',
  'Tell me about a time you worked with a team under pressure.',
  'What is your strongest skill, and what proof can you give?',
  'Why should we choose you, and what will you do in your first 30 days?',
];

function feedback(answer: string): string[] {
  const words = answer.trim().split(/\s+/).filter(Boolean);
  const lower = answer.toLowerCase();
  const out: string[] = [];
  out.push(words.length >= 60 ? 'Good length: detailed enough to judge.' : words.length >= 25 ? 'A little short: add one concrete example.' : 'Too short: aim for 60 to 120 words, about one minute spoken.');
  out.push(/example|when|project|built|led|fixed|solved/.test(lower) ? 'You gave a real example. Good.' : 'Add a real example: when it happened, what you did.');
  out.push(/result|improved|reduced|increased|delivered|learned|outcome|%/.test(lower) ? 'You named a result. Strong.' : 'End with the result: what changed because of you?');
  out.push(words.length > 180 ? 'Long answer: tighten it, interviewers follow short clear points.' : 'Length is easy to follow.');
  return out;
}

export const AiPracticeInterviewer: React.FC<Props> = ({ interviewTitle, candidateName, onOpenDevicePractice, onBack, onStartRealInterview }) => {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<string[]>(Array(QUESTIONS.length).fill(''));
  const [shown, setShown] = useState(false);
  const done = step >= QUESTIONS.length;
  const words = useMemo(() => answers.join(' ').trim().split(/\s+/).filter(Boolean).length, [answers]);
  const btn = { justifyContent: 'center', height: '46px' } as React.CSSProperties;
  return (
    <div className="flex-center" style={{ height: '100dvh', overflowY: 'auto', alignItems: 'flex-start', padding: '0.75rem', boxSizing: 'border-box', width: '100%' }}>
      <div className="glass-panel" style={{ maxWidth: '560px', width: '100%', padding: 'clamp(1rem, 5vw, 2rem)', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '1rem', backgroundColor: 'var(--bg-app)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', paddingBottom: '0.85rem', borderBottom: '1px solid var(--border-color)' }}>
          <img src="/logo.png" alt="GiinMeet" style={{ width: '42px', height: '42px', objectFit: 'contain', borderRadius: '10px', backgroundColor: '#0F172A', padding: '4px', boxSizing: 'border-box' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-main)', lineHeight: 1.1 }}>GiinMeet</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>Live Interview</div>
          </div>
          <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 0.85rem', flexShrink: 0 }}><ArrowLeft size={16} /> Back</button>
        </div>
        <div>
          <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Bot size={24} /> Practice interview</h2>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{interviewTitle} · {candidateName}</p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0', lineHeight: 1.5 }}>Five real practice questions with instant feedback on this device. No AI service is connected, so answers stay private here and feedback checks structure only, never a fake score.</p>
        </div>
        {!done ? (
          <>
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>QUESTION {step + 1} OF {QUESTIONS.length}</span>
            <div style={{ height: '8px', borderRadius: '999px', backgroundColor: 'var(--border-color)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${(step / QUESTIONS.length) * 100}%`, backgroundColor: '#10B981' }} /></div>
            <p style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-main)', margin: 0, lineHeight: 1.5 }}>{QUESTIONS[step]}</p>
            <textarea value={answers[step]} onChange={(e) => { const next = [...answers]; next[step] = e.target.value; setAnswers(next); setShown(false); }} rows={6} placeholder="Type or dictate your answer here. Speak it aloud too, like the real interview." className="premium-input" style={{ resize: 'vertical', width: '100%', boxSizing: 'border-box' }} />
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{answers[step].trim().split(/\s+/).filter(Boolean).length} words. Aim for 60 to 120.</span>
            {shown && <ul style={{ margin: 0, paddingLeft: '1.2rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.5 }}>{feedback(answers[step]).map((f) => <li key={f}>{f}</li>)}</ul>}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setShown(true)} disabled={!answers[step].trim()} className="premium-btn premium-btn-secondary" style={{ ...btn, flex: 1 }}><CheckCircle2 size={16} /> Get feedback</button>
              <button type="button" onClick={() => { setStep(step + 1); setShown(false); }} className="premium-btn premium-btn-primary" style={{ ...btn, flex: 1 }}>{step === QUESTIONS.length - 1 ? 'Finish practice' : 'Next question'} <ArrowRight size={16} /></button>
            </div>
          </>
        ) : (
          <>
            <p style={{ fontSize: '1rem', color: 'var(--text-main)', margin: 0, lineHeight: 1.6 }}><CheckCircle2 size={18} color="#10B981" /> Practice complete. You answered {answers.filter((a) => a.trim()).length} of {QUESTIONS.length} questions, {words} words in total.</p>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.55 }}>Strong answers follow this shape: situation, your action, result. Rehearse your weakest answer aloud once more, then test camera and microphone.</p>
            <button type="button" onClick={() => { setStep(0); setAnswers(Array(QUESTIONS.length).fill('')); }} className="premium-btn premium-btn-secondary" style={btn}><RotateCcw size={16} /> Practise again</button>
          </>
        )}
        <button type="button" onClick={onOpenDevicePractice} className="premium-btn premium-btn-secondary" style={btn}><Video size={16} /> {t('interview.ai_try_device_practice')}</button>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ ...btn, flex: 1 }}><ArrowLeft size={16} /> Back</button>
          <button type="button" onClick={onStartRealInterview} className="premium-btn premium-btn-primary" style={{ ...btn, flex: 2 }}>{t('interview.practice_start_real')} <ArrowRight size={16} /></button>
        </div>
      </div>
    </div>
  );
};
