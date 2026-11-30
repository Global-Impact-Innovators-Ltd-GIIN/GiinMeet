// Parity Wave J, New 28: AI practice interviewer.
//
// KEY-BLOCKED: no AI key exists (GIINMEET_LLM_API_KEY was never
// supplied), so nothing here is asked, answered or scored by AI.
// This screen says so plainly, exactly like Phase 7 did for payments
// and Wave H did for the chat AI helper: it explains what the
// practice interviewer will do once an AI service is connected, shows
// a greyed-out preview of the session layout with no question in it,
// and offers the existing device-check practice room meanwhile. No
// question, feedback or score is faked.
import React from 'react';
import { Bot, CheckCircle2, MessageSquare, Mic, Sparkles, Video, ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import { t } from '../i18n';

interface AiPracticeInterviewerProps {
  interviewTitle: string;
  candidateName: string;
  onOpenDevicePractice: () => void;
  onBack: () => void;
  onStartRealInterview: () => void;
}

export const AiPracticeInterviewer: React.FC<AiPracticeInterviewerProps> = ({
  interviewTitle, candidateName, onOpenDevicePractice, onBack, onStartRealInterview,
}) => {
  return (
    <div className="flex-center" style={{ minHeight: '80vh', padding: '1.5rem', overflowY: 'auto' }}>
      <div className="glass-panel" style={{ maxWidth: '560px', width: '100%', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.25rem', backgroundColor: 'var(--bg-app)' }}>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: '0 0 0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Bot size={24} /> {t('interview.ai_practice')}
          </h2>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
            {interviewTitle} · {candidateName}
          </p>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: '0.5rem 0 0', lineHeight: 1.5 }}>
            {t('interview.ai_practice_intro')}
          </p>
        </div>

        <div style={{ padding: '1rem', borderRadius: '8px', border: '1px solid #D97706', backgroundColor: 'rgba(217, 119, 6, 0.08)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>
            <Sparkles size={16} /> {t('interview.ai_not_connected')}
          </span>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-main)', margin: 0, lineHeight: 1.55 }}>
            {t('interview.ai_not_connected_detail')}
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
            {t('interview.ai_will_do')}
          </span>
          <ul style={{ margin: 0, paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
            <li>{t('interview.ai_will_ask')}</li>
            <li>{t('interview.ai_will_feedback')}</li>
            <li>{t('interview.ai_will_private')}</li>
          </ul>
        </div>

        {/* Preview of the session layout only: no question has been
            asked, so no question text appears here. */}
        <div style={{ padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', display: 'flex', flexDirection: 'column', gap: '0.75rem', opacity: 0.75 }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('interview.ai_practice_preview')}
          </span>
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-muted)' }}>
            {t('interview.ai_practice')} · 1 / 5
          </span>
          <p style={{ fontSize: '0.95rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
            {t('interview.ai_first_question_here')}
          </p>
          <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.4rem' }}>
            {t('interview.ai_your_answer')}
          </label>
          <textarea
            disabled
            rows={3}
            placeholder={t('interview.ai_first_question_here')}
            className="premium-input"
            style={{ resize: 'none', opacity: 0.7 }}
          />
          <button type="button" disabled className="premium-btn premium-btn-secondary" style={{ alignSelf: 'flex-start', height: '40px', opacity: 0.6, cursor: 'not-allowed' }}>
            <MessageSquare size={15} /> {t('interview.ai_send_answer')}
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
          <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
            {t('interview.ai_open_device_practice')}
          </span>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5, display: 'flex', gap: '0.4rem', alignItems: 'flex-start' }}>
            <span style={{ display: 'inline-flex', gap: '0.3rem', marginTop: '0.15rem' }}><Video size={14} /><Mic size={14} /><ShieldCheck size={14} /></span>
            {t('interview.practice_room_intro')}
          </span>
          <button
            type="button"
            onClick={onOpenDevicePractice}
            className="premium-btn premium-btn-primary"
            style={{ justifyContent: 'center', height: '46px' }}
          >
            <CheckCircle2 size={16} /> {t('interview.ai_try_device_practice')}
          </button>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ flex: 1, justifyContent: 'center', height: '46px' }}>
            <ArrowLeft size={16} /> {t('interview.ai_back_to_practice')}
          </button>
          <button
            type="button"
            onClick={onStartRealInterview}
            className="premium-btn premium-btn-primary"
            style={{ flex: 2, justifyContent: 'center', height: '46px' }}
          >
            {t('interview.practice_start_real')} <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};
