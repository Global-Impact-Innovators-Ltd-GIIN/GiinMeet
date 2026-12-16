// Phase B (16): blur and virtual backgrounds — real background

// segmentation in the browser, not a CSS blur over the whole video.

//

// How it works: the local camera track is fed through MediaPipe Selfie

// Segmentation (loaded at runtime from the jsDelivr CDN — no new npm

// dependency, no key, no account). Each frame is composited on a canvas:

// the person stays sharp and the background is either blurred or replaced

// with the GIIN branded backdrop. The canvas stream is published as the

// camera track, so everyone else in the room sees the effect.

//

// The camera must never go black because of an effect, so a session

// only starts after proof, not on hope:

//   1. The source video must be ready (real dimensions, frames flowing)

//      before the first frame is sent to the model. play() alone can

//      resolve before the first frame arrives, and sending an empty

//      video to the model produces no results at all, which used to

//      publish a black canvas track while the room showed

//      "Background blur is on".

//   2. startBackgroundFx resolves only after the first frame has been

//      composited onto the canvas. Until then the caller still shows

//      the normal camera, so a model that never produces a frame can

//      never publish a black track. If no frame arrives within a few

//      seconds, the promise rejects and the caller keeps the normal

//      camera with a plain message.

//   3. A watchdog watches for stalled frames mid-call: if the model

//      stops producing results, onFrameError fires once and the caller

//      falls back to the normal camera instead of a frozen or black

//      picture. A single bad frame never kills the loop, it just

//      retries on the next frame.

//   4. The person cutout uses the mask as an alpha (luminance) mask, so

//      it works whether the model returns a mask with a transparent

//      background or an opaque black one. The old composite drew the

//      mask over the already opaque background and then used source-in,

//      which drew the full sharp camera image over the whole frame, so

//      the blur was invisible even when the model worked.

// Low-bandwidth mode (feature 21) and the Phase A quality step-down

// both turn the effect off first, because segmentation costs CPU and

// uplink that a weak connection cannot spare.



export type BackgroundFxMode = 'none' | 'blur' | 'giin' | 'image';



// Phase 3 (A4): a custom photo background. The caller loads the user's

// uploaded image (already validated for type and size) and passes the

// decoded element here; it is drawn cover-fit behind the person, the

// same way the GIIN backdrop is drawn.

export type GiinBackdropVariant = 'navy' | 'gold' | 'purple' | 'emerald' | 'sunset' | 'office';



export const GIIN_BACKDROP_VARIANTS: { id: GiinBackdropVariant; label: string; swatch: string }[] = [

  { id: 'navy', label: 'GIIN Navy', swatch: 'linear-gradient(135deg, #0B1E3A, #1D4ED8)' },

  { id: 'gold', label: 'GIIN Gold', swatch: 'linear-gradient(135deg, #3A2A05, #B8860B)' },

  { id: 'purple', label: 'GIIN Purple', swatch: 'linear-gradient(135deg, #2A1E4A, #6A5BA4)' },

  { id: 'emerald', label: 'Emerald', swatch: 'linear-gradient(135deg, #052E22, #059669)' },

  { id: 'sunset', label: 'Sunset', swatch: 'linear-gradient(135deg, #3B1032, #F07D2B)' },

  { id: 'office', label: 'Office', swatch: 'linear-gradient(135deg, #334155, #94A3B8)' },

];



export interface BackgroundFxOptions {

  image?: HTMLImageElement | null;

  /** Blur radius in pixels for blur mode, 4 to 30. Default 14. */

  blurStrength?: number;

  /** Touch-up lighting strength, 0 to 1. Default 0. */

  touchUp?: number;

  /** Which GIIN gallery backdrop to draw in giin mode. */

  backdrop?: GiinBackdropVariant;

  /** Backdrop blend strength, 0 to 1. */
  backdropStrength?: number;

}



const SEGMENTATION_SCRIPT_URL =

  'https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1/selfie_segmentation.js';

const SEGMENTATION_VERSION = '0.1';



// The first frame must arrive within this long, else the effect is

// unavailable and the caller keeps the normal camera.

const FIRST_FRAME_TIMEOUT_MS = 8000;

// Mid-call, this long without a frame means the model stalled.

const STALL_TIMEOUT_MS = 4000;

