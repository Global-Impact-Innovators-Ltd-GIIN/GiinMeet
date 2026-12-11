// Auto shrink to fit text (Suku, 2026-12-11): labels must shrink
// to fit their space instead of taking more space or overflowing.
// French and Kinyarwanda labels run longer than English, so control
// bar labels, panel titles, buttons, tiles and tabs scale their
// font down within a floor, stay on one line, and only ellipsize
// as a last resort. Layout never breaks in any language.

const SELECTOR = [
  '.meeting-toolbar button span',
  '.meeting-toolbar button',
  '[role="tab"]',
  '.broadcast-tool-tile span',
  '.broadcast-tool-tile',
  'aside h2', 'aside h3',
  '[class*="side-panel"] h2', '[class*="side-panel"] h3',
  '[class*="panel"] > h2', '[class*="panel"] > h3',
  'button > span',
].join(',');

const FLOOR_PX = 9;

function fitOne(el: HTMLElement) {
  if (!el.isConnected || el.offsetParent === null && el.getClientRects().length === 0) return;
  const text = (el.textContent || '').trim();
  if (!text || text.length < 2) return;
  // Only single-line label-like elements: skip anything with block
  // children or long prose.
  if (text.length > 60) return;
  for (const child of Array.from(el.children)) {
    const d = getComputedStyle(child as HTMLElement).display;
    if (d === 'block' || d === 'flex' || d === 'grid') return;
  }
  const parent = el.parentElement;
  if (!parent) return;
  const avail = Math.min(el.clientWidth || Infinity, parent.clientWidth || Infinity);
  if (!isFinite(avail) || avail <= 0) return;

  // Remember the natural size once, then scale from it every pass so
  // switching back to English restores the full size.
  const stored = el.dataset.fitBase;
  if (!stored || el.dataset.fitText !== text) {
    el.style.fontSize = '';
    const base = parseFloat(getComputedStyle(el).fontSize) || 14;
    el.dataset.fitBase = String(base);
    el.dataset.fitText = text;
  }
  const base = parseFloat(el.dataset.fitBase || '14');
  el.style.whiteSpace = 'nowrap';
  el.style.overflow = 'hidden';
  el.style.textOverflow = 'ellipsis';
  el.style.maxWidth = '100%';
  el.style.fontSize = base + 'px';
  const needed = el.scrollWidth;
  const room = el.clientWidth || avail;
  if (needed > room && room > 0) {
    const scaled = Math.max(FLOOR_PX, Math.floor(base * (room / needed) * 10) / 10);
    el.style.fontSize = scaled + 'px';
  }
}

let scheduled = false;
function fitAll() {
  scheduled = false;
  const els = document.querySelectorAll<HTMLElement>(SELECTOR);
  let count = 0;
  els.forEach((el) => {
    if (count > 600) return;
    count++;
    try { fitOne(el); } catch (e) { /* one bad label never breaks the room */ }
  });
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => setTimeout(fitAll, 30));
}

export function startFitText(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  schedule();
  const observer = new MutationObserver((mutations) => {
    // Ignore our own style writes.
    const relevant = mutations.some((m) => m.type === 'childList' || m.type === 'characterData');
    if (relevant) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
  };
}
