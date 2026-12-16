// Parity Wave K, New 42: the PIN second step after sign-in.
//
// Shown after a successful sign-in when two-step verification is on
// for this account. The PIN is entered here and checked server-side;
// it is never stored on the device, never logged, and never shown
// back (the field is a password field and the keypad only appends
// digits). After 5 wrong tries the server locks the PIN for 15
// minutes and this screen says so in plain words with the minutes
// left. Forgot the PIN: a 6-number code goes to the account email
// and removes the PIN (it never reveals it). Until
// giinmeet_parity_security.sql runs, the server answers
// NOT_CONFIGURED and this screen lets the user in with an honest
// note instead of pretending a PIN is protecting the account.
import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';

interface PinGateProps {
  userEmail: string;
  onVerified: () => void;
  onSignOut: () => void;
}

type Phase = 'loading' | 'enter' | 'forgot' | 'not-configured';

const digitsOnly = (value: string): string => value.replace(/\D/g, '').slice(0, 6);

export const PinGate: React.FC<PinGateProps> = ({ userEmail, onVerified, onSignOut }) => {
  const [phase, setPhase] = useState<Phase>('loading');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [lockedMinutes, setLockedMinutes] = useState(0);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const checkStatus = async () => {
    setBusy(true);
    setError('');
    const status: any = await giinApi.getPinStatus();
    setBusy(false);
    if (!status?.ok) {
      if (status?.error === 'NOT_CONFIGURED') {
        setPhase('not-configured');
        return;
      }
      setError(status?.message || status?.reason || t('pin.verifying'));
      return;
    }
    if (!status.enabled) {
      onVerified();
      return;
    }
    if (status.locked) {
      setLockedMinutes(Math.max(1, Math.ceil((status.retryAfterSeconds || 900) / 60)));
    }
    if (status.recoveryEmail) setRecoveryEmail(status.recoveryEmail);
    setPhase('enter');
  };

  useEffect(() => {
    checkStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pressDigit = (d: string) => {
    setError('');
    setPin((prev) => digitsOnly(prev + d));
  };

  const handleVerify = async () => {
    if (pin.length < 4 || busy) return;
    setBusy(true);
    setError('');
    const res: any = await giinApi.pinAction('verify', { pin });
    setBusy(false);
    if (res?.ok && res.verified) {
      onVerified();
      return;
    }
    setPin('');
    if (res?.error === 'PIN_LOCKED') {
      setLockedMinutes(15);
      setError(t('pin.locked_no_time'));
      return;
    }
    setError(res?.message || t('pin.wrong_pin'));
  };

  const handleSendCode = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    const res: any = await giinApi.pinAction('request-recovery', {});
    setBusy(false);
    if (res?.ok) {
      setCodeSent(true);
      if (res.recoveryEmail) setRecoveryEmail(res.recoveryEmail);
      setInfo(t('pin.code_sent_to', { v1: res.recoveryEmail || userEmail }));
      return;
    }
    if (res?.error === 'NO_EMAIL_CONFIGURED') {
      setError(t('pin.no_email_config'));
      return;
    }
    setError(res?.message || t('pin.wrong_code'));
  };

  const handleUseCode = async (codeOverride?: string) => {
    const entered = codeOverride ?? code;
    if (entered.length !== 6 || busy) return;
    setBusy(true);
    setError('');
    const res: any = await giinApi.pinAction('recover', { code: entered });
    setBusy(false);
    if (res?.ok) {
      setInfo(t('pin.pin_removed'));
      onVerified();
      return;
    }
    setError((res?.message || t('pin.wrong_code')) + ' Check the code and type it again.');
    setCode('');
  };

  const cardStyle: React.CSSProperties = {
    width: '100%',
    maxWidth: '420px',
    backgroundColor: 'var(--bg-card)',
    border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-md)',
    padding: '2rem',
    boxShadow: 'var(--shadow-sm)',
  };

  const keypadBtn: React.CSSProperties = {
    width: '64px',
    height: '56px',
    fontSize: '1.25rem',
    fontWeight: 600,
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-app)',
    color: 'var(--text-main)',
    cursor: 'pointer',
  };

  const primaryBtn: React.CSSProperties = {
    width: '100%',
    padding: '0.75rem 1rem',
    borderRadius: 'var(--radius-md)',
    border: 'none',
    backgroundColor: 'var(--color-primary)',
    color: 'white',
    fontSize: '0.95rem',
    fontWeight: 600,
    cursor: 'pointer',
  };

  return (
    <div style={{
      width: '100vw',
      height: '100dvh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--bg-app)',
      padding: '1rem',
    }}>
      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '12px', backgroundColor: 'rgba(250,189,2,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-accent)', flexShrink: 0 }}>
            <Lock size={22} />
          </div>
          <h2 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('pin.title')}</h2>
        </div>
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.6, margin: '0 0 1.25rem' }}>
          {t('pin.subtitle')} {t('pin.enter_to_continue')}
        </p>

        {phase === 'loading' && (
          <div>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('pin.verifying')}</p>
            {error && (
              <div>
                <p style={{ fontSize: '0.85rem', color: '#B91C1C', lineHeight: 1.5 }}>{error}</p>
                <button type="button" onClick={checkStatus} disabled={busy} style={primaryBtn}>{t('pin.continue')}</button>
              </div>
            )}
          </div>
        )}

        {phase === 'not-configured' && (
          <div>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.6 }}>{t('pin.not_configured')}</p>
            <button type="button" onClick={onVerified} style={primaryBtn}>{t('pin.continue')}</button>
          </div>
        )}

        {phase === 'enter' && (
          <div>
            {lockedMinutes > 0 ? (
              <div>
                <p style={{ fontSize: '0.9rem', color: '#B91C1C', lineHeight: 1.6, backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: 'var(--radius-md)', padding: '0.75rem 1rem' }}>
                  {t('pin.locked', { v1: lockedMinutes })}
                </p>
                <button type="button" onClick={() => { setLockedMinutes(0); checkStatus(); }} disabled={busy} style={{ ...primaryBtn, marginTop: '1rem' }}>{t('pin.continue')}</button>
              </div>
            ) : (
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.4rem' }}>{t('pin.enter_pin')}</label>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={pin}
                  onChange={(e) => { setError(''); setPin(digitsOnly(e.target.value)); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleVerify(); }}
                  placeholder="••••••"
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    fontSize: '1.25rem',
                    letterSpacing: '0.5rem',
                    textAlign: 'center',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-app)',
                    color: 'var(--text-main)',
                    boxSizing: 'border-box',
                  }}
                />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 64px)', gap: '0.5rem', justifyContent: 'center', margin: '1rem 0' }}>
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                    <button key={d} type="button" onClick={() => pressDigit(d)} style={keypadBtn}>{d}</button>
                  ))}
                  <button type="button" onClick={() => setPin('')} style={keypadBtn} aria-label="Clear">⌫</button>
                  <button type="button" onClick={() => pressDigit('0')} style={keypadBtn}>0</button>
                  <button type="button" onClick={handleVerify} disabled={pin.length < 4 || busy} style={{ ...keypadBtn, backgroundColor: 'var(--color-primary)', color: 'white', border: 'none' }} aria-label="Confirm PIN">✓</button>
                </div>
                <button type="button" onClick={handleVerify} disabled={pin.length < 4 || busy} style={primaryBtn}>
                  {busy ? t('pin.verifying') : t('pin.continue')}
                </button>
                {error && (
                  <p style={{ fontSize: '0.85rem', color: '#B91C1C', lineHeight: 1.5, margin: '0.75rem 0 0' }}>{error}</p>
                )}
                <button
                  type="button"
                  onClick={() => { setError(''); setInfo(''); setPhase('forgot'); }}
                  style={{ background: 'none', border: 'none', color: 'var(--color-primary)', fontSize: '0.85rem', cursor: 'pointer', marginTop: '1rem', padding: 0 }}
                >
                  {t('pin.forgot_pin')}
                </button>
              </div>
            )}
          </div>
        )}

        {phase === 'forgot' && (
          <div>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.6 }}>{t('pin.recovery_intro')}</p>
            {!codeSent ? (
              <button type="button" onClick={handleSendCode} disabled={busy} style={primaryBtn}>
                {busy ? t('pin.verifying') : t('pin.send_code')}
              </button>
            ) : (
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.4rem' }}>{t('pin.enter_code')}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => { const d = digitsOnly(e.target.value).slice(0, 6); setError(''); setCode(d); if (d.length === 6) void handleUseCode(d); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleUseCode(); }}
                  placeholder="123456"
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    fontSize: '1.25rem',
                    letterSpacing: '0.5rem',
                    textAlign: 'center',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-app)',
                    color: 'var(--text-main)',
                    boxSizing: 'border-box',
                  }}
                />
                <button type="button" onClick={() => handleUseCode()} disabled={code.length !== 6 || busy} style={{ ...primaryBtn, marginTop: '1rem' }}>
                  {busy ? t('pin.verifying') : t('pin.use_code')}
                </button>
                <button
                  type="button"
                  onClick={handleSendCode}
                  disabled={busy}
                  style={{ background: 'none', border: 'none', color: 'var(--color-primary)', fontSize: '0.85rem', cursor: 'pointer', marginTop: '0.75rem', padding: 0 }}
                >
                  {t('pin.send_code')}
                </button>
              </div>
            )}
            {info && (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.5, margin: '0.75rem 0 0' }}>{info}</p>
            )}
            {error && (
              <p style={{ fontSize: '0.85rem', color: '#B91C1C', lineHeight: 1.5, margin: '0.75rem 0 0' }}>{error}</p>
            )}
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.6, marginTop: '1rem' }}>
              {t('pin.recovery_other_device')}
              {recoveryEmail ? ` (${recoveryEmail})` : ''}
            </p>
            <button
              type="button"
              onClick={() => { setError(''); setInfo(''); setPhase('enter'); }}
              style={{ background: 'none', border: 'none', color: 'var(--color-primary)', fontSize: '0.85rem', cursor: 'pointer', marginTop: '0.5rem', padding: 0 }}
            >
              {t('pin.back_to_signin')}
            </button>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
          <ShieldCheck size={15} color="var(--color-primary)" />
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('pin.never_show')}</span>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          style={{ background: 'none', border: 'none', color: '#EF4444', fontSize: '0.85rem', cursor: 'pointer', marginTop: '0.75rem', padding: 0 }}
        >
          {t('pin.sign_out')}
        </button>
      </div>
    </div>
  );
};