// Quality tiers, best first. The pipeline starts at the top tier a
// modest laptop can hold and steps DOWN automatically when measured
// frame time says the device cannot keep up (Suku, 2026-12-11: blur
// still lagged after the first performance batch). It never steps
// back up inside one session, so quality cannot oscillate.
// The selfie model itself works at 256x256 internally, so feeding it
// more than about 320 wide only costs upload and downscale time.
interface FxTier { output: number; person: number; model: number; bg: number; fps: number }
// Person layer is FULL output resolution at every tier (Suku,
// 2026-12-11: parts of his own video looked blurred). The old
// 448-wide person layer stretched to a 720 output softened the
// face and body, exactly what Google Meet and Zoom never do.
// Only the background and the model input stay small, they are
// blurred or invisible anyway. Adaptive step-down still guards
// weak laptops.
const FX_TIERS: FxTier[] = [
  { output: 960, person: 960, model: 320, bg: 360, fps: 24 },
  { output: 720, person: 720, model: 256, bg: 320, fps: 20 },
  { output: 540, person: 540, model: 256, bg: 256, fps: 15 },
];

declare global {

  interface Window {

    SelfieSegmentation?: any;

  }

}



let scriptLoadPromise: Promise<void> | null = null;

// One shared segmenter, created and warmed ahead of time. The model

// files download from the CDN on first use, which took 10 to 15

// seconds when that first use was the Blur click itself (Suku,

// 2026-12-11). Preloading when the room or AV panel opens makes the

// click near instant.

let sharedSegmenter: any = null;

let preloadPromise: Promise<void> | null = null;



const createSegmenter = () => {

  const SelfieSegmentation = (window as any).SelfieSegmentation;

  if (!SelfieSegmentation) return null;

  if (!sharedSegmenter) {

    sharedSegmenter = new SelfieSegmentation({

      locateFile: (file: string) =>

        `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@${SEGMENTATION_VERSION}/${file}`,

    });

    // Square model: much faster than the landscape model, made for

    // upper-body framing, which is what a meeting tile shows.

    sharedSegmenter.setOptions({ modelSelection: 0 });

  }

  return sharedSegmenter;

};



export const preloadBackgroundFx = (): Promise<void> => {

  if (typeof window === 'undefined') return Promise.resolve();

  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {

    await loadSegmentationScript();

    const segmenter = createSegmenter();

    if (!segmenter) return;

    try {

      const warm = document.createElement('canvas');

      warm.width = 64; warm.height = 64;

      const wctx = warm.getContext('2d');

      if (wctx) { wctx.fillStyle = '#888'; wctx.fillRect(0, 0, 64, 64); }

      if (typeof segmenter.initialize === 'function') await segmenter.initialize();

      await segmenter.send({ image: warm });

    } catch (e) { /* warm-up only, real start retries properly */ }

  })().catch(() => { preloadPromise = null; });

  return preloadPromise;

};



const loadSegmentationScript = (): Promise<void> => {

  if (typeof window === 'undefined') return Promise.reject(new Error('Background effects need a browser.'));

  if ((window as any).SelfieSegmentation) return Promise.resolve();

  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<void>((resolve, reject) => {

    const script = document.createElement('script');

    script.src = SEGMENTATION_SCRIPT_URL;

    script.async = true;

    script.onload = () => resolve();

    script.onerror = () => {

      scriptLoadPromise = null;

      reject(new Error('Background effects could not be loaded — check your connection and try again. Your video stays normal.'));

    };

    document.head.appendChild(script);

  });

  return scriptLoadPromise;

};



// The GIIN branded backdrop, drawn on the canvas behind the person:

// deep navy-to-blue gradient, the GIIN wordmark and the gold accent.

const BACKDROP_PALETTES: Record<GiinBackdropVariant, [string, string, string]> = {

  navy: ['#0B1E3A', '#12294D', '#1D4ED8'],

  gold: ['#241A02', '#4A3606', '#B8860B'],

  purple: ['#1E1438', '#3B2A6B', '#6A5BA4'],

  emerald: ['#04231B', '#065F46', '#059669'],

  sunset: ['#2A0A24', '#7C2D4E', '#F07D2B'],

  office: ['#1E293B', '#475569', '#94A3B8'],

};



