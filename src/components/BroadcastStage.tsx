import React, { useEffect, useRef, useState } from 'react';
import { MicOff, X, OctagonPause } from 'lucide-react';
import { VerifiedBadge, WatermarkOverlay } from './Batch6Tools';

// Broadcast stage view for TikTok Live (Suku, 2026-12-11). Portrait
// first and automatic: the stage is a 9:16 frame, every person on
// stage is reframed into a portrait tile with a centre crop biased
// toward the face area (object-position 50% 30%), no stretching, no
// black bars, no host work. Landscape laptop cameras fill portrait
// tiles cleanly. Layouts adapt for 1, 2, 3, 4 and more people.
// Screen share gets a large readable area with speaker tiles below.
// Tonight the host captures this view with TikTok Live Studio; the
// same view is what direct RTMP streaming will send later.
//
// Face tracking crop is not in this build: the crop is centre and
// face-biased, which keeps a centred speaker framed. That limit is
// stated plainly to Suku, not hidden.

export type StageScene = 'intro' | 'speaker' | 'slides' | 'break' | 'closing';

// Host choice of output shape (Suku, 2026-12-11): portrait 9:16 for
// TikTok, landscape 16:9, or automatic. Automatic follows the room:
// a screen share or three or more people goes landscape, one or two
// people stays portrait. Tiles always fill with a centre crop, no
// stretching and no black bars in either shape.
export type StageOrientation = 'portrait' | 'landscape' | 'auto';

export interface StagePerson {
  key: string;
  name: string;
  title?: string;
  stream?: MediaStream | null;
  track?: MediaStreamTrack | null;
  isMuted?: boolean;
  isSpeaking?: boolean;
  isVideoOn?: boolean;
  verified?: boolean;
}

export interface BroadcastStageProps {
  meetingTitle: string;
  people: StagePerson[];
  shareStream?: MediaStream | null;
  shareLabel?: string;
  scene: StageScene;
  panic: boolean;
  banner: string;
  featuredComment: { author: string; text: string } | null;
  isHost: boolean;
  onClose: () => void;
  onPanic: () => void;
  orientation?: StageOrientation;
  watermarkText?: string;
  luckyDraw?: { spinning: boolean; current: string; winner: string | null } | null;
}

const StageVideo: React.FC<{ person: StagePerson }> = ({ person }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stream = person.stream || (person.track ? new MediaStream([person.track]) : null);
    if (stream && el.srcObject !== stream) {
      el.srcObject = stream;
      el.play().catch(() => { /* autoplay of muted video is allowed; ignore races */ });
    }
    if (!stream) el.srcObject = null;
  }, [person.stream, person.track]);

  const showVideo = person.isVideoOn !== false && (person.stream || person.track);
  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        borderRadius: '18px',
        overflow: 'hidden',
        background: 'linear-gradient(160deg, #12294D 0%, #0B1E3A 60%, #071426 100%)',
        boxShadow: person.isSpeaking
          ? '0 0 0 3px #FABD02, 0 18px 40px rgba(0,0,0,0.45)'
          : '0 0 0 1px rgba(250,189,2,0.25), 0 18px 40px rgba(0,0,0,0.45)',
        animation: 'giin-stage-tile-in 0.45s ease both',
      }}
    >
      {showVideo ? (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            // Centre crop biased to the upper third, where faces sit
            // in a landscape laptop frame. No stretch, no black bars.
            objectPosition: '50% 30%',
            display: 'block',
          }}
        />
      ) : (
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.6rem' }}>
          <div style={{
            width: '96px', height: '96px', borderRadius: '50%',
            background: 'linear-gradient(135deg, #6A5BA4, #12294D)',
            border: '3px solid rgba(250,189,2,0.6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '2.4rem', fontWeight: 800, color: '#FDE68A',
          }}>
            {(person.name || '?').trim().charAt(0).toUpperCase()}
          </div>
          <span style={{ color: '#CBD5E1', fontSize: '0.85rem', fontWeight: 600 }}>Camera off</span>
        </div>
      )}
      {/* Name title lower third */}
      <div style={{
        position: 'absolute', left: '12px', bottom: '12px', maxWidth: 'calc(100% - 24px)',
        display: 'flex', alignItems: 'center', gap: '0.45rem',
        padding: '0.4rem 0.75rem 0.4rem 0.55rem',
        borderRadius: '10px',
        background: 'linear-gradient(90deg, rgba(7,20,38,0.92), rgba(7,20,38,0.65))',
        borderLeft: '4px solid #FABD02',
        backdropFilter: 'blur(6px)',
      }}>
        {person.isMuted && <MicOff size={14} color="#F87171" style={{ flexShrink: 0 }} />}
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', color: 'white', fontWeight: 800, fontSize: '0.95rem', lineHeight: 1.15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {person.name}{person.verified ? <> <VerifiedBadge size={15} /></> : null}
          </span>
          {person.title && (
            <span style={{ display: 'block', color: '#FDE68A', fontWeight: 600, fontSize: '0.72rem', lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {person.title}
            </span>
          )}
        </span>
      </div>
    </div>
  );
};

