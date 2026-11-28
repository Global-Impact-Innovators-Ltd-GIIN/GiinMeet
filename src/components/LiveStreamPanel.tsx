import React, { useCallback, useEffect, useState } from 'react';
import { Radio, Square, Loader2 } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t, useUiLanguage } from '../i18n';

// Phase 3 (A12), live stream to YouTube, Facebook, TikTok and other
// platforms that offer monetization. Host-only panel.
//
// The host picks a platform, pastes that platform's RTMP server URL
// and stream key, and starts the stream. The server route starts a
// LiveKit egress to the RTMP URL. The stream key lives only in this
// component's state for this session: it is sent once with the start
// request, cleared from the field as soon as the stream is live, and
// never written to storage, never logged, and never shown again.
// Stopping needs no key, the server stops the live egress by room.
//
// The panel says plainly that streaming runs on LiveKit Cloud and
// may carry usage cost, and that TikTok streaming needs a TikTok
// account with LIVE access.

export type StreamPlatform = 'youtube' | 'facebook' | 'tiktok' | 'custom';

const PLATFORM_RTMP_URLS: Record<StreamPlatform, string> = {
  youtube: 'rtmp://a.rtmp.youtube.com/live2',
  facebook: 'rtmps://live-api-s.facebook.com:443/rtmp/',
  // TikTok has no fixed ingest URL: the host copies their own RTMP
  // URL and stream key from TikTok Live Studio.
  tiktok: '',
  custom: '',
};

const PLATFORM_LABELS: Record<StreamPlatform, string> = {
  youtube: 'YouTube',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  custom: 'Custom RTMP',
};

interface LiveStreamPanelProps {
  meetingId: string;
  roomSlug: string;
  onStreamingChange?: (isLive: boolean, platform: StreamPlatform | null) => void;
}

