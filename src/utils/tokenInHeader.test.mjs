import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { bearerToken, urlCarriesSessionToken } from '../../app/api/_lib/bearer.ts';
import { authHeader } from './authHeader.ts';

const hdr = (v) => ({ headers: new Headers(v === undefined ? {} : { authorization: v }) });

test('bearerToken reads a normal Bearer header', () => {
  assert.equal(bearerToken(hdr('Bearer abc.def.ghi')), 'abc.def.ghi');
  assert.equal(bearerToken(hdr('bearer abc')), 'abc');
});

test('bearerToken ignores a missing, empty or wrong-scheme header', () => {
  assert.equal(bearerToken(hdr(undefined)), undefined);
  assert.equal(bearerToken(hdr('')), undefined);
  assert.equal(bearerToken(hdr('Bearer')), undefined);
  assert.equal(bearerToken(hdr('Basic dXNlcjpwYXNz')), undefined);
  assert.equal(bearerToken(hdr('Bearer a b')), undefined);
});

test('a token in the web address is recognised so it can be refused', () => {
  assert.equal(urlCarriesSessionToken(new URL('https://x.test/api/a?accessToken=t').searchParams), true);
  assert.equal(urlCarriesSessionToken(new URL('https://x.test/api/a?access_token=t').searchParams), true);
  assert.equal(urlCarriesSessionToken(new URL('https://x.test/api/a?meetingId=1').searchParams), false);
  // the interview guest link token is a different thing and is not a session token
  assert.equal(urlCarriesSessionToken(new URL('https://x.test/api/a?token=g').searchParams), false);
});

test('authHeader builds a Bearer header and is empty without a token', () => {
  assert.deepEqual(authHeader('abc'), { Authorization: 'Bearer abc' });
  assert.deepEqual(authHeader(''), {});
  assert.deepEqual(authHeader(undefined), {});
  assert.deepEqual(authHeader(null), {});
});

// ---- the sweep: no code may put the session token in a web address again ----
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name.startsWith('.')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name) && !/\.test\.mjs$/.test(name)) out.push(p);
  }
  return out;
}

const FORBIDDEN = [
  [/searchParams\.get\(\s*['"]accessToken['"]\s*\)/, 'server reads the token from the query string'],
  [/searchParams\.get\(\s*['"]access_token['"]\s*\)/, 'server reads access_token from the query string'],
  [/[?&]accessToken=/, 'a web address contains accessToken='],
  [/params\.(set|append)\(\s*['"]accessToken['"]/, 'client adds accessToken to URL parameters'],
  [/URLSearchParams\(\s*\{[^}]*accessToken/, 'client builds URL parameters with accessToken'],
];

test('sweep: no source file puts the session token in a web address', () => {
  const root = join(import.meta.dirname, '..', '..');
  const files = [...walk(join(root, 'src')), ...walk(join(root, 'app'))];
  assert.ok(files.length > 100, 'scan found the source tree');
  const hits = [];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    text.split(/\r?\n/).forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments describe the old rule
      for (const [re, why] of FORBIDDEN) if (re.test(line)) hits.push(`${relative(root, f)}:${i + 1} ${why}`);
    });
  }
  assert.deepEqual(hits, []);
});
