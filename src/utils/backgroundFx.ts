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
}

const SEGMENTATION_SCRIPT_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1/selfie_segmentation.js';
const SEGMENTATION_VERSION = '0.1';

// The first frame must arrive within this long, else the effect is
// unavailable and the caller keeps the normal camera.
const FIRST_FRAME_TIMEOUT_MS = 8000;
// Mid-call, this long without a frame means the model stalled.
const STALL_TIMEOUT_MS = 4000;
// The person cutout is composited at most this wide: the model output
// is low resolution anyway, and per-pixel alpha work at full camera
// resolution would burn CPU for no visible gain.
const PERSON_LAYER_MAX_WIDTH = 512;
// Output is capped: publishing a 1080p canvas composite costs CPU and
// uplink for no visible gain on a meeting tile.
const OUTPUT_MAX_WIDTH = 960;
// The model only ever sees a downscaled frame. Uploading a full
// camera frame to it every tick was a major lag source.
const MODEL_INPUT_MAX_WIDTH = 640;
// Blurred background is drawn small and upscaled: blur hides the
// upscale completely and the filter cost drops sharply.
const BG_LAYER_MAX_WIDTH = 480;
// Cap processed frames so a slow device degrades to a steady rate
// instead of juddering at whatever inference speed it manages.
const MAX_PROCESS_FPS = 25;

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
  // Wordmark.
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${Math.round(height * 0.11)}px sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('GIIN', width * 0.06, height * 0.16);
  ctx.fillStyle = '#FABD02';
  ctx.font = `600 ${Math.round(height * 0.045)}px sans-serif`;
  ctx.fillText('MEET', width * 0.06, height * 0.16 + Math.round(height * 0.07));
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
  const outScale = Math.min(1, OUTPUT_MAX_WIDTH / srcWidth);
  const width = Math.max(2, Math.round(srcWidth * outScale));
  const height = Math.max(2, Math.round(srcHeight * outScale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Background effects are not available in this browser, your video stays normal.');

  // Offscreen canvas holding the blurred background frame.
  const bgScale = Math.min(1, BG_LAYER_MAX_WIDTH / width);
  const bgWidth = Math.max(2, Math.round(width * bgScale));
  const bgHeight = Math.max(2, Math.round(height * bgScale));
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = bgWidth;
  bgCanvas.height = bgHeight;
  const bgCtx = bgCanvas.getContext('2d');
  if (!bgCtx) throw new Error('Background effects are not available in this browser, your video stays normal.');

  // Person layer, capped resolution: the cutout of the person with the
  // background removed, drawn over the background each frame. A second
  // canvas holds the mask at the same size for the alpha pass.
  const personScale = Math.min(1, PERSON_LAYER_MAX_WIDTH / width);
  const personWidth = Math.max(2, Math.round(width * personScale));
  const personHeight = Math.max(2, Math.round(height * personScale));
  const personCanvas = document.createElement('canvas');
  personCanvas.width = personWidth;
  personCanvas.height = personHeight;
  const personCtx = personCanvas.getContext('2d', { willReadFrequently: true });
  if (!personCtx) throw new Error('Background effects are not available in this browser, your video stays normal.');
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = personWidth;
  maskCanvas.height = personHeight;
  const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!maskCtx) throw new Error('Background effects are not available in this browser, your video stays normal.');

  // Downscaled frame fed to the model each tick.
  const inputScale = Math.min(1, MODEL_INPUT_MAX_WIDTH / srcWidth);
  const inputCanvas = document.createElement('canvas');
  inputCanvas.width = Math.max(2, Math.round(srcWidth * inputScale));
  inputCanvas.height = Math.max(2, Math.round(srcHeight * inputScale));
  const inputCtx = inputCanvas.getContext('2d');
  if (!inputCtx) throw new Error('Background effects are not available in this browser, your video stays normal.');

  let stopped = false;
  let blurStrengthPx = Math.min(30, Math.max(4, options?.blurStrength ?? 14));
  let touchUpStrength = Math.min(1, Math.max(0, options?.touchUp ?? 0));
  let backdropVariant: GiinBackdropVariant = options?.backdrop ?? 'navy';
  let frameErrorReported = false;
  let firstFrameDone = false;
  let lastResultAt = 0;
  let rafId = 0;
  let sendInFlight = false;
  let lastSendAt = 0;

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

  const segmenter = createSegmenter();
  if (!segmenter) {
    throw new Error('Background effects could not be loaded, your video stays normal.');
  }
  segmenter.onResults((results: any) => {
    if (stopped) return;
    try {
      // Background first, at full resolution.
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      if (mode === 'blur') {
        bgCtx.save();
        bgCtx.clearRect(0, 0, bgWidth, bgHeight);
        bgCtx.filter = `blur(${Math.max(2, Math.round(blurStrengthPx * bgScale))}px)`;
        bgCtx.drawImage(video, 0, 0, bgWidth, bgHeight);
        bgCtx.restore();
        ctx.drawImage(bgCanvas, 0, 0, width, height);
      } else if (mode === 'image' && options?.image) {
        // Phase 3 (A4): the user's own photo, cover-fit behind them.
        drawImageCover(ctx, options.image, width, height);
      } else {
        drawGiinBackdrop(ctx, width, height, backdropVariant);
      }
      // Person cutout: the mask decides the alpha of every pixel, so
      // this works whether the mask background is transparent or an
      // opaque black. Drawing the mask over an already opaque
      // background and then using source-in cannot work: the whole
      // frame is opaque by then, so the full sharp image lands on top
      // and the effect vanishes.
      personCtx.clearRect(0, 0, personWidth, personHeight);
      if (touchUpStrength > 0) {
        const t = touchUpStrength;
        personCtx.filter = `brightness(${(1 + 0.16 * t).toFixed(3)}) contrast(${(1 + 0.06 * t).toFixed(3)}) saturate(${(1 + 0.12 * t).toFixed(3)})`;
      } else {
        personCtx.filter = 'none';
      }
      personCtx.drawImage(video, 0, 0, personWidth, personHeight);
      personCtx.filter = 'none';
      const personData = personCtx.getImageData(0, 0, personWidth, personHeight);
      maskCtx.clearRect(0, 0, personWidth, personHeight);
      maskCtx.filter = 'blur(1px)';
      maskCtx.drawImage(results.segmentationMask, 0, 0, personWidth, personHeight);
      maskCtx.filter = 'none';
      const maskData = maskCtx.getImageData(0, 0, personWidth, personHeight);
      const personPixels = personData.data;
      const maskPixels = maskData.data;
      for (let i = 0; i < personPixels.length; i += 4) {
        // The mask is greyscale: white where the person is, black
        // elsewhere. Use its brightness as the alpha, with a soft
        // curve so edges feather cleanly instead of haloing.
        const m = maskPixels[i];
        personPixels[i + 3] = m <= 32 ? 0 : m >= 224 ? 255 : Math.round(((m - 32) / 192) * 255);
      }
      personCtx.putImageData(personData, 0, 0);
      ctx.drawImage(personCanvas, 0, 0, width, height);
      ctx.restore();
      lastResultAt = Date.now();
      if (!firstFrameDone) {
        firstFrameDone = true;
        window.clearTimeout(firstFrameTimer);
        firstFrameResolve();
      }
    } catch (e) {
      reportFrameError();
    }
  });

  // One send at a time, driven by animation frames. A single failed
  // send never kills the loop: it just retries on the next frame, and
  // the watchdog below decides when the model has truly stalled.
  const loop = () => {
    if (stopped) return;
    // Camera toggled off mid-effect: pause instead of feeding
    // the model black frames; the watchdog pauses the same
    // way, so off and back on keeps the chosen background.
    if (!sourceTrack.enabled) {
      lastResultAt = Date.now();
      rafId = requestAnimationFrame(loop);
      return;
    }
    const nowMs = performance.now();
    if (sendInFlight || video.readyState < 2 || video.videoWidth === 0 || nowMs - lastSendAt < 1000 / MAX_PROCESS_FPS) {
      rafId = requestAnimationFrame(loop);
      return;
    }
    lastSendAt = nowMs;
    sendInFlight = true;
    inputCtx.drawImage(video, 0, 0, inputCanvas.width, inputCanvas.height);
    segmenter.send({ image: inputCanvas }).catch(() => {
      // A bad frame is not a dead model, keep trying.
    }).finally(() => {
      sendInFlight = false;
    });
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);

  // Watchdog: no results for a while means the model stalled, so fall
  // back to the normal camera instead of a frozen or black picture.
  const watchdogId = window.setInterval(() => {
    if (stopped) return;
    if (!sourceTrack.enabled) {
      // Camera intentionally off: not a stall.
      lastResultAt = Date.now();
      return;
    }
    if (sourceTrack.readyState === 'ended') {
      // Source camera died under the effect: fall back at
      // once so the caller can restore a real camera.
      reportFrameError();
      return;
    }
    if (firstFrameDone && Date.now() - lastResultAt > STALL_TIMEOUT_MS) {
      reportFrameError();
    }
  }, 1000);

  const outStream = canvas.captureStream(30);
  const outTrack = outStream.getVideoTracks()[0];
  if (!outTrack) {
    stopped = true;
    cancelAnimationFrame(rafId);
    window.clearInterval(watchdogId);
    window.clearTimeout(firstFrameTimer);
    throw new Error('Background effects could not start, your video stays normal.');
  }

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(rafId);
    window.clearInterval(watchdogId);
    window.clearTimeout(firstFrameTimer);
    try { segmenter.onResults(() => {}); } catch (e) { /* shared segmenter stays warm for the next start */ }
    try { video.pause(); } catch (e) { /* ignore */ }
    try { video.srcObject = null; } catch (e) { /* ignore */ }
    try { outTrack.stop(); } catch (e) { /* ignore */ }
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
    track: outTrack,
    stop,
    setBlurStrength: (px: number) => { blurStrengthPx = Math.min(30, Math.max(4, px)); },
    setTouchUp: (strength: number) => { touchUpStrength = Math.min(1, Math.max(0, strength)); },
    setBackdrop: (variant: GiinBackdropVariant) => { backdropVariant = variant; },
  };
};
