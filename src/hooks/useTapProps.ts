import React, { useRef } from 'react';

// One tap must act (Suku, 2026-12-11): on a phone the pre-join
// Continue button needed two taps. iOS Safari can spend the first
// tap on the :hover state (the premium buttons lift on hover) or on
// revealing its bottom toolbar over the sticky action bar, and the
// click never lands. Firing on touchend, whose target is fixed at
// touchstart, makes the first tap count whatever the browser does
// with hover, chrome or layout shift. The synthetic click that may
// still follow is swallowed by the dedupe window, a touch that
// moved is a scroll, not a tap, and mouse and keyboard keep using
// the normal click.
export function useTapProps() {
  const lastTouchRef = useRef<{ key: string; at: number } | null>(null);

  return (key: string, fn: () => void) => ({
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      const t = e.touches[0];
      if (!t) return;
      e.currentTarget.dataset.tapX = String(t.clientX);
      e.currentTarget.dataset.tapY = String(t.clientY);
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      const t = e.changedTouches[0];
      const startX = Number(e.currentTarget.dataset.tapX);
      const startY = Number(e.currentTarget.dataset.tapY);
      if (t && Number.isFinite(startX) && Number.isFinite(startY)) {
        if (Math.abs(t.clientX - startX) > 12 || Math.abs(t.clientY - startY) > 12) return;
      }
      e.preventDefault();
      lastTouchRef.current = { key, at: Date.now() };
      fn();
    },
    onClick: () => {
      const last = lastTouchRef.current;
      if (last && last.key === key && Date.now() - last.at < 700) return;
      fn();
    },
  });
}
