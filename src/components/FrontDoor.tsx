/* Front door for GiinMeet: splash, hub, and the looping sign-in logo.
   This is an addition in front of the existing app. It never touches
   the dashboard, side panel, header, or meeting room. After sign-in,
   the existing generic GiinMeet home renders, unchanged.
   The six hub cards are locked: Meetings, Live Interview, Learn,
   GIIN Trust Test, Messages, Wallet, in that order. */

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import './FrontDoor.css';

export interface FrontDoorSpace {
  id: string;
  name: string;
}

/* Locked hub cards, same names, order, and icons as the prototype. */
export const FRONT_DOOR_SPACES: FrontDoorSpace[] = [
  { id: 'meetings', name: 'Meetings' },
  { id: 'interview', name: 'Live Interview' },
  { id: 'learn', name: 'Learn' },
  { id: 'trusttest', name: 'GIIN Trust Test' },
  { id: 'messages', name: 'Messages' },
  { id: 'wallet', name: 'Wallet' },
];

const ICONS: Record<string, string> = {
  meetings: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.6 21.5 7v10l-6-3.6"/></svg>',
  interview: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.4"/><path d="M3.2 19.6c.7-3.3 3-5.1 5.8-5.1s5.1 1.8 5.8 5.1"/><path d="M16.6 6h4.4M16.6 9.6h4.4M18.6 13.2h2.4"/></svg>',
  learn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5 2.8 9.4 12 13.8l9.2-4.4z"/><path d="M6.4 11.4v4.3c0 1.4 2.5 2.6 5.6 2.6s5.6-1.2 5.6-2.6v-4.3"/><path d="M21.2 9.4v5.1"/></svg>',
  trusttest: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 2.6v5.3c0 4.5-2.9 7.5-7 9.1-4.1-1.6-7-4.6-7-9.1V5.6z"/><path d="M8.9 11.7l2.2 2.2 4.1-4.2"/></svg>',
  messages: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.6c0 4.4-3.8 8-8.5 8-1 0-2-.2-2.9-.5L3.5 20l1-3.9c-.7-1.3-1-2.8-1-4.5 0-4.4 3.8-8 8.5-8s8.5 3.6 8.5 8z"/><path d="M8 10.2h8M8 13.4h5"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7.2A2.4 2.4 0 0 1 6.9 4.8h11.3v2.4"/><rect x="3.4" y="7" width="17.2" height="12.2" rx="2.6"/><circle cx="16.6" cy="13.1" r="1.25" fill="currentColor" stroke="none"/></svg>',
};

const WORDMARK: Array<{ ch: string; gold: boolean }> = [
  { ch: 'G', gold: true },
  { ch: 'i', gold: false },
  { ch: 'i', gold: false },
  { ch: 'n', gold: false },
  { ch: 'M', gold: true },
  { ch: 'e', gold: false },
  { ch: 'e', gold: false },
  { ch: 't', gold: false },
];

const TAGLINE = ['Meet.', 'Learn.', 'Work.', 'Prove.', 'Be', 'trusted.'];

/* Splash: the gold bubble flies in from the bottom left, the grey
   bubble from the top right, and they lock together. No Skip button.
   It plays in full, about 5 seconds, then moves on by itself. */
