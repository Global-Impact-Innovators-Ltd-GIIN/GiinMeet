// Screenshot protection , key detection (Wave F).
//
// A web page cannot truly block the phone's or the browser's own
// screenshot keys. What this hook does is the honest part of the
// design, the same pattern the online test screens use
// (TestsTake.tsx): watch for the keys that ask for a screenshot,
// stop the browser's default handling where the browser allows it,
// and report the attempt at once so the room can show the blocked
// notice, flag it and record it with its exact time.
//
// Keys watched: PrintScreen, and the macOS capture shortcuts
// (Meta+Shift+3, 4 or 5). A bare Meta press is included because on
// macOS the Meta key down is the first sign of a capture shortcut.
// Nothing here claims the screenshot was stopped: on most phones
// the hardware keys still take the picture, and the attempt is what
// gets recorded.
import { useEffect, useRef } from 'react';

/** True when this key event looks like a screenshot request. */
export function isScreenshotKey(e: KeyboardEvent): boolean {
  if (e.key === 'PrintScreen') return true;
  if (e.key === 'Meta') return true;
  if (e.metaKey && e.shiftKey && (e.key === '3' || e.key === '4' || e.key === '5')) return true;
  return false;
}

/**
 * While `enabled`, listen for screenshot keys and call `onAttempt`
 * for each one. The listener is attached only while enabled, so an
 * attempt outside a protected interview or quiz is never flagged.
 * `onAttempt` is read through a ref, so the listener is not torn
 * down and rebuilt on every render.
 */
export function useScreenshotAttemptDetection(enabled: boolean, onAttempt: () => void): void {
  const onAttemptRef = useRef(onAttempt);
  onAttemptRef.current = onAttempt;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isScreenshotKey(e)) return;
      e.preventDefault();
      onAttemptRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [enabled]);
}