export const LiveStreamPanel: React.FC<LiveStreamPanelProps> = ({ meetingId, roomSlug, onStreamingChange }) => {
  useUiLanguage();
  const [platform, setPlatform] = useState<StreamPlatform>('youtube');
  const [rtmpUrl, setRtmpUrl] = useState(PLATFORM_RTMP_URLS.youtube);
  const [streamKey, setStreamKey] = useState('');
  const [isLive, setIsLive] = useState(false);
  const [livePlatform, setLivePlatform] = useState<StreamPlatform | null>(null);
  const [liveSince, setLiveSince] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusChecked, setStatusChecked] = useState(false);

  // On open, ask the server whether this room is already streaming
  // (for example the host reloaded the page mid-stream), so the panel
  // shows the true state instead of a fresh form.
  const refreshStatus = useCallback(async () => {
    try {
      const data = await giinApi.getStreamStatus(meetingId, roomSlug);
      setIsLive(!!data.streaming);
      // Status does not carry the platform, so keep whatever the
      // panel already knew and never guess one.
      setLivePlatform((prev) => (data.streaming ? prev : null));
      setLiveSince(data.streaming ? (data.active?.[0]?.startedAt || null) : null);
      onStreamingChange?.(!!data.streaming, null);
    } catch (e) {
      // The panel still works: start reports the true state.
    } finally {
      setStatusChecked(true);
    }
  }, [meetingId, roomSlug, onStreamingChange]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const handlePlatformChange = (next: StreamPlatform) => {
    setPlatform(next);
    setRtmpUrl(PLATFORM_RTMP_URLS[next]);
    setErrorMsg('');
  };

  const handleStart = async () => {
    setErrorMsg('');
    if (!streamKey.trim()) {
      setErrorMsg(t('stream.key_required'));
      return;
    }
    if (!/^rtmps?:\/\//i.test(rtmpUrl.trim())) {
      setErrorMsg(t('stream.url_required'));
      return;
    }
    setBusy(true);
    try {
      const data = await giinApi.startStream(meetingId, roomSlug, platform, rtmpUrl.trim(), streamKey.trim());
      // The key has done its job: clear it at once, it is never kept
      // in the client beyond this session.
      setStreamKey('');
      setIsLive(true);
      setLivePlatform((data.platform as StreamPlatform) || platform);
      setLiveSince(data.startedAt || new Date().toISOString());
      onStreamingChange?.(true, (data.platform as StreamPlatform) || platform);
    } catch (e: any) {
      setErrorMsg(e?.message || t('stream.start_failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      await giinApi.stopStream(meetingId, roomSlug);
      setIsLive(false);
      setLivePlatform(null);
      setLiveSince(null);
      onStreamingChange?.(false, null);
    } catch (e: any) {
      setErrorMsg(e?.message || t('stream.stop_failed'));
    } finally {
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    height: '42px',
    padding: '0 0.75rem',
    borderRadius: '6px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-app)',
    color: 'var(--text-main)',
    fontSize: '0.85rem',
  };
  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.8rem',
    fontWeight: 600,
    color: 'var(--text-main)',
    marginBottom: '0.35rem',
  };
  const hintStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.75rem',
    color: 'var(--text-muted)',
    marginTop: '0.35rem',
    lineHeight: 1.45,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} aria-label={t('stream.title')}>
      <div>
        <h4 style={{ color: 'var(--text-main)', fontFamily: 'var(--font-heading)', fontSize: '1.05rem', margin: '0 0 0.35rem' }}>
          {t('stream.title')}
        </h4>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('stream.hint')}
        </span>
      </div>

      {/* Live indicator, visible while streaming. */}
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
          backgroundColor: isLive ? 'rgba(239, 68, 68, 0.12)' : 'var(--bg-app)',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            backgroundColor: isLive ? '#EF4444' : '#64748B',
            flexShrink: 0,
          }}
        />
        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
          {isLive
            ? (livePlatform ? t('stream.live_now', { v1: PLATFORM_LABELS[livePlatform] }) : t('stream.live_now_plain'))
            : t('stream.not_live')}
        </span>
        {isLive && liveSince && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
            {new Date(liveSince).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
      </div>

      {!isLive && (
        <>
          <div>
            <label htmlFor="stream-platform" style={labelStyle}>{t('stream.platform')}</label>
            <select
              id="stream-platform"
              value={platform}
              onChange={(e) => handlePlatformChange(e.target.value as StreamPlatform)}
              disabled={busy}
              style={{ ...inputStyle, cursor: 'pointer' }}
            >
              {(Object.keys(PLATFORM_LABELS) as StreamPlatform[]).map((p) => (
                <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>
              ))}
            </select>
            {platform === 'tiktok' && (
              <span style={hintStyle}>{t('stream.tiktok_note')}</span>
            )}
          </div>

          <div>
            <label htmlFor="stream-rtmp-url" style={labelStyle}>{t('stream.rtmp_url')}</label>
            <input
              id="stream-rtmp-url"
              type="text"
              inputMode="url"
              autoComplete="off"
              value={rtmpUrl}
              onChange={(e) => setRtmpUrl(e.target.value)}
              disabled={busy}
              placeholder="rtmp://"
              style={inputStyle}
            />
            <span style={hintStyle}>{t('stream.rtmp_url_hint')}</span>
          </div>

          <div>
            <label htmlFor="stream-key" style={labelStyle}>{t('stream.stream_key')}</label>
            <input
              id="stream-key"
              type="password"
              autoComplete="off"
              value={streamKey}
              onChange={(e) => setStreamKey(e.target.value)}
              disabled={busy}
              placeholder={t('stream.stream_key_placeholder')}
              style={inputStyle}
            />
            <span style={hintStyle}>{t('stream.key_hint')}</span>
          </div>

          <button
            type="button"
            onClick={handleStart}
            disabled={busy || !statusChecked}
            className="premium-btn premium-btn-danger"
            style={{ width: '100%', justifyContent: 'center', height: '44px', backgroundColor: '#EF4444' }}
          >
            {busy ? <Loader2 size={16} className="spin" /> : <Radio size={16} />}
            <span>{busy ? t('stream.starting') : t('stream.start')}</span>
          </button>
        </>
      )}

      {isLive && (
        <button
          type="button"
          onClick={handleStop}
          disabled={busy}
          className="premium-btn premium-btn-secondary"
          style={{ width: '100%', justifyContent: 'center', height: '44px' }}
        >
          {busy ? <Loader2 size={16} className="spin" /> : <Square size={16} />}
          <span>{busy ? t('stream.stopping') : t('stream.stop')}</span>
        </button>
      )}

      {errorMsg && (
        <span role="alert" style={{ fontSize: '0.8rem', color: '#FCA5A5', lineHeight: 1.45 }}>
          {errorMsg}
        </span>
      )}

      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('stream.cost_note')}
      </span>
    </div>
  );
};
