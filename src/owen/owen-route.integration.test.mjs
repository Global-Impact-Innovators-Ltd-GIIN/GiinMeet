// Integration tests for Rocky FLAG 8817 route fixes, against a fake
// Supabase shaped store: conditional version writes, read actions that
// never write, safety actions reachable while flag off, non participant
// admin kill, and refusal audit persistence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OwenSession } from './owen-core.mjs';
import { isReadAction, isSafetyAction, saveSessionState, appendAuditEntries } from './owen-store.mjs';

// Minimal fake of the supabase query builder used by owen-store.
function fakeAdmin() {
  const db = { sessions: [], audit: [] };
  const builder = (table) => {
    const q = { table, op: null, fields: null, filters: [] };
    q.update = (f) => { q.op = 'update'; q.fields = f; return q; };
    q.insert = (f) => { q.op = 'insert'; q.fields = f; return q; };
    q.eq = (k, v) => { q.filters.push([k, v]); return q; };
    q.select = () => q;
    q.then = (resolve) => {
      if (q.op === 'insert' && table === 'giinmeet_owen_audit') {
        db.audit.push(...q.fields); return resolve({ data: q.fields, error: null });
      }
      if (q.op === 'insert') {
        if (db.sessions.some((s) => s.meeting_id === q.fields.meeting_id))
          return resolve({ data: null, error: { code: '23505', message: 'duplicate' } });
        const row = { id: 'row1', ...q.fields }; db.sessions.push(row);
        return resolve({ data: [row], error: null });
      }
      const hit = db.sessions.filter((s) => q.filters.every(([k, v]) => s[k] === v));
      hit.forEach((s) => Object.assign(s, q.fields));
      return resolve({ data: hit, error: null });
    };
    return q;
  };
  return { db, from: builder };
}
const liveSession = () => {
  const s = new OwenSession({ meetingId: 'm1', workspaceId: 'w1', hostId: 'host', invitees: ['host', 'guest'], adminIds: ['admin1'], flagEnabled: true });
  s.start('host');
  s.ingest({ meetingId: 'm1', speaker: 'host', time: '10:00', text: 'We decided to ship Friday.' });
  return s;
};
const save = (admin, row, s) => saveSessionState(admin, {
  row, meetingId: 'm1', workspaceId: 'w1', hostId: 'host', session: s,
  state: { status: s.status, transcript: s.transcript, notes: s.notes },
});

test('FLAG1 concurrent delete against status poll: stale write cannot resurrect', async () => {
  const admin = fakeAdmin(); const s = liveSession();
  const first = await save(admin, null, s); assert.equal(first.version, 1);
  // Poll reads version 1 live state. Host then deletes: version 2.
  const pollRow = { ...admin.db.sessions[0] };
  s.deleteAll('host');
  const del = await save(admin, { version: 1 }, s); assert.equal(del.version, 2);
  assert.equal(admin.db.sessions[0].status, 'deleted');
  assert.equal(admin.db.sessions[0].state.transcript.length, 0);
  // Stale poll tries to write its old live snapshot back at version 1.
  const stale = liveSession();
  const res = await save(admin, pollRow, stale);
  assert.equal(res.conflict, true);
  assert.equal(admin.db.sessions[0].status, 'deleted');
  assert.equal(admin.db.sessions[0].state.transcript.length, 0);
  // Read actions are classified read only, so the route never saves them.
  for (const a of ['status', 'ask', 'summary', 'emailDraft', 'formDraft']) assert.equal(isReadAction(a), true, a);
  for (const a of ['start', 'ingest', 'delete', 'kill', 'approve']) assert.equal(isReadAction(a), false, a);
});

test('FLAG1 concurrent sensitive and kill also win over stale ingest write', async () => {
  for (const act of ['sensitiveMode', 'kill']) {
    const admin = fakeAdmin(); const s = liveSession();
    await save(admin, null, s);
    const staleRow = { version: 1 };
    s[act]('host');
    await save(admin, { version: 1 }, s);
    const res = await save(admin, staleRow, liveSession());
    assert.equal(res.conflict, true, act);
    assert.notEqual(admin.db.sessions[0].status, 'live', act);
  }
  // Concurrent first start: second insert conflicts, never overwrites.
  const admin = fakeAdmin();
  await save(admin, null, liveSession());
  const res = await save(admin, null, liveSession());
  assert.equal(res.conflict, true);
});

test('FLAG2 safety actions reachable while flag off; non safety stay off', () => {
  for (const a of ['delete', 'end', 'kill', 'sensitive']) assert.equal(isSafetyAction(a), true, a);
  for (const a of ['start', 'resume', 'ingest', 'ask', 'recording']) assert.equal(isSafetyAction(a), false, a);
  // Core side: flag disabled after start, host delete and end and kill
  // still work, restart refuses.
  const s = liveSession(); s.flagEnabled = false;
  assert.throws(() => { const t = liveSession(); t.flagEnabled = false; t.status = 'off'; t.start('host'); });
  s.deleteAll('host'); assert.equal(s.status, 'deleted'); assert.equal(s.transcript.length, 0);
  const e = liveSession(); e.flagEnabled = false; e.end('host', 5); assert.equal(e.status, 'ended');
});

test('FLAG2 non participant authorised admin kill works, outsider refused', () => {
  const s = liveSession(); // admin1 is not an invitee
  assert.equal(s.invitees.has('admin1'), false);
  s.kill('admin1');
  assert.equal(s.killSwitch, true); assert.equal(s.status, 'off'); assert.equal(s.recording, false);
  const t = liveSession();
  assert.throws(() => t.kill('stranger'));
  assert.equal(t.status, 'live');
});

test('FLAG3 refusal audit entries persist without touching session state', async () => {
  const admin = fakeAdmin(); const s = liveSession();
  await save(admin, null, s);
  const before = s.audit.length;
  assert.throws(() => s.kill('stranger'));
  assert.throws(() => s.ask('decisions?', 'stranger', 'invitee'));
  const fresh = s.audit.slice(before);
  assert.deepEqual(fresh.map((e) => e.event), ['kill_refused', 'viewer_refused']);
  const { error } = await appendAuditEntries(admin, 'row1', fresh);
  assert.equal(error, null);
  assert.equal(admin.db.audit.length, 2);
  assert.equal(admin.db.audit[0].event, 'kill_refused');
  assert.equal(admin.db.audit[0].session_id, 'row1');
  assert.ok(admin.db.audit[0].hash && admin.db.audit[0].prev_hash);
  // Session row untouched by the refusal audit write.
  assert.equal(admin.db.sessions[0].version, 1);
  assert.equal(admin.db.sessions[0].status, 'live');
});
