// Orientation-aware camera capture (Suku, 2026-12-11): a phone held
// in portrait must capture and publish portrait video, never a
// landscape frame that shows sideways-shaped on a computer. The
// device orientation at capture time decides the ideal size.
export function cameraVideoConstraints(deviceId?: string | null): MediaTrackConstraints {
  const portrait = typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
  const size = portrait
    ? { width: { ideal: 720 }, height: { ideal: 1280 } }
    : { width: { ideal: 1280 }, height: { ideal: 720 } };
  return deviceId ? { deviceId: { exact: deviceId }, ...size } : size;
}
