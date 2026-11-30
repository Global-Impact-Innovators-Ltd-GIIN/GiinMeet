// Parity Wave K: the Security settings screen (gap list line 200).
//
// One screen gathering the security settings that already exist plus
// the new PIN two-step setting. The existing settings are NOT rebuilt
// here: each row links to the real place it already lives.
//   * End-to-end encryption, meeting passcode, waiting room: switched
//     on per meeting when you schedule it (Dashboard create form).
//   * Blocked people: the real list from /api/meetings/block, with
//     unblock here and block from inside a meeting.
//   * Two-step verification with a PIN: the only new setting here.
// Screenshot protection is not on this screen: Wave F built it on
// the parity branch and the coordinator merges it in; this copy is
// the clean base and does not have it, so the screen says so plainly
// instead of pretending it is here. App lock is mobile only and has
// no web version.
import React, { useEffect, useState } from 'react';
import { Ban, CalendarDays, ChevronRight, KeyRound, Lock, Shield, ShieldCheck, WifiOff } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';

interface SecuritySettingsProps {
  onNavigate?: (view: string) => void;
}

interface BlockedRow {
  id: string;
  blocked_user_id: string | null;
  blocked_email: string | null;
  reason: string | null;
  created_at: string;
}

type PinMode = 'idle' | 'setup' | 'change';

const digitsOnly = (value: string): string => value.replace(/\D/g, '').slice(0, 6);

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '0.75rem',
  width: '100%',
  textAlign: 'left',
  padding: '0.85rem 1rem',
  border: '1px solid var(--border-color)',
  borderRadius: 'var(--radius-md)',
  backgroundColor: 'var(--bg-card)',
  cursor: 'pointer',
  color: 'var(--text-main)',
};

const pinInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '0.6rem 0.75rem',
  fontSize: '1.1rem',
  letterSpacing: '0.4rem',
  textAlign: 'center',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--border-color)',
  backgroundColor: 'var(--bg-app)',
  color: 'var(--text-main)',
  boxSizing: 'border-box',
};

