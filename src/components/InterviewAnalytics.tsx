// Phase 5 (C11): interview analytics for the hiring team.
//
// One view per role: average flags per candidate, time per question,
// and scores across candidates, all counted from data the system
// already stores (events, question-asked times, scores). Nothing is
// invented: a number only appears when the stored data measures it.
// A question with no next question and no interview end has no
// measured time and is left out of the average, with the count of
// measured questions shown next to it. An interview with no scores
// shows no score, not a zero.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, BarChart3, Loader2 } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';

interface AnalyticsQuestion {
  text: string;
  seconds: number | null;
}

interface AnalyticsInterview {
  id: string;
  title: string;
  candidateName: string;
  status: string;
  scheduledAt: string | null;
  flagCount: number;
  avgScore: number | null;
  scoreCount: number;
  questions: AnalyticsQuestion[];
}

interface AnalyticsSummary {
  interviews: number;
  candidates: number;
  avgFlagsPerCandidate: number | null;
  avgScore: number | null;
  avgSecondsPerQuestion: number | null;
  measuredQuestions: number;
}

const fmtDuration = (seconds: number | null): string => {
  if (seconds === null || seconds === undefined) return t('interview.not_measured');
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const fmtAvg = (value: number | null, digits = 1): string => (value === null || value === undefined ? t('interview.no_data_yet') : value.toFixed(digits));

export const InterviewAnalytics: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [roles, setRoles] = useState<string[]>([]);
  const [role, setRole] = useState<string>('');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [interviews, setInterviews] = useState<AnalyticsInterview[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    void (async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const token = await giinApi.interviewSessionToken();
        if (!token) throw new Error(t('interview.sign_in_to_see_interviews'));
        const res: any = await giinApi.interviewPost('analytics', { accessToken: token, roleTitle: role || undefined });
        setRoles(res.roles || []);
        setSummary(res.summary || null);
        setInterviews(res.interviews || []);
      } catch (e: any) {
        setErrorMsg(e?.message || t('interview.could_not_load_analytics'));
      } finally {
        setLoading(false);
      }
    })();
  }, [role]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '760px', width: '100%' }}>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ height: '40px' }}>
          <ArrowLeft size={16} /> {t('interview.back_to_interviews')}
        </button>
        <h3 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0, display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
          <BarChart3 size={20} /> {t('interview.analytics')}
        </h3>
      </div>

      <div role="group" aria-label={t('interview.analytics_for_role')} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setRole('')}
          aria-pressed={role === ''}
          className="premium-btn premium-btn-secondary"
          style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem', backgroundColor: role === '' ? 'var(--color-secondary)' : undefined, color: role === '' ? '#fff' : undefined }}
        >
          {t('interview.all_roles')}
        </button>
        {roles.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRole(r)}
            aria-pressed={role === r}
            className="premium-btn premium-btn-secondary"
            style={{ height: '38px', padding: '0 0.9rem', fontSize: '0.85rem', backgroundColor: role === r ? 'var(--color-secondary)' : undefined, color: role === r ? '#fff' : undefined }}
          >
            {r}
          </button>
        ))}
      </div>

      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
          <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> {t('interview.loading_analytics')}
        </div>
      )}
      {errorMsg && <span style={{ fontSize: '0.85rem', color: '#EF4444' }}>{errorMsg}</span>}

      {!loading && !errorMsg && summary && (
        <>
          <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
              {role ? t('interview.analytics_for_role', { v1: role }) : t('interview.all_roles')}
            </span>
            <div style={{ fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.6 }}>
              <div>{t('interview.candidates')}: {summary.candidates} · {t('interview.interviews')}: {summary.interviews}</div>
              <div>{t('interview.avg_flags_per_candidate')}: {fmtAvg(summary.avgFlagsPerCandidate)}</div>
              <div>{t('interview.avg_score')}: {fmtAvg(summary.avgScore)} / 5</div>
              <div>{t('interview.avg_time_per_question')}: {fmtDuration(summary.avgSecondsPerQuestion)} ({t('interview.measured_questions', { v1: summary.measuredQuestions })})</div>
            </div>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('interview.analytics_counts_note')}</span>
          </div>

          {interviews.length === 0 ? (
            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{t('interview.no_analytics_yet')}</p>
          ) : (
            <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem', overflowX: 'auto' }}>
              <table style={{ borderCollapse: 'collapse', fontSize: '0.9rem', color: 'var(--text-main)', width: '100%', minWidth: '520px' }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.candidate')}</th>
                    <th scope="col" style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.status')}</th>
                    <th scope="col" style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.flags')}</th>
                    <th scope="col" style={{ textAlign: 'left', padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.avg_score')}</th>
                  </tr>
                </thead>
                <tbody>
                  {interviews.map((iv) => (
                    <tr key={iv.id}>
                      <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{iv.candidateName || t('interview.not_set')}<div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{iv.title}{iv.scheduledAt ? ` · ${new Date(iv.scheduledAt).toLocaleDateString()}` : ''}</div></td>
                      <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{iv.status}</td>
                      <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{iv.flagCount}</td>
                      <td style={{ padding: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>{iv.avgScore === null ? t('interview.no_data_yet') : `${iv.avgScore.toFixed(1)} / 5 (${iv.scoreCount})`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>{t('interview.time_per_question')}</span>
                {interviews.map((iv) => (
                  <div key={iv.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>{iv.candidateName || t('interview.not_set')} · {iv.title}</span>
                    {iv.questions.length === 0 ? (
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('interview.no_questions_asked')}</span>
                    ) : (
                      iv.questions.map((q, i) => (
                        <span key={i} style={{ fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
                          Q{i + 1}. {q.text.length > 90 ? `${q.text.slice(0, 90)}...` : q.text} · {fmtDuration(q.seconds)}
                        </span>
                      ))
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
