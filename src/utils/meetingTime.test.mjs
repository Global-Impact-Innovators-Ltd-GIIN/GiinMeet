// Run with: node --test src/utils/meetingTime.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMeetingTime, meetingZoneLabel } from './meetingTime.ts';

const ISO = '2026-12-15T20:00:00Z';

test('shows the zone name and offset', () => {
  assert.equal(meetingZoneLabel(ISO, 'Africa/Kigali'), 'Africa/Kigali, GMT+2');
  assert.match(meetingZoneLabel(ISO, 'Africa/Monrovia'), /^Africa\/Monrovia, GMT(\+0)?$/);
  assert.equal(meetingZoneLabel(ISO, 'America/New_York'), 'America/New_York, GMT-5');
});

test('the same moment reads differently per zone but names its zone', () => {
  const a = formatMeetingTime(ISO, { timeZone: 'Africa/Kigali' });
  const b = formatMeetingTime(ISO, { timeZone: 'America/New_York' });
  assert.match(a, /22:00|10:00/);
  assert.match(a, /\(Africa\/Kigali, GMT\+2\)/);
  assert.match(b, /\(America\/New_York, GMT-5\)/);
  assert.notEqual(a, b);
});

test('invitations also carry UTC', () => {
  const s = formatMeetingTime(ISO, { timeZone: 'Africa/Kigali', withUtc: true });
  assert.match(s, / = .*(20:00|8:00).* UTC$/);
});

test('bad input keeps the old fallback instead of "Invalid Date"', () => {
  assert.equal(formatMeetingTime('soon'), 'soon');
  assert.equal(formatMeetingTime(''), '');
  assert.equal(meetingZoneLabel('soon'), '');
});

test('an unknown zone does not throw', () => {
  assert.doesNotThrow(() => formatMeetingTime(ISO, { timeZone: 'Not/AZone' }));
});