function FrontDoorSplash({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [hidden, setHidden] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const leaveTimer = window.setTimeout(() => {
      setLeaving(true);
      window.setTimeout(() => {
        setHidden(true);
        doneRef.current();
      }, 730);
    }, reduced ? 900 : 5000);
    return () => window.clearTimeout(leaveTimer);
  }, []);

  if (hidden) return null;

  return (
    <div
      className={`fd-splash fd-is-playing${leaving ? ' fd-is-leaving' : ''}`}
      role="dialog"
      aria-label="Welcome to GiinMeet"
      onClick={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') e.preventDefault();
      }}
    >
      <div className="fd-splash-bg" aria-hidden="true" />
      <div className="fd-splash-core">
        <div className="fd-logo-stage" role="img" aria-label="GiinMeet logo, gold and grey interlocking chat bubbles">
          <div className="fd-logo-glow" aria-hidden="true" />
          <div className="fd-logo-flash" aria-hidden="true" />
          <div className="fd-logo-enter">
            <div className="fd-logo-breathe">
              <div className="fd-logo-trail fd-trail-grey" aria-hidden="true"><img src="/frontdoor-logo-grey.png" alt="" /></div>
              <div className="fd-logo-trail fd-trail-gold" aria-hidden="true"><img src="/frontdoor-logo-gold.png" alt="" /></div>
              <div className="fd-logo-piece fd-piece-grey" aria-hidden="true"><img src="/frontdoor-logo-grey.png" alt="" /></div>
              <div className="fd-logo-piece fd-piece-gold" aria-hidden="true"><img src="/frontdoor-logo-gold.png" alt="" /></div>
            </div>
          </div>
          <svg className="fd-logo-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="47" /></svg>
          <div className="fd-logo-pulse" aria-hidden="true" />
          <div className="fd-logo-pulse fd-pulse-2" aria-hidden="true" />
        </div>
        <div className="fd-wordmark" aria-label="GiinMeet">
          {WORDMARK.map((item, i) => (
            <span key={i} className={`fd-ch${item.gold ? ' fd-gold' : ''}`} style={{ ['--n' as string]: i } as CSSProperties}>{item.ch}</span>
          ))}
        </div>
        <div className="fd-tagline" aria-label="Meet. Learn. Work. Prove. Be trusted.">
          {TAGLINE.map((word, i) => (
            <span key={i} className="fd-w" style={{ ['--n' as string]: i } as CSSProperties}>{word}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Hub: only the six cards, centred, big gold icon and name. No search
   bar, no headings, no extra writing, no replay, no count, and no
   card descriptions. Tapping a card goes straight to sign-in. */
function FrontDoorHub({ onSelect }: { onSelect: (space: FrontDoorSpace) => void }) {
  return (
    <main className="fd-hub fd-ready" aria-label="GiinMeet spaces">
      <div className="fd-grid">
        {FRONT_DOOR_SPACES.map((space, i) => (
          <button
            key={space.id}
            type="button"
            className="fd-card"
            style={{ ['--i' as string]: i } as CSSProperties}
            aria-label={space.name}
            onClick={() => onSelect(space)}
          >
            <span className="fd-icon-disc" dangerouslySetInnerHTML={{ __html: ICONS[space.id] }} />
            <h2>{space.name}</h2>
          </button>
        ))}
      </div>
    </main>
  );
}

/* Looping sign-in logo: the bubbles breathe and lock together on a
   loop, and on hover or tap the logo tilts toward the pointer, opens
   wider, glows brighter, then snaps back with a pulse. */
export function FrontDoorSigninLogo() {
  const logoRef = useRef<HTMLDivElement>(null);
  const lockTimer = useRef<number | null>(null);
  const tapTimer = useRef<number | null>(null);
  const hoveringRef = useRef(false);

  const lockBack = () => {
    const el = logoRef.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.remove('fd-is-hovering', 'fd-is-tapped');
    el.style.setProperty('--fd-rx', '0deg');
    el.style.setProperty('--fd-ry', '0deg');
    el.classList.remove('fd-is-locking');
    void el.offsetWidth;
    el.classList.add('fd-is-locking');
    if (lockTimer.current) window.clearTimeout(lockTimer.current);
    lockTimer.current = window.setTimeout(() => {
      el.classList.remove('fd-is-locking');
    }, 920);
  };

  return (
    <div
      ref={logoRef}
      className="fd-signin-logo"
      role="img"
      aria-label="GiinMeet logo"
      tabIndex={0}
      title="GiinMeet"
      onPointerMove={(e) => {
        const el = logoRef.current;
        if (!el || e.pointerType === 'touch') return;
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty('--fd-ry', `${(x * 16).toFixed(2)}deg`);
        el.style.setProperty('--fd-rx', `${(-y * 14).toFixed(2)}deg`);
      }}
      onPointerEnter={(e) => {
        const el = logoRef.current;
        if (!el || e.pointerType === 'touch') return;
        if (lockTimer.current) window.clearTimeout(lockTimer.current);
        el.classList.remove('fd-is-locking');
        el.classList.add('fd-is-hovering');
        hoveringRef.current = true;
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'touch') return;
        hoveringRef.current = false;
        lockBack();
      }}
      onClick={(e) => {
        const el = logoRef.current;
        if (!el) return;
        if (e.detail && hoveringRef.current) return;
        if (lockTimer.current) window.clearTimeout(lockTimer.current);
        if (tapTimer.current) window.clearTimeout(tapTimer.current);
        el.classList.remove('fd-is-locking');
        el.classList.add('fd-is-tapped');
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / Math.max(r.width, 1) - 0.5;
        const y = (e.clientY - r.top) / Math.max(r.height, 1) - 0.5;
        if (Number.isFinite(x) && Number.isFinite(y)) {
          el.style.setProperty('--fd-ry', `${(x * 12).toFixed(2)}deg`);
          el.style.setProperty('--fd-rx', `${(-y * 10).toFixed(2)}deg`);
        }
        tapTimer.current = window.setTimeout(lockBack, 520);
      }}
      onBlur={lockBack}
    >
      <div className="fd-signin-logo-glow" aria-hidden="true" />
      <div className="fd-signin-logo-flash" aria-hidden="true" />
      <div className="fd-signin-logo-tilt">
        <div className="fd-signin-logo-breathe">
          <div className="fd-signin-piece fd-signin-piece-grey" aria-hidden="true"><img src="/frontdoor-logo-grey.png" alt="" /></div>
          <div className="fd-signin-piece fd-signin-piece-gold" aria-hidden="true"><img src="/frontdoor-logo-gold.png" alt="" /></div>
        </div>
      </div>
      <svg className="fd-signin-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="47" /></svg>
      <div className="fd-signin-pulse" aria-hidden="true" />
      <div className="fd-signin-pulse fd-signin-pulse-2" aria-hidden="true" />
    </div>
  );
}

/* The front door itself: splash first, then the hub. The caller shows
   the real sign-in once a card is tapped. */
export function FrontDoor({ onSelectSpace }: { onSelectSpace: (space: FrontDoorSpace) => void }) {
  const [showHub, setShowHub] = useState(false);
  if (!showHub) {
    return <FrontDoorSplash onDone={() => setShowHub(true)} />;
  }
  return <FrontDoorHub onSelect={onSelectSpace} />;
}
