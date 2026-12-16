// Run with: node --test src/utils/lowBandwidthTools.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateDataUsedMb, formatDataUsed, AUDIO_MB_PER_MINUTE, VIDEO_MB_PER_MINUTE } from './dataUsage.ts';
import { chooseRecordingProfile } from './recordingProfile.ts';

test('audio-first costs far less than video', () => {
  const a = estimateDataUsedMb({ seconds: 3600, audioOnly: true });
  const v = estimateDataUsedMb({ seconds: 3600, audioOnly: false });
  assert.equal(a, 60 * AUDIO_MB_PER_MINUTE);
  assert.equal(v, 60 * VIDEO_MB_PER_MINUTE);
  assert.ok(v > a * 10);
});

test('bad or negative seconds give zero, never NaN', () => {
  for (const s of [NaN, -5, Infinity * 0, undefined]) {
    assert.equal(estimateDataUsedMb({ seconds: s, audioOnly: true }), 0);
  }
});

test('the label always says about, and rounds sensibly', () => {
  assert.equal(formatDataUsed(0), 'under 1 MB');
  assert.equal(formatDataUsed(0.4), 'under 1 MB');
  assert.equal(formatDataUsed(3.26), 'about 3.3 MB');
  assert.equal(formatDataUsed(54), 'about 54 MB');
  assert.equal(formatDataUsed(NaN), 'under 1 MB');
});

const all = () => true;
const none = () => false;

test('audio-only recording uses an audio file and a low bit rate', () => {
  const p = chooseRecordingProfile({ wantAudioOnly: true, hasAudioTrack: true, isTypeSupported: all });
  assert.equal(p.audioOnly, true);
  assert.equal(p.blobType, 'audio/webm');
  assert.equal(p.mimeType, 'audio/webm;codecs=opus');
  assert.equal(p.audioBitsPerSecond, 32000);
  assert.equal(p.videoBitsPerSecond, undefined);
});

test('no microphone track: falls back to video instead of an empty file', () => {
  const p = chooseRecordingProfile({ wantAudioOnly: true, hasAudioTrack: false, isTypeSupported: all });
  assert.equal(p.audioOnly, false);
  assert.equal(p.blobType, 'video/webm');
});

test('browser cannot record audio webm: falls back to video', () => {
  const p = chooseRecordingProfile({ wantAudioOnly: true, hasAudioTrack: true, isTypeSupported: none });
  assert.equal(p.audioOnly, false);
});

test('normal recording is unchanged from before', () => {
  const p = chooseRecordingProfile({ wantAudioOnly: false, hasAudioTrack: true, isTypeSupported: all });
  assert.deepEqual(p, { audioOnly: false, mimeType: 'video/webm;codecs=vp9,opus', blobType: 'video/webm', extension: 'webm', videoBitsPerSecond: 2500000 });
});