const gridFor = (count: number, landscape: boolean): React.CSSProperties => {
  if (count <= 1) return { gridTemplateColumns: '1fr', gridTemplateRows: '1fr' };
  if (landscape) {
    if (count === 2) return { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr' };
    if (count <= 4) return { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' };
    if (count <= 6) return { gridTemplateColumns: '1fr 1fr 1fr', gridTemplateRows: '1fr 1fr' };
    return { gridTemplateColumns: '1fr 1fr 1fr', gridTemplateRows: '1fr 1fr 1fr' };
  }
  if (count === 2) return { gridTemplateColumns: '1fr', gridTemplateRows: '1fr 1fr' };
  if (count <= 4) return { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' };
  if (count <= 6) return { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr 1fr' };
  return { gridTemplateColumns: '1fr 1fr 1fr', gridTemplateRows: '1fr 1fr 1fr' };
};

export const BroadcastStage: React.FC<BroadcastStageProps> = ({
  meetingTitle,
  people,
  shareStream,
  shareLabel,
  scene,
  panic,
  banner,
  featuredComment,
  isHost,
  onClose,
  onPanic,
  orientation = 'portrait',
  watermarkText = '',
  luckyDraw = null,
}) => {
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = shareRef.current;
    if (el && shareStream && el.srcObject !== shareStream) {
      el.srcObject = shareStream;
      el.play().catch(() => { /* ignore races */ });
    }
  }, [shareStream, scene, panic]);

  const pokeControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setControlsVisible(false), 3000);
  };
  useEffect(() => {
    pokeControls();
    return () => { if (hideTimerRef.current) clearTimeout(hideTimerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const landscape = orientation === 'landscape'
    || (orientation === 'auto' && ((scene === 'slides' && !!shareStream) || people.length >= 3));
  const standby = panic || scene === 'break';
  const standbyTitle = panic ? 'We will be right back' : 'Short break';
  const standbyText = panic
    ? 'Please stay with us. The live session continues in a moment.'
    : 'We are taking a short break. Stay with us, we return shortly.';

  return (
    <div
      onMouseMove={pokeControls}
      onTouchStart={pokeControls}
      style={{
        position: 'fixed', inset: 0, zIndex: 20000,
        background: 'radial-gradient(1200px 800px at 50% -10%, rgba(250,189,2,0.16), transparent 60%), radial-gradient(1000px 700px at 50% 115%, rgba(106,91,164,0.28), transparent 60%), #050B16',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <style>{`
        @keyframes giin-stage-tile-in { from { opacity: 0; transform: scale(0.96) translateY(10px); } to { opacity: 1; transform: scale(1) translateY(0); } }
        @keyframes giin-live-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
        @keyframes giin-stage-fade { from { opacity: 0; } to { opacity: 1; } }
      `}</style>

      {/* The stage frame in the host chosen shape: portrait 9:16, landscape 16:9, or automatic. */}
      <div style={{
        position: 'relative',
        height: landscape ? 'min(100dvh, calc(100vw * 9 / 16))' : 'min(100dvh, calc(100vw * 16 / 9))',
        width: landscape ? 'min(100vw, calc(100dvh * 16 / 9))' : 'min(100vw, calc(100dvh * 9 / 16))',
        aspectRatio: landscape ? '16 / 9' : '9 / 16',
        maxWidth: '100vw',
        transition: 'width 0.35s ease, height 0.35s ease',
        background: 'linear-gradient(175deg, #0B1E3A 0%, #081831 45%, #050F20 100%)',
        boxShadow: '0 0 0 1px rgba(250,189,2,0.35), 0 30px 90px rgba(0,0,0,0.65)',
        display: 'flex', flexDirection: 'column',
        overflow: 'hidden',
        animation: 'giin-stage-fade 0.35s ease both',
      }}>
        {/* Header: logo and LIVE badge */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px 10px', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem' }}>
            <span style={{ color: 'white', fontWeight: 900, fontSize: '1.35rem', letterSpacing: '0.04em' }}>GIIN</span>
            <span style={{ color: '#FABD02', fontWeight: 800, fontSize: '0.95rem', letterSpacing: '0.22em' }}>MEET</span>
          </div>
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
            padding: '0.28rem 0.7rem', borderRadius: '999px',
            backgroundColor: '#DC2626', color: 'white',
            fontSize: '0.78rem', fontWeight: 900, letterSpacing: '0.12em',
            animation: 'giin-live-pulse 1.6s ease-in-out infinite',
          }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'white' }} />
            LIVE
          </span>
        </div>
        <div style={{ padding: '0 16px 10px', flexShrink: 0 }}>
          <div style={{ color: '#F1F5F9', fontWeight: 800, fontSize: '1.05rem', lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {meetingTitle}
          </div>
          <div style={{ height: '3px', width: '72px', borderRadius: '999px', background: 'linear-gradient(90deg, #FABD02, #F07D2B)', marginTop: '7px' }} />
        </div>

        {/* Scene area */}
        <div style={{ flex: '1 1 auto', minHeight: 0, padding: '0 14px', display: 'flex', flexDirection: 'column' }}>
          {standby || scene === 'intro' || scene === 'closing' ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '1.5rem', gap: '0.9rem', animation: 'giin-stage-fade 0.4s ease both' }}>
              <div style={{
                width: '118px', height: '118px', borderRadius: '32px',
                background: 'linear-gradient(150deg, #12294D, #6A5BA4)',
                border: '2px solid rgba(250,189,2,0.65)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
              }}>
                <span style={{ color: 'white', fontWeight: 900, fontSize: '1.7rem', letterSpacing: '0.04em', lineHeight: 1 }}>GIIN</span>
                <span style={{ color: '#FABD02', fontWeight: 800, fontSize: '0.8rem', letterSpacing: '0.3em' }}>MEET</span>
              </div>
              <div style={{ color: 'white', fontWeight: 900, fontSize: '2rem', lineHeight: 1.15 }}>
                {standby ? standbyTitle : scene === 'intro' ? 'Starting soon' : 'Thank you for watching'}
              </div>
              <div style={{ color: '#CBD5E1', fontSize: '1rem', lineHeight: 1.5, maxWidth: '340px' }}>
                {standby ? standbyText : scene === 'intro'
                  ? 'Welcome. The live session begins in a moment, please stay with us.'
                  : 'Thank you for joining us live. See you at the next session.'}
              </div>
            </div>
          ) : scene === 'slides' && shareStream ? (
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: landscape ? 'row' : 'column', gap: '12px' }}>
              <div style={{
                flex: '1 1 auto', minHeight: 0, position: 'relative',
                borderRadius: '18px', overflow: 'hidden',
                backgroundColor: '#020617',
                boxShadow: '0 0 0 1px rgba(250,189,2,0.3), 0 18px 40px rgba(0,0,0,0.45)',
              }}>
                <video
                  ref={shareRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', backgroundColor: '#020617' }}
                />
                {shareLabel && (
                  <div style={{
                    position: 'absolute', left: '12px', top: '12px',
                    padding: '0.3rem 0.65rem', borderRadius: '999px',
                    backgroundColor: 'rgba(7,20,38,0.85)', color: '#FDE68A',
                    fontSize: '0.75rem', fontWeight: 700,
                  }}>
                    {shareLabel}
                  </div>
                )}
              </div>
              {people.length > 0 && (
                <div style={landscape
                  ? { flexShrink: 0, width: '24%', display: 'grid', gap: '12px', gridTemplateRows: `repeat(${Math.min(people.length, 3)}, 1fr)` }
                  : { flexShrink: 0, height: '24%', display: 'grid', gap: '12px', gridTemplateColumns: `repeat(${Math.min(people.length, 3)}, 1fr)` }}>
                  {people.slice(0, 3).map(person => (
                    <StageVideo key={person.key} person={person} />
                  ))}
                </div>
              )}
            </div>
          ) : people.length === 0 ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '1.5rem', gap: '0.7rem' }}>
              <div style={{ color: 'white', fontWeight: 900, fontSize: '1.6rem' }}>The stage is empty</div>
              <div style={{ color: '#CBD5E1', fontSize: '0.95rem', lineHeight: 1.5, maxWidth: '320px' }}>
                Bring someone on stage from the broadcast controls and they appear here, portrait and ready for TikTok.
              </div>
            </div>
          ) : (
            <div style={{ flex: 1, minHeight: 0, display: 'grid', gap: '12px', ...gridFor(people.length, landscape) }}>
              {people.map(person => (
                <div key={person.key} style={{ minHeight: 0, minWidth: 0 }}>
                  <StageVideo person={person} />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Featured comment */}
        {featuredComment && !standby && (
          <div style={{ flexShrink: 0, padding: '12px 14px 0', animation: 'giin-stage-tile-in 0.4s ease both' }}>
            <div style={{
              borderRadius: '16px', padding: '0.85rem 1rem',
              background: 'linear-gradient(120deg, rgba(250,189,2,0.16), rgba(106,91,164,0.22))',
              border: '1px solid rgba(250,189,2,0.5)',
            }}>
              <div style={{ color: '#FDE68A', fontWeight: 800, fontSize: '0.8rem', marginBottom: '0.2rem' }}>{featuredComment.author}</div>
              <div style={{ color: 'white', fontWeight: 700, fontSize: '1.05rem', lineHeight: 1.35 }}>{featuredComment.text}</div>
            </div>
          </div>
        )}

        {/* Announcement banner */}
        {banner && (
          <div style={{ flexShrink: 0, padding: '12px 14px 0' }}>
            <div style={{
              borderRadius: '12px', padding: '0.65rem 1rem', textAlign: 'center',
              background: 'linear-gradient(90deg, #B8860B, #FABD02, #F07D2B)',
              color: '#1A1202', fontWeight: 900, fontSize: '0.95rem', lineHeight: 1.3,
            }}>
              {banner}
            </div>
          </div>
        )}

        {/* Footer brand strip */}
        <div style={{ flexShrink: 0, padding: '12px 16px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ color: '#94A3B8', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em' }}>POWERED BY GIINMEET</span>
          <span style={{ color: '#FABD02', fontSize: '0.75rem', fontWeight: 800, letterSpacing: '0.08em' }}>GLOBAL IMPACT INNOVATORS</span>
        </div>

        {/* Faint name watermark, host toggle (feature 68) */}
        {watermarkText && <WatermarkOverlay text={watermarkText} />}

        {/* Lucky draw announcement (feature 60), big on stage */}
        {luckyDraw && (luckyDraw.spinning || luckyDraw.winner) && !standby && (
          <div style={{
            position: 'absolute', inset: 0, zIndex: 45, pointerEvents: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem',
            background: 'radial-gradient(600px 420px at 50% 50%, rgba(5,11,22,0.72), rgba(5,11,22,0.25) 70%, transparent)',
            animation: 'giin-stage-fade 0.3s ease both',
          }}>
            <div style={{
              textAlign: 'center', padding: '1.4rem 2rem', borderRadius: '22px',
              background: 'linear-gradient(160deg, rgba(11,30,58,0.96), rgba(18,41,77,0.94))',
              border: '2px solid rgba(250,189,2,0.75)',
              boxShadow: '0 30px 80px rgba(0,0,0,0.6)',
              maxWidth: '88%',
            }}>
              <div style={{ color: '#FABD02', fontWeight: 900, fontSize: '0.85rem', letterSpacing: '0.28em', marginBottom: '0.5rem' }}>
                {luckyDraw.spinning ? 'LUCKY DRAW' : 'LUCKY DRAW WINNER'}
              </div>
              <div style={{ color: 'white', fontWeight: 900, fontSize: landscape ? '2.6rem' : '2.1rem', lineHeight: 1.15, overflowWrap: 'anywhere' }}>
                {luckyDraw.spinning ? (luckyDraw.current || 'Spinning') : luckyDraw.winner}
              </div>
              {!luckyDraw.spinning && luckyDraw.winner && (
                <div style={{ color: '#FDE68A', fontWeight: 700, fontSize: '1rem', marginTop: '0.55rem' }}>
                  Congratulations, {luckyDraw.winner}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Host controls, auto-hiding so captures stay clean */}
        {isHost && (
          <div style={{
            position: 'absolute', top: '10px', right: '10px',
            display: 'flex', gap: '8px',
            opacity: controlsVisible ? 1 : 0,
            pointerEvents: controlsVisible ? 'auto' : 'none',
            transition: 'opacity 0.3s ease',
            zIndex: 5,
          }}>
            <button
              type="button"
              onClick={onPanic}
              aria-label={panic ? 'Return to live stage' : 'Panic button, cut to standby screen'}
              title={panic ? 'Return to live stage' : 'Panic: cut to standby'}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.4rem',
                padding: '0.55rem 0.85rem', borderRadius: '999px', border: 'none',
                backgroundColor: panic ? '#059669' : '#DC2626', color: 'white',
                fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer', minHeight: '44px',
                boxShadow: '0 10px 24px rgba(0,0,0,0.45)',
              }}
            >
              <OctagonPause size={16} />
              {panic ? 'Back live' : 'Panic'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close broadcast stage view"
              title="Close stage view"
              style={{
                width: '44px', height: '44px', borderRadius: '50%', border: 'none',
                backgroundColor: 'rgba(15,23,42,0.9)', color: 'white',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', boxShadow: '0 10px 24px rgba(0,0,0,0.45)',
              }}
            >
              <X size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
