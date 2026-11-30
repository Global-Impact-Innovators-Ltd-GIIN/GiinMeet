// Parity Wave J, New 30: live panel scorecards.
//
// The missing piece beside the per-interviewer scores that already
// save live in the Notes and Scores tab: one side-by-side comparison
// of every interviewer's scores, refreshing every few seconds as each
// interviewer scores, with per-criterion rows, per-interviewer totals
// and the panel average, plus per-question note coverage below it.
//
// Scores are stored per criterion (the existing interview_scores
// rows, written by scores-save), so the comparison rows are the
// scoring criteria; the per-question section shows which interviewer
// left a note on each question. Nothing here invents a second scores
// store, and nothing here reaches the candidate: this component only
// mounts inside the interviewer panel.
import React, { useEffect, useState } from 'react';
import { BarChart3, Check, Loader2, Minus } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';

interface InterviewScorecardsProps {
  interviewId: string;
  token: string | null;
  myId: string;
  refreshKey: number;
}

interface ScoreRow {
  interviewer_id: string;
  interviewer_name: string;
  criterion: string;
  score: number;
}

export const InterviewScorecards: React.FC<InterviewScorecardsProps> = ({
  interviewId, token, myId, refreshKey,
}) => {
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [criteria, setCriteria] = useState<string[]>([]);
  const [questions, setQuestions] = useState<{ id: string; question_text: string }[]>([]);
  const [notes, setNotes] = useState<any[]>([]);
  const [interviewers, setInterviewers] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const load = async () => {
    try {
      const sessionToken = await giinApi.interviewSessionToken();
      const res: any = await giinApi.interviewPost('get', {
        accessToken: sessionToken, token: token || undefined, interviewId,
      });
      setScores(res.scores || []);
      setCriteria(res.interview?.criteria || []);
      setQuestions(res.questions || []);
      setNotes(res.notes || []);
      const people: { id: string; name: string }[] = [];
      for (const p of res.participants || []) {
        if (p.role === 'candidate') continue;
        people.push({ id: p.id, name: p.name });
      }
      // The signed-in lead may not have a participant row; include
      // every scorer even when they are not in the participant list.
      for (const s of res.scores || []) {
        if (!people.some((p) => p.id === s.interviewer_id)) {
          people.push({ id: s.interviewer_id, name: s.interviewer_name });
        }
      }
      setInterviewers(people);
      setErrorMsg('');
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_load_scores'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void load();
    const id = window.setInterval(() => { void load(); }, 10000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interviewId, refreshKey]);

  const scoreOf = (interviewerId: string, criterion: string): number | null => {
    const row = scores.find((s) => s.interviewer_id === interviewerId && s.criterion === criterion);
    return row ? row.score : null;
  };

  const avg = (nums: number[]): number | null => {
    if (nums.length === 0) return null;
    return nums.reduce((a, b) => a + b, 0) / nums.length;
  };

  const fmtAvg = (n: number | null) => (n === null ? '-' : n.toFixed(1));

  const allScores = scores.map((s) => s.score);
  const panelAvg = avg(allScores);

  const interviewerAvg = (id: string) => avg(
    scores.filter((s) => s.interviewer_id === id).map((s) => s.score),
  );

  const criterionAvg = (criterion: string) => avg(
    scores.filter((s) => s.criterion === criterion).map((s) => s.score),
  );

  const hasNote = (interviewerId: string, questionId: string) =>
    notes.some((n) => n.interviewer_id === interviewerId && (n.question_id || null) === questionId && (n.note_text || '').trim());

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
        <BarChart3 size={16} /> {t('interview.live_scorecards')}
      </div>
      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('interview.scorecards_intro')} {t('interview.scores_update_note')}
      </span>
      {loading && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> {t('interview.loading_interviews')}
        </span>
      )}
      {errorMsg && <span style={{ fontSize: '0.85rem', color: '#EF4444' }}>{errorMsg}</span>}

      {!loading && scores.length === 0 && (
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('interview.no_scores_yet')}
        </span>
      )}

      {!loading && scores.length > 0 && (
        <>
          <div style={{ padding: '0.9rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('interview.panel_average')}</span>
            <span style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-main)' }}>
              {fmtAvg(panelAvg)} / 5
            </span>
            <div style={{ height: '8px', borderRadius: '999px', backgroundColor: 'var(--border-color)', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${Math.round(((panelAvg || 0) / 5) * 100)}%`, backgroundColor: 'var(--color-secondary)' }} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.5rem' }}>
              {interviewers.map((p) => {
                const a = interviewerAvg(p.id);
                return (
                  <div key={p.id} style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', fontSize: '0.85rem', color: 'var(--text-main)' }}>
                    <span style={{ flex: 1 }}>
                      {p.name}{p.id === myId ? ` (${t('interview.your_score')})` : ''}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {a === null ? t('interview.waiting_for_score') : t('interview.has_scored')}
                    </span>
                    <strong>{a === null ? '-' : `${a.toFixed(1)} / 5`}</strong>
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', color: 'var(--text-main)' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '0.5rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.scoring_rubric')}</th>
                  {interviewers.map((p) => (
                    <th key={p.id} style={{ textAlign: 'center', padding: '0.5rem', borderBottom: '1px solid var(--border-color)', minWidth: '64px' }}>
                      {p.name}{p.id === myId ? ' *' : ''}
                    </th>
                  ))}
                  <th style={{ textAlign: 'center', padding: '0.5rem', borderBottom: '1px solid var(--border-color)' }}>{t('interview.average')}</th>
                </tr>
              </thead>
              <tbody>
                {criteria.map((c) => (
                  <tr key={c}>
                    <td style={{ padding: '0.5rem', borderBottom: '1px solid var(--border-color)' }}>{c}</td>
                    {interviewers.map((p) => {
                      const s = scoreOf(p.id, c);
                      return (
                        <td key={p.id} style={{ textAlign: 'center', padding: '0.5rem', borderBottom: '1px solid var(--border-color)', fontWeight: s !== null ? 700 : 400 }}>
                          {s === null ? '-' : `${s}/5`}
                        </td>
                      );
                    })}
                    <td style={{ textAlign: 'center', padding: '0.5rem', borderBottom: '1px solid var(--border-color)', fontWeight: 700 }}>
                      {fmtAvg(criterionAvg(c))}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td style={{ padding: '0.5rem', fontWeight: 700 }}>{t('interview.total')}</td>
                  {interviewers.map((p) => {
                    const mine = scores.filter((s) => s.interviewer_id === p.id).map((s) => s.score);
                    const total = mine.reduce((a, b) => a + b, 0);
                    return (
                      <td key={p.id} style={{ textAlign: 'center', padding: '0.5rem', fontWeight: 700 }}>
                        {mine.length === 0 ? '-' : `${total}/${mine.length * 5}`}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'center', padding: '0.5rem', fontWeight: 700 }}>
                    {fmtAvg(panelAvg)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}

      {!loading && questions.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
            {t('interview.notes_by_question')}
          </span>
          {questions.map((q, i) => (
            <div key={q.id} style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
              <span style={{ color: 'var(--text-muted)', fontWeight: 700, whiteSpace: 'nowrap' }}>{i + 1}.</span>
              <span style={{ flex: 1 }}>{q.question_text}</span>
              <span style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {interviewers.map((p) => (
                  <span
                    key={p.id}
                    title={`${p.name}: ${hasNote(p.id, q.id) ? t('interview.note_left') : t('interview.no_note')}`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      width: '26px', height: '26px', borderRadius: '50%',
                      backgroundColor: hasNote(p.id, q.id) ? 'rgba(16, 185, 129, 0.15)' : 'transparent',
                      border: '1px solid var(--border-color)', color: hasNote(p.id, q.id) ? '#10B981' : 'var(--text-muted)',
                    }}
                  >
                    {hasNote(p.id, q.id) ? <Check size={14} /> : <Minus size={14} />}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