const drawGiinBackdrop = (ctx: CanvasRenderingContext2D, width: number, height: number, variant: GiinBackdropVariant = 'navy') => {

  const [c0, c1, c2] = BACKDROP_PALETTES[variant] || BACKDROP_PALETTES.navy;

  const grad = ctx.createLinearGradient(0, 0, width, height);

  grad.addColorStop(0, c0);

  grad.addColorStop(0.55, c1);

  grad.addColorStop(1, c2);

  ctx.fillStyle = grad;

  ctx.fillRect(0, 0, width, height);

  // Soft gold arc, bottom-right — the brand accent, kept subtle.

  ctx.beginPath();

  ctx.arc(width * 0.92, height * 1.05, width * 0.45, 0, Math.PI * 2);

  ctx.fillStyle = 'rgba(250, 189, 2, 0.14)';

  ctx.fill();

  ctx.beginPath();

  ctx.arc(width * 0.06, -height * 0.08, width * 0.3, 0, Math.PI * 2);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';

  ctx.fill();

};



// Branding overlay, Giin backgrounds ONLY (Suku, 2026-12-11):
// Giin Navy, Giin Gold and Giin Purple carry the name GiinMeet on
// the LEFT and the real logo smaller on the RIGHT. Blur, Emerald,
// Sunset, Office and uploaded photos stay clean, no title, no logo.
// Drawn in the composite itself, never in the mirrored preview
// layer, so it can never flip.
const BRANDED_BACKDROPS: GiinBackdropVariant[] = ['navy', 'gold', 'purple'];

// The actual GiinMeet logo asset, loaded once. When it finishes
// loading after a branding canvas was already drawn, the pending
// redraw callback repaints that canvas with the real logo.
let realLogo: HTMLImageElement | null = null;
let logoRedraw: (() => void) | null = null;
const getRealLogo = (): HTMLImageElement | null => {
  if (typeof Image === 'undefined') return null;
  if (!realLogo) {
    realLogo = new Image();
    realLogo.src = '/logo.png';
    realLogo.onload = () => { if (logoRedraw) logoRedraw(); };
  }
  return realLogo;
};

