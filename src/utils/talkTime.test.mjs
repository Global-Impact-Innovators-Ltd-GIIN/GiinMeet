// Run with: node --test src/utils/talkTime.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, talkTimeReport, formatSpeakingTime, talkTimeTable, WORDS_PER_SECOND } from './talkTime.ts';

const say = (name, n) => ({ name, text: Array.from({ length: n }, (_, i) => 'word' + i).join(' ') });

test('counts real words only, in any language', () => {
  assert.equal(countWords('Hello there, world!'), 3);
  assert.equal(countWords('  - ... ,, '), 0);
  assert.equal(countWords('Muraho neza, mwese'), 3);
  assert.equal(countWords('Bonjour à tous, ça va ?'), 5);
  assert.equal(countWords(''), 0);
});

test('shares are whole numbers that add up to exactly 100', () => {
  const r = talkTimeReport([say('Ann', 1), say('Bo', 1), say('Cy', 1), say('Di', 20)]);
  assert.equal(r.rows.reduce((a, x) => a + x.sharePct, 0), 100);
  const r2 = talkTimeReport([say('A', 33), say('B', 33), say('C', 34)]);
  assert.equal(r2.rows.reduce((a, x) => a + x.sharePct, 0), 100);
});

test('sorted by words, same person merged across lines and case', () => {
  const r = talkTimeReport([say('ann ', 5), say('Bo', 30), say('Ann', 10)]);
  assert.deepEqual(r.rows.map((x) => [x.name, x.lines, x.words]), [['Bo', 1, 30], ['ann', 2, 15]]);
});

test('speaking time is words over a steady pace', () => {
  const r = talkTimeReport([say('Ann', 150)]);
  assert.equal(r.rows[0].seconds, Math.round(150 / WORDS_PER_SECOND));
  assert.equal(r.rows[0].seconds, 60);
});

test('one voice taking over 60 percent is flagged, an even split is not', () => {
  assert.equal(talkTimeReport([say('Ann', 80), say('Bo', 20)]).dominated, true);
  assert.equal(talkTimeReport([say('Ann', 50), say('Bo', 50)]).dominated, false);
  assert.equal(talkTimeReport([say('Ann', 100)]).dominated, false);
});

test('quiet voices need three or more speakers and a share under half of even', () => {
  const r = talkTimeReport([say('Ann', 60), say('Bo', 36), say('Cy', 4)]);
  assert.deepEqual(r.quiet, ['Cy']);
  assert.deepEqual(talkTimeReport([say('Ann', 96), say('Bo', 4)]).quiet, []);
  assert.deepEqual(talkTimeReport([say('Ann', 34), say('Bo', 33), say('Cy', 33)]).quiet, []);
});

test('too little spoken: no conclusions drawn', () => {
  const r = talkTimeReport([say('Ann', 5), say('Bo', 4)]);
  assert.equal(r.enoughData, false);
  assert.equal(r.dominated, false);
  assert.deepEqual(r.quiet, []);
});

test('damaged input never throws and gives an empty report', () => {
  for (const bad of [null, undefined, [], [{}], [{ name: 5, text: 7 }], [null], 'x']) {
    const r = talkTimeReport(bad);
    assert.equal(r.speakerCount, 0);
    assert.equal(r.enoughData, false);
  }
  assert.equal(talkTimeReport([{ text: 'one two three' }]).rows[0].name, 'Unknown speaker');
});

test('time wording', () => {
  assert.equal(formatSpeakingTime(0), '0 s');
  assert.equal(formatSpeakingTime(45), '45 s');
  assert.equal(formatSpeakingTime(180), '3 min');
  assert.equal(formatSpeakingTime(200), '3 min 20 s');
  assert.equal(formatSpeakingTime(NaN), '0 s');
});

test('download table has one row per speaker', () => {
  const rep = talkTimeReport([say('Ann', 80), say('Bo', 20)]);
  const t = talkTimeTable(rep, { meetingTitle: 'Sync', meetingId: 'abcdef123456', dateLabel: 'Tue' });
  assert.deepEqual(t.headers, ['Speaker', 'Lines', 'Words', 'Estimated speaking time', 'Share']);
  assert.deepEqual(t.rows[0], ['Ann', 1, 80, '32 s', '80%']);
  assert.equal(t.filenameBase, 'giinmeet-talktime-abcdef12');
});
