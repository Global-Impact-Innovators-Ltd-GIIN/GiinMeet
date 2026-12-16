// What a local recording should look like. Recording on this device used
// to be video only. On a weak or paid connection, or for a meeting that is
// just talk, an audio-only file is far smaller (a few MB an hour instead
// of hundreds), so low-bandwidth mode now records audio only.

export interface RecordingProfile {
  audioOnly: boolean;
  mimeType: string;
  blobType: string;
  extension: string;
  // Bit rates passed to MediaRecorder; only the relevant one is set.
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
}

export interface RecordingProfileInput {
  wantAudioOnly: boolean;
  hasAudioTrack: boolean;
  isTypeSupported: (mime: string) => boolean;
}

export function chooseRecordingProfile({ wantAudioOnly, hasAudioTrack, isTypeSupported }: RecordingProfileInput): RecordingProfile {
  // Audio-only needs an audio track to record; without one, fall back to the
  // normal video recording rather than saving an empty file.
  if (wantAudioOnly && hasAudioTrack) {
    const mimeType = isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
    if (mimeType) {
      return { audioOnly: true, mimeType, blobType: 'audio/webm', extension: 'webm', audioBitsPerSecond: 32000 };
    }
  }
  const mimeType = isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
  return { audioOnly: false, mimeType, blobType: 'video/webm', extension: 'webm', videoBitsPerSecond: 2500000 };
}
