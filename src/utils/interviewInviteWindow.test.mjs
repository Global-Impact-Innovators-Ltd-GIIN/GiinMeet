// Run with: node --test src/utils/interviewInviteWindow.test.mjs
//
// Suku live defect, 31 Dec 2026: expired GiinMeet invites dated
// 30 Nov 2026 and 17 Dec 2026 still showed as active with Enter
// Interview buttons. These tests pin the shared active window rule
// used by both the server endpoint and the dashboard card, for
// candidate and panel roles alike (role never changes the window).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyInvite,
  compareActiveInvites,
  pastReasonLabel,
} from './interviewInviteWindow.ts';

const NOW = new Date('2026-12-31T13:00:00Z').getTime();
const at = (iso) => iso;

test('the two reported expired invites are past, not active', () => {
  for (const scheduledAt of ['2026-11-30T10:00:00Z', '2026-12-17T10:00:00Z']) {
    const c = classifyInvite(
      { status: 'scheduled', scheduledAt, durationMinutes: 60 },
      NOW,
    );
    assert.equal(c.phase, 'past', scheduledAt);
    assert.equal(c.pastReason, 'window-passed');
  }
});

test('future interview is upcoming', () => {
  const c = classifyInvite(
    { status: 'scheduled', scheduledAt: at('2027-01-05T10:00:00Z'), durationMinutes: 60 },
    NOW,
  );
  assert.equal(c.phase, 'upcoming');
  assert.equal(c.sortAtMs, new Date('2027-01-05T10:00:00Z').getTime());
});

test('interview starting right now stays active', () => {
  const c = classifyInvite(
    { status: 'scheduled', scheduledAt: at('2026-12-31T12:30:00Z'), durationMinutes: 60 },
    NOW,
  );
  assert.equal(c.phase, 'upcoming');
});

test('short overrun inside grace stays active, then leaves at once', () => {
  const input = {
    status: 'scheduled',
    scheduledAt: at('2026-12-31T11:00:00Z'),
    durationMinutes: 60,
  };
  // Window ended 12:00 UTC, grace runs to 13:00 UTC.
  assert.equal(classifyInvite(input, NOW - 1).phase, 'upcoming');
  assert.equal(classifyInvite(input, NOW + 1).phase, 'past');
});

test('currently live interview is live', () => {
  const c = classifyInvite(
    {
      status: 'live',
      scheduledAt: at('2026-12-31T12:30:00Z'),
      startedAt: at('2026-12-31T12:32:00Z'),
      durationMinutes: 60,
    },
    NOW,
  );
  assert.equal(c.phase, 'live');
});

test('row stuck on live weeks after its window is expired, not live', () => {
  const c = classifyInvite(
    { status: 'live', scheduledAt: at('2026-11-30T10:00:00Z'), durationMinutes: 60 },
    NOW,
  );
  assert.equal(c.phase, 'past');
  assert.equal(c.pastReason, 'expired');
});

test('paused interview inside its window stays active', () => {
  const c = classifyInvite(
    { status: 'paused', scheduledAt: at('2026-12-31T12:00:00Z'), durationMinutes: 120 },
    NOW,
  );
  assert.equal(c.phase, 'live');
});

test('completed, cancelled, ended and expired statuses are past at once', () => {
  for (const [status, reason] of [
    ['completed', 'completed'],
    ['cancelled', 'cancelled'],
    ['canceled', 'cancelled'],
    ['ended', 'ended'],
    ['expired', 'expired'],
  ]) {
    const c = classifyInvite(
      { status, scheduledAt: at('2027-01-05T10:00:00Z'), durationMinutes: 60 },
      NOW,
    );
    assert.equal(c.phase, 'past', status);
    assert.equal(c.pastReason, reason, status);
  }
});

test('ended_at in the past is history even if status still says scheduled', () => {
  const c = classifyInvite(
    {
      status: 'scheduled',
      scheduledAt: at('2026-12-31T12:00:00Z'),
      endedAt: at('2026-12-31T12:45:00Z'),
      durationMinutes: 60,
    },
    NOW,
  );
  assert.equal(c.phase, 'past');
  assert.equal(c.pastReason, 'ended');
});

test('future time choice option still open keeps a past scheduled invite active', () => {
  const c = classifyInvite(
    {
      status: 'scheduled',
      scheduledAt: at('2026-12-17T10:00:00Z'),
      durationMinutes: 60,
      slotAts: ['2026-12-18T10:00:00Z', '2027-01-06T09:00:00Z', '2027-01-04T09:00:00Z'],
    },
    NOW,
  );
  assert.equal(c.phase, 'upcoming');
  assert.equal(c.nextSlotAt, '2027-01-04T09:00:00Z');
  assert.equal(c.sortAtMs, new Date('2027-01-04T09:00:00Z').getTime());
});

test('all time choice options in the past means the invite is past', () => {
  const c = classifyInvite(
    {
      status: 'scheduled',
      scheduledAt: at('2026-12-17T10:00:00Z'),
      durationMinutes: 60,
      slotAts: ['2026-12-18T10:00:00Z', '2026-12-19T10:00:00Z'],
    },
    NOW,
  );
  assert.equal(c.phase, 'past');
});

