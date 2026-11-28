import React, { useState } from 'react';
import { Video, VideoOff, Mic, MicOff, Users, Megaphone, Loader2 } from 'lucide-react';
import { t, useUiLanguage } from '../i18n';

// Phase 3 (A13), backstage green room for events. Content-only panel,
// the meeting room renders the side panel frame around it.
//
// Before the event goes live, speakers and hosts wait here in the
// backstage green room: they can see their own camera and microphone
// state and who else is backstage, while the audience waits in the
// lobby. The host presses Go live, the lobby is admitted, and the
// speakers already in the main room are never disrupted: no one is
// re-admitted, no token is re-minted, nobody drops.

export interface BackstagePerson {
  name: string;
  role: string;
}

interface GreenRoomPanelProps {
  meetingTitle: string;
  isHost: boolean;
  enabled: boolean;
  live: boolean;
  configured: boolean;
  isVideoOn: boolean;
  isMuted: boolean;
  backstage: BackstagePerson[];
  waitingCount: number;
  onToggleEnabled: (enabled: boolean) => Promise<void>;
  onGoLive: () => Promise<{ admitted: number; waitingLeft: number } | null>;
}

export const GreenRoomPanel: React.FC<GreenRoomPanelProps> = ({
  meetingTitle,
  isHost,
  enabled,
  live,
  configured,
  isVideoOn,
  isMuted,
  backstage,
  waitingCount,
  onToggleEnabled,
  onGoLive,
}) => {
  useUiLanguage();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [goLiveResult, setGoLiveResult] = useState<string | null>(null);

  const handleToggle = async () => {
    setErrorMsg('');
    setGoLiveResult(null);
    setBusy(true);
    try {
      await onToggleEnabled(!enabled);
    } catch (e: any) {
      setErrorMsg(e?.message || t('greenroom.toggle_failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleGoLive = async () => {
    setErrorMsg('');
    setGoLiveResult(null);
    setBusy(true);
    try {
      const result = await onGoLive();
      if (result) {
        setGoLiveResult(t('greenroom.went_live', { v1: result.admitted }));
      }
    } catch (e: any) {
      setErrorMsg(e?.message || t('greenroom.golive_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} aria-label={t('greenroom.title')}>
      <div>
        <h4 style={{ color: 'var(--text-main)', fontFamily: 'var(--font-heading)', fontSize: '1.05rem', margin: '0 0 0.35rem' }}>
          {t('greenroom.title')}
        </h4>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('greenroom.hint')}
        </span>
      </div>

      {!configured && (
        <span role="alert" style={{ fontSize: '0.8rem', color: '#FCA5A5', lineHeight: 1.45 }}>
          {t('greenroom.not_configured')}
        </span>
      )}

      {/* Event state: backstage or live. */}
      <div
        role="status"
        aria-live="polite"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0.6rem 0.75rem',
          borderRadius: '6px',
          border: '1px solid var(--border-color)',
          backgroundColor: live ? 'rgba(34, 197, 94, 0.12)' : 'var(--bg-app)',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            backgroundColor: live ? '#22C55E' : '#F59E0B',
            flexShrink: 0,
          }}
        />
        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
          {live
            ? t('greenroom.live')
            : enabled
              ? t('greenroom.backstage')
              : t('greenroom.off')}
        </span>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
          {t('greenroom.lobby_count', { v1: waitingCount })}
        </span>
      </div>

      {/* Own camera and microphone check. The toggles live on the
          control bar; this panel shows the state so a speaker can
          check it before going live. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {t('greenroom.your_check')}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-main)' }}>
          {isVideoOn ? <Video size={16} aria-hidden="true" /> : <VideoOff size={16} aria-hidden="true" />}
          <span>{isVideoOn ? t('greenroom.camera_on') : t('greenroom.camera_off')}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-main)' }}>
          {isMuted ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
          <span>{isMuted ? t('greenroom.mic_muted') : t('greenroom.mic_live')}</span>
        </div>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {t('greenroom.check_hint')}
        </span>
      </div>

      {/* Who is backstage with you. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          <Users size={12} aria-hidden="true" style={{ marginRight: '0.3rem', verticalAlign: '-1px' }} />
          {t('greenroom.backstage_with_you', { v1: backstage.length })}
        </span>
        {backstage.length === 0 ? (
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('greenroom.nobody_backstage')}</span>
        ) : (
          <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
            {backstage.map((p, i) => (
              <li key={`${p.name}-${i}`}>{p.name}{p.role ? ` (${p.role})` : ''}</li>
            ))}
          </ul>
        )}
      </div>

      {isHost && configured && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-main)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={enabled}
              disabled={busy || live}
              onChange={handleToggle}
              style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
            />
            <span>{t('greenroom.enable')}</span>
          </label>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {t('greenroom.enable_hint')}
          </span>
          <button
            type="button"
            onClick={handleGoLive}
            disabled={busy || !enabled || live}
            className="premium-btn premium-btn-accent"
            style={{ width: '100%', justifyContent: 'center', height: '44px' }}
          >
            {busy ? <Loader2 size={16} className="spin" /> : <Megaphone size={16} />}
            <span>{live ? t('greenroom.already_live') : t('greenroom.go_live')}</span>
          </button>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {t('greenroom.golive_hint')}
          </span>
        </div>
      )}

      {goLiveResult && (
        <span role="status" style={{ fontSize: '0.8rem', color: '#86EFAC', lineHeight: 1.45 }}>
          {goLiveResult}
        </span>
      )}
      {errorMsg && (
        <span role="alert" style={{ fontSize: '0.8rem', color: '#FCA5A5', lineHeight: 1.45 }}>
          {errorMsg}
        </span>
      )}
      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('greenroom.event_name', { v1: meetingTitle })}
      </span>
    </div>
  );
};
