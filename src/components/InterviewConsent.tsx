// Live Interview Mode — candidate consent and identity step.
//
// Shown between the pre-join device check and the waiting room, only
// for the candidate. Short words first, full detail behind a tap, no
// wall of text. The candidate must tap "I understand and agree" to
// join.
//
// Identity, two ways (spec section 2.7):
//   1. Email code: a 6-digit code sent to the candidate's email, when
//      the mail provider is configured. Confirms at once.
//   2. ID to camera: the candidate holds their ID up to the camera and
//      taps "I showed my ID". The lead interviewer confirms it later
//      from the dashboard or the interview panel; the candidate is not
//      blocked waiting for that tap, but the report shows whether
//      identity was confirmed and how.
// Name confirmation is part of both paths: the candidate confirms the
// name on the invite is theirs.
import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, ChevronDown, Loader2, CheckCircle2, IdCard, Mail, ArrowLeft, X } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { ScreenshotWarningCard, ScreenshotHonestNote } from './ScreenshotProtection';
import { InterviewSlotPicker } from './InterviewSlotPicker';

export interface InterviewConsentInfo {
  id: string;
  meetingId: string;
  title: string;
  roleTitle: string;
  description: string;
  durationMinutes: number;
  scheduledAt: string | null;
  status: string;
}

interface InterviewConsentProps {
  interview: InterviewConsentInfo;
  candidateName: string;
  token: string;
  emailConfigured: boolean;
  identityConfirmed: boolean;
  onComplete: (identityConfirmed: boolean) => void;
  onBack: () => void;
}

