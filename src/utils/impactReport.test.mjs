// Run with: node --test src/utils/impactReport.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduledMinutes, heldMeetings, buildImpactReport, impactReportTable, DETAIL_CAP } from './impactReport.ts';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const SINCE = Date.parse('2026-11-15T00:00:00Z');
const day = (n) => new Date(NOW - n * 86400000).toISOString();
const mk = (id, daysAgo, duration, status = 'Completed') => ({ id, title: id, time: day(daysAgo), duration, status });

test('scheduled length: only real lengths count', () => {
  assert.equal(scheduledMinutes('60'), 60);
  assert.equal(scheduledMinutes('90 min'), 90);
  assert.equal(scheduledMinutes('2 hours'), 120);
  assert.equal(scheduledMinutes('1.5h'), 90);
  for (const bad of ['Active now', '', null, undefined, '0', 'soon']) assert.equal(scheduledMinutes(bad), null);
});

test('only completed meetings inside the period count, newest first', () => {
  const list = [mk('a', 2, '60'), mk('old', 90, '60'), mk('sched', 1, '60', 'Scheduled'), mk('b', 5, '30'), mk('cancel', 3, '60', 'Cancelled'), { id: 'bad', time: 'nope', status: 'Completed' }];
  assert.deepEqual(heldMeetings(list, SINCE, NOW).map((m) => m.id), ['a', 'b']);
  assert.deepEqual(heldMeetings(null, SINCE, NOW), []);
});

test('hours use set lengths only and say how many had one', () => {
  const list = [mk('a', 2, '60'), mk('b', 3, '90 min'), mk('c', 4, 'Active now')];
  const r = buildImpactReport(list, {}, { sinceMs: SINCE, nowMs: NOW });
  assert.equal(r.meetingsHeld, 3);
  assert.equal(r.hoursTogether, 2.5);
  assert.equal(r.meetingsWithKnownLength, 2);
});

test('people reached are different names, case and spacing ignored', () => {
  const list = [mk('a', 2, '60'), mk('b', 3, '60')];
  const details = {
    a: { attendees: ['Amina', 'joseph ', 'Grace'], items: null },
    b: { attendees: ['AMINA', 'Peter', '  ', 'Joseph'], items: null },
  };
  const r = buildImpactReport(list, details, { sinceMs: SINCE, nowMs: NOW });
  assert.equal(r.peopleReached, 4);
  assert.equal(r.seatsFilled, 6);
  assert.equal(r.checked.withAttendance, 2);
});

test('unreadable records add nothing and are reported', () => {
  const list = [mk('a', 2, '60'), mk('b', 3, '60')];
  const details = { a: { attendees: ['Amina'], items: { done: 3, open: 1 } }, b: { attendees: null, items: null } };
  const r = buildImpactReport(list, details, { sinceMs: SINCE, nowMs: NOW });
  assert.equal(r.checked.meetings, 2);
  assert.equal(r.checked.withAttendance, 1);
  assert.equal(r.checked.withItems, 1);
  assert.equal(r.peopleReached, 1);
  assert.deepEqual([r.itemsDone, r.itemsOpen, r.itemsTotal, r.donePct], [3, 1, 4, 75]);
});

test('no action items tracked gives no percentage, never NaN', () => {
  const r = buildImpactReport([mk('a', 2, '60')], { a: { attendees: ['A'], items: { done: 0, open: 0 } } }, { sinceMs: SINCE, nowMs: NOW });
  assert.equal(r.donePct, null);
});

test('only the most recent meetings are checked, and the cap is reported', () => {
  const list = Array.from({ length: DETAIL_CAP + 5 }, (_, i) => mk('m' + i, i + 1, '30'));
  const details = Object.fromEntries(list.map((m) => [m.id, { attendees: ['P' + m.id], items: null }]));
  const r = buildImpactReport(list, details, { sinceMs: SINCE, nowMs: NOW });
  assert.equal(r.meetingsHeld, DETAIL_CAP + 5);
  assert.equal(r.checked.meetings, DETAIL_CAP);
  assert.equal(r.checked.capped, true);
  assert.equal(r.peopleReached, DETAIL_CAP);
});

test('empty and damaged input gives a zero report', () => {
  for (const bad of [null, undefined, [], 'x']) {
    const r = buildImpactReport(bad, {}, { sinceMs: SINCE, nowMs: NOW });
    assert.equal(r.meetingsHeld, 0);
    assert.equal(r.peopleReached, 0);
    assert.equal(r.hoursTogether, 0);
  }
});

test('download table explains how each figure is counted', () => {
  const r = buildImpactReport([mk('a', 2, '60')], { a: { attendees: ['A', 'B'], items: { done: 1, open: 1 } } }, { sinceMs: SINCE, nowMs: NOW });
  const t = impactReportTable(r, { periodLabel: 'Last 30 days', dateLabel: 'Tue' });
  assert.deepEqual(t.headers, ['Measure', 'Value', 'How it is counted']);
  assert.equal(t.rows[0][1], 1);
  assert.equal(t.rows[2][1], 2);
  assert.equal(t.rows[4][1], '1 of 2 (50%)');
  assert.equal(t.filenameBase, 'giinmeet-impact-last-30-days');
});
