// Live Interview Mode, Phase 2 (C3) , candidate practice room.
//
// A short test room BEFORE the real interview, so an honest candidate
// stops getting flagged for a tech problem. The candidate checks
// their camera, microphone and full screen here, and reads the rules
// in plain words. Nothing here is flagged, nothing is recorded, and
// nothing here joins the real meeting: the room opens its own
// getUserMedia stream only, and "Start the real interview" hands the
// candidate back to the join flow (App.tsx), which runs the normal
// pre-join check, consent and waiting room from there.
//
// Device logic reuses the PreJoinCheck techniques, not a rebuild:
// getUserMedia behind a hard timeout (a dismissed permission prompt
// must resolve, never hang), and the microphone level meter is an
// AnalyserNode over the live audio track, the same technique as the
// in-room speaking indicator. The stream is stopped on unmount, so
// the camera light goes out when the candidate leaves.
//
// Full screen test: the candidate enters full screen once (a tap, so
// the browser allows it) and leaves it once, by the button or the
// Escape key. Passing means both halves happened, so the real
// interview's full screen demand is not the first time they try it.
//
// A failed check never blocks starting: a candidate whose camera or
// microphone cannot work on this device can still join, and the note
// under the button tells them to tell the interviewers.
import React, { useEffect, useRef, useState } from 'react';
import { Video, VideoOff, Mic, MicOff, Maximize, Minimize, CheckCircle2, XCircle, Loader2, ArrowRight, ArrowLeft, RefreshCw, Bot } from 'lucide-react';
import { t } from '../i18n';
import { CameraLightCheck } from './CameraLightCheck';
import { AiPracticeInterviewer } from './AiPracticeInterviewer';
import type { LightStatus } from './CameraLightCheck';

type CheckStatus = 'checking' | 'pass' | 'fail';

interface InterviewPracticeRoomProps {
  interviewTitle: string;
  candidateName: string;
  onStartRealInterview: () => void;
  onBack: () => void;
}

