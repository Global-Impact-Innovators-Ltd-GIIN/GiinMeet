// GiinMeet Online Tests — candidate side (parity build, Wave A).
//
// Lobby, environment check, the test itself, review, submit and the
// result with certificate. One question at a time or all on one page,
// countdown with warnings, flagging, auto-save, calculator, notepad
// and scratch pad, resume after a dropped connection, accessibility
// (large text, extra time), and proctoring that is honest about what
// a web page can and cannot do (see src/utils/tests.ts header).

import React, { useEffect, useRef, useState } from 'react';
import {
  AlarmClock, Calculator, Camera, ChevronLeft, ChevronRight, Download, Eye,
  Flag, Mail, Mic, NotebookPen, PenLine, Play, RotateCcw, Send, ShieldAlert,
  ShieldCheck, Share2, Timer, Upload, Video,
} from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import {
  canRetake, drawPaper, flagSeverity, formatClock, gradeAttempt, isTestOpen,
  newCertificateCode, newId, newPaperId, scorePercent,
} from '../utils/tests';
import type {
  TestAttempt, TestDef, TestFlag, TestInvitation, TestQuestion,
} from '../utils/tests';
import { syncToServer, testPost } from '../utils/testsStore';
import type { TestsData } from '../utils/testsStore';
import { formatMoney, getPaymentProvider } from '../utils/payments';
import { buildTestCertificatePdf } from './TestsPanel';

interface Props {
  data: TestsData;
  setData: React.Dispatch<React.SetStateAction<TestsData>>;
  test: TestDef;
  invitation: TestInvitation | null;
  preview?: boolean;
  onExit: () => void;
}

type Phase = 'lobby' | 'env' | 'take' | 'review' | 'result';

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

