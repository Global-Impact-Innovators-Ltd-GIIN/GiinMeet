// Screenshot protection , shared pieces for the live interview room
// and the D3 quiz mode inside the meeting room (Wave F).
//
// Prototype: scr-interview-room and scr-livepoll in
// giinmeet-mobile-app-prototype/index.html. The pieces here are the
// same designed behaviour: a warning before entry, a shield pill in
// the room header while protection is on (green) or off (red), a
// setting the host or lead controls, a "Try a screenshot (demo)"
// button that shows exactly what a real attempt gets, and a blocked
// notice with the exact time of the attempt.
//
// Honest note, shown in the product copy itself: a web page cannot
// truly block the phone's or the browser's own screenshot keys, so
// the protection is shown as the designed behaviour (warning, blocked
// notice, flag, integrity record). In the real mobile app this becomes
// the phone's own screen protection. Nothing here claims a block the
// browser did not perform.
import React from 'react';
import { ShieldCheck, ShieldAlert, Camera, CheckCircle2 } from 'lucide-react';
import { t } from '../i18n';

/** Green shield pill while protection is on, red while it is off. */
export const ScreenshotShieldPill: React.FC<{ enabled: boolean }> = ({ enabled }) => (
  <span
    role="status"
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.3rem',
      padding: '0.25rem 0.6rem',
      borderRadius: '999px',
      fontSize: '0.75rem',
      fontWeight: 700,
      whiteSpace: 'nowrap',
      backgroundColor: enabled ? 'rgba(16, 185, 129, 0.18)' : 'rgba(239, 68, 68, 0.18)',
      color: enabled ? '#6EE7B7' : '#FCA5A5',
      border: `1px solid ${enabled ? 'rgba(16, 185, 129, 0.5)' : 'rgba(239, 68, 68, 0.5)'}`,
    }}
  >
    {enabled ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
    {enabled ? t('screenshot.on') : t('screenshot.off')}
  </span>
);

/**
 * Warning shown before entry (interview consent) or before a quiz
 * starts. When `onAcknowledge` is given, an "I understand" button
 * shows until `acknowledged` is true; when it is not given, the card
 * is read-only and the screen's own agree button is the gate.
 */
export const ScreenshotWarningCard: React.FC<{
  variant: 'interview' | 'quiz';
  acknowledged?: boolean;
  onAcknowledge?: (() => void) | null;
}> = ({ variant, acknowledged, onAcknowledge }) => (
  <div
    style={{
      padding: '0.9rem 1rem',
      borderRadius: '8px',
      border: '1px solid rgba(232, 201, 106, 0.6)',
      backgroundColor: 'rgba(232, 201, 106, 0.08)',
      display: 'flex',
      flexDirection: 'column',
      gap: '0.5rem',
    }}
  >
    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
      <ShieldAlert size={16} color="#D97706" />
      {t('screenshot.warn_title')}
    </span>
    <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
      {variant === 'interview' ? t('screenshot.warn_interview') : t('screenshot.warn_quiz')}
    </p>
    {onAcknowledge && !acknowledged && (
      <button
        type="button"
        onClick={onAcknowledge}
        className="premium-btn premium-btn-primary"
        style={{ alignSelf: 'flex-start', height: '38px', padding: '0 1rem', fontSize: '0.85rem' }}
      >
        {t('screenshot.understand')}
      </button>
    )}
    {onAcknowledge && acknowledged && (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.85rem', color: '#10B981', fontWeight: 700 }}>
        <CheckCircle2 size={15} /> {t('screenshot.on')}
      </span>
    )}
  </div>
);

/** The setting row: title, plain-worded description, on/off switch. */
export const ScreenshotProtectionSetting: React.FC<{
  enabled: boolean;
  onChange?: ((on: boolean) => void) | null;
  description: string;
}> = ({ enabled, onChange, description }) => (
  <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', padding: '0.75rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
    <ShieldCheck size={18} color={enabled ? '#10B981' : '#EF4444'} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
      <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>{t('screenshot.title')}</span>
      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{description}</span>
    </span>
    <input
      type="checkbox"
      checked={enabled}
      disabled={!onChange}
      onChange={(e) => onChange && onChange(e.target.checked)}
      aria-label={t('screenshot.title')}
      style={{ width: '20px', height: '20px', accentColor: 'var(--color-secondary)', flexShrink: 0, marginTop: '0.15rem', cursor: onChange ? 'pointer' : 'default' }}
    />
  </div>
);

/** "Try a screenshot (demo)": records a simulated attempt through the
 *  same path as a real key press, so the blocked notice, the flag and
 *  the integrity record can be checked without pressing real keys. */
export const ScreenshotDemoButton: React.FC<{ onDemo: () => void }> = ({ onDemo }) => (
  <button
    type="button"
    onClick={onDemo}
    className="premium-btn premium-btn-secondary"
    style={{ height: '36px', padding: '0 0.9rem', fontSize: '0.8rem', alignSelf: 'flex-start' }}
  >
    <Camera size={15} /> {t('screenshot.try_demo')}
  </button>
);

/** Blocked notice: shown when an attempt is recorded, with its exact
 *  time. A dialog, not a toast: the attempt and its time must be seen. */
export const ScreenshotBlockedNotice: React.FC<{ attemptAt: string; onClose: () => void }> = ({ attemptAt, onClose }) => (
  <div
    role="alertdialog"
    aria-label={t('screenshot.blocked_title')}
    style={{
      position: 'fixed',
      inset: 0,
      zIndex: 300,
      backgroundColor: 'rgba(7, 9, 14, 0.7)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1.5rem',
    }}
    onClick={onClose}
  >
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        backgroundColor: 'var(--bg-app)',
        color: 'var(--text-main)',
        border: '1px solid var(--border-color)',
        borderRadius: '12px',
        padding: '1.5rem',
        maxWidth: '420px',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
        boxShadow: '0 12px 32px rgba(0,0,0,0.4)',
      }}
    >
      <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.05rem', fontWeight: 800 }}>
        <ShieldAlert size={20} color="#EF4444" />
        {t('screenshot.blocked_title')}
      </span>
      <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55 }}>{t('screenshot.blocked_text')}</p>
      <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700 }}>
        {t('screenshot.attempt_at')}: {new Date(attemptAt).toLocaleTimeString()}
      </p>
      <button
        type="button"
        onClick={onClose}
        className="premium-btn premium-btn-primary"
        style={{ alignSelf: 'flex-end', height: '40px', padding: '0 1.1rem' }}
        autoFocus
      >
        {t('screenshot.understand')}
      </button>
    </div>
  </div>
);

/** The honest note, in the product copy itself. */
export const ScreenshotHonestNote: React.FC = () => (
  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.55, margin: 0 }}>
    <strong style={{ color: 'var(--text-main)' }}>{t('screenshot.note_title')}:</strong> {t('screenshot.note_text')}
  </p>
);