export const InterviewPracticeRoom: React.FC<InterviewPracticeRoomProps> = ({
  interviewTitle,
  candidateName,
  onStartRealInterview,
  onBack,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number>(0);
  const [cameraStatus, setCameraStatus] = useState<CheckStatus>('checking');
  const [micStatus, setMicStatus] = useState<CheckStatus>('checking');
  const [cameraError, setCameraError] = useState('');
  const [micError, setMicError] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [micHeard, setMicHeard] = useState(false);
  const [fullscreenEntered, setFullscreenEntered] = useState(false);
  const [fullscreenTested, setFullscreenTested] = useState(false);
  const [fullscreenOn, setFullscreenOn] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(true);
  const [runId, setRunId] = useState(0);
  // Parity Wave J, New 28: the AI practice interviewer lives beside
  // the device checks, in the same practice room. The AI screen is an
  // honest NOT_CONNECTED state until an AI service key exists.
  const [practiceMode, setPracticeMode] = useState<'devices' | 'ai'>('devices');
  // Phase 5 (C9): lighting is measured from the camera image; framing
  // is a guided self-check (there is no face-detection model in this
  // app, so the candidate confirms their face is inside the oval).
  const [lightStatus, setLightStatus] = useState<LightStatus>('checking');
  const [framingConfirmed, setFramingConfirmed] = useState(false);

  const stopStream = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    if (analyserRef.current) {
      try { analyserRef.current.disconnect(); } catch (e) { /* already gone */ }
      analyserRef.current = null;
    }
    if (streamRef.current) {
      for (const tr of streamRef.current.getTracks()) { try { tr.stop(); } catch (e) { /* already stopped */ } }
      streamRef.current = null;
    }
  };

  // One bounded device run: getUserMedia with a hard timeout, the
  // same bound PreJoinCheck uses, so a dismissed prompt cannot hang
  // this screen. Retry re-runs the whole check.
  useEffect(() => {
    let alive = true;
    setCameraStatus('checking');
    setMicStatus('checking');
    setCameraError('');
    setMicError('');
    setMicHeard(false);
    setMicLevel(0);
    stopStream();

    const timeoutError = () => Object.assign(new Error('getUserMedia timed out'), { name: 'TimeoutError' });
    const run = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!alive) return;
        setCameraStatus('fail');
        setMicStatus('fail');
        setCameraError(t('interview.practice_camera_blocked'));
        setMicError(t('interview.practice_mic_blocked'));
        return;
      }
      let stream: MediaStream | null = null;
      try {
        stream = await Promise.race([
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: true }),
          new Promise<never>((_, reject) => window.setTimeout(() => reject(timeoutError()), 10000)),
        ]);
      } catch (e: any) {
        if (!alive) return;
        const blocked = e?.name === 'NotAllowedError' || e?.name === 'TimeoutError';
        setCameraStatus('fail');
        setMicStatus('fail');
        setCameraError(t('interview.practice_camera_blocked'));
        setMicError(t('interview.practice_mic_blocked'));
        if (!blocked) {
          // A missing device reads the same way to the candidate:
          // blocked text tells them where to look first.
        }
        return;
      }
      if (!alive) {
        for (const tr of stream.getTracks()) tr.stop();
        return;
      }
      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      const audioTrack = stream.getAudioTracks()[0];
      if (videoTrack && videoTrack.readyState === 'live') {
        setCameraStatus('pass');
        if (videoRef.current) {
          videoRef.current.srcObject = new MediaStream([videoTrack]);
          videoRef.current.play().catch(() => { /* preview is a courtesy */ });
        }
      } else {
        setCameraStatus('fail');
        setCameraError(t('interview.practice_camera_blocked'));
      }
      if (audioTrack && audioTrack.readyState === 'live') {
        // Live level meter (AnalyserNode, as in the room): the mic
        // passes the first time the candidate's voice moves the bar.
        try {
          const Ctx = window.AudioContext || (window as any).webkitAudioContext;
          const ctx = new Ctx();
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyserRef.current = analyser;
          const source = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (!alive) return;
            analyser.getByteTimeDomainData(data);
            let peak = 0;
            for (let i = 0; i < data.length; i++) {
              const v = Math.abs(data[i] - 128) / 128;
              if (v > peak) peak = v;
            }
            setMicLevel(peak);
            if (peak > 0.05) setMicHeard(true);
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        } catch (e) {
          setMicStatus('fail');
          setMicError(t('interview.practice_mic_blocked'));
        }
      } else {
        setMicStatus('fail');
        setMicError(t('interview.practice_mic_blocked'));
      }
    };
    void run();
    return () => { alive = false; stopStream(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  // The mic passes once the candidate's voice has moved the meter.
  useEffect(() => {
    if (micHeard) setMicStatus('pass');
  }, [micHeard]);

  // Full screen test: entering counts once, leaving after entering
  // completes the test. The Escape key counts as leaving too.
  useEffect(() => {
    setFullscreenSupported(typeof document.documentElement.requestFullscreen === 'function');
    const onChange = () => {
      const on = !!document.fullscreenElement;
      setFullscreenOn(on);
      if (on) setFullscreenEntered(true);
      if (!on && fullscreenEntered) setFullscreenTested(true);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [fullscreenEntered]);

  const enterFullscreen = async () => {
    const el = boxRef.current;
    if (!el || typeof el.requestFullscreen !== 'function') return;
    try {
      const p: any = el.requestFullscreen();
      if (p && typeof p.catch === 'function') await p.catch(() => { /* the button stays, the candidate retries */ });
    } catch (e) { /* the button stays, the candidate retries */ }
  };

  const exitFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch (e) { /* Escape still works */ }
  };

  const statusIcon = (s: CheckStatus) => {
    if (s === 'pass') return <CheckCircle2 size={18} color="#10B981" />;
    if (s === 'fail') return <XCircle size={18} color="#EF4444" />;
    return <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} />;
  };
  const statusWord = (s: CheckStatus) => (s === 'pass' ? t('interview.practice_working') : s === 'fail' ? t('interview.practice_not_working') : t('interview.practice_checking'));

  const fullscreenStatus: CheckStatus = !fullscreenSupported ? 'fail' : fullscreenTested ? 'pass' : 'checking';
  const allPassed = cameraStatus === 'pass' && micStatus === 'pass' && fullscreenTested;

  if (practiceMode === 'ai') {
    return (
      <AiPracticeInterviewer
        interviewTitle={interviewTitle}
        candidateName={candidateName}
        onOpenDevicePractice={() => setPracticeMode('devices')}
        onBack={() => setPracticeMode('devices')}
        onStartRealInterview={onStartRealInterview}
      />
    );
  }

  return (
    <div className="flex-center" style={{ height: '100dvh', overflowY: 'auto', alignItems: 'flex-start', padding: '0.75rem', boxSizing: 'border-box', width: '100%' }}>
      <div ref={boxRef} className="glass-panel" style={{ maxWidth: '560px', width: '100%', padding: 'clamp(1rem, 5vw, 2rem)', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '1.25rem', backgroundColor: 'var(--bg-app)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', paddingBottom: '0.85rem', borderBottom: '1px solid var(--border-color)' }}>
          <img src="/logo.png" alt="GiinMeet" style={{ width: '42px', height: '42px', objectFit: 'contain', borderRadius: '10px', backgroundColor: '#0F172A', padding: '4px', boxSizing: 'border-box' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-main)', lineHeight: 1.1 }}>GiinMeet</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>Live Interview</div>
          </div>
          <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 0.85rem', flexShrink: 0 }}><ArrowLeft size={16} /> Back</button>
        </div>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: '0 0 0.25rem' }}>
            {t('interview.practice_room')}
          </h2>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
            {interviewTitle} · {candidateName}
          </p>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: '0.5rem 0 0', lineHeight: 1.5 }}>
            {t('interview.practice_room_intro')}
          </p>
          <button
            type="button"
            onClick={() => setPracticeMode('ai')}
            className="premium-btn premium-btn-secondary"
            style={{ marginTop: '0.75rem', height: '40px', padding: '0 0.9rem', fontSize: '0.85rem' }}
          >
            <Bot size={15} /> {t('interview.ai_practice')}
          </button>
        </div>

        {/* Camera preview with a framing guide: the candidate sees
            exactly how the interviewers will see them. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
            {cameraStatus === 'pass' ? <Video size={16} /> : <VideoOff size={16} />} {t('interview.practice_camera')} · {statusWord(cameraStatus)}
            <span style={{ marginLeft: 'auto' }}>{statusIcon(cameraStatus)}</span>
          </div>
          <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', borderRadius: '12px', overflow: 'hidden', backgroundColor: '#0F172A', border: '1px solid var(--border-color)' }}>
            <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
            {cameraStatus === 'pass' && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <div style={{ width: '52%', height: '78%', border: '2px dashed rgba(255, 255, 255, 0.85)', borderRadius: '50% / 42%' }} />
              </div>
            )}
            {cameraStatus !== 'pass' && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', textAlign: 'center' }}>
                <span style={{ fontSize: '0.85rem', color: '#fff', lineHeight: 1.5 }}>{cameraStatus === 'checking' ? t('interview.practice_checking') : cameraError}</span>
              </div>
            )}
          </div>
          {cameraStatus === 'pass' && (
            <span style={{ fontSize: '0.9rem', color: '#10B981', fontWeight: 700, lineHeight: 1.5 }}>Your camera is working. Put your face inside the dashed oval, eyes near the top third, light in front of you not behind you.</span>
          )}
          {/* Phase 5 (C9): framing guide plus a self-check, and a
              measured lighting reading, so the candidate sees whether
              their face is in frame and whether the light is good
              enough before joining. Neither blocks starting. */}
          {cameraStatus === 'pass' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>{t('interview.framing_and_lighting')}</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.5 }}>{t('interview.framing_guide_text')}</span>
                <button
                  type="button"
                  onClick={() => setFramingConfirmed((v) => !v)}
                  aria-pressed={framingConfirmed}
                  className="premium-btn premium-btn-secondary"
                  style={{ alignSelf: 'flex-start', height: '38px', padding: '0 0.9rem', fontSize: '0.85rem', backgroundColor: framingConfirmed ? 'rgba(16, 185, 129, 0.15)' : undefined }}
                >
                  {framingConfirmed ? <CheckCircle2 size={15} /> : null} {framingConfirmed ? t('interview.framing_confirmed') : t('interview.framing_confirm_button')}
                </button>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('interview.framing_self_check_note')}</span>
              </div>
              <CameraLightCheck videoRef={videoRef} active={cameraStatus === 'pass'} onStatusChange={(next) => setLightStatus(next)} />
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                {lightStatus === 'good' && framingConfirmed
                  ? t('interview.camera_check_ready')
                  : t('interview.camera_check_not_ready')}
              </span>
            </div>
          )}
        </div>

        {/* Microphone with a live level meter. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
            {micStatus === 'pass' ? <Mic size={16} /> : <MicOff size={16} />} {t('interview.practice_microphone')} · {statusWord(micStatus)}
            <span style={{ marginLeft: 'auto' }}>{statusIcon(micStatus)}</span>
          </div>
          <div style={{ height: '14px', borderRadius: '999px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.round(Math.min(1, micLevel * 2.5) * 100)}%`, backgroundColor: micHeard ? '#10B981' : 'var(--color-secondary)', transition: 'width 80ms linear' }} />
          </div>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {micStatus === 'fail' ? micError : micHeard ? t('interview.practice_mic_working') : t('interview.practice_speak_now')}
          </span>
        </div>

        {/* Full screen test: enter once, leave once. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
            <Maximize size={16} /> {t('interview.practice_fullscreen')} · {fullscreenTested ? t('interview.practice_working') : fullscreenSupported ? t('interview.practice_checking') : t('interview.practice_not_working')}
            <span style={{ marginLeft: 'auto' }}>{statusIcon(fullscreenStatus)}</span>
          </div>
          {fullscreenSupported ? (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              {!fullscreenOn && (
                <button type="button" onClick={() => void enterFullscreen()} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 0.9rem', fontSize: '0.85rem' }}>
                  <Maximize size={15} /> {t('interview.practice_enter_fullscreen')}
                </button>
              )}
              {fullscreenOn && (
                <button type="button" onClick={() => void exitFullscreen()} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 0.9rem', fontSize: '0.85rem' }}>
                  <Minimize size={15} /> {t('interview.practice_exit_fullscreen')}
                </button>
              )}
            </div>
          ) : (
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('interview.fullscreen_not_available')}</span>
          )}
          {fullscreenTested && (
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('interview.practice_fullscreen_tested')}</span>
          )}
        </div>

        {(cameraStatus === 'fail' || micStatus === 'fail') && (
          <button type="button" onClick={() => setRunId((v) => v + 1)} className="premium-btn premium-btn-secondary" style={{ alignSelf: 'flex-start', height: '38px', fontSize: '0.85rem' }}>
            <RefreshCw size={15} /> {t('interview.practice_retry')}
          </button>
        )}

        {/* The rules, in plain words. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
          <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>{t('interview.practice_rules')}</span>
          <ul style={{ margin: 0, paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
            <li>{t('interview.practice_rule_fullscreen')}</li>
            <li>{t('interview.practice_rule_no_tabs')}</li>
            <li>{t('interview.practice_rule_no_copy')}</li>
            <li>{t('interview.practice_rule_face')}</li>
          </ul>
        </div>

        {!allPassed && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
            {t('interview.practice_not_ready')}
          </p>
        )}

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ flex: 1, justifyContent: 'center', height: '46px' }}>
            <ArrowLeft size={16} /> {t('interview.practice_back')}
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