const drawBrandingOverlay = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  const pad = Math.round(width * 0.035);
  const fontPx = Math.max(13, Math.round(height * 0.055));
  ctx.font = `800 ${fontPx}px sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText('Giin', pad, pad);
  const giinW = ctx.measureText('Giin').width;
  ctx.fillStyle = 'rgba(250,189,2,0.95)';
  ctx.fillText('Meet', pad + giinW, pad);
  ctx.shadowBlur = 0;
  // Real GiinMeet logo (public/logo.png, three speech-bubble rings,
  // one gold two silver), same small size and top-right position as
  // the drawn approximation it replaces (Suku, 2026-12-11). Source
  // rect crops the transparent margin baked into the asset.
  const r = Math.max(9, Math.round(height * 0.038));
  const size = r * 2.7;
  const logo = getRealLogo();
  if (logo && logo.complete && logo.naturalWidth > 0) {
    ctx.globalAlpha = 0.9;
    ctx.drawImage(logo, 170, 167, 1650, 1711, width - pad - size, pad, size, size);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
};

// Draw an image cover-fit onto the canvas: it fills the frame, the

// overflow is cropped, never stretched. Used for a custom photo

// background (Phase 3 A4).

const drawImageCover = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, width: number, height: number) => {

  const imgW = img.naturalWidth || img.width;

  const imgH = img.naturalHeight || img.height;

  if (!imgW || !imgH) return;

  const scale = Math.max(width / imgW, height / imgH);

  const drawW = imgW * scale;

  const drawH = imgH * scale;

  ctx.drawImage(img, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);

};



export interface BackgroundFxSession {

  /** The processed track to publish/show instead of the raw camera. */

  track: MediaStreamTrack;

  stop: () => void;

  /** Live-adjust the blur radius without restarting the effect. */

  setBlurStrength: (px: number) => void;

  /** Live-adjust touch-up lighting, 0 to 1. */

  setTouchUp: (strength: number) => void;

  /** Live-switch the GIIN gallery backdrop. */

  setBackdrop: (variant: GiinBackdropVariant) => void;

  /** Preview track for the self view, when available. */
  previewTrack?: MediaStreamTrack | null;

  /** Live-adjust backdrop blend strength, 0 to 1. */
  setBackdropStrength?: (strength: number) => void;

}



// Feed `sourceTrack` through segmentation and return a processed track.

// The caller owns publishing the track and restoring the raw track on

// stop. `onFrameError` fires (once) if the model fails mid-call, so the

// caller can fall back to the normal camera instead of a frozen frame.

//

// The promise only resolves after the first frame has been composited,

// so the caller never publishes an empty (black) canvas. It rejects

// when the model cannot start, and the caller then keeps the normal

// camera.

export const startBackgroundFx = async (

  sourceTrack: MediaStreamTrack,

  mode: Exclude<BackgroundFxMode, 'none'>,

  onFrameError?: () => void,

  options?: BackgroundFxOptions

): Promise<BackgroundFxSession> => {

  // Phase 3 (A4): an image mode with no image cannot draw anything, so

  // fail before the camera is touched and the caller keeps the normal

  // camera with a plain message.

  if (mode === 'image' && !options?.image) {

    throw new Error('Choose a photo first to use it as your background.');

  }

  await preloadBackgroundFx();

  const SelfieSegmentation = (window as any).SelfieSegmentation;

  if (!SelfieSegmentation) {

    throw new Error('Background effects could not be loaded — your video stays normal.');

  }



  // The source video element the model reads from. It is never shown.

  // Wait until it really has frames: play() alone can resolve before

  // the first frame arrives, and sending an empty video to the model

  // produces no results at all.

  const video = document.createElement('video');

  video.muted = true;

  video.playsInline = true;

  video.srcObject = new MediaStream([sourceTrack]);

  const videoReady = await new Promise<boolean>((resolve) => {

    const timer = window.setTimeout(() => resolve(false), 5000);

    const check = () => {

      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {

        window.clearTimeout(timer);

        resolve(true);

      }

    };

    video.addEventListener('loadedmetadata', check);

    video.addEventListener('canplay', check);

    video.play().then(check).catch(() => {

      window.clearTimeout(timer);

      resolve(false);

    });

    // The track may already be flowing, so check right away too.

    check();

  });

  if (!videoReady) {

    try { video.pause(); } catch (e) { /* ignore */ }

    throw new Error('Background effects could not start, your video stays normal.');

  }

  // Size the canvas from the video that is actually flowing, not just

  // from the track settings, which can be 0 before the first frame.

  const srcWidth = video.videoWidth;
  const srcHeight = video.videoHeight;
  const aspect = srcHeight / srcWidth;

  // Start one tier down on clearly weak devices so the first seconds
  // are already smooth instead of visibly stepping down.
  const nav: any = typeof navigator !== 'undefined' ? navigator : {};
  let tierIndex = (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) || (nav.deviceMemory && nav.deviceMemory <= 4) ? 1 : 0;
  let tier = FX_TIERS[tierIndex];

  const makeCanvas = () => document.createElement('canvas');
  const canvas = makeCanvas();
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true } as CanvasRenderingContext2DSettings);
  const bgCanvas = makeCanvas();
  const bgCtx = bgCanvas.getContext('2d', { alpha: false, desynchronized: true } as CanvasRenderingContext2DSettings);
  const personCanvas = makeCanvas();
  const personCtx = personCanvas.getContext('2d', { desynchronized: true } as CanvasRenderingContext2DSettings);
  const maskCanvas = makeCanvas();
  const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
  const inputCanvas = makeCanvas();
  const inputCtx = inputCanvas.getContext('2d', { alpha: false, desynchronized: true } as CanvasRenderingContext2DSettings);
  // Static backdrop or photo, rendered once and blitted per frame.
  const backdropCanvas = makeCanvas();
  const backdropCtx = backdropCanvas.getContext('2d', { alpha: false });
  const brandingCanvas = makeCanvas();
  const brandingCtx = brandingCanvas.getContext('2d');
  // Local preview canvas: mirrored, like the no-effect self view,
  // so turning an effect on never flips the person (Suku,
  // 2026-12-11). The published canvas stays true orientation for
  // everyone else. Branding is drawn readable on both.
  const previewCanvas = makeCanvas();
  const previewCtx = previewCanvas.getContext('2d', { alpha: false, desynchronized: true } as CanvasRenderingContext2DSettings);
  const erodeCanvas = makeCanvas();
  const erodeCtx = erodeCanvas.getContext('2d');
  const prevMaskCanvas = makeCanvas();
  const prevMaskCtx = prevMaskCanvas.getContext('2d');
  if (!ctx || !bgCtx || !personCtx || !maskCtx || !inputCtx || !backdropCtx || !brandingCtx || !previewCtx || !erodeCtx || !prevMaskCtx) {
    throw new Error('Background effects are not available in this browser, your video stays normal.');
  }

  let width = 2, height = 2, bgWidth = 2, bgHeight = 2;
  let personWidth = 2, personHeight = 2;
  let backdropDirty = true;

  let stopped = false;
  let blurStrengthPx = Math.min(30, Math.max(4, options?.blurStrength ?? 14));
  let touchUpStrength = Math.min(1, Math.max(0, options?.touchUp ?? 0));
  let backdropVariant: GiinBackdropVariant = options?.backdrop ?? 'navy';
  let backdropStrength = Math.min(1, Math.max(0, options?.backdropStrength ?? 1));
  let frameErrorReported = false;
  let firstFrameDone = false;
  let lastResultAt = 0;
  let rafId = 0;
  let rvfcId = 0;
  let sendInFlight = false;
  let lastSendAt = 0;
  let sendStartedAt = 0;
  // null until probed on the first mask: does the mask carry the
  // person in its alpha channel (fast GPU composite) or only in
  // brightness (per-pixel fallback)?
  let maskHasAlpha: boolean | null = null;
  // Adaptive quality bookkeeping.
  let frameTimeEma = 0;
  let slowFrames = 0;
  let lastTierChangeAt = performance.now();

  const sizeFor = (maxW: number) => {
    const w = Math.max(2, Math.min(srcWidth, Math.round(maxW)));
    return { w, h: Math.max(2, Math.round(w * aspect)) };
  };
  const applyTier = () => {
    tier = FX_TIERS[tierIndex];
    const out = sizeFor(tier.output); width = out.w; height = out.h;
    canvas.width = width; canvas.height = height;
    previewCanvas.width = width; previewCanvas.height = height;
    const bg = sizeFor(tier.bg); bgWidth = bg.w; bgHeight = bg.h;
    bgCanvas.width = bgWidth; bgCanvas.height = bgHeight;
    const person = sizeFor(tier.person); personWidth = person.w; personHeight = person.h;
    personCanvas.width = personWidth; personCanvas.height = personHeight;
    maskCanvas.width = personWidth; maskCanvas.height = personHeight;
    const input = sizeFor(tier.model);
    inputCanvas.width = input.w; inputCanvas.height = input.h;
    backdropCanvas.width = width; backdropCanvas.height = height;
    brandingCanvas.width = width; brandingCanvas.height = height;
    drawBrandingOverlay(brandingCtx, width, height);
    logoRedraw = () => drawBrandingOverlay(brandingCtx, width, height);
    erodeCanvas.width = personWidth; erodeCanvas.height = personHeight;
    prevMaskCanvas.width = personWidth; prevMaskCanvas.height = personHeight;
    backdropDirty = true;
    ctx.imageSmoothingQuality = 'high';
    personCtx.imageSmoothingQuality = 'high';
    maskCtx.imageSmoothingQuality = 'medium';
    inputCtx.imageSmoothingQuality = 'low';
  };
  applyTier();

  let firstFrameResolve!: () => void;
  let firstFrameReject!: (err: Error) => void;
  const firstFramePromise = new Promise<void>((resolve, reject) => {
    firstFrameResolve = resolve;
    firstFrameReject = reject;
  });
  const firstFrameTimer = window.setTimeout(() => {
    if (!firstFrameDone) {
      firstFrameReject(new Error('Background effects did not start, your video stays normal.'));
    }
  }, FIRST_FRAME_TIMEOUT_MS);

  const reportFrameError = () => {
    if (frameErrorReported) return;
    frameErrorReported = true;
    onFrameError?.();
  };

  // Manual frame push where supported: the encoder gets exactly the
  // frames we composite, no duplicate sampling at a fixed rate.
  let manualFrames = false;
  let outTrack: MediaStreamTrack | null = null;
  let previewManualFrames = false;
  let previewTrack: MediaStreamTrack | null = null;

  const segmenter = createSegmenter();
  // Gallery perfection (Suku, 2026-12-11): the landscape model
  // (selection 1) segments the full body more cleanly than the
  // square model. Use it for gallery and photo modes when the
  // device looks strong; tiers still step down if it cannot hold.
  try {
    const strong = (!nav.hardwareConcurrency || nav.hardwareConcurrency > 4) && (!nav.deviceMemory || nav.deviceMemory > 4);
    segmenter?.setOptions({ modelSelection: mode !== 'blur' && strong ? 1 : 0 });
  } catch (e) { /* square model stays */ }
  if (!segmenter) {
    throw new Error('Background effects could not be loaded, your video stays normal.');
  }
  segmenter.onResults((results: any) => {
    if (stopped) return;
    const compositeStart = performance.now();
    try {
      // Background first.
      if (mode === 'blur') {
        bgCtx.filter = `blur(${Math.max(2, Math.round(blurStrengthPx * (bgWidth / width)))}px)`;
        bgCtx.drawImage(video, 0, 0, bgWidth, bgHeight);
        bgCtx.filter = 'none';
        ctx.drawImage(bgCanvas, 0, 0, width, height);
      } else {
        if (backdropDirty) {
          if (mode === 'image' && options?.image) {
            drawImageCover(backdropCtx, options.image, width, height);
          } else {
            drawGiinBackdrop(backdropCtx, width, height, backdropVariant);
          }
          backdropDirty = false;
        }
        if (backdropStrength < 1) {
          // Strength below full: blurred real room underneath, the
          // gallery backdrop blended over it at the chosen strength.
          bgCtx.filter = `blur(${Math.max(2, Math.round(blurStrengthPx * (bgWidth / width)))}px)`;
          bgCtx.drawImage(video, 0, 0, bgWidth, bgHeight);
          bgCtx.filter = 'none';
          ctx.drawImage(bgCanvas, 0, 0, width, height);
          ctx.globalAlpha = backdropStrength;
          ctx.drawImage(backdropCanvas, 0, 0);
          ctx.globalAlpha = 1;
        } else {
          ctx.drawImage(backdropCanvas, 0, 0);
        }
      }
      // Person cutout. Fast path: the mask alpha is the person, so
      // destination-in does the whole cutout on the GPU. The old
      // per-pixel JavaScript loop over two getImageData buffers
      // every frame was the main-thread cost that froze the tile.
      personCtx.globalCompositeOperation = 'source-over';
      personCtx.clearRect(0, 0, personWidth, personHeight);
      if (touchUpStrength > 0) {
        const t = touchUpStrength;
        personCtx.filter = `brightness(${(1 + 0.16 * t).toFixed(3)}) contrast(${(1 + 0.06 * t).toFixed(3)}) saturate(${(1 + 0.12 * t).toFixed(3)})`;
      }
      personCtx.drawImage(video, 0, 0, personWidth, personHeight);
      personCtx.filter = 'none';
      maskCtx.globalCompositeOperation = 'source-over';
      maskCtx.clearRect(0, 0, personWidth, personHeight);
      maskCtx.drawImage(results.segmentationMask, 0, 0, personWidth, personHeight);
      // Mask refinement (Suku, 2026-12-11, background perfection).
      // Blur mode erodes about a pixel to kill the white halo.
      // Gallery and photo modes do the opposite: dilate the person
      // mask (union of shifted copies) so the backdrop never eats
      // into the body, then blend the previous frame mask in to
      // stop edge flicker and fighting. The person is protected,
      // the background stays at the background.
      erodeCtx.globalCompositeOperation = 'source-over';
      erodeCtx.clearRect(0, 0, personWidth, personHeight);
      erodeCtx.drawImage(maskCanvas, 0, 0);
      if (mode === 'blur') {
        maskCtx.globalCompositeOperation = 'destination-in';
        maskCtx.drawImage(erodeCanvas, 1, 0);
        maskCtx.drawImage(erodeCanvas, -1, 0);
        maskCtx.drawImage(erodeCanvas, 0, 1);
        maskCtx.drawImage(erodeCanvas, 0, -1);
      } else {
        maskCtx.globalCompositeOperation = 'lighter';
        maskCtx.drawImage(erodeCanvas, 1, 0);
        maskCtx.drawImage(erodeCanvas, -1, 0);
        maskCtx.drawImage(erodeCanvas, 0, 1);
        maskCtx.drawImage(erodeCanvas, 0, -1);
        // Temporal smoothing: last frame mask at low weight.
        maskCtx.globalAlpha = 0.22;
        maskCtx.drawImage(prevMaskCanvas, 0, 0);
        maskCtx.globalAlpha = 1;
      }
      // Harden the mask alpha: drawing the mask over itself
      // pushes soft interior alpha toward solid (0.8 becomes
      // 0.96), so blurred background no longer bleeds into the
      // face, hair and shoulders and softens the person. The
      // eroded edge keeps the halo away in blur mode, dilation
      // keeps the body whole in gallery mode.
      maskCtx.globalCompositeOperation = 'source-over';
      maskCtx.drawImage(maskCanvas, 0, 0);
      // Remember this mask for the next frame.
      prevMaskCtx.globalCompositeOperation = 'source-over';
      prevMaskCtx.clearRect(0, 0, personWidth, personHeight);
      prevMaskCtx.drawImage(maskCanvas, 0, 0);
      if (maskHasAlpha === null) {
        // Probe once: any non-opaque pixel means alpha carries the
        // person. Corners are background in normal framing, so this
        // settles on the first frame.
        const probe = maskCtx.getImageData(0, 0, personWidth, personHeight).data;
        maskHasAlpha = false;
        for (let i = 3; i < probe.length; i += 16) {
          if (probe[i] < 250) { maskHasAlpha = true; break; }
        }
      }
      if (maskHasAlpha) {
        personCtx.globalCompositeOperation = 'destination-in';
        personCtx.drawImage(maskCanvas, 0, 0);
        personCtx.globalCompositeOperation = 'source-over';
      } else {
        const personData = personCtx.getImageData(0, 0, personWidth, personHeight);
        const maskData = maskCtx.getImageData(0, 0, personWidth, personHeight);
        const personPixels = personData.data;
        const maskPixels = maskData.data;
        for (let i = 0; i < personPixels.length; i += 4) {
          const m = maskPixels[i];
          personPixels[i + 3] = m <= 110 ? 0 : m >= 205 ? 255 : Math.round(((m - 110) / 95) * 255);
        }
        personCtx.putImageData(personData, 0, 0);
      }
      ctx.drawImage(personCanvas, 0, 0, width, height);
      // Preview first, from the unbranded composite: mirrored
      // person and backdrop, then branding readable on top.
      previewCtx.save();
      previewCtx.translate(width, 0);
      previewCtx.scale(-1, 1);
      previewCtx.drawImage(canvas, 0, 0);
      previewCtx.restore();
      // Branding only on the Giin backdrops, checked per frame so
      // switching backdrop live adds or removes it at once.
      if (mode === 'giin' && BRANDED_BACKDROPS.includes(backdropVariant)) {
        ctx.drawImage(brandingCanvas, 0, 0);
        previewCtx.drawImage(brandingCanvas, 0, 0);
      }
      if (previewManualFrames && previewTrack && typeof (previewTrack as any).requestFrame === 'function') {
        (previewTrack as any).requestFrame();
      }
      if (manualFrames && outTrack && typeof (outTrack as any).requestFrame === 'function') {
        (outTrack as any).requestFrame();
      }
      lastResultAt = Date.now();
      if (!firstFrameDone) {
        firstFrameDone = true;
        window.clearTimeout(firstFrameTimer);
        firstFrameResolve();
      }
      // Adaptive step-down: if a full frame (inference wait plus
      // composite) keeps eating the frame budget, drop a tier.
      const frameMs = compositeStart - sendStartedAt + (performance.now() - compositeStart);
      frameTimeEma = frameTimeEma === 0 ? frameMs : frameTimeEma * 0.85 + frameMs * 0.15;
      const budgetMs = 1000 / tier.fps;
      if (frameTimeEma > budgetMs * 0.92) slowFrames += 1; else slowFrames = 0;
      if (
        slowFrames >= 40 &&
        tierIndex < FX_TIERS.length - 1 &&
        performance.now() - lastTierChangeAt > 3000
      ) {
        tierIndex += 1;
        slowFrames = 0;
        frameTimeEma = 0;
        lastTierChangeAt = performance.now();
        applyTier();
      }
    } catch (e) {
      reportFrameError();
    }
  });

  // One send at a time, paced by real presented video frames where
  // requestVideoFrameCallback exists, so stale frames never queue.
  const schedule = () => {
    const v: any = video;
    if (typeof v.requestVideoFrameCallback === 'function') {
      rvfcId = v.requestVideoFrameCallback(() => loop());
    } else {
      rafId = requestAnimationFrame(loop);
    }
  };
  const loop = () => {
    if (stopped) return;
    if (!sourceTrack.enabled) {
      lastResultAt = Date.now();
      schedule();
      return;
    }
    const nowMs = performance.now();
    if (sendInFlight || video.readyState < 2 || video.videoWidth === 0 || nowMs - lastSendAt < 1000 / tier.fps) {
      schedule();
      return;
    }
    lastSendAt = nowMs;
    sendStartedAt = nowMs;
    sendInFlight = true;
    inputCtx.drawImage(video, 0, 0, inputCanvas.width, inputCanvas.height);
    segmenter.send({ image: inputCanvas }).catch(() => {
      // A bad frame is not a dead model, keep trying.
    }).finally(() => {
      sendInFlight = false;
    });
    schedule();
  };
  schedule();

  // Watchdog: no results for a while means the model stalled, so fall
  // back to the normal camera instead of a frozen or black picture.
  const watchdogId = window.setInterval(() => {
    if (stopped) return;
    if (!sourceTrack.enabled) {
      lastResultAt = Date.now();
      return;
    }
    if (sourceTrack.readyState === 'ended') {
      reportFrameError();
      return;
    }
    if (firstFrameDone && Date.now() - lastResultAt > STALL_TIMEOUT_MS) {
      reportFrameError();
    }
  }, 1000);

  try {
    const manualStream = (canvas as any).captureStream(0) as MediaStream;
    const manualTrack = manualStream.getVideoTracks()[0];
    if (manualTrack && typeof (manualTrack as any).requestFrame === 'function') {
      outTrack = manualTrack;
      manualFrames = true;
    }
  } catch (e) { /* fall through to fixed-rate capture */ }
  if (!outTrack) {
    try { outTrack = canvas.captureStream(30).getVideoTracks()[0] || null; } catch (e) { outTrack = null; }
  }
  if (!outTrack) {
    stopped = true;
    cancelAnimationFrame(rafId);
    window.clearInterval(watchdogId);
    window.clearTimeout(firstFrameTimer);
    throw new Error('Background effects could not start, your video stays normal.');
  }
  try {
    const pStream = (previewCanvas as any).captureStream(0) as MediaStream;
    const pTrack = pStream.getVideoTracks()[0];
    if (pTrack && typeof (pTrack as any).requestFrame === 'function') {
      previewTrack = pTrack;
      previewManualFrames = true;
    }
  } catch (e) { /* fall through */ }
  if (!previewTrack) {
    try { previewTrack = previewCanvas.captureStream(30).getVideoTracks()[0] || null; } catch (e) { previewTrack = null; }
  }
  const finalTrack = outTrack;
  const finalPreviewTrack = previewTrack;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(rafId);
    const v: any = video;
    if (rvfcId && typeof v.cancelVideoFrameCallback === 'function') {
      try { v.cancelVideoFrameCallback(rvfcId); } catch (e) { /* ignore */ }
    }
    window.clearInterval(watchdogId);
    window.clearTimeout(firstFrameTimer);
    try { segmenter.onResults(() => {}); } catch (e) { /* shared segmenter stays warm for the next start */ }
    try { video.pause(); } catch (e) { /* ignore */ }
    try { video.srcObject = null; } catch (e) { /* ignore */ }
    try { finalTrack.stop(); } catch (e) { /* ignore */ }
    try { finalPreviewTrack?.stop(); } catch (e) { /* ignore */ }
  };

  // Only hand the track to the caller once the first frame has been
  // composited: until then the canvas is empty and the track is black.
  try {
    await firstFramePromise;
  } catch (e) {
    stop();
    throw e;
  }

  return {
    track: finalTrack,
    previewTrack: finalPreviewTrack,
    stop,
    setBlurStrength: (px: number) => { blurStrengthPx = Math.min(30, Math.max(4, px)); },
    setTouchUp: (strength: number) => { touchUpStrength = Math.min(1, Math.max(0, strength)); },
    setBackdrop: (variant: GiinBackdropVariant) => { backdropVariant = variant; backdropDirty = true; },
    setBackdropStrength: (strength: number) => { backdropStrength = Math.min(1, Math.max(0, strength)); },
  };
};