export const TestsTake: React.FC<Props> = ({ data, setData, test, invitation, preview, onExit }) => {
  const [phase, setPhase] = useState<Phase>('lobby');
  const [name, setName] = useState(invitation?.name || '');
  const [email, setEmail] = useState(invitation?.email || '');
  const [passcode, setPasscode] = useState('');
  const [largeText, setLargeText] = useState(test.largeTextDefault);
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState<TestAttempt | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [qIndex, setQIndex] = useState(0);
  const [allOnOnePage, setAllOnOnePage] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [showNotepad, setShowNotepad] = useState(false);
  const [showScratch, setShowScratch] = useState(false);
  const [calcExpr, setCalcExpr] = useState('');
  const [calcOut, setCalcOut] = useState('');
  const [notepad, setNotepad] = useState('');
  const [blockedNotice, setBlockedNotice] = useState('');
  const [envClosedTabs, setEnvClosedTabs] = useState(false);
  const [envClosedApps, setEnvClosedApps] = useState(false);
  const [envNoAi, setEnvNoAi] = useState(false);
  const [envSecondScreen, setEnvSecondScreen] = useState<'unknown' | 'ok' | 'detected'>('unknown');
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [startPhoto, setStartPhoto] = useState<string | null>(null);
  const [reserved, setReserved] = useState(false);
  const [hostMessages, setHostMessages] = useState<string[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scratchRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hiddenSinceRef = useRef<number | null>(null);
  const attemptRef = useRef<TestAttempt | null>(null);
  attemptRef.current = attempt;

  const paper = attempt?.paper || [];
  const currentQ = paper[qIndex];

  const persistAttempt = (next: TestAttempt) => {
    setAttempt(next);
    setData({
      ...data,
      attempts: data.attempts.some((a) => a.id === next.id)
        ? data.attempts.map((a) => (a.id === next.id ? next : a))
        : [...data.attempts, next],
    });
  };

  const addFlag = (kind: TestFlag['kind'], detail: string, awaySeconds?: number) => {
    const cur = attemptRef.current;
    if (!cur || cur.status !== 'in_progress') return;
    const flag: TestFlag = {
      id: newId('flg'), kind, severity: flagSeverity(kind),
      at: new Date().toISOString(), detail, awaySeconds,
    };
    persistAttempt({ ...cur, flags: [...cur.flags, flag], timeAwaySeconds: cur.timeAwaySeconds + (awaySeconds || 0) });
  };

  // Pick up teacher changes live: extra time, reopen, private messages.
  useEffect(() => {
    if (phase !== 'take' && phase !== 'review') return;
    const id = window.setInterval(() => {
      const latest = data.attempts.find((a) => a.id === attemptRef.current?.id);
      if (!latest) return;
      if (latest.endsAt !== attemptRef.current?.endsAt || latest.extraTimeMinutes !== attemptRef.current?.extraTimeMinutes) {
        setAttempt(latest);
      }
      const msgs = data.messages.filter((m) => m.attemptId === latest.id && m.fromHost).map((m) => m.text);
      setHostMessages(msgs);
    }, 5000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, data.attempts, data.messages]);

  // Countdown.
  useEffect(() => {
    if ((phase !== 'take' && phase !== 'review') || !attempt) return;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.floor((new Date(attempt.endsAt).getTime() - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) {
        window.clearInterval(id);
        submitAttempt(true);
      }
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, attempt?.endsAt]);

  // Per-question timer.
  useEffect(() => {
    if (phase !== 'take' || !attempt || !test.perQuestionSeconds) return;
    const id = window.setTimeout(() => {
      if (qIndex < paper.length - 1) setQIndex(qIndex + 1);
      else submitAttempt(false);
    }, test.perQuestionSeconds * 1000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, qIndex, attempt?.id]);

  // Proctoring listeners, active only while taking the test.
  useEffect(() => {
    if (phase !== 'take') return;
    const onVis = () => {
      if (document.hidden) {
        hiddenSinceRef.current = Date.now();
      } else if (hiddenSinceRef.current) {
        const away = Math.round((Date.now() - hiddenSinceRef.current) / 1000);
        hiddenSinceRef.current = null;
        addFlag('tab_switch', t('tests.flag_tab_switch'), away);
      }
    };
    const onFs = () => {
      if (!document.fullscreenElement) addFlag('fullscreen_exit', t('tests.flag_fullscreen'));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || e.key === 'Meta' || (e.metaKey && e.shiftKey && (e.key === '3' || e.key === '4' || e.key === '5'))) {
        e.preventDefault();
        addFlag('screenshot_attempt', t('tests.flag_screenshot'));
        setBlockedNotice(t('tests.screenshot_blocked_notice'));
        window.setTimeout(() => setBlockedNotice(''), 5000);
      }
    };
    const onCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      addFlag('copy_paste', t('tests.flag_copy'));
    };
    const onPaste = (e: ClipboardEvent) => {
      e.preventDefault();
      addFlag('copy_paste', t('tests.flag_paste'));
    };
    const onCtx = (e: MouseEvent) => {
      e.preventDefault();
      addFlag('right_click', t('tests.flag_right_click'));
    };
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('keydown', onKey);
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    document.addEventListener('contextmenu', onCtx);
    window.addEventListener('blur', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('contextmenu', onCtx);
      window.removeEventListener('blur', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Stop camera when leaving the take phase.
  useEffect(() => {
    if (phase !== 'take' && phase !== 'review' && streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  }, [phase]);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCamOn(stream.getVideoTracks().length > 0);
      setMicOn(stream.getAudioTracks().length > 0);
      stream.getVideoTracks().forEach((tr) => {
        tr.addEventListener('ended', () => addFlag('camera_off', t('tests.flag_camera_off')));
      });
      stream.getAudioTracks().forEach((tr) => {
        tr.addEventListener('ended', () => addFlag('mic_off', t('tests.flag_mic_off')));
      });
    } catch (e) {
      setNotice(t('tests.camera_needed'));
    }
  };

  const captureStartPhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      setStartPhoto(canvas.toDataURL('image/jpeg', 0.7));
    } catch (e) {
      // Photo capture is best effort; the test still starts.
    }
  };

  const checkSecondScreen = () => {
    const ext = (window.screen as unknown as { isExtended?: boolean }).isExtended;
    if (ext === true) {
      setEnvSecondScreen('detected');
      return;
    }
    setEnvSecondScreen('ok');
  };

  const beginTest = (resumeExisting?: TestAttempt) => {
    if (resumeExisting) {
      setAttempt({ ...resumeExisting, resumedCount: resumeExisting.resumedCount + 1, status: 'in_progress' });
      setPhase('take');
      return;
    }
    const seed = invitation?.token || `${email}|${Date.now()}`;
    const drawn = drawPaper(test, data.bank, seed);
    if (drawn.length === 0) {
      setNotice(t('tests.no_questions_in_test'));
      return;
    }
    const minutes = test.timeLimitMinutes + (attempt?.extraTimeMinutes || 0) + test.extraTimeMinutes;
    const endsAt = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    const next: TestAttempt = {
      id: newId('att'), testId: test.id, paperId: newPaperId(),
      candidateName: name.trim() || t('tests.preview_student'),
      candidateEmail: email.trim().toLowerCase() || 'preview@giinmeet.local',
      token: invitation?.token || newId('tk'),
      status: 'in_progress', startedAt: new Date().toISOString(), submittedAt: null,
      endsAt, extraTimeMinutes: test.extraTimeMinutes,
      paper: drawn, answers: {}, flagged: [], flags: [], timeAwaySeconds: 0,
      autoScore: null, manualScore: null, totalScore: null, passed: null,
      released: test.releaseMode === 'instant',
      startPhoto, faceCheckNote: startPhoto
        ? t('tests.face_photo_captured')
        : t('tests.face_no_photo'),
      resumedCount: 0, largeText,
      paymentStatus: test.feeCents > 0 ? 'reserved' : 'free',
      sectionScores: {},
    };
    if (invitation) {
      setData({
        ...data,
        invitations: data.invitations.map((i) => (i.id === invitation.id ? { ...i, status: 'started', startedAt: new Date().toISOString(), openedAt: i.openedAt || new Date().toISOString() } : i)),
      });
    }
    persistAttempt(next);
    setQIndex(0);
    setPhase('take');
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {
        addFlag('fullscreen_exit', t('tests.flag_fullscreen_denied'));
      });
    }
    void syncToServer('attempt-start', { attempt: { ...next, startPhoto: undefined } });
  };

  const setAnswer = (qid: string, value: unknown) => {
    const cur = attemptRef.current;
    if (!cur) return;
    persistAttempt({ ...cur, answers: { ...cur.answers, [qid]: value } });
  };

  const toggleFlagQuestion = (qid: string) => {
    const cur = attemptRef.current;
    if (!cur) return;
    const flagged = cur.flagged.includes(qid) ? cur.flagged.filter((x) => x !== qid) : [...cur.flagged, qid];
    persistAttempt({ ...cur, flagged });
  };

  const submitAttempt = (timedOut: boolean) => {
    const cur = attemptRef.current;
    if (!cur || cur.status !== 'in_progress') return;
    const g = gradeAttempt(cur.paper, cur.answers);
    const manualNeeded = g.needsManual.length > 0;
    const totalScore = manualNeeded ? null : g.autoScore;
    const passed = totalScore === null ? null : scorePercent(totalScore, g.possible) >= test.passMark;
    const finished: TestAttempt = {
      ...cur,
      status: manualNeeded ? 'submitted' : 'graded',
      submittedAt: new Date().toISOString(),
      autoScore: g.autoScore,
      manualScore: null,
      totalScore,
      passed,
      sectionScores: g.sectionScores,
      flags: timedOut
        ? [...cur.flags, { id: newId('flg'), kind: 'time_away' as const, severity: 'low' as const, at: new Date().toISOString(), detail: t('tests.flag_time_up') }]
        : cur.flags,
    };
    persistAttempt(finished);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    if (invitation) {
      setData((d) => ({
        ...d,
        invitations: d.invitations.map((i) => (i.id === invitation.id ? { ...i, status: 'finished', finishedAt: new Date().toISOString() } : i)),
      }));
    }
    void syncToServer('attempt-submit', { attempt: { ...finished, startPhoto: undefined } });
    // Certificate auto-issue on passing.
    if (passed && test.certificateOn && !test.practice) {
      const cert = {
        id: newId('cert'), code: newCertificateCode(), testId: test.id, attemptId: finished.id,
        candidateName: finished.candidateName, candidateEmail: finished.candidateEmail,
        testTitle: test.title, scorePercent: scorePercent(totalScore || 0, g.possible),
        issuedAt: new Date().toISOString(), emailed: false,
      };
      setData((d) => ({ ...d, certificates: [...d.certificates, cert] }));
    }
    setPhase('result');
  };

  const reserveSeat = async () => {
    const provider = getPaymentProvider();
    const res = await provider.createCheckout({
      meetingId: test.id,
      amountCents: test.feeCents,
      currency: test.currency,
      method: 'mobile_money',
      payerName: name,
      payerEmail: email,
      description: `Test fee: ${test.title}`,
    });
    if (res.ok && res.checkoutUrl) {
      window.open(res.checkoutUrl, '_blank');
      return;
    }
    setReserved(true);
    setNotice(res.message || t('tests.fee_reserved'));
  };

  const runCalc = () => {
    try {
      const safe = calcExpr.replace(/[^0-9+\-*/().\s]/g, '');
      const value = Function(`"use strict"; return (${safe || '0'})`)() as number;
      setCalcOut(String(Math.round(value * 100) / 100));
    } catch (e) {
      setCalcOut(t('tests.calc_error'));
    }
  };

  // ---------- lobby ----------
  if (phase === 'lobby') {
    const open = preview || isTestOpen(test);
    const retake = canRetake(test, data.attempts, email);
    const existing = !preview && email
      ? data.attempts.find((a) => a.testId === test.id && a.candidateEmail.toLowerCase() === email.toLowerCase() && a.status === 'in_progress')
      : undefined;
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={onExit}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back_to_tests')}
        </button>
        {preview && <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.75rem', borderRadius: '8px' }}>{t('tests.preview_banner')}</p>}
        <h2 style={{ margin: 0 }}>{test.title}</h2>
        <p style={{ color: 'var(--text-muted)' }}>{test.description}</p>
        <div style={cardStyle}>
          <p style={{ marginTop: 0 }}>
            <Timer size={16} style={{ verticalAlign: '-3px' }} /> {test.timeLimitMinutes} {t('tests.minutes')} · {test.questionIds.length || test.drawCount} {t('tests.questions_short')} · {t('tests.pass_mark')}: {test.passMark}%
            {test.practice ? ` · ${t('tests.practice_mode')}` : ''}
            {test.feeCents > 0 ? ` · ${t('tests.fee_label')}: ${formatMoney(test.feeCents, test.currency)}` : ''}
          </p>
          <p>{test.instructions}</p>
          <h4>{t('tests.rules_title')}</h4>
          <ul>
            <li>{t('tests.rule_screenshot')}</li>
            <li>{t('tests.rule_fullscreen')}</li>
            <li>{t('tests.rule_camera')}</li>
            <li>{t('tests.rule_autosave')}{test.allowResume ? ' ' + t('tests.rule_resume_yes') : ' ' + t('tests.rule_resume_no')}</li>
            <li>{t('tests.rule_unique_paper')}</li>
          </ul>
          <p style={{ color: 'var(--text-muted)' }}>{t('tests.honest_capture_note')}</p>
        </div>
        {!open && <p style={{ color: 'var(--text-muted)' }}>{t('tests.not_open_yet')}</p>}
        {!preview && email && !retake.ok && <p>{retake.reason}</p>}
        {existing && test.allowResume && (
          <div style={cardStyle}>
            <p style={{ marginTop: 0 }}>{t('tests.resume_found')}</p>
            <button type="button" style={btnPrimary} onClick={() => beginTest(existing)}><RotateCcw size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.resume_test')}</button>
          </div>
        )}
        <div style={cardStyle}>
          <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.3rem' }}>{t('tests.your_name')}</label>
          <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} />
          <div style={{ height: '0.75rem' }} />
          <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.3rem' }}>{t('tests.your_email')}</label>
          <input style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} />
          {!preview && test.passcode && (
            <div style={{ marginTop: '0.75rem' }}>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.3rem' }}>{t('tests.passcode')}</label>
              <input style={inputStyle} value={passcode} onChange={(e) => setPasscode(e.target.value)} />
            </div>
          )}
          <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', marginTop: '0.75rem' }}>
            <input type="checkbox" checked={largeText} onChange={(e) => setLargeText(e.target.checked)} />
            {t('tests.large_text')}
          </label>
          {test.feeCents > 0 && !preview && (
            <div style={{ marginTop: '0.75rem' }}>
              <p>{t('tests.fee_reserved')}</p>
              <button type="button" style={btnSecondary} onClick={() => void reserveSeat()}>{t('tests.reserve_seat')}</button>
              {reserved && <span style={{ marginLeft: '0.5rem' }}>{t('tests.reserved_note')}</span>}
            </div>
          )}
          {notice && <p>{notice}</p>}
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
            <button
              type="button"
              style={btnPrimary}
              disabled={!open || !name.trim() || !email.trim() || (!preview && email.trim() !== '' && !retake.ok)}
              onClick={() => {
                if (!preview && test.passcode && passcode !== test.passcode) {
                  setNotice(t('tests.wrong_passcode'));
                  return;
                }
                if (preview) { beginTest(); return; }
                setPhase('env');
              }}
            >
              <Play size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.start_check')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- environment check ----------
  if (phase === 'env') {
    const ready = envClosedTabs && envClosedApps && envNoAi && envSecondScreen !== 'detected' && camOn && micOn;
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <button type="button" style={{ ...btnSecondary, alignSelf: 'flex-start' }} onClick={() => setPhase('lobby')}>
          <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.back')}
        </button>
        <h2 style={{ margin: 0 }}>{t('tests.env_check')}</h2>
        <p style={{ color: 'var(--text-muted)' }}>{t('tests.env_help')}</p>
        {notice && <p>{notice}</p>}
        <div style={cardStyle}>
          <h4 style={{ marginTop: 0 }}>{t('tests.env_close_tabs')}</h4>
          <p style={{ color: 'var(--text-muted)' }}>{t('tests.env_close_tabs_help')}</p>
          <button type="button" style={envClosedTabs ? btnPrimary : btnSecondary} onClick={() => setEnvClosedTabs(true)}>
            {envClosedTabs ? t('tests.confirmed_closed') : t('tests.i_closed_tabs')}
          </button>
        </div>
        <div style={cardStyle}>
          <h4 style={{ marginTop: 0 }}>{t('tests.env_close_apps')}</h4>
          <p style={{ color: 'var(--text-muted)' }}>{t('tests.env_close_apps_help')}</p>
          <button type="button" style={envClosedApps ? btnPrimary : btnSecondary} onClick={() => setEnvClosedApps(true)}>
            {envClosedApps ? t('tests.confirmed_closed') : t('tests.i_closed_apps')}
          </button>
        </div>
        <div style={cardStyle}>
          <h4 style={{ marginTop: 0 }}>{t('tests.env_ai')}</h4>
          <p style={{ color: 'var(--text-muted)' }}>{t('tests.env_ai_help')}</p>
          <button type="button" style={envNoAi ? btnPrimary : btnSecondary} onClick={() => setEnvNoAi(true)}>
            {envNoAi ? t('tests.confirmed_closed') : t('tests.i_closed_ai')}
          </button>
        </div>
        <div style={cardStyle}>
          <h4 style={{ marginTop: 0 }}>{t('tests.env_second_screen')}</h4>
          <p style={{ color: 'var(--text-muted)' }}>{t('tests.env_second_screen_help')}</p>
          <button type="button" style={btnSecondary} onClick={checkSecondScreen}>{t('tests.check_now')}</button>
          {envSecondScreen === 'ok' && <p>{t('tests.second_screen_ok')}</p>}
          {envSecondScreen === 'detected' && <p><ShieldAlert size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.second_screen_detected')}</p>}
        </div>
        <div style={cardStyle}>
          <h4 style={{ marginTop: 0 }}>{t('tests.env_camera_mic')}</h4>
          <p style={{ color: 'var(--text-muted)' }}>{t('tests.env_camera_help')}</p>
          <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', maxWidth: '360px', borderRadius: '8px', background: '#000' }} />
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" style={btnSecondary} onClick={() => void startCamera()}><Video size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.turn_on_camera')}</button>
            {camOn && <button type="button" style={btnSecondary} onClick={captureStartPhoto}><Camera size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.take_start_photo')}</button>}
          </div>
          <p>{camOn ? t('tests.camera_on') : t('tests.camera_off')} · {micOn ? t('tests.mic_on') : t('tests.mic_off')}</p>
          {startPhoto && <img src={startPhoto} alt={t('tests.start_photo_alt')} style={{ width: '180px', borderRadius: '8px' }} />}
          {startPhoto && <p style={{ color: 'var(--text-muted)' }}>{t('tests.face_photo_captured')}</p>}
        </div>
        <button type="button" style={btnPrimary} disabled={!ready} onClick={() => beginTest()}>
          <Play size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.start_test')}
        </button>
        {!ready && <p style={{ color: 'var(--text-muted)' }}>{t('tests.env_not_ready')}</p>}
      </div>
    );
  }

  // ---------- result ----------
  if (phase === 'result' && attempt) {
    const g = gradeAttempt(attempt.paper, attempt.answers);
    const earned = (attempt.totalScore ?? attempt.autoScore ?? 0);
    const pct = scorePercent(earned, g.possible);
    const cert = data.certificates.find((c) => c.attemptId === attempt.id);
    const showAnswers = test.practice
      || test.showAnswers === 'after_submit'
      || (test.showAnswers === 'after_release' && attempt.released);
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <h2 style={{ margin: 0 }}>{t('tests.your_result')}</h2>
        {attempt.released || test.practice ? (
          <div style={cardStyle}>
            <p style={{ fontSize: '1.5rem', margin: '0.25rem 0' }}>
              {pct}% · {attempt.passed === null ? t('tests.awaiting_marking') : attempt.passed ? t('tests.passed') : t('tests.failed')}
            </p>
            <p style={{ color: 'var(--text-muted)' }}>
              {t('tests.score_line').replace('{v1}', String(earned)).replace('{v2}', String(g.possible))} · {t('tests.paper_id')}: {attempt.paperId}
            </p>
            <h4>{t('tests.grade_per_section')}</h4>
            {Object.entries(attempt.sectionScores).map(([sec, s]) => (
              <p key={sec} style={{ margin: '0.25rem 0' }}>{sec}: {s.earned}/{s.possible} ({scorePercent(s.earned, s.possible)}%)</p>
            ))}
            <p style={{ color: 'var(--text-muted)' }}>
              {t('tests.time_away_total').replace('{v1}', String(attempt.timeAwaySeconds))} · {t('tests.flags_count').replace('{v1}', String(attempt.flags.length))}
            </p>
          </div>
        ) : (
          <div style={cardStyle}>
            <p style={{ marginTop: 0 }}>{t('tests.score_held')}</p>
            <p style={{ color: 'var(--text-muted)' }}>{t('tests.paper_id')}: {attempt.paperId}</p>
          </div>
        )}
        {cert && (
          <div style={cardStyle}>
            <h3 style={{ marginTop: 0 }}>{t('tests.certificate_issued')}</h3>
            <p style={{ color: 'var(--text-muted)' }}>{cert.code}</p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" style={btnPrimary} onClick={() => buildTestCertificatePdf(cert).save(`GiinMeet_Certificate_${cert.code}.pdf`)}>
                <Download size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.download_certificate')}
              </button>
              <button type="button" style={btnSecondary} onClick={() => {
                void (async () => {
                  const token = await giinApi.interviewSessionToken().catch(() => undefined);
                  if (!token) { setNotice(t('tests.sign_in_to_email')); return; }
                  try {
                    const res: any = await testPost('email-certificate', { accessToken: token, certificate: cert });
                    setNotice(res.emailed ? t('tests.certificate_emailed') : t('tests.certificate_email_failed'));
                  } catch (e) {
                    setNotice(t('tests.certificate_email_failed'));
                  }
                })();
              }}>
                <Mail size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.email_certificate')}
              </button>
            </div>
          </div>
        )}
        {showAnswers && (
          <div style={cardStyle}>
            <h3 style={{ marginTop: 0 }}>{t('tests.correct_answers')}</h3>
            {attempt.paper.map((q, i) => (
              <div key={q.id} style={{ padding: '0.5rem 0', borderTop: '1px solid var(--hatch-widget-border, #eee)' }}>
                <p style={{ margin: '0.25rem 0' }}><strong>{i + 1}. {q.text}</strong></p>
                <p style={{ margin: '0.25rem 0', color: 'var(--text-muted)' }}>
                  {t('tests.your_answer')}: {renderAnswerText(q, attempt.answers[q.id])}
                </p>
                <p style={{ margin: '0.25rem 0' }}>{t('tests.correct_answer')}: {correctAnswerText(q)}</p>
                {q.explanation && <p style={{ margin: '0.25rem 0', color: 'var(--text-muted)' }}>{q.explanation}</p>}
              </div>
            ))}
          </div>
        )}
        {notice && <p>{notice}</p>}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" style={btnSecondary} onClick={() => {
            const text = `I scored ${pct}% on "${test.title}" (${attempt.paperId}).`;
            void navigator.clipboard.writeText(text).then(() => setNotice(t('tests.share_copied')));
          }}>
            <Share2 size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.share_result')}
          </button>
          <button type="button" style={btnPrimary} onClick={onExit}>{t('tests.back_to_tests')}</button>
        </div>
      </div>
    );
  }

  // ---------- review before submit ----------
  if (phase === 'review' && attempt) {
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <h2 style={{ margin: 0 }}>{t('tests.review_answers')}</h2>
        <p style={{ color: 'var(--text-muted)' }}>{t('tests.review_help')}</p>
        {attempt.paper.map((q, i) => (
          <div key={q.id} style={cardStyle}>
            <p style={{ marginTop: 0 }}><strong>{i + 1}. {q.text}</strong> {attempt.flagged.includes(q.id) ? <Flag size={14} /> : null}</p>
            <p style={{ color: 'var(--text-muted)' }}>{t('tests.your_answer')}: {renderAnswerText(q, attempt.answers[q.id]) || t('tests.not_answered')}</p>
            <button type="button" style={btnSecondary} onClick={() => { setQIndex(i); setPhase('take'); }}>{t('tests.go_to_question')}</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" style={btnSecondary} onClick={() => setPhase('take')}>{t('tests.back_to_test')}</button>
          <button type="button" style={btnPrimary} onClick={() => submitAttempt(false)}><Send size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.submit_test')}</button>
        </div>
      </div>
    );
  }

  // ---------- take ----------
  if (!attempt || !currentQ) {
    return (
      <div style={{ maxWidth: '880px', margin: '0 auto' }}>
        <p>{t('tests.no_active_attempt')}</p>
        <button type="button" style={btnSecondary} onClick={onExit}>{t('tests.back_to_tests')}</button>
      </div>
    );
  }

  const answeredCount = attempt.paper.filter((q) => {
    const a = attempt.answers[q.id];
    return a !== undefined && a !== null && a !== '';
  }).length;
  const warn = remaining <= 300 && remaining > 60;
  const urgent = remaining <= 60;
  const fontSize = largeText ? '1.15rem' : '0.95rem';

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem', fontSize }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <strong>{test.title}</strong>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            {t('tests.paper_id')}: {attempt.paperId} · {t('tests.saved')}: {answeredCount}/{attempt.paper.length}
          </div>
        </div>
        <div style={{
          fontSize: '1.4rem', fontWeight: 700,
          color: urgent ? '#b00020' : warn ? '#8a6d00' : 'inherit',
          background: urgent ? '#fde8e8' : warn ? '#fff4cc' : 'transparent',
          padding: '0.25rem 0.75rem', borderRadius: '8px',
        }}>
          <AlarmClock size={20} style={{ verticalAlign: '-3px' }} /> {formatClock(remaining)}
        </div>
      </div>
      {(warn || urgent) && (
        <p style={{ background: urgent ? '#fde8e8' : '#fff4cc', padding: '0.75rem', borderRadius: '8px', margin: 0 }}>
          {urgent ? t('tests.time_warning_1min') : t('tests.time_warning_5min')}
        </p>
      )}
      <p style={{ background: 'var(--hatch-widget-surface-muted)', padding: '0.5rem 0.75rem', borderRadius: '8px', margin: 0, fontSize: '0.85rem' }}>
        <ShieldCheck size={14} style={{ verticalAlign: '-2px' }} /> {t('tests.screenshot_blocked_note')}
      </p>
      {blockedNotice && <p style={{ background: '#fde8e8', padding: '0.75rem', borderRadius: '8px', margin: 0 }}><ShieldAlert size={16} style={{ verticalAlign: '-3px' }} /> {blockedNotice}</p>}
      {hostMessages.length > 0 && (
        <div style={{ background: '#e8f0fe', padding: '0.75rem', borderRadius: '8px' }}>
          <strong>{t('tests.host_message')}</strong>
          {hostMessages.map((m, i) => <p key={i} style={{ margin: '0.25rem 0' }}>{m}</p>)}
        </div>
      )}
      {camOn && (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <video ref={videoRef} autoPlay muted playsInline style={{ width: '140px', borderRadius: '8px', background: '#000' }} />
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            <Video size={14} style={{ verticalAlign: '-2px' }} /> {t('tests.camera_monitoring')} · <Mic size={14} style={{ verticalAlign: '-2px' }} /> {micOn ? t('tests.mic_on') : t('tests.mic_off')}
          </span>
        </div>
      )}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" style={!allOnOnePage ? btnPrimary : btnSecondary} onClick={() => setAllOnOnePage(false)}>{t('tests.one_at_a_time')}</button>
        <button type="button" style={allOnOnePage ? btnPrimary : btnSecondary} onClick={() => setAllOnOnePage(true)}>{t('tests.all_on_one_page')}</button>
        {test.allowCalculator && <button type="button" style={btnSecondary} onClick={() => setShowCalculator((v) => !v)}><Calculator size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.calculator')}</button>}
        {test.allowNotepad && <button type="button" style={btnSecondary} onClick={() => setShowNotepad((v) => !v)}><NotebookPen size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.notepad')}</button>}
        {test.allowScratch && <button type="button" style={btnSecondary} onClick={() => setShowScratch((v) => !v)}><PenLine size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.scratch_pad')}</button>}
        <label style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <input type="checkbox" checked={largeText} onChange={(e) => setLargeText(e.target.checked)} />
          {t('tests.large_text')}
        </label>
      </div>
      {showCalculator && test.allowCalculator && (
        <div style={cardStyle}>
          <h4 style={{ marginTop: 0 }}>{t('tests.calculator')}</h4>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input style={inputStyle} value={calcExpr} onChange={(e) => setCalcExpr(e.target.value)} placeholder="12 * 8 + 4" />
            <button type="button" style={btnPrimary} onClick={runCalc}>=</button>
            <span style={{ alignSelf: 'center', fontWeight: 700 }}>{calcOut}</span>
          </div>
        </div>
      )}
      {showNotepad && test.allowNotepad && (
        <div style={cardStyle}>
          <h4 style={{ marginTop: 0 }}>{t('tests.notepad')}</h4>
          <textarea style={{ ...inputStyle, minHeight: '90px' }} value={notepad} onChange={(e) => setNotepad(e.target.value)} placeholder={t('tests.notepad_placeholder')} />
        </div>
      )}
      {showScratch && test.allowScratch && (
        <div style={cardStyle}>
          <h4 style={{ marginTop: 0 }}>{t('tests.scratch_pad')}</h4>
          <canvas
            ref={scratchRef}
            width={700}
            height={220}
            style={{ width: '100%', border: '1px solid var(--hatch-widget-border, #ccc)', borderRadius: '8px', touchAction: 'none' }}
            onMouseDown={(e) => { drawingRef.current = true; drawScratch(e); }}
            onMouseMove={(e) => { if (drawingRef.current) drawScratch(e); }}
            onMouseUp={() => { drawingRef.current = false; }}
            onMouseLeave={() => { drawingRef.current = false; }}
          />
          <button type="button" style={{ ...btnSecondary, marginTop: '0.5rem' }} onClick={() => {
            const c = scratchRef.current;
            if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
          }}>{t('tests.clear_scratch')}</button>
        </div>
      )}

      {allOnOnePage ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {attempt.paper.map((q, i) => (
            <QuestionCard key={q.id} q={q} index={i} answer={attempt.answers[q.id]} largeText={largeText}
              flagged={attempt.flagged.includes(q.id)} allowFlag={test.allowFlag}
              onAnswer={(v) => setAnswer(q.id, v)} onToggleFlag={() => toggleFlagQuestion(q.id)} />
          ))}
        </div>
      ) : (
        <div>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
            {attempt.paper.map((q, i) => (
              <button key={q.id} type="button"
                style={{
                  width: '34px', height: '34px', borderRadius: '8px', cursor: 'pointer',
                  border: '1px solid var(--hatch-widget-border, #ccc)',
                  background: i === qIndex ? 'var(--color-primary, #1a2a4a)' : attempt.answers[q.id] !== undefined && attempt.answers[q.id] !== '' ? '#d8f3dc' : 'transparent',
                  color: i === qIndex ? '#fff' : 'inherit', fontWeight: 600,
                }}
                onClick={() => setQIndex(i)}>
                {attempt.flagged.includes(q.id) ? <Flag size={12} /> : i + 1}
              </button>
            ))}
          </div>
          <QuestionCard q={currentQ} index={qIndex} answer={attempt.answers[currentQ.id]} largeText={largeText}
            flagged={attempt.flagged.includes(currentQ.id)} allowFlag={test.allowFlag}
            onAnswer={(v) => setAnswer(currentQ.id, v)} onToggleFlag={() => toggleFlagQuestion(currentQ.id)} />
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
            <button type="button" style={btnSecondary} disabled={qIndex === 0} onClick={() => setQIndex(qIndex - 1)}>
              <ChevronLeft size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.previous')}
            </button>
            {qIndex < attempt.paper.length - 1 ? (
              <button type="button" style={btnPrimary} onClick={() => setQIndex(qIndex + 1)}>
                {t('tests.next')} <ChevronRight size={16} style={{ verticalAlign: '-3px' }} />
              </button>
            ) : (
              <button type="button" style={btnPrimary} onClick={() => { if (test.showReviewBeforeSubmit) setPhase('review'); else submitAttempt(false); }}>
                {test.showReviewBeforeSubmit ? t('tests.review_answers') : t('tests.submit_test')}
              </button>
            )}
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
        <button type="button" style={btnSecondary} onClick={() => { if (test.showReviewBeforeSubmit) setPhase('review'); else submitAttempt(false); }}>
          <Send size={16} style={{ verticalAlign: '-3px' }} /> {t('tests.submit_test')}
        </button>
        <span style={{ alignSelf: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          <Eye size={14} style={{ verticalAlign: '-2px' }} /> {t('tests.autosave_note')}
        </span>
      </div>
    </div>
  );

  function drawScratch(e: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = scratchRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#1a2a4a';
    ctx.beginPath();
    ctx.arc((e.clientX - rect.left) * (canvas.width / rect.width), (e.clientY - rect.top) * (canvas.height / rect.height), 2, 0, Math.PI * 2);
    ctx.fill();
  }
};

function renderAnswerText(q: TestQuestion, answer: unknown): string {
  if (answer === undefined || answer === null || answer === '') return '';
  if (q.type === 'mcq') {
    const idx = Number(answer);
    return q.options?.[idx] ?? String(answer);
  }
  if (q.type === 'true_false') return String(answer) === 'true' ? 'True' : 'False';
  if (q.type === 'matching' && typeof answer === 'object') {
    return Object.entries(answer as Record<string, string>).map(([k, v]) => `${k} = ${v}`).join('; ');
  }
  if (Array.isArray(answer)) return answer.join(', ');
  if (typeof answer === 'object' && (answer as { name?: string }).name) return (answer as { name: string }).name;
  return String(answer);
}

function correctAnswerText(q: TestQuestion): string {
  if (q.type === 'mcq') return q.options?.[q.correctIndex ?? 0] ?? '';
  if (q.type === 'true_false') return q.correctBoolean ? 'True' : 'False';
  if (q.type === 'matching') return (q.pairs || []).map((p) => `${p.left} = ${p.right}`).join('; ');
  if (q.type === 'fill_blank') return (q.blanks || []).join(', ');
  return q.correctText || t('tests.marked_by_teacher');
}

interface QuestionCardProps {
  q: TestQuestion;
  index: number;
  answer: unknown;
  largeText: boolean;
  flagged: boolean;
  allowFlag: boolean;
  onAnswer: (v: unknown) => void;
  onToggleFlag: () => void;
}

const QuestionCard: React.FC<QuestionCardProps> = ({ q, index, answer, largeText, flagged, allowFlag, onAnswer, onToggleFlag }) => {
  return (
    <div style={{ ...cardStyle, fontSize: largeText ? '1.15rem' : undefined }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
        <p style={{ marginTop: 0 }}><strong>{index + 1}. {q.text}</strong> <small>({q.marks} {t('tests.marks_short')} · {q.section}{q.topic ? ` · ${q.topic}` : ''})</small></p>
        {allowFlag && (
          <button type="button" style={btnSecondary} onClick={onToggleFlag} title={t('tests.flag_question')}>
            <Flag size={16} color={flagged ? '#b00020' : undefined} /> {flagged ? t('tests.flagged') : t('tests.flag_question')}
          </button>
        )}
      </div>
      {q.type === 'mcq' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {(q.options || []).map((opt, i) => (
            <label key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', padding: '0.6rem', border: '1px solid var(--hatch-widget-border, #ddd)', borderRadius: '8px', cursor: 'pointer' }}>
              <input type="radio" name={`q-${q.id}`} checked={Number(answer) === i} onChange={() => onAnswer(i)} />
              <span><strong>{String.fromCharCode(65 + i)}.</strong> {opt}</span>
            </label>
          ))}
        </div>
      )}
      {q.type === 'true_false' && (
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" style={answer === true ? btnPrimary : btnSecondary} onClick={() => onAnswer(true)}>{t('tests.true')}</button>
          <button type="button" style={answer === false ? btnPrimary : btnSecondary} onClick={() => onAnswer(false)}>{t('tests.false')}</button>
        </div>
      )}
      {q.type === 'short_answer' && (
        <input style={inputStyle} value={String(answer ?? '')} onChange={(e) => onAnswer(e.target.value)} placeholder={t('tests.short_answer_placeholder')} />
      )}
      {q.type === 'essay' && (
        <textarea style={{ ...inputStyle, minHeight: '140px' }} value={String(answer ?? '')} onChange={(e) => onAnswer(e.target.value)} placeholder={t('tests.essay_placeholder')} />
      )}
      {q.type === 'fill_blank' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {(q.blanks || ['']).map((_, i) => {
            const arr = Array.isArray(answer) ? [...(answer as unknown[])] : [];
            return (
              <input key={i} style={inputStyle} value={String(arr[i] ?? '')} placeholder={`${t('tests.blank')} ${i + 1}`}
                onChange={(e) => { arr[i] = e.target.value; onAnswer(arr); }} />
            );
          })}
        </div>
      )}
      {q.type === 'matching' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {(q.pairs || []).map((p, i) => {
            const obj = (typeof answer === 'object' && answer !== null ? { ...(answer as Record<string, string>) } : {}) as Record<string, string>;
            const rights = (q.pairs || []).map((x) => x.right);
            return (
              <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <span style={{ flex: 1 }}>{p.left}</span>
                <select style={{ ...inputStyle, flex: 1 }} value={obj[String(i)] || ''} onChange={(e) => { obj[String(i)] = e.target.value; onAnswer(obj); }}>
                  <option value="">{t('tests.pick_match')}</option>
                  {rights.map((r, j) => <option key={j} value={r}>{r}</option>)}
                </select>
              </div>
            );
          })}
        </div>
      )}
      {q.type === 'code' && (
        <div>
          <textarea style={{ ...inputStyle, minHeight: '140px', fontFamily: 'monospace' }} value={String(answer ?? '')}
            onChange={(e) => onAnswer(e.target.value)} placeholder={`// ${q.codeLanguage || 'code'} — ${t('tests.code_placeholder')}`} />
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('tests.code_note')}</p>
        </div>
      )}
      {q.type === 'file_upload' && (
        <div>
          <label style={{ ...btnSecondary, display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
            <Upload size={16} /> {t('tests.upload_answer')}
            <input type="file" style={{ display: 'none' }} onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onAnswer({ name: f.name, size: f.size, type: f.type });
            }} />
          </label>
          {answer != null && typeof answer === 'object' && (answer as { name?: string }).name ? (
            <p style={{ margin: '0.5rem 0 0' }}>{t('tests.file_attached')}: {(answer as { name: string }).name}</p>
          ) : null}
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('tests.file_note')}</p>
        </div>
      )}
    </div>
  );
};

