import { test } from 'node:test';
import assert from 'node:assert/strict';
import config from '../../next.config.js';

// The poll link token is the only key to a poll and sits in the page address, so that page must stay out of
// search engines, must not leak its address in a Referer header, and must not be stored.
test('the poll page is noindex, no-referrer and no-store, and is listed after the general rule', async () => {
  const rules = await config.headers();
  const general = rules.findIndex((r) => r.source === '/:path*');
  const poll = rules.findIndex((r) => r.source === '/poll/:path*');
  assert.ok(general >= 0 && poll >= 0, 'both rules exist');
  assert.ok(poll > general, 'the poll rule comes after the general rule so its values win');
  const h = Object.fromEntries(rules[poll].headers.map((x) => [x.key, x.value]));
  assert.equal(h['X-Robots-Tag'], 'noindex, nofollow, noarchive');
  assert.equal(h['Referrer-Policy'], 'no-referrer');
  assert.equal(h['Cache-Control'], 'no-store');
});

test('the general security headers are unchanged', async () => {
  const rules = await config.headers();
  const h = Object.fromEntries(rules.find((r) => r.source === '/:path*').headers.map((x) => [x.key, x.value]));
  assert.equal(h['X-Content-Type-Options'], 'nosniff');
  assert.equal(h['X-Frame-Options'], 'SAMEORIGIN');
  assert.equal(h['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.match(h['Strict-Transport-Security'], /max-age=63072000/);
});
