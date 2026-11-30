// Parity Wave I: per-thread chat settings screen. Mute a thread plus
// per-thread notification settings (all messages, mentions only,
// muted). Muting is real: the app checks the stored mode before it
// raises the in-app banner, plays the chime, or counts the thread
// unread, so a muted thread stays silent. The setting is saved on this
// device at once and to the server when the setup has run; until Suku
// runs giinmeet_parity_group_settings.sql the panel says it is saved
// on this device only.
import React, { useEffect, useState } from 'react';
import { BellOff, Settings, Users, X } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import {
  getThreadNotifyMode, mergeServerThreadSettings, setThreadNotifyMode,
  type ThreadNotifyMode,
} from '../utils/chatSettings';

interface ChatSettingsPanelProps {
  threadId: string;
  threadName: string;
  isGroup: boolean;
  onClose: () => void;
  onOpenGroupSettings?: () => void;
  onChanged?: () => void;
}

const MODES: { value: ThreadNotifyMode; titleKey: string; hintKey: string }[] = [
  { value: 'all', titleKey: 'chatset.notify_all', hintKey: 'chatset.notify_all_hint' },
  { value: 'mentions', titleKey: 'chatset.notify_mentions', hintKey: 'chatset.notify_mentions_hint' },
  { value: 'muted', titleKey: 'chatset.notify_muted', hintKey: 'chatset.notify_muted_hint' },
];

export const ChatSettingsPanel: React.FC<ChatSettingsPanelProps> = ({
  threadId,
  threadName,
  isGroup,
  onClose,
  onOpenGroupSettings,
  onChanged,
}) => {
  const [mode, setMode] = useState<ThreadNotifyMode>(() => getThreadNotifyMode(threadId));
  const [saving, setSaving] = useState(false);
  const [serverState, setServerState] = useState<'unknown' | 'server' | 'local'>('unknown');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    giinApi.listChatSettings().then((res: any) => {
      if (!alive) return;
      if (res?.ok && Array.isArray(res.settings)) {
        mergeServerThreadSettings(res.settings);
        setMode(getThreadNotifyMode(threadId));
        setServerState('server');
      } else if (res?.error === 'NOT_CONFIGURED') {
        setServerState('local');
      }
    }).catch(() => { /* local copy still applies */ });
    return () => { alive = false; };
  }, [threadId]);

  const handlePick = async (next: ThreadNotifyMode) => {
    if (saving || next === mode) return;
    setMode(next);
    setErrorMsg(null);
    setSaving(true);
    const local = setThreadNotifyMode(threadId, next, false);
    try {
      const res: any = await giinApi.saveChatSettings(threadId, next);
      if (res?.ok) {
        setThreadNotifyMode(threadId, next, true);
        setServerState('server');
      } else if (res?.error === 'NOT_CONFIGURED' || res?.reason === 'NO_SESSION') {
        setServerState('local');
      } else {
        setServerState('local');
        setErrorMsg(res?.message || res?.reason || t('chatset.could_not_save_server'));
      }
    } catch {
      setServerState('local');
    } finally {
      setSaving(false);
      if (onChanged) onChanged();
    }
    void local;
  };

  const visibleModes = isGroup ? MODES : MODES.filter((m) => m.value !== 'mentions');

  return (
    <div
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.6)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 9999, padding: '1rem',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%', maxWidth: '480px', maxHeight: '90vh', overflowY: 'auto',
          backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-lg)', padding: '1.5rem',
          display: 'flex', flexDirection: 'column', gap: '1.25rem',
          animation: 'pop-in 0.25s ease',
        }}
      >
        <div className="flex-between">
          <h3 style={{ fontSize: '1.1rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings size={18} color="var(--color-primary)" />
            <span>{t('chatset.title')}</span>
          </h3>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.5rem' }}
            aria-label={t('chatset.close')}
          >
            <X size={20} />
          </button>
        </div>

        <div>
          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>{threadName}</div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.25rem 0 0', lineHeight: 1.5 }}>
            {t('chatset.subtitle')}
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <BellOff size={13} />
            <span>{t('chatset.notifications')}</span>
          </h4>
          {visibleModes.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => handlePick(m.value)}
              disabled={saving}
              style={{
                display: 'flex', alignItems: 'flex-start', gap: '0.75rem', textAlign: 'left',
                padding: '0.75rem', borderRadius: 'var(--radius-md)', cursor: 'pointer',
                border: mode === m.value ? '2px solid var(--color-primary)' : '1px solid var(--border-color)',
                backgroundColor: mode === m.value ? 'rgba(var(--color-primary-rgb), 0.06)' : 'var(--bg-card)',
              }}
            >
              <span
                style={{
                  width: '18px', height: '18px', borderRadius: '50%', flexShrink: 0, marginTop: '2px',
                  border: mode === m.value ? '6px solid var(--color-primary)' : '2px solid var(--text-muted)',
                  boxSizing: 'border-box',
                }}
              />
              <span>
                <span style={{ display: 'block', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>{t(m.titleKey)}</span>
                <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t(m.hintKey)}</span>
              </span>
            </button>
          ))}
        </div>

        {isGroup && onOpenGroupSettings && (
          <button
            type="button"
            onClick={onOpenGroupSettings}
            className="premium-btn premium-btn-secondary"
            style={{ justifyContent: 'center' }}
          >
            <Users size={16} />
            <span>{t('chatset.open_group_settings')}</span>
          </button>
        )}

        {serverState === 'local' && (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
            {t('chatset.saved_on_this_device_only')}
          </p>
        )}
        {serverState === 'server' && (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
            {t('chatset.saved_on_server')}
          </p>
        )}
        {errorMsg && (
          <p style={{ fontSize: '0.8rem', color: '#EF4444', margin: 0, lineHeight: 1.5 }}>{errorMsg}</p>
        )}
      </div>
    </div>
  );
};
