// GiinMeet Online Tests — local store (parity build, Wave A).
//
// Tests, the question bank, attempts, invitations and certificates
// live in localStorage on this device first, so the whole system
// works before giinmeet_parity_tests.sql has been run in Supabase.
// Every write also tries the server route (/api/tests) best-effort:
// when the tables exist the server keeps a copy; when they do not,
// the route answers NOT_CONFIGURED and the local copy stays the
// truth. Nothing is ever shown as saved on the server until the
// server says so.

import type {
  TestAttempt, TestCertificate, TestDef, TestInvitation, TestMessage, TestQuestion,
} from './tests';

const PREFIX = 'giin_tests_v1_';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch (e) {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (e) {
    // Storage full or unavailable: the in-memory copy in the caller
    // still shows, and the next load falls back to an empty list.
  }
}

export interface TestsData {
  tests: TestDef[];
  bank: TestQuestion[];
  attempts: TestAttempt[];
  invitations: TestInvitation[];
  certificates: TestCertificate[];
  messages: TestMessage[];
}

export function loadTestsData(): TestsData {
  return {
    tests: read<TestDef[]>('tests', []),
    bank: read<TestQuestion[]>('bank', []),
    attempts: read<TestAttempt[]>('attempts', []),
    invitations: read<TestInvitation[]>('invitations', []),
    certificates: read<TestCertificate[]>('certificates', []),
    messages: read<TestMessage[]>('messages', []),
  };
}

export function saveTestsData(data: TestsData): void {
  write('tests', data.tests);
  write('bank', data.bank);
  write('attempts', data.attempts);
  write('invitations', data.invitations);
  write('certificates', data.certificates);
  write('messages', data.messages);
}

// Best-effort server sync. Returns true only when the server stored
// the record. A false return is not an error for the user: the local
// copy is kept and the screen says plainly the server copy is waiting
// for the database setup.
// Same action-dispatch shape as giinApi.interviewPost, against
// /api/tests. Kept here (not in supabaseClient) so the tests work
// stays in the tests files.
export async function testPost(action: string, payload: Record<string, unknown> = {}) {
  const res = await fetch('/api/tests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(data.message || data.error || 'The test request failed. Please check your connection and try again.');
  }
  return data;
}

export async function syncToServer(action: string, payload: Record<string, unknown>): Promise<boolean> {
  try {
    const { giinApi } = await import('../supabaseClient');
    const token = await giinApi.interviewSessionToken();
    if (!token) return false;
    await testPost(action, { accessToken: token, ...payload });
    return true;
  } catch (e) {
    return false;
  }
}

export function testInviteLink(token: string): string {
  const base = typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
  return `${base}#/test?token=${token}`;
}
