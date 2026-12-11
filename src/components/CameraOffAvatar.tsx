import React, { useState } from 'react';
import { getParticipantInitials } from '../utils/getParticipantInitials';

// Premium camera-off placeholder (Suku, 2026-12-11): the person's
// real profile picture when they have one, otherwise big initials
// in a gold-ringed circle on a rich navy gradient with the GiinMeet
// three-ring motif behind. Name clearly below, speaking ring
// animation while they talk with camera off. Scales from small
// grid tiles to spotlight via the size prop.
export const CameraOffAvatar: React.FC<{
  name: string;
  avatarUrl?: string | null;
  speaking?: boolean;
  size?: 'sm' | 'md' | 'lg';
  statusText?: string;
  showName?: boolean;
}> = ({ name, avatarUrl, speaking = false, size = 'md', statusText, showName = true }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const showPhoto = !!avatarUrl && !imgFailed;
  const diameter = size === 'lg' ? 'min(54%, 250px)' : size === 'sm' ? 'min(62%, 115px)' : 'min(56%, 185px)';
  const fontSize = size === 'lg' ? 'clamp(2rem, 6vw, 3.6rem)' : size === 'sm' ? 'clamp(1rem, 3vw, 1.6rem)' : 'clamp(1.5rem, 4.5vw, 2.6rem)';
  const nameSize = size === 'lg' ? '1.25rem' : size === 'sm' ? '0.8rem' : '1rem';

  return (
    <div
      style={{
        width: '100%', height: '100%', position: 'relative', overflow: 'hidden',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: size === 'sm' ? '0.45rem' : '0.9rem', padding: '0.75rem', boxSizing: 'border-box',
        background: 'radial-gradient(ellipse 90% 70% at 50% 0%, rgba(250,189,2,0.14), transparent 60%), radial-gradient(ellipse 80% 65% at 50% 115%, rgba(37,99,235,0.28), transparent 65%), linear-gradient(150deg, #0A2456 0%, #001A4C 55%, #050D24 100%)',
      }}
    >
      {/* GiinMeet three-ring motif, subtle, behind the avatar */}
      <svg aria-hidden="true" viewBox="0 0 200 120" style={{ position: 'absolute', width: '72%', maxWidth: '340px', opacity: 0.16, pointerEvents: 'none' }}>
        <circle cx="70" cy="60" r="42" fill="none" stroke="#FABD02" strokeWidth="7" />
        <circle cx="118" cy="42" r="30" fill="none" stroke="#E2E8F0" strokeWidth="6" />
        <circle cx="128" cy="82" r="24" fill="none" stroke="#94A3B8" strokeWidth="5" />
      </svg>
      <div
        className={speaking ? 'camera-off-avatar speaking' : 'camera-off-avatar'}
        style={{
          width: diameter, aspectRatio: '1', borderRadius: '50%', position: 'relative', zIndex: 1,
          display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0,
          background: showPhoto ? '#0B1526' : 'linear-gradient(145deg, #14306E 0%, #0A2456 60%, #071638 100%)',
          border: '3px solid #FABD02',
          boxShadow: speaking
            ? '0 0 0 5px rgba(250,189,2,0.35), 0 18px 44px rgba(0,0,0,0.5)'
            : '0 14px 36px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.18)',
          color: 'white', fontWeight: 800, fontSize, letterSpacing: '0.02em',
          fontFamily: 'var(--font-heading)',
        }}
      >
        {showPhoto ? (
          <img
            src={avatarUrl as string}
            alt={name}
            onError={() => setImgFailed(true)}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        ) : (
          getParticipantInitials(name)
        )}
      </div>
      {showName && (
        <span style={{ position: 'relative', zIndex: 1, fontSize: nameSize, fontWeight: 700, color: '#F8FAFC', textAlign: 'center', maxWidth: '92%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {name}
        </span>
      )}
      {statusText && (
        <span style={{ position: 'relative', zIndex: 1, fontSize: '0.8rem', color: '#B6C2D6', marginTop: '-0.45rem' }}>
          {statusText}
        </span>
      )}
    </div>
  );
};
