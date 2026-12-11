import React, { useCallback, useEffect, useState } from 'react';
import { Radio, Square, Loader2 } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t, useUiLanguage } from '../i18n';

// Live streaming and multistream (Suku, 2026-12-11): the host can go
// live on several platforms at once, for example TikTok, YouTube and
// Facebook together. Each selected destination has its own RTMP URL
// and stream key and runs as its own LiveKit egress, so health and
// stop are per platform and each platform receives its own shape:
// TikTok portrait 720x1280, YouTube, Facebook and X landscape
// 1280x720. Nothing is silently distorted. Cost honesty, shown in
// the panel: every destination is a separate egress billed per
// minute on the LiveKit plan.
//
// Stream keys live only in this component's state, are sent once with
// the start request, cleared as soon as that destination is live, and
// never stored, logged or shown again.

export type StreamPlatform = 'tiktok' | 'youtube' | 'facebook' | 'x' | 'custom';

const PLATFORM_RTMP_URLS: Record<StreamPlatform, string> = {
  youtube: 'rtmp://a.rtmp.youtube.com/live2',
  facebook: 'rtmps://live-api-s.facebook.com:443/rtmp/',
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
const PLATFORM_KEY_HINTS: Record<StreamPlatform, string> = {
  tiktok: 'RTMP URL and key: TikTok Live Studio, if your account has LIVE access. Sent portrait 9:16.',
  youtube: 'Stream key: YouTube Studio, Go Live. Sent landscape 16:9.',
  facebook: 'Stream key: Facebook Live Producer. Sent landscape 16:9.',
  x: 'RTMP URL and key: X Media Studio, Producer. Sent landscape 16:9.',
  custom: 'Paste any RTMP server URL and key. Sent landscape 16:9.',
};
const PLATFORM_SHAPES: Record<StreamPlatform, 'portrait' | 'landscape'> = {
  tiktok: 'portrait',
  youtube: 'landscape',
  facebook: 'landscape',
  x: 'landscape',
  custom: 'landscape',
};

interface LiveDestination {
  egressId: string;
  platform: StreamPlatform | null;
  shape: string | null;
  status: number | null;
  startedAt: string | null;
}

interface LiveStreamPanelProps {
  meetingId: string;
  roomSlug: string;
  onStreamingChange?: (isLive: boolean, platform: StreamPlatform | null) => void;
  onPlatformSelect?: (platform: StreamPlatform) => void;
}

export const LiveStreamPanel: React.FC<LiveStreamPanelProps> = ({ meetingId, roomSlug, onStreamingChange, onPlatformSelect }) => {
  useUiLanguage();
  const [selected, setSelected] = useState<StreamPlatform[]>(['youtube']);
  const [urls, setUrls] = useState<Record<StreamPlatform, string>>({ ...PLATFORM_RTMP_URLS });
  const [keys, setKeys] = useState<Record<StreamPlatform, string>>({ tiktok: '', youtube: '', facebook: '', x: '', custom: '' });
  const [live, setLive] = useState<LiveDestination[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusChecked, setStatusChecked] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const isLive = live.length > 0;
  const livePlatforms = new Set(live.map((d) => d.platform).filter(Boolean) as StreamPlatform[]);

  const refreshStatus = useCallback(async () => {
    try {
      const data = await giinApi.getStreamStatus(meetingId, roomSlug);
      setLive((prev) => (data.active || []).map((e) => {
        const known = prev.find((d) => d.egressId === e.egressId);
        return {
          egressId: e.egressId,
          platform: known?.platform ?? null,
          shape: known?.shape ?? null,
          status: typeof e.status === 'number' ? e.status : null,
          startedAt: e.startedAt || known?.startedAt || null,
        };
      }));
      onStreamingChange?.(!!data.streaming, null);
    } catch (e) {
      // The panel still works: start reports the true state.
    } finally {
      setStatusChecked(true);
    }
  }, [meetingId, roomSlug, onStreamingChange]);

  useEffect(() => { refreshStatus(); }, [refreshStatus]);

  useEffect(() => {
    if (!isLive) return;
    const tick = window.setInterval(() => setNowTick(Date.now()), 1000);
    const poll = window.setInterval(() => { refreshStatus(); }, 15000);
    return () => { window.clearInterval(tick); window.clearInterval(poll); };
  }, [isLive, refreshStatus]);

  const togglePlatform = (p: StreamPlatform) => {
    setErrorMsg('');
    setSelected((prev) => {
      const next = prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p];
      if (!prev.includes(p)) onPlatformSelect?.(p);
      return next;
    });
  };

  const startable = selected.filter((p) => !livePlatforms.has(p));

  const handleStart = async () => {
    setErrorMsg('');
    if (startable.length === 0) {
      setErrorMsg('Select at least one platform that is not already live.');
      return;
    }
    for (const p of startable) {
      if (!/^rtmps?:\/\//i.test(urls[p].trim())) {
        setErrorMsg('Paste the RTMP URL for ' + PLATFORM_LABELS[p] + '.');
        return;
      }
      if (!keys[p].trim()) {
        setErrorMsg('Paste the stream key for ' + PLATFORM_LABELS[p] + '.');
        return;
      }
    }
    setBusy(true);
    try {
      const data = await giinApi.startStreams(meetingId, roomSlug, startable.map((p) => ({
        platform: p,
        rtmpUrl: urls[p].trim(),
        streamKey: keys[p].trim(),
        shape: PLATFORM_SHAPES[p],
      })));
      // Keys have done their job: clear every started one at once.
      setKeys((prev) => {
        const next = { ...prev };
        for (const d of data.destinations || []) next[d.platform as StreamPlatform] = '';
        return next;
      });
      setLive((prev) => [
        ...prev,
        ...(data.destinations || []).filter((d) => d.egressId).map((d) => ({
          egressId: d.egressId as string,
          platform: d.platform as StreamPlatform,
          shape: d.shape,
          status: 0,
          startedAt: d.startedAt,
        })),
      ]);
      if (data.failed && data.failed.length > 0) {
        setErrorMsg(data.failed.map((f) => f.message).join(' '));
      }
      onStreamingChange?.(true, (data.destinations?.[0]?.platform as StreamPlatform) || null);
      refreshStatus();
    } catch (e: any) {
      setErrorMsg(e?.message || t('stream.start_failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleStopOne = async (egressId: string) => {
    setErrorMsg('');
    setBusy(true);
    try {
      await giinApi.stopStream(meetingId, roomSlug, egressId);
      setLive((prev) => prev.filter((d) => d.egressId !== egressId));
      refreshStatus();
    } catch (e: any) {
      setErrorMsg(e?.message || t('stream.stop_failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleStopAll = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      await giinApi.stopStream(meetingId, roomSlug);
      setLive([]);
      onStreamingChange?.(false, null);
      refreshStatus();
    } catch (e: any) {
      setErrorMsg(e?.message || t('stream.stop_failed'));
    } finally {
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%', height: '42px', padding: '0 0.75rem', borderRadius: '8px',
    border: '1px solid #3B4A6B', backgroundColor: '#16213A', color: '#F1F5F9', fontSize: '0.85rem',
  };
  const labelStyle: React.CSSProperties = {
    display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#F1F5F9', marginBottom: '0.35rem',
  };
  const hintStyle: React.CSSProperties = {
    display: 'block', fontSize: '0.75rem', color: '#B6C2D6', marginTop: '0.35rem', lineHeight: 1.45,
  };
  const duration = (startedAt: string | null) => {
    if (!startedAt) return '';
    const secs = Math.max(0, Math.floor((nowTick - new Date(startedAt).getTime()) / 1000));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const sec = secs % 60;
    return (h > 0 ? h + 'h ' : '') + m + 'm ' + String(sec).padStart(2, '0') + 's';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }} aria-label={t('stream.title')}>
      <div>
        <h4 style={{ color: '#FFFFFF', fontSize: '1.05rem', margin: '0 0 0.35rem' }}>
          {t('stream.title')}
        </h4>
        <span style={{ fontSize: '0.82rem', color: '#B6C2D6', lineHeight: 1.45 }}>
          Go live on one platform, or several at once. Select each destination, paste its key, one Go live starts them all.
        </span>
      </div>

      {/* Per-destination health, only while live. Viewer counts are
          not shown: no platform API is connected. */}
      {isLive && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }} aria-label="Stream health">
          {live.map((d) => (
            <div key={d.egressId} style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.45)', backgroundColor: 'rgba(239,68,68,0.10)' }}>
              <span aria-hidden="true" style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#EF4444', flexShrink: 0 }} />
              <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#FFFFFF' }}>
                {d.platform ? PLATFORM_LABELS[d.platform] : 'Live destination'}
                {d.shape ? ' (' + (d.shape === 'portrait' ? 'portrait 9:16' : 'landscape 16:9') + ')' : ''}
              </span>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#B6C2D6' }}>
                {d.status === 1 ? 'Live and sending' : d.status === 0 ? 'Starting' : 'Live'} {duration(d.startedAt)}
              </span>
              <button type="button" onClick={() => handleStopOne(d.egressId)} disabled={busy}
                style={{ marginLeft: 'auto', minHeight: '36px', padding: '0 0.75rem', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.6)', backgroundColor: 'rgba(239,68,68,0.14)', color: '#FCA5A5', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}>
                Stop
              </button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" onClick={() => refreshStatus()} style={{ minHeight: '38px', padding: '0 0.8rem', borderRadius: '8px', border: '1px solid rgba(250,189,2,0.5)', backgroundColor: 'rgba(250,189,2,0.08)', color: '#FDE68A', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}>
              Refresh
            </button>
            {live.length > 1 && (
              <button type="button" onClick={handleStopAll} disabled={busy} style={{ flex: 1, minHeight: '38px', borderRadius: '8px', border: 'none', backgroundColor: '#DC2626', color: 'white', fontWeight: 900, fontSize: '0.85rem', cursor: 'pointer' }}>
                Stop all {live.length} destinations
              </button>
            )}
          </div>
        </div>
      )}

      <div>
        <span style={labelStyle}>Platforms (select one or more)</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }} role="group" aria-label="Choose platforms">
          {(Object.keys(PLATFORM_LABELS) as StreamPlatform[]).map((p) => {
            const isOn = selected.includes(p);
            const isPlatformLive = livePlatforms.has(p);
            return (
              <button
                key={p}
                type="button"
                onClick={() => togglePlatform(p)}
                disabled={busy || isPlatformLive}
                aria-pressed={isOn || isPlatformLive}
                style={{
                  padding: '0.5rem 0.9rem', borderRadius: '999px', minHeight: '42px',
                  border: isPlatformLive ? '1px solid rgba(239,68,68,0.7)' : isOn ? '1px solid var(--color-accent)' : '1px solid #3B4A6B',
                  backgroundColor: isPlatformLive ? 'rgba(239,68,68,0.16)' : isOn ? 'rgba(250,189,2,0.16)' : '#16213A',
                  color: isPlatformLive ? '#FCA5A5' : isOn ? '#FDE68A' : '#F1F5F9',
                  fontSize: '0.85rem', fontWeight: 800, cursor: isPlatformLive ? 'default' : 'pointer',
                }}
              >
                {isPlatformLive ? '● ' : isOn ? '✓ ' : ''}{PLATFORM_LABELS[p]}
              </button>
            );
          })}
        </div>
        <span style={hintStyle}>
          TikTok receives portrait 9:16. YouTube, Facebook and X receive landscape 16:9. Each platform gets its own shape, nothing is stretched.
        </span>
      </div>

      {startable.map((p) => (
        <div key={p} style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', padding: '0.75rem', borderRadius: '10px', border: '1px solid #2A3A5C', backgroundColor: '#0F1930' }}>
          <span style={{ fontSize: '0.88rem', fontWeight: 900, color: '#FDE68A' }}>{PLATFORM_LABELS[p]}</span>
          <div>
            <label htmlFor={'stream-rtmp-url-' + p} style={labelStyle}>{t('stream.rtmp_url')}</label>
            <input
              id={'stream-rtmp-url-' + p}
              type="text"
              inputMode="url"
              autoComplete="off"
              value={urls[p]}
              onChange={(e) => setUrls((prev) => ({ ...prev, [p]: e.target.value }))}
              disabled={busy}
              placeholder="rtmp://"
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor={'stream-key-' + p} style={labelStyle}>{t('stream.stream_key')}</label>
            <input
              id={'stream-key-' + p}
              type="password"
              autoComplete="off"
              value={keys[p]}
              onChange={(e) => setKeys((prev) => ({ ...prev, [p]: e.target.value }))}
              disabled={busy}
              placeholder={t('stream.stream_key_placeholder')}
              style={inputStyle}
            />
            <span style={hintStyle}>{PLATFORM_KEY_HINTS[p]} Sent once, never stored.</span>
          </div>
        </div>
      ))}

      {startable.length > 0 && (
        <button
          type="button"
          onClick={handleStart}
          disabled={busy || !statusChecked}
          className="premium-btn premium-btn-danger"
          style={{ width: '100%', justifyContent: 'center', height: '46px', backgroundColor: '#EF4444', color: 'white', fontWeight: 900 }}
        >
          {busy ? <Loader2 size={16} className="spin" /> : <Radio size={16} />}
          <span>{busy ? t('stream.starting') : startable.length > 1 ? 'Go live on ' + startable.length + ' platforms' : t('stream.start')}</span>
        </button>
      )}

      {errorMsg && (
        <span role="alert" style={{ fontSize: '0.8rem', color: '#FCA5A5', lineHeight: 1.45 }}>
          {errorMsg}
        </span>
      )}

      <span style={{ fontSize: '0.75rem', color: '#B6C2D6', lineHeight: 1.45 }}>
        Streaming runs on LiveKit Cloud. Each destination is its own stream billed per minute, so three platforms cost roughly three times one.
      </span>
    </div>
  );
};
