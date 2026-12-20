import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { bearerToken, interviewGuestToken, urlCarriesSessionToken } from '../../app/api/_lib/bearer.ts';
import { authHeader, guestHeader } from './authHeader.ts';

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

// ---- the guest (interview invite) token travels in its own header ----
test('the guest token is read from X-Interview-Token and from nowhere else', () => {
  const h = (v) => ({ headers: new Headers(v === undefined ? {} : { 'x-interview-token': v }) });
  assert.equal(interviewGuestToken(h('11111111-1111-4111-8111-111111111111')), '11111111-1111-4111-8111-111111111111');
  assert.equal(interviewGuestToken(h('  abc  ')), 'abc');
  assert.equal(interviewGuestToken(h('')), undefined);
  assert.equal(interviewGuestToken(h(undefined)), undefined);
  // an Authorization header is never mistaken for a guest token
  assert.equal(interviewGuestToken({ headers: new Headers({ authorization: 'Bearer abc' }) }), undefined);
});

test('guestHeader builds the header and is empty without a token', () => {
  assert.deepEqual(guestHeader('g'), { 'X-Interview-Token': 'g' });
  assert.deepEqual(guestHeader(''), {});
  assert.deepEqual(guestHeader(undefined), {});
});

// ---- the stronger sweep: indirect shapes ----
// A call like new URLSearchParams({ id, ...auth }) hides the token behind a name, so the scan reads the whole argument of every
// URLSearchParams call in the browser code and refuses a token word or a spread of something that holds credentials.
function callArguments(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(start + 1, i);
  }
  return text.slice(start + 1);
}

const TOKEN_WORDS = /\b(accessToken|access_token|sessionToken|session_token|guestToken)\b|\btoken\s*[:,}]/;
const CREDENTIAL_SPREAD = /\.\.\.\s*[A-Za-z_$][\w$.]*/g;
const CREDENTIAL_NAME = /(auth|cred|session|token|bearer|jwt)/i;

export function indirectHits(file, text) {
  const hits = [];
  const lines = text.split(/\r?\n/);
  const lineOf = (idx) => text.slice(0, idx).split(/\r?\n/).length;
  for (const m of text.matchAll(/new URLSearchParams\(/g)) {
    const open = m.index + m[0].length - 1;
    const arg = callArguments(text, open);
    if (TOKEN_WORDS.test(arg)) hits.push(`${file}:${lineOf(m.index)} URLSearchParams argument names a token`);
    for (const sp of arg.matchAll(CREDENTIAL_SPREAD)) {
      if (CREDENTIAL_NAME.test(sp[0])) hits.push(`${file}:${lineOf(m.index)} URLSearchParams spreads ${sp[0].trim()}`);
    }
  }
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (/\b(params|qs|query|search)\w*\.(set|append)\(\s*['"](token|accessToken|access_token|sessionToken)['"]/.test(line)) hits.push(`${file}:${i + 1} adds a token to URL parameters`);
    if (/fetch\(\s*`[^`]*[?&](token|accessToken|access_token|sessionToken)=/.test(line)) hits.push(`${file}:${i + 1} fetch address carries a token`);
  });
  return hits;
}

test('sweep: no browser code hides a token inside URL parameters (spread, variable or helper)', () => {
  const root = join(import.meta.dirname, '..', '..');
  const hits = [];
  for (const f of walk(join(root, 'src'))) hits.push(...indirectHits(relative(root, f), readFileSync(f, 'utf8')));
  assert.deepEqual(hits, []);
});

test('the indirect shapes really are caught (the guard itself is guarded)', () => {
  assert.ok(indirectHits('x.tsx', "const p = new URLSearchParams({ interviewId, ...auth });").length > 0, 'spread of auth');
  assert.ok(indirectHits('x.tsx', "const p = new URLSearchParams({ id, ...creds.session });").length > 0, 'spread of a credentials object');
  assert.ok(indirectHits('x.tsx', "const p = new URLSearchParams({ id, accessToken: t });").length > 0, 'accessToken key');
  assert.ok(indirectHits('x.tsx', "const p = new URLSearchParams({ id, token });").length > 0, 'shorthand token');
  assert.ok(indirectHits('x.tsx', "params.set('token', t);").length > 0, 'params.set token');
  assert.ok(indirectHits('x.tsx', "qs.set('accessToken', t);").length > 0, 'a differently named parameters object');
  assert.ok(indirectHits('x.tsx', "fetch(`/api/a?id=1&token=${t}`)").length > 0, 'token in a fetch address');
  assert.equal(indirectHits('x.tsx', "const p = new URLSearchParams({ interviewId, meetingId });").length, 0, 'ordinary parameters stay allowed');
  assert.equal(indirectHits('x.tsx', "const p = new URLSearchParams({ open: 'true' });").length, 0);
});

test('the interview and poll routes read their tokens from headers, never the address, and the whispers client sends headers only', () => {
  const root = join(import.meta.dirname, '..', '..');
  const bad = [];
  for (const f of [...walk(join(root, 'app', 'api', 'interviews')), ...walk(join(root, 'app', 'api', 'scheduling'))]) {
    readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      if (/searchParams\.get\(\s*['"](token|accessToken|access_token)['"]/.test(line)) bad.push(`${relative(root, f)}:${i + 1} reads a token from the address`);
    });
  }
  assert.deepEqual(bad, []);
  const whisper = readFileSync(join(root, 'src', 'components', 'InterviewWhisper.tsx'), 'utf8');
  assert.ok(whisper.includes('authHeaders') && !whisper.includes('authParams'), 'whispers builds headers, not parameters');
  assert.ok(!/body:\s*JSON\.stringify\(\{[^}]*(\.\.\.\s*\(?\s*(await\s+)?auth|authHeaders?\b|guestHeader|accessToken|token)/.test(whisper), 'the whisper body carries no credential');
  const route = readFileSync(join(root, 'app', 'api', 'interviews', 'whispers', 'route.ts'), 'utf8');
  assert.ok(!/body\.(token|accessToken)/.test(route), 'the whispers route reads no credential from the body');
});
