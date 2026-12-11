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

export type StreamPlatform = 'tiktok' | 'youtube' | 'facebook' | 'x' | 'custom';

const PLATFORM_RTMP_URLS: Record<StreamPlatform, string> = {
  youtube: 'rtmp://a.rtmp.youtube.com/live2',
  facebook: 'rtmps://live-api-s.facebook.com:443/rtmp/',
  // TikTok has no fixed ingest URL: the host copies their own RTMP
  // URL and stream key from TikTok Live Studio.
  tiktok: '',
  x: '',
  custom: '',
};

const PLATFORM_LABELS: Record<StreamPlatform, string> = {
  tiktok: 'TikTok',
  youtube: 'YouTube',
  facebook: 'Facebook',
  x: 'X',
  custom: 'Custom RTMP',
};
// One short line per platform: where the key comes from. No walls.
const PLATFORM_KEY_HINTS: Record<StreamPlatform, string> = {
  tiktok: 'RTMP URL and key: TikTok Live Studio, if your account has LIVE access.',
  youtube: 'Stream key: YouTube Studio, Go Live.',
  facebook: 'Stream key: Facebook Live Producer.',
  x: 'RTMP URL and key: X Media Studio, Producer.',
  custom: 'Paste any RTMP server URL and key.',
};

interface LiveStreamPanelProps {
  meetingId: string;
  roomSlug: string;
  onStreamingChange?: (isLive: boolean, platform: StreamPlatform | null) => void;
  onPlatformSelect?: (platform: StreamPlatform) => void;
}

export const LiveStreamPanel: React.FC<LiveStreamPanelProps> = ({ meetingId, roomSlug, onStreamingChange, onPlatformSelect }) => {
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
  const [egressId, setEgressId] = useState<string | null>(null);
  const [egressStatus, setEgressStatus] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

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
      setEgressId(data.streaming ? (data.active?.[0]?.egressId || null) : null);
      setEgressStatus(data.streaming && typeof data.active?.[0]?.status === 'number' ? data.active[0].status : null);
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

  // Stream health: tick the live duration every second and re-check
  // the egress status with the server every 15 seconds while live.
  useEffect(() => {
    if (!isLive) return;
    const tick = window.setInterval(() => setNowTick(Date.now()), 1000);
    const poll = window.setInterval(() => { refreshStatus(); }, 15000);
    return () => { window.clearInterval(tick); window.clearInterval(poll); };
  }, [isLive, refreshStatus]);

  const handlePlatformChange = (next: StreamPlatform) => {
    setPlatform(next);
    setRtmpUrl(PLATFORM_RTMP_URLS[next]);
    onPlatformSelect?.(next);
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
      setEgressId(data.egressId || null);
      setEgressStatus(0);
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
      setEgressId(null);
      setEgressStatus(null);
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
    fontWeight: 800,
    color: '#F1F5F9',
    marginBottom: '0.35rem',
  };
  const hintStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.75rem',
    color: '#B6C2D6',
    marginTop: '0.35rem',
    lineHeight: 1.45,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} aria-label={t('stream.title')}>
      <div>
        <h4 style={{ color: 'var(--text-main)', fontFamily: 'var(--font-heading)', fontSize: '1.05rem', margin: '0 0 0.35rem' }}>
          {t('stream.title')}
        </h4>
        <span style={{ fontSize: '0.82rem', color: '#B6C2D6', lineHeight: 1.45 }}>
          Every platform welcome. Pick one, paste its key, go live.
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


      {/* Stream health, compact and only while live. When not live
          the panel is a clean go-live form, no wall of empty fields.
          Viewer count is not shown: no platform API is connected. */}
      {isLive && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }} aria-label="Stream health">
          <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#F1F5F9' }}>
            {egressStatus === 1 ? 'Live and sending' : egressStatus === 0 ? 'Starting' : 'Live'}
          </span>
          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#B6C2D6' }}>
            {liveSince ? (() => { const secs = Math.max(0, Math.floor((nowTick - new Date(liveSince).getTime()) / 1000)); const h = Math.floor(secs / 3600); const m = Math.floor((secs % 3600) / 60); const sec = secs % 60; return (h > 0 ? h + 'h ' : '') + m + 'm ' + String(sec).padStart(2, '0') + 's'; })() : ''}
          </span>
          <button type="button" onClick={() => refreshStatus()} style={{ marginLeft: 'auto', minHeight: '34px', padding: '0 0.7rem', borderRadius: '8px', border: '1px solid rgba(250,189,2,0.5)', backgroundColor: 'rgba(250,189,2,0.08)', color: '#FDE68A', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer' }}>
            Refresh
          </button>
        </div>
      )}

      {!isLive && (
        <>
          <div>
            <span style={labelStyle}>Platform</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }} role="group" aria-label="Choose platform">
              {(Object.keys(PLATFORM_LABELS) as StreamPlatform[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handlePlatformChange(p)}
                  disabled={busy}
                  aria-pressed={platform === p}
                  style={{
                    padding: '0.5rem 0.9rem', borderRadius: '999px', minHeight: '42px',
                    border: platform === p ? '1px solid var(--color-accent)' : '1px solid rgba(255,255,255,0.25)',
                    backgroundColor: platform === p ? 'rgba(250,189,2,0.16)' : 'rgba(255,255,255,0.05)',
                    color: platform === p ? '#FDE68A' : '#F1F5F9',
                    fontSize: '0.85rem', fontWeight: 800, cursor: 'pointer',
                  }}
                >
                  {PLATFORM_LABELS[p]}
                </button>
              ))}
            </div>
            <span style={hintStyle}>{PLATFORM_KEY_HINTS[platform]}</span>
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
            <span style={hintStyle}>Sent once, never stored. Keep it private.</span>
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

      <span style={{ fontSize: '0.75rem', color: '#B6C2D6', lineHeight: 1.45 }}>
        Streaming runs on LiveKit Cloud and may carry usage cost.
      </span>
    </div>
  );
};
