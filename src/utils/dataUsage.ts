// Rough data use for a meeting, so people on weak or paid connections can
// see what a call is costing them.
//
// This is an ESTIMATE from typical rates, not a measurement. The wording
// shown to people must say "about". Typical figures, both directions
// together: a voice call with the camera off uses roughly 0.6 MB a minute
// (Opus audio, about 40 kbit/s each way plus overhead); a video call at
// phone resolution uses roughly 9 MB a minute.

export const AUDIO_MB_PER_MINUTE = 0.6;
export const VIDEO_MB_PER_MINUTE = 9;

export interface DataEstimateInput {
  seconds: number;
  // Low-bandwidth mode turns the camera off and cuts video, so the whole
  // stretch is billed at the audio rate.
  audioOnly: boolean;
}

export function estimateDataUsedMb({ seconds, audioOnly }: DataEstimateInput): number {
  const s = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const rate = audioOnly ? AUDIO_MB_PER_MINUTE : VIDEO_MB_PER_MINUTE;
  return (s / 60) * rate;
}

// "about 3 MB" / "under 1 MB". Whole numbers from 10 MB up.
export function formatDataUsed(mb: number): string {
  if (!Number.isFinite(mb) || mb <= 0) return 'under 1 MB';
  if (mb < 1) return 'under 1 MB';
  if (mb < 10) return 'about ' + (Math.round(mb * 10) / 10).toString() + ' MB';
  return 'about ' + Math.round(mb).toString() + ' MB';
}
