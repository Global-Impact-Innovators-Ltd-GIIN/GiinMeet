// Persistence guard for the Owen route (Rocky FLAG 8817 fix).
// Read actions never write session state. Writes are conditional on the
// version read at the start of the request, so a stale poll or ingest
// can never resurrect a session the host deleted, made sensitive or
// killed in between. Refusal audit entries go to the append only audit
// table, never through a whole state write.
export const READ_ACTIONS = new Set(['status', 'ask', 'summary', 'emailDraft', 'formDraft']);
export const SAFETY_ACTIONS = new Set(['delete', 'end', 'kill', 'sensitive']);
export const isReadAction = (a) => READ_ACTIONS.has(a);
export const isSafetyAction = (a) => SAFETY_ACTIONS.has(a);

// Save serialised state. Existing row: update only where version still
// equals the version read; zero rows back means a concurrent write won
// and this request must not overwrite it. New row: plain insert, a
// unique conflict means a concurrent start won.
export async function saveSessionState(admin, { row, meetingId, workspaceId, hostId, session, state }) {
  const fields = {
    meeting_id: meetingId, workspace_id: workspaceId, host_id: hostId,
    status: session.status, recording: session.recording, state,
  };
  if (row) {
    const expected = Number(row.version ?? 0);
    const { data, error } = await admin
      .from('giinmeet_owen_sessions')
      .update({ ...fields, version: expected + 1 })
      .eq('meeting_id', meetingId)
      .eq('version', expected)
      .select('id, version');
    if (error) return { error };
    if (!data || data.length === 0) return { conflict: true };
    return { id: data[0].id, version: data[0].version };
  }
  const { data, error } = await admin
    .from('giinmeet_owen_sessions')
    .insert({ ...fields, version: 1 })
    .select('id, version');
  if (error) {
    if (String(error.code) === '23505') return { conflict: true };
    return { error };
  }
  return { id: data?.[0]?.id ?? null, version: data?.[0]?.version ?? 1 };
}

// Append core audit entries added during this request to the audit
// table. Used for refusals too, so a refused kill or viewer attempt is
// persisted without touching session state.
export async function appendAuditEntries(admin, sessionRowId, entries) {
  if (!entries || entries.length === 0) return { error: null };
  const rows = entries.map((e) => ({
    session_id: sessionRowId ?? null,
    event: String(e.event || 'event').slice(0, 80),
    actor: String(e.actor ?? 'anonymous').slice(0, 120),
    detail: String(e.detail || '').slice(0, 300),
    prev_hash: String(e.prev || 'genesis'),
    hash: String(e.hash || ''),
  }));
  const { error } = await admin.from('giinmeet_owen_audit').insert(rows);
  return { error: error || null };
}
