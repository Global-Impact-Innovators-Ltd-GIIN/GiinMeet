import React, { useEffect, useState } from 'react';
import { Timer, X } from 'lucide-react';

// Meeting duration countdown (Suku, 2026-12-11). The host sets how
// many minutes the meeting should last. Everyone sees the countdown
// in the top bar. The host is alerted at 30, 10 and 5 minutes left,
// everyone is alerted at 10 and 5, and at zero the meeting ends
// automatically for everyone (the end itself is driven by
// MeetingRoom, which owns onEndMeeting). The host can extend or turn
// the timer off from the chip at any time.

export const formatCountdown = (msLeft: number): string => {
  const totalSeconds = Math.max(0, Math.floor(msLeft / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes);
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
};

interface MeetingCountdownChipProps {
  endsAt: number | null;
  isHost: boolean;
  onSetMinutes: (minutes: number | null) => void;
  onExtendMinutes: (minutes: number) => void;
}

const DURATION_CHOICES = [15, 30, 45, 60, 90, 120, 180];

export const MeetingCountdownChip: React.FC<MeetingCountdownChipProps> = ({
  endsAt,
  isHost,
  onSetMinutes,
  onExtendMinutes,
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('');

  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endsAt]);

  // Participants only see the chip once a timer is running. The host
  // always sees it, so setting a duration is one tap away.
  if (!endsAt && !isHost) return null;

  const msLeft = endsAt ? endsAt - now : null;
  const urgent = msLeft !== null && msLeft <= 5 * 60 * 1000;
  const warning = msLeft !== null && msLeft <= 10 * 60 * 1000;

  const chipStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.3rem 0.6rem',
    borderRadius: '999px',
    border: `1px solid ${urgent ? '#EF4444' : warning ? '#F59E0B' : 'rgba(250, 189, 2, 0.45)'}`,
    backgroundColor: urgent ? 'rgba(239, 68, 68, 0.18)' : 'rgba(250, 189, 2, 0.12)',
    color: urgent ? '#FCA5A5' : '#FDE68A',
    fontSize: '0.78rem',
    fontWeight: 700,
    fontVariantNumeric: 'tabular-nums',
    cursor: isHost ? 'pointer' : 'default',
    whiteSpace: 'nowrap',
  };

  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        style={chipStyle}
        onClick={() => { if (isHost) setPickerOpen((open) => !open); }}
        aria-label={endsAt ? `Meeting ends in ${formatCountdown(msLeft || 0)}` : 'Set meeting duration'}
        title={isHost ? 'Meeting duration. Tap to change.' : 'Time left in this meeting'}
      >
        <Timer size={13} />
        {endsAt ? `${formatCountdown(msLeft || 0)} left` : 'Set duration'}
      </button>

      {isHost && pickerOpen && (
        <>
          <div
            onClick={() => setPickerOpen(false)}
            style={{ position: 'fixed', inset: 0, zIndex: 14000 }}
          />
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              right: 0,
              zIndex: 15000,
              width: '260px',
              maxWidth: 'calc(100vw - 32px)',
              backgroundColor: '#0F172A',
              border: '1px solid var(--border-color)',
              borderRadius: '12px',
              padding: '0.85rem',
              boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
              animation: 'pop-in 0.2s ease',
              color: '#F1F5F9',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 800 }}>Meeting duration</span>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label="Close"
                style={{ border: 'none', background: 'transparent', color: '#94A3B8', cursor: 'pointer', padding: 2 }}
              >
                <X size={15} />
              </button>
            </div>
            <p style={{ margin: '0 0 0.65rem', fontSize: '0.75rem', color: '#94A3B8', lineHeight: 1.45 }}>
              Set how long this meeting should last. You are alerted at 30, 10 and 5 minutes left, and the meeting ends automatically when the time is up.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.65rem' }}>
              {DURATION_CHOICES.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => { onSetMinutes(minutes); setPickerOpen(false); }}
                  style={{
                    padding: '0.4rem 0.65rem',
                    borderRadius: '999px',
                    border: '1px solid rgba(250, 189, 2, 0.45)',
                    backgroundColor: 'rgba(250, 189, 2, 0.1)',
                    color: '#FDE68A',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    minHeight: '36px',
                  }}
                >
                  {minutes} min
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: endsAt ? '0.65rem' : 0 }}>
              <input
                type="number"
                min={1}
                max={1440}
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                placeholder="Minutes"
                aria-label="Custom duration in minutes"
                style={{
                  flex: '1 1 auto',
                  minWidth: 0,
                  padding: '0.45rem 0.6rem',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  backgroundColor: '#1E293B',
                  color: '#F1F5F9',
                  fontSize: '0.85rem',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  const minutes = Math.floor(Number(customMinutes));
                  if (minutes >= 1 && minutes <= 1440) {
                    onSetMinutes(minutes);
                    setCustomMinutes('');
                    setPickerOpen(false);
                  }
                }}
                style={{
                  padding: '0.45rem 0.8rem',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'var(--color-accent)',
                  color: '#000',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  minHeight: '40px',
                }}
              >
                Start
              </button>
            </div>
            {endsAt && (
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button
                  type="button"
                  onClick={() => { onExtendMinutes(15); setPickerOpen(false); }}
                  style={{
                    flex: 1,
                    padding: '0.45rem 0.5rem',
                    borderRadius: '8px',
                    border: '1px solid #334155',
                    backgroundColor: '#1E293B',
                    color: '#F1F5F9',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    minHeight: '40px',
                  }}
                >
                  Add 15 min
                </button>
                <button
                  type="button"
                  onClick={() => { onSetMinutes(null); setPickerOpen(false); }}
                  style={{
                    flex: 1,
                    padding: '0.45rem 0.5rem',
                    borderRadius: '8px',
                    border: '1px solid rgba(239, 68, 68, 0.5)',
                    backgroundColor: 'rgba(239, 68, 68, 0.12)',
                    color: '#FCA5A5',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    minHeight: '40px',
                  }}
                >
                  Turn off timer
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </span>
  );
};
