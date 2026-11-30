// Shared tooltip for icon buttons. One mechanism for the whole app:
// hover or keyboard focus shows the tip on desktop; on a phone there
// is no hover, so a long press (about half a second) shows the tip
// without acting, and a tap shows it too. tapMode decides what a tap
// does: 'preview' shows the tip on the first tap and acts on the
// second (for navigation and opening panels), 'activate' acts at once
// (for live controls such as mute, where the tap must work instantly).
// The tip is a fixed bubble measured from the button, so it is never
// clipped by a panel or the toolbar.
import React, { useCallback, useEffect, useRef, useState } from 'react';

type TooltipProps = {
  label: string;
  children: React.ReactNode;
  tapMode?: 'preview' | 'activate';
  position?: 'above' | 'below';
  className?: string;
  style?: React.CSSProperties;
};

const LONG_PRESS_MS = 500;
const TOUCH_TIP_MS = 2500;

export const Tooltip: React.FC<TooltipProps> = ({
  label,
  children,
  tapMode = 'preview',
  position = 'above',
  className,
  style,
}) => {
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchRef = useRef(false);
  const previewArmedRef = useRef(false);
  const longPressedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimers();
    previewArmedRef.current = false;
    setVisible(false);
  }, [clearTimers]);

  const show = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const centerX = Math.min(Math.max(r.left + r.width / 2, 72), window.innerWidth - 72);
    const top = position === 'above' ? Math.max(8, r.top - 8) : r.bottom + 8;
    setCoords({ left: centerX, top });
    setVisible(true);
  }, [position]);

  const showForTouch = useCallback(() => {
    show();
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      previewArmedRef.current = false;
      setVisible(false);
    }, TOUCH_TIP_MS);
  }, [show]);

  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    if (!visible) return;
    const onScrollOrResize = () => hide();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [visible, hide]);

  return (
    <span
      ref={wrapRef}
      className={className}
      style={{ position: 'relative', display: 'inline-flex', ...style }}
      onMouseEnter={() => {
        if (!touchRef.current) show();
      }}
      onMouseLeave={() => hide()}
      onFocus={() => show()}
      onBlur={() => hide()}
      onTouchStart={() => {
        touchRef.current = true;
        longPressedRef.current = false;
        if (longPressTimer.current) clearTimeout(longPressTimer.current);
        longPressTimer.current = setTimeout(() => {
          longPressedRef.current = true;
          showForTouch();
        }, LONG_PRESS_MS);
      }}
      onTouchEnd={() => {
        if (longPressTimer.current) {
          clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
      }}
      onClickCapture={(e) => {
        if (!touchRef.current) return;
        if (longPressedRef.current) {
          // Long press showed the tip; this tap must not act as well.
          e.preventDefault();
          e.stopPropagation();
          longPressedRef.current = false;
          return;
        }
        if (tapMode === 'preview' && !previewArmedRef.current) {
          // First tap shows what the icon does; the next tap acts.
          e.preventDefault();
          e.stopPropagation();
          previewArmedRef.current = true;
          showForTouch();
        } else {
          previewArmedRef.current = false;
          hide();
        }
      }}
    >
      {children}
      {visible && coords && (
        <span
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: coords.left,
            top: coords.top,
            transform: position === 'above' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            zIndex: 30000,
            pointerEvents: 'none',
            backgroundColor: '#0F172A',
            color: 'white',
            border: '1px solid #1E293B',
            borderRadius: '8px',
            padding: '0.35rem 0.6rem',
            fontSize: '0.8rem',
            fontWeight: 600,
            lineHeight: 1.35,
            maxWidth: '220px',
            textAlign: 'center',
            boxShadow: '0 10px 25px rgba(0, 0, 0, 0.5)',
            whiteSpace: 'normal',
          }}
        >
          {label}
        </span>
      )}
    </span>
  );
};
