// Phase 5 (C9): camera lighting check, shared by the interview
// practice room and the pre-join check.
//
// A plain reading from the camera image: the live video frame is
// drawn to a small offscreen canvas about twice a second and the
// average brightness (luminance, 0 to 255) is measured. The verdict
// is deliberately coarse, good / too dark / too bright, with a tip
// for each bad case, because a single average cannot say where the
// light falls on the face. It never blocks joining: a candidate in a
// dark room can still join, and the interviewers are told to check
// the video, not to trust this number alone.
//
// Thresholds: below 45 is too dark (a face is hard to see), above
// 215 is too bright (a face washes out), anything between is good.
// The meter shows the reading so the candidate can see it move as
// they move a lamp or turn toward a window.
//
// The video element must already be playing a live camera stream.
// When there is no video (camera off or still starting) the check
// says so instead of guessing.
import React, { useEffect, useRef, useState } from 'react';
import { Sun, SunDim, SunMedium, Loader2 } from 'lucide-react';
import { t } from '../i18n';

export type LightStatus = 'checking' | 'good' | 'dark' | 'bright' | 'unavailable';

interface CameraLightCheckProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  active: boolean;
  onStatusChange?: (status: LightStatus, brightness: number | null) => void;
}

const DARK_BELOW = 45;
const BRIGHT_ABOVE = 215;

export function classifyBrightness(value: number): LightStatus {
  if (value < DARK_BELOW) return 'dark';
  if (value > BRIGHT_ABOVE) return 'bright';
  return 'good';
}

export const CameraLightCheck: React.FC<CameraLightCheckProps> = ({ videoRef, active, onStatusChange }) => {
  const [status, setStatus] = useState<LightStatus>('checking');
  const [brightness, setBrightness] = useState<number | null>(null);
  const statusRef = useRef<LightStatus>('checking');
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    if (!active) {
      setStatus('unavailable');
      statusRef.current = 'unavailable';
      setBrightness(null);
      return;
    }
    setStatus('checking');
    statusRef.current = 'checking';
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 45;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      setStatus('unavailable');
      statusRef.current = 'unavailable';
      return;
    }
    const sample = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let sum = 0;
        let count = 0;
        // Every 4th pixel keeps the sample cheap and still representative.
        for (let i = 0; i < data.length; i += 16) {
          sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          count += 1;
        }
        if (count === 0) return;
        const value = Math.round(sum / count);
        const next = classifyBrightness(value);
        setBrightness(value);
        if (next !== statusRef.current) {
          statusRef.current = next;
          setStatus(next);
          onStatusChangeRef.current?.(next, value);
        }
      } catch (e) {
        // A tainted or stopped frame is not a lighting verdict.
      }
    };
    const id = window.setInterval(sample, 500);
    sample();
    return () => window.clearInterval(id);
  }, [active, videoRef]);

  const icon = status === 'good'
    ? <SunMedium size={16} color="#10B981" />
    : status === 'dark'
      ? <SunDim size={16} color="#D97706" />
      : status === 'bright'
        ? <Sun size={16} color="#D97706" />
        : status === 'checking'
          ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
          : <SunDim size={16} color="#6B7280" />;

  const message = status === 'good'
    ? t('interview.lighting_good')
    : status === 'dark'
      ? t('interview.lighting_too_dark')
      : status === 'bright'
        ? t('interview.lighting_too_bright')
        : status === 'checking'
          ? t('interview.lighting_checking')
          : t('interview.lighting_unavailable');

  const tip = status === 'dark'
    ? t('interview.lighting_tip_dark')
    : status === 'bright'
      ? t('interview.lighting_tip_bright')
      : '';

  const barColor = status === 'good' ? '#10B981' : status === 'checking' || status === 'unavailable' ? 'var(--color-secondary)' : '#D97706';

  return (
    <div role="status" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
        {icon}
        <span>{t('interview.lighting')}: {message}</span>
        {brightness !== null && (
          <span style={{ marginLeft: 'auto', fontSize: '0.8rem', fontWeight: 400, color: 'var(--text-muted)' }}>
            {t('interview.lighting_reading', { v1: brightness })}
          </span>
        )}
      </div>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={255}
        aria-valuenow={brightness ?? 0}
        aria-label={t('interview.lighting')}
        style={{ height: '10px', borderRadius: '999px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', overflow: 'hidden' }}
      >
        <div style={{ height: '100%', width: `${brightness !== null ? Math.round((brightness / 255) * 100) : 0}%`, backgroundColor: barColor, transition: 'width 200ms linear' }} />
      </div>
      {tip && <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{tip}</span>}
    </div>
  );
};
