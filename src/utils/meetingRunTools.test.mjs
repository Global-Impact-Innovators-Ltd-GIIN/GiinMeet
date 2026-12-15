// Run with: node --test src/utils/meetingRunTools.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { pollResultsTable } from './pollResults.ts';
import { parseLayoutPreference, readLayoutPreference, saveLayoutPreference, LAYOUT_PREF_KEY } from './layoutPreference.ts';

const meta = { meetingTitle: 'Weekly sync', meetingId: 'abcdef1234567890', dateLabel: 'Tuesday 15 December 2026' };

test('one row per option with votes and share', () => {
  const t = pollResultsTable([{ id: 'p1', question: 'Lunch?', options: ['Yes', 'No'], votes: [3, 1] }], meta);
  assert.deepEqual(t.headers, ['#', 'Poll', 'Option', 'Votes', 'Share', 'Quiz']);
  assert.deepEqual(t.rows, [[1, 'Lunch?', 'Yes', 3, '75%', ''], [1, '', 'No', 1, '25%', '']]);
  assert.equal(t.filenameBase, 'giinmeet-polls-abcdef12');
  assert.match(t.subtitle, /1 poll$/);
});

test('no votes gives 0%, never NaN', () => {
  const t = pollResultsTable([{ id: 'p', question: 'Q', options: ['A', 'B'], votes: [0, 0] }], meta);
  assert.deepEqual(t.rows.map(r => r[4]), ['0%', '0%']);
});

test('a quiz answer is hidden until the poll is closed', () => {
  const open = pollResultsTable([{ id: 'q', question: 'Q', options: ['A', 'B'], votes: [1, 2], isQuiz: true, correctOption: 1, isClosed: false }], meta);
  assert.deepEqual(open.rows.map(r => r[5]), ['', '']);
  const closed = pollResultsTable([{ id: 'q', question: 'Q', options: ['A', 'B'], votes: [1, 2], isQuiz: true, correctOption: 1, isClosed: true }], meta);
  assert.deepEqual(closed.rows.map(r => r[5]), ['', 'Correct answer']);
});

test('damaged poll data does not throw', () => {
  assert.doesNotThrow(() => pollResultsTable([{ id: 'x', question: 'Q', options: ['A'], votes: undefined }], meta));
  assert.doesNotThrow(() => pollResultsTable([], meta));
});

test('layout preference: only the four known layouts are accepted', () => {
  for (const m of ['grid', 'speaker', 'side', 'focus']) assert.equal(parseLayoutPreference(m), m);
  for (const bad of [null, undefined, '', 'fullscreen', 42, '<script>', {}]) assert.equal(parseLayoutPreference(bad), 'grid');
});

test('layout preference round trip, and storage failures never throw', () => {
  const mem = new Map();
  const store = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) };
  assert.equal(readLayoutPreference(store), 'grid');
  saveLayoutPreference(store, 'side');
  assert.equal(mem.get(LAYOUT_PREF_KEY), 'side');
  assert.equal(readLayoutPreference(store), 'side');
  saveLayoutPreference(store, 'nonsense');
  assert.equal(mem.get(LAYOUT_PREF_KEY), 'side');
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.equal(readLayoutPreference(broken), 'grid');
  assert.doesNotThrow(() => saveLayoutPreference(broken, 'focus'));
  assert.equal(readLayoutPreference(null), 'grid');
});