test('a future slot never resurrects a cancelled interview', () => {
  const c = classifyInvite(
    {
      status: 'cancelled',
      scheduledAt: at('2026-12-17T10:00:00Z'),
      durationMinutes: 60,
      slotAts: ['2027-01-06T09:00:00Z'],
    },
    NOW,
  );
  assert.equal(c.phase, 'past');
  assert.equal(c.pastReason, 'cancelled');
});

test('no scheduled time is time to be confirmed while recent, expired when old', () => {
  const recent = classifyInvite(
    { status: 'scheduled', scheduledAt: null, createdAt: at('2026-12-30T10:00:00Z') },
    NOW,
  );
  assert.equal(recent.phase, 'upcoming');
  assert.equal(recent.sortAtMs, null);
  const old = classifyInvite(
    { status: 'scheduled', scheduledAt: null, createdAt: at('2026-11-01T10:00:00Z') },
    NOW,
  );
  assert.equal(old.phase, 'past');
  assert.equal(old.pastReason, 'expired');
});

test('timezone boundaries: same instant, same answer in every zone', () => {
  // 2026-12-31T23:30 in Kigali (GMT+2) is 21:30 UTC. Expressed with
  // three different offsets it is one instant and must classify the
  // same way for candidate and panel viewers in any country.
  const forms = [
    '2026-12-31T21:30:00Z',
    '2026-12-31T23:30:00+02:00',
    '2026-12-31T16:30:00-05:00',
    '2027-01-01T06:30:00+09:00',
  ];
  const results = forms.map((scheduledAt) =>
    classifyInvite({ status: 'scheduled', scheduledAt, durationMinutes: 60 }, NOW));
  for (const c of results) {
    assert.equal(c.phase, 'upcoming');
    assert.equal(c.sortAtMs, results[0].sortAtMs);
  }
  // Just after midnight in one zone is still the same instant.
  const justPast = classifyInvite(
    { status: 'scheduled', scheduledAt: '2026-12-31T00:30:00+02:00', durationMinutes: 30 },
    NOW,
  );
  assert.equal(justPast.phase, 'past');
});

test('active order: live first, then nearest, time to be confirmed last', () => {
  const live = classifyInvite(
    { status: 'live', scheduledAt: at('2026-12-31T12:30:00Z'), durationMinutes: 60 },
    NOW,
  );
  const soon = classifyInvite(
    { status: 'scheduled', scheduledAt: at('2027-01-02T10:00:00Z'), durationMinutes: 60 },
    NOW,
  );
  const later = classifyInvite(
    { status: 'scheduled', scheduledAt: at('2027-01-09T10:00:00Z'), durationMinutes: 60 },
    NOW,
  );
  const tbc = classifyInvite(
    { status: 'scheduled', scheduledAt: null, createdAt: at('2026-12-30T10:00:00Z') },
    NOW,
  );
  const sorted = [later, tbc, soon, live].sort(compareActiveInvites);
  assert.deepEqual(sorted, [live, soon, later, tbc]);
});

test('panel and candidate views use the same window', () => {
  // Role is deliberately not an input: a panel member and the
  // candidate must see the invite leave the active card together.
  const input = {
    status: 'scheduled',
    scheduledAt: at('2026-12-17T10:00:00Z'),
    durationMinutes: 60,
  };
  assert.equal(classifyInvite(input, NOW).phase, 'past');
  assert.equal(pastReasonLabel('window-passed'), 'Past');
  assert.equal(pastReasonLabel('expired'), 'Expired');
  assert.equal(pastReasonLabel('cancelled'), 'Cancelled');
  assert.equal(pastReasonLabel('completed'), 'Completed');
});

test('late-started live interview: server and dashboard inputs agree', () => {
  // Clara FLAG 31 Dec 2026: scheduled 09:00 UTC, started 12:45,
  // checked 13:00. The server saw startedAt and said live; the
  // dashboard response lacked startedAt/endedAt/createdAt and
  // reclassified it past, losing Enter. Both sides now classify
  // with the full input carried in the for-me response base.
  const serverInput = {
    status: 'live',
    scheduledAt: at('2026-12-31T09:00:00Z'),
    durationMinutes: 60,
    startedAt: at('2026-12-31T12:45:00Z'),
    endedAt: null,
    createdAt: at('2026-12-20T09:00:00Z'),
    slotAts: [],
  };
  const dashboardInput = { ...serverInput };
  const server = classifyInvite(serverInput, NOW);
  const dashboard = classifyInvite(dashboardInput, NOW);
  assert.equal(server.phase, 'live');
  assert.deepEqual(dashboard, server);
  // Without startedAt the same row would wrongly go past, which
  // is why the response must always carry the three fields.
  const stripped = classifyInvite(
    { ...serverInput, startedAt: null, endedAt: null, createdAt: null },
    NOW,
  );
  assert.equal(stripped.phase, 'past');
});