export const SecuritySettings: React.FC<SecuritySettingsProps> = ({ onNavigate }) => {
  const [pinEnabled, setPinEnabled] = useState<boolean | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [pinMode, setPinMode] = useState<PinMode>('idle');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [removePin, setRemovePin] = useState('');
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const [pinMessage, setPinMessage] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [blocks, setBlocks] = useState<BlockedRow[] | null>(null);
  const [blocksError, setBlocksError] = useState('');
  const [blocksBusy, setBlocksBusy] = useState(false);
  const [blocksMessage, setBlocksMessage] = useState('');

  const refreshPinStatus = async () => {
    const status: any = await giinApi.getPinStatus();
    if (!status?.ok) {
      if (status?.error === 'NOT_CONFIGURED') {
        setNotConfigured(true);
        setPinEnabled(null);
        return;
      }
      setStatusError(status?.message || status?.reason || '');
      return;
    }
    setNotConfigured(false);
    setPinEnabled(!!status.enabled);
  };

  useEffect(() => {
    refreshPinStatus();
  }, []);

  const resetPinForms = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setRemovePin('');
    setShowRemoveConfirm(false);
    setPinMode('idle');
  };

  const handleSetup = async () => {
    setPinError('');
    setPinMessage('');
    if (newPin.length < 4) {
      setPinError(t('pin.pin_is_4_to_6'));
      return;
    }
    if (newPin !== confirmPin) {
      setPinError(t('pin.pins_do_not_match'));
      return;
    }
    setPinBusy(true);
    const res: any = await giinApi.pinAction('setup', { pin: newPin, confirmPin });
    setPinBusy(false);
    if (res?.ok) {
      setPinMessage(t('pin.pin_set'));
      resetPinForms();
      refreshPinStatus();
      return;
    }
    if (res?.error === 'NOT_CONFIGURED') setNotConfigured(true);
    setPinError(res?.message || t('pin.wrong_pin'));
  };

  const handleChange = async () => {
    setPinError('');
    setPinMessage('');
    if (newPin.length < 4) {
      setPinError(t('pin.pin_is_4_to_6'));
      return;
    }
    if (newPin !== confirmPin) {
      setPinError(t('pin.pins_do_not_match'));
      return;
    }
    setPinBusy(true);
    const res: any = await giinApi.pinAction('change', { currentPin, pin: newPin, confirmPin });
    setPinBusy(false);
    if (res?.ok) {
      setPinMessage(t('pin.pin_changed'));
      resetPinForms();
      return;
    }
    if (res?.error === 'PIN_LOCKED') setPinError(t('pin.locked_no_time'));
    else setPinError(res?.message || t('pin.wrong_pin'));
  };

  const handleRemoveWithPin = async () => {
    setPinError('');
    setPinMessage('');
    if (removePin.length < 4) {
      setPinError(t('pin.pin_is_4_to_6'));
      return;
    }
    setPinBusy(true);
    const res: any = await giinApi.pinAction('remove', { pin: removePin });
    setPinBusy(false);
    if (res?.ok) {
      setPinMessage(t('pin.pin_removed'));
      resetPinForms();
      refreshPinStatus();
      return;
    }
    if (res?.error === 'PIN_LOCKED') setPinError(t('pin.locked_no_time'));
    else setPinError(res?.message || t('pin.wrong_pin'));
  };

  const handleRemoveConfirmed = async () => {
    setPinError('');
    setPinMessage('');
    setPinBusy(true);
    const res: any = await giinApi.pinAction('remove', { confirmed: true });
    setPinBusy(false);
    if (res?.ok) {
      setPinMessage(t('pin.pin_removed'));
      resetPinForms();
      refreshPinStatus();
      return;
    }
    setPinError(res?.message || t('pin.wrong_pin'));
  };

  const loadBlocks = async () => {
    setBlocksBusy(true);
    setBlocksError('');
    setBlocksMessage('');
    try {
      const rows = await giinApi.getBlocks();
      setBlocks(Array.isArray(rows) ? rows : []);
    } catch {
      setBlocksError(t('security.could_not_load_blocked'));
    }
    setBlocksBusy(false);
  };

  const handleUnblock = async (email: string | null) => {
    if (!email) return;
    setBlocksBusy(true);
    try {
      await giinApi.unblockUser(email);
      setBlocksMessage(t('security.unblocked'));
      await loadBlocks();
    } catch {
      setBlocksError(t('security.could_not_load_blocked'));
    }
    setBlocksBusy(false);
  };

  const primaryBtn: React.CSSProperties = {
    padding: '0.6rem 1rem',
    borderRadius: 'var(--radius-md)',
    border: 'none',
    backgroundColor: 'var(--color-primary)',
    color: 'white',
    fontSize: '0.85rem',
    fontWeight: 600,
    cursor: 'pointer',
  };

  const softBtn: React.CSSProperties = {
    padding: '0.6rem 1rem',
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-app)',
    color: 'var(--text-main)',
    fontSize: '0.85rem',
    fontWeight: 600,
    cursor: 'pointer',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '780px', width: '100%' }}>
      {/* Two-step verification with a PIN (New 42, the new setting). */}
      <section style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-card)', padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <KeyRound size={18} color="var(--color-primary)" />
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: '0.95rem', display: 'block' }}>{t('security.two_step')}</strong>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('security.two_step_desc')}</span>
          </div>
          {pinEnabled === true && (
            <span className="badge badge-success" style={{ fontSize: '0.65rem', padding: '2px 8px' }}>ON</span>
          )}
          {pinEnabled === false && (
            <span className="badge" style={{ fontSize: '0.65rem', padding: '2px 8px' }}>OFF</span>
          )}
        </div>

        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.6, margin: '0.75rem 0 0' }}>
          {pinEnabled ? t('pin.on_hint') : t('pin.off_hint')}
        </p>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.6, margin: '0.5rem 0 0' }}>
          {t('pin.how_recovery_works')}
        </p>
        {notConfigured && (
          <p style={{ fontSize: '0.85rem', color: '#B91C1C', lineHeight: 1.6, margin: '0.75rem 0 0' }}>
            {t('pin.not_configured')}
          </p>
        )}
        {statusError && !notConfigured && (
          <p style={{ fontSize: '0.85rem', color: '#B91C1C', lineHeight: 1.6, margin: '0.75rem 0 0' }}>{statusError}</p>
        )}
        {pinMessage && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.6, margin: '0.75rem 0 0' }}>{pinMessage}</p>
        )}
        {pinError && (
          <p style={{ fontSize: '0.85rem', color: '#B91C1C', lineHeight: 1.6, margin: '0.75rem 0 0' }}>{pinError}</p>
        )}

        {!notConfigured && pinEnabled === false && pinMode === 'idle' && (
          <button type="button" onClick={() => setPinMode('setup')} disabled={pinBusy} style={{ ...primaryBtn, marginTop: '1rem' }}>
            {t('pin.set_pin')}
          </button>
        )}

        {!notConfigured && pinEnabled === true && pinMode === 'idle' && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '1rem' }}>
            <button type="button" onClick={() => setPinMode('change')} disabled={pinBusy} style={softBtn}>
              {t('pin.change_pin')}
            </button>
          </div>
        )}

        {pinEnabled === true && pinMode === 'idle' && !notConfigured && (
          <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.6, margin: '0 0 0.5rem' }}>
              {t('pin.remove_current')}
            </p>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.4rem' }}>{t('pin.enter_current_pin')}</label>
            <input
              type="password"
              inputMode="numeric"
              value={removePin}
              onChange={(e) => { setPinError(''); setRemovePin(digitsOnly(e.target.value)); }}
              placeholder="••••••"
              style={pinInputStyle}
            />
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
              <button type="button" onClick={handleRemoveWithPin} disabled={removePin.length < 4 || pinBusy} style={primaryBtn}>
                {t('pin.remove_pin')}
              </button>
              {!showRemoveConfirm ? (
                <button type="button" onClick={() => setShowRemoveConfirm(true)} disabled={pinBusy} style={softBtn}>
                  {t('pin.confirm_remove')}
                </button>
              ) : (
                <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('pin.confirm_remove_body')}</span>
                  <button type="button" onClick={handleRemoveConfirmed} disabled={pinBusy} style={{ ...primaryBtn, backgroundColor: '#B91C1C' }}>
                    {t('pin.confirm_remove_button')}
                  </button>
                  <button type="button" onClick={() => setShowRemoveConfirm(false)} disabled={pinBusy} style={softBtn}>
                    {t('pin.cancel')}
                  </button>
                </span>
              )}
            </div>
          </div>
        )}

        {(pinMode === 'setup' || pinMode === 'change') && (
          <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {pinMode === 'change' && (
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.4rem' }}>{t('pin.enter_current_pin')}</label>
                <input
                  type="password"
                  inputMode="numeric"
                  value={currentPin}
                  onChange={(e) => { setPinError(''); setCurrentPin(digitsOnly(e.target.value)); }}
                  placeholder="••••••"
                  style={pinInputStyle}
                />
              </div>
            )}
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.4rem' }}>{t('pin.enter_new_pin')}</label>
              <input
                type="password"
                inputMode="numeric"
                value={newPin}
                onChange={(e) => { setPinError(''); setNewPin(digitsOnly(e.target.value)); }}
                placeholder="••••••"
                style={pinInputStyle}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.4rem' }}>{t('pin.confirm_pin')}</label>
              <input
                type="password"
                inputMode="numeric"
                value={confirmPin}
                onChange={(e) => { setPinError(''); setConfirmPin(digitsOnly(e.target.value)); }}
                placeholder="••••••"
                style={pinInputStyle}
              />
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('pin.pin_is_4_to_6')}</p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={pinMode === 'setup' ? handleSetup : handleChange}
                disabled={pinBusy || newPin.length < 4 || confirmPin.length < 4 || (pinMode === 'change' && currentPin.length < 4)}
                style={primaryBtn}
              >
                {pinMode === 'setup' ? t('pin.set_pin') : t('pin.save_new_pin')}
              </button>
              <button type="button" onClick={resetPinForms} disabled={pinBusy} style={softBtn}>
                {t('pin.cancel')}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Existing settings, each row opening its real place. */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <button type="button" onClick={() => onNavigate && onNavigate('schedule')} style={rowStyle}>
          <ShieldCheck size={18} color="var(--color-primary)" />
          <span style={{ flex: 1 }}>
            <strong style={{ fontSize: '0.9rem', display: 'block' }}>{t('security.e2ee')}</strong>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('security.e2ee_desc')}</span>
          </span>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            {t('security.open_schedule')} <ChevronRight size={15} />
          </span>
        </button>

        <button type="button" onClick={() => onNavigate && onNavigate('schedule')} style={rowStyle}>
          <Lock size={18} color="var(--color-primary)" />
          <span style={{ flex: 1 }}>
            <strong style={{ fontSize: '0.9rem', display: 'block' }}>{t('security.passcode')}</strong>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('security.passcode_desc')}</span>
          </span>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            {t('security.open_schedule')} <ChevronRight size={15} />
          </span>
        </button>

        <button type="button" onClick={() => onNavigate && onNavigate('schedule')} style={rowStyle}>
          <CalendarDays size={18} color="var(--color-primary)" />
          <span style={{ flex: 1 }}>
            <strong style={{ fontSize: '0.9rem', display: 'block' }}>{t('security.waiting_room')}</strong>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('security.waiting_room_desc')}</span>
          </span>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            {t('security.open_schedule')} <ChevronRight size={15} />
          </span>
        </button>

        <button type="button" onClick={() => onNavigate && onNavigate('offline')} style={rowStyle}>
          <WifiOff size={18} color="var(--color-primary)" />
          <span style={{ flex: 1 }}>
            <strong style={{ fontSize: '0.9rem', display: 'block' }}>{t('security.offline_row')}</strong>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('security.offline_desc')}</span>
          </span>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            {t('security.open_offline')} <ChevronRight size={15} />
          </span>
        </button>
      </section>

      {/* Blocked people: the real list, unblock here. */}
      <section style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-card)', padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Ban size={18} color="var(--color-primary)" />
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: '0.95rem', display: 'block' }}>{t('security.blocked')}</strong>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('security.blocked_desc')}</span>
          </div>
        </div>
        {blocks === null && (
          <button type="button" onClick={loadBlocks} disabled={blocksBusy} style={{ ...softBtn, marginTop: '0.75rem' }}>
            {t('security.load_blocked')}
          </button>
        )}
        {blocks !== null && blocks.length === 0 && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.75rem 0 0' }}>{t('security.no_blocked')}</p>
        )}
        {blocks !== null && blocks.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem' }}>
            {blocks.map((b) => (
              <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                <span style={{ fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {b.blocked_email || b.blocked_user_id || ''}
                  {b.reason ? <span style={{ color: 'var(--text-muted)' }}> ({b.reason})</span> : null}
                </span>
                <button
                  type="button"
                  onClick={() => handleUnblock(b.blocked_email)}
                  disabled={blocksBusy || !b.blocked_email}
                  style={{ ...softBtn, padding: '0.35rem 0.75rem', fontSize: '0.75rem', flexShrink: 0 }}
                >
                  {t('security.unblock')}
                </button>
              </div>
            ))}
          </div>
        )}
        {blocksError && (
          <p style={{ fontSize: '0.85rem', color: '#B91C1C', lineHeight: 1.6, margin: '0.75rem 0 0' }}>{blocksError}</p>
        )}
        {blocksMessage && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.6, margin: '0.75rem 0 0' }}>{blocksMessage}</p>
        )}
      </section>

      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>
        <Shield size={13} style={{ verticalAlign: '-2px', marginRight: '0.3rem' }} />
        {t('security.screenshot_note')} {t('security.app_lock_note')}
      </p>
    </div>
  );
};