export const InterviewConsent: React.FC<InterviewConsentProps> = ({
  interview,
  candidateName,
  token,
  emailConfigured,
  identityConfirmed,
  onComplete,
  onBack,
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const [nameConfirmed, setNameConfirmed] = useState(false);
  const [identityDone, setIdentityDone] = useState(identityConfirmed);
  const [identityMethod, setIdentityMethod] = useState<string | null>(identityConfirmed ? 'email-code' : null);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [idShown, setIdShown] = useState(false);
  const [idBusy, setIdBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const lastAutoCode = useRef('');
  // Escape closes the instructions popup.
  useEffect(() => {
    if (!showDetails) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowDetails(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showDetails]);

  const sendCode = async () => {
    setCodeError('');
    setCodeBusy(true);
    try {
      const res: any = await giinApi.interviewPost('otp-request', { interviewId: interview.id, token });
      if (res.sent) {
        setCodeSent(true);
      } else {
        setCodeError(t('interview.email_codes_are_not_available'));
      }
    } catch (e: any) {
      setCodeError(e?.message || t('interview.could_not_send_the_code'));
    } finally {
      setCodeBusy(false);
    }
  };

  const verifyCode = async (codeOverride?: string) => {
    const entered = codeOverride ?? code;
    if (entered.length !== 6 || codeBusy) return;
    setCodeError('');
    setCodeBusy(true);
    try {
      await giinApi.interviewPost('otp-verify', { interviewId: interview.id, token, code: entered });
      setIdentityDone(true);
      setIdentityMethod('email-code');
    } catch (e: any) {
      setCodeError((e?.message || t('interview.that_code_is_wrong')) + ' Check the code and type it again, or send a new code.');
      setCode('');
      setTimeout(() => codeInputRef.current?.focus(), 50);
    } finally {
      setCodeBusy(false);
    }
  };

  const markIdShown = async () => {
    setIdBusy(true);
    try {
      await giinApi.interviewPost('id-shown', { interviewId: interview.id, token });
      setIdShown(true);
      setIdentityMethod('id-camera');
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_save_that'));
    } finally {
      setIdBusy(false);
    }
  };

  const canContinue = nameConfirmed && (identityDone || idShown);

  return (
    <div className="flex-center" style={{ height: '100dvh', overflowY: 'auto', alignItems: 'flex-start', padding: '0.75rem 0.75rem calc(0.75rem + env(safe-area-inset-bottom, 0px))', boxSizing: 'border-box', width: '100%' }}>
      <div className="glass-panel" style={{ maxWidth: '480px', width: '100%', padding: 'clamp(1rem, 5vw, 2.5rem)', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', paddingBottom: '0.85rem', borderBottom: '1px solid var(--border-color)' }}>
          <img src="/logo.png" alt="GiinMeet" style={{ width: '42px', height: '42px', objectFit: 'contain', borderRadius: '10px', backgroundColor: '#0F172A', padding: '4px', boxSizing: 'border-box' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-main)', lineHeight: 1.1 }}>GiinMeet</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>Live Interview</div>
          </div>
          <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 0.85rem', flexShrink: 0 }}><ArrowLeft size={16} /> Back</button>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ display: 'inline-flex', width: '56px', height: '56px', borderRadius: '50%', backgroundColor: 'rgba(59, 130, 246, 0.1)', alignItems: 'center', justifyContent: 'center', color: 'var(--color-secondary)', marginBottom: '0.75rem' }}>
            <ShieldCheck size={28} />
          </div>
          <h2 style={{ fontSize: '1.5rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: '0 0 0.25rem' }}>
            {interview.title}
          </h2>
          {interview.roleTitle && (
            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: 0 }}>{interview.roleTitle}</p>
          )}
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>
            {t('interview.this_interview_last_about', { v1: interview.durationMinutes })}
          </p>
        </div>

        {/* Parity Wave J, New 29: the candidate picks their own time
            from the times the interviewer offered, before consenting.
            Only offered times are shown; the interview moves to the
            pick. Interviews that already started show no picker. */}
        {interview.status === 'scheduled' && (
          <InterviewSlotPicker
            interviewId={interview.id}
            interviewTitle={interview.title}
            roleTitle={interview.roleTitle}
            durationMinutes={interview.durationMinutes}
            mode="candidate"
            token={token}
            candidateName={candidateName}
          />
        )}

        <div style={{ padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
          <p style={{ margin: 0 }}>{t('interview.this_interview_is_monitored')}</p>
          <p style={{ margin: 0 }}>{t('interview.switching_tabs_or_leaving_full')}</p>
          <p style={{ margin: 0 }}>{t('interview.the_session_is_recorded')}</p>
          {/* Wave F (screenshot protection): the warning shows before
              the candidate enters. The agree button below is the gate,
              so this card is read-only here. */}
          <ScreenshotWarningCard variant="interview" />
          <ScreenshotHonestNote />
          <button
            type="button"
            onClick={() => setShowDetails(true)}
            aria-haspopup="dialog"
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--color-secondary)', fontSize: '0.88rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.25rem', alignSelf: 'flex-start', minHeight: '40px' }}
          >
            <ChevronDown size={16} /> See full instructions
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <label style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
            <input type="checkbox" checked={nameConfirmed} onChange={(e) => setNameConfirmed(e.target.checked)} style={{ marginTop: '0.2rem', width: '18px', height: '18px', accentColor: 'var(--color-secondary)' }} />
            <span>{t('interview.i_confirm_i_am', { v1: candidateName })}</span>
          </label>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>{t('interview.confirm_your_identity')}</span>
          {identityDone ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.9rem', color: '#10B981', fontWeight: 600 }}>
              <CheckCircle2 size={18} /> {t('interview.identity_confirmed')}
            </span>
          ) : (
            <>
              {emailConfigured ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('interview.we_can_send_a_6_digit_code')}</span>
                  {!codeSent ? (
                    <button type="button" onClick={sendCode} disabled={codeBusy} className="premium-btn premium-btn-secondary" style={{ justifyContent: 'center', height: '42px' }}>
                      {codeBusy ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <Mail size={16} />}
                      <span>{t('interview.send_me_a_code')}</span>
                    </button>
                  ) : (
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <input
                        ref={codeInputRef}
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        aria-label="6 digit code"
                        maxLength={6}
                        value={code}
                        disabled={codeBusy}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
                          setCode(digits);
                          setCodeError('');
                          // Auto verify the moment the full code is in,
                          // typed, pasted or filled by the phone.
                          if (digits.length === 6 && digits !== lastAutoCode.current) {
                            lastAutoCode.current = digits;
                            void verifyCode(digits);
                          }
                          if (digits.length < 6) lastAutoCode.current = '';
                        }}
                        placeholder="123456"
                        className="premium-input"
                        style={{ flex: 1, minWidth: 0, textAlign: 'center', letterSpacing: '0.3em', fontSize: '1.1rem', height: '42px' }}
                      />
                      <span style={{ display: 'inline-flex', alignItems: 'center', fontSize: '0.8rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {codeBusy ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : 'Checks itself'}
                      </span>
                    </div>
                  )}
                  {codeError && <span role="alert" style={{ fontSize: '0.8rem', color: '#EF4444' }}>{codeError}</span>}
                  {codeSent && !identityDone && (
                    <button type="button" onClick={() => { setCode(''); lastAutoCode.current = ''; void sendCode(); }} disabled={codeBusy} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--color-secondary)', fontSize: '0.82rem', fontWeight: 700, alignSelf: 'flex-start' }}>
                      Send a new code
                    </button>
                  )}
                </div>
              ) : (
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('interview.email_codes_are_not_available')}</span>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('interview.or_hold_your_id_up_to_the_camera')}</span>
                {idShown ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.9rem', color: '#10B981', fontWeight: 600 }}>
                    <CheckCircle2 size={18} /> {t('interview.id_shown_the_interviewer_will_confirm')}
                  </span>
                ) : (
                  <button type="button" onClick={markIdShown} disabled={idBusy} className="premium-btn premium-btn-secondary" style={{ justifyContent: 'center', height: '42px' }}>
                    {idBusy ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <IdCard size={16} />}
                    <span>{t('interview.i_showed_my_id')}</span>
                  </button>
                )}
              </div>
            </>
          )}
          {identityMethod === 'id-camera' && !identityDone && (
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('interview.your_id_will_be_confirmed_by_the_interviewer')}</span>
          )}
        </div>

        {errorMsg && <span style={{ fontSize: '0.85rem', color: '#EF4444' }}>{errorMsg}</span>}

        {/* Sticky footer: the agree button must never hide under the
            phone browser bar. Safe area padding keeps it clear. */}
        <div style={{ display: 'flex', gap: '0.75rem', position: 'sticky', bottom: 0, zIndex: 5, backgroundColor: 'var(--bg-app)', paddingTop: '0.75rem', paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))', marginTop: 'auto' }}>
          <button type="button" onClick={onBack} className="premium-btn premium-btn-secondary" style={{ flex: 1, justifyContent: 'center', height: '50px' }}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={() => onComplete(identityDone)}
            disabled={!canContinue}
            className="premium-btn premium-btn-primary"
            style={{ flex: 2, justifyContent: 'center', height: '50px', opacity: canContinue ? 1 : 0.5, cursor: canContinue ? 'pointer' : 'not-allowed' }}
          >
            {t('interview.i_understand_and_agree')}
          </button>
        </div>
      </div>

      {showDetails && (
        <div role="dialog" aria-modal="true" aria-label="Interview instructions" onClick={() => setShowDetails(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 400, backgroundColor: 'rgba(7,10,18,0.72)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: '0.75rem', boxSizing: 'border-box' }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '14px', width: '100%', maxWidth: '520px', maxHeight: 'calc(100dvh - 1.5rem - env(safe-area-inset-bottom, 0px))', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '1rem 1rem 0.75rem', borderBottom: '1px solid var(--border-color)' }}>
              <strong style={{ flex: 1, fontSize: '1rem' }}>Interview instructions</strong>
              <button type="button" autoFocus onClick={() => setShowDetails(false)} aria-label="Close instructions" className="premium-btn premium-btn-secondary" style={{ width: '40px', height: '40px', padding: 0, justifyContent: 'center', flexShrink: 0 }}><X size={18} /></button>
            </div>
            <div style={{ overflowY: 'auto', padding: '1rem', paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))', fontSize: '0.9rem', lineHeight: 1.6, display: 'flex', flexDirection: 'column', gap: '0.75rem', color: 'var(--text-main)' }}>
              <p style={{ margin: 0 }}><strong>This interview is monitored.</strong> {t('interview.full_detail_monitoring')}</p>
              <p style={{ margin: 0 }}>{t('interview.switching_tabs_or_leaving_full')}</p>
              <p style={{ margin: 0 }}>{t('interview.full_detail_second_screen')}</p>
              <p style={{ margin: 0 }}><strong>Recording.</strong> {t('interview.full_detail_recording')}</p>
              <ScreenshotWarningCard variant="interview" />
              <ScreenshotHonestNote />
              <p style={{ margin: 0 }}>Honest limit: in this web app a browser cannot truly block your phone or computer screenshot and recording keys. Attempts the page can detect are warned, flagged with the time, and written into the interview integrity report for the interviewers. In the real mobile app this becomes the phone screen protection.</p>
              <p style={{ margin: 0 }}>{t('interview.full_detail_report')}</p>
              <p style={{ margin: 0 }}>Before you enter: confirm your name, confirm your identity with the email code or your ID to camera, then tap I understand and agree. That button stays at the bottom of the screen.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
