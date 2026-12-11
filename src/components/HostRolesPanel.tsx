import React, { useCallback, useEffect, useState } from 'react';
import { supabase, giinApi } from '../supabaseClient';

// Host controls: pre-assign co-host / moderator by email, and the
// permission matrix for each role. Short labels, solid panel.
export const PERM_LABELS: [string, string][] = [
  ['muteOthers', 'Mute others'],
  ['removeOthers', 'Remove others'],
  ['admit', 'Admit waiting'],
  ['manageChat', 'Manage chat'],
  ['startPolls', 'Start polls'],
  ['shareApproval', 'Share approval'],
  ['bringOnStage', 'Bring on stage'],
  ['startBroadcast', 'Start broadcast'],
  ['record', 'Record'],
  ['endMeeting', 'End meeting'],
  ['assignRoles', 'Assign roles'],
];

type Perms = Record<string, Record<string, boolean>>;

async function callHostControls(meetingId: string, body: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  let rowId: string | undefined;
  try { rowId = localStorage.getItem(`giin_participant_row_${meetingId}`) || undefined; } catch { /* none */ }
  const res = await fetch('/api/meetings/host-controls', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ meetingId, accessToken: session?.access_token, participantRowId: rowId, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || 'Something went wrong.');
  return data;
}

export async function fetchMyPerms(meetingId: string) {
  try {
    const data = await callHostControls(meetingId, { action: 'get' });
    return { myRole: data.myRole as string, myPerms: data.myPerms as Record<string, boolean>, perms: data.perms as Perms };
  } catch {
    return null;
  }
}

export default function HostRolesPanel({ meetingId, isHost, onToast }: {
  meetingId: string;
  isHost: boolean;
  onToast: (msg: string) => void;
}) {
  const [perms, setPerms] = useState<Perms | null>(null);
  const [preassigned, setPreassigned] = useState<any[]>([]);
  const [removed, setRemoved] = useState<any[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'CoHost' | 'Moderator'>('CoHost');
  const [busy, setBusy] = useState(false);
  const [labels, setLabels] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem(`preassign_labels_${meetingId}`) || '{}'); } catch { return {}; }
  });

  const load = useCallback(async () => {
    try {
      const data = await callHostControls(meetingId, { action: 'get' });
      setPerms(data.perms);
      setPreassigned(data.preassigned || []);
      setRemoved(data.removed || []);
    } catch { /* panel stays quiet until host */ }
  }, [meetingId]);

  useEffect(() => { load(); }, [load]);

  const toggle = async (roleName: string, perm: string) => {
    if (!isHost || !perms || busy) return;
    const next: Perms = JSON.parse(JSON.stringify(perms));
    next[roleName][perm] = !next[roleName][perm];
    setPerms(next);
    setBusy(true);
    try {
      await callHostControls(meetingId, { action: 'set-perms', perms: next });
    } catch (e: any) {
      onToast(e?.message || 'Could not save.');
      load();
    } finally { setBusy(false); }
  };

  const addPreassign = async () => {
    const clean = email.trim().toLowerCase();
    if (!clean || busy) return;
    setBusy(true);
    try {
      const data = await callHostControls(meetingId, { action: 'preassign', email: clean, role });
      const nextLabels = { ...labels, [clean]: clean };
      setLabels(nextLabels);
      try { localStorage.setItem(`preassign_labels_${meetingId}`, JSON.stringify(nextLabels)); } catch { /* none */ }
      onToast(data.pending ? 'Saved. Role applies when they sign in.' : 'Saved. They join with this role.');
      setEmail('');
      load();
    } catch (e: any) {
      onToast(e?.message || 'Could not save.');
    } finally { setBusy(false); }
  };

  const reinvite = async (row: any) => {
    setBusy(true);
    try {
      await giinApi.admitParticipant(meetingId, row.id, 'Admitted');
      onToast('Re-invited. They can join now.');
      load();
    } catch (e: any) {
      onToast(e?.message || 'Could not re-invite.');
    } finally { setBusy(false); }
  };

  const removePreassign = async (rowId: string) => {
    setBusy(true);
    try {
      await callHostControls(meetingId, { action: 'remove-preassign', rowId });
      load();
    } catch (e: any) {
      onToast(e?.message || 'Could not remove.');
    } finally { setBusy(false); }
  };

  const head: React.CSSProperties = { fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: '#FDE68A', margin: '0 0 0.45rem' };
  const input: React.CSSProperties = {
    flex: '1 1 auto', minWidth: 0, padding: '0.55rem 0.7rem', borderRadius: '8px',
    border: '1px solid #334155', backgroundColor: '#16213A', color: 'white', fontSize: '0.85rem',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div>
        <div style={head}>ROLES BEFORE THEY JOIN</div>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <input style={input} type="email" placeholder="Email" value={email}
            onChange={e => setEmail(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') addPreassign(); }} />
          <select style={{ ...input, flex: '0 0 auto' }} value={role} onChange={e => setRole(e.target.value as any)} aria-label="Role">
            <option value="CoHost">Co-host</option>
            <option value="Moderator">Moderator</option>
          </select>
          <button type="button" onClick={addPreassign} disabled={busy || !email.trim()}
            style={{ padding: '0.55rem 0.9rem', borderRadius: '8px', border: 'none', backgroundColor: 'var(--color-accent)', color: '#000', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}>
            Add
          </button>
        </div>
        <div style={{ fontSize: '0.72rem', color: '#B6C2D6', marginTop: '0.35rem' }}>
          Role applies when that email signs in.
        </div>
        {preassigned.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.55rem' }}>
            {preassigned.map((p: any) => (
              <div key={p.rowId} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', padding: '0.45rem 0.6rem', borderRadius: '8px', backgroundColor: '#16213A', border: '1px solid #1E293B' }}>
                <span style={{ flex: '1 1 auto', minWidth: 0, color: 'white', fontSize: '0.82rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {p.email || p.name || 'Pending invite'}
                </span>
                <span style={{ color: '#FDE68A', fontSize: '0.72rem', fontWeight: 800 }}>
                  {p.role === 'CoHost' ? 'Co-host' : 'Moderator'}
                </span>
                <button type="button" onClick={() => removePreassign(p.rowId)} disabled={busy}
                  style={{ padding: '0.3rem 0.55rem', borderRadius: '6px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#E2E8F0', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {removed.length > 0 && (
        <div>
          <div style={head}>REMOVED</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {removed.map((r: any) => (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', padding: '0.45rem 0.6rem', borderRadius: '8px', backgroundColor: '#16213A', border: '1px solid #1E293B' }}>
                <span style={{ flex: '1 1 auto', minWidth: 0, color: 'white', fontSize: '0.82rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {r.name || 'Participant'}
                </span>
                <button type="button" onClick={() => reinvite(r)} disabled={busy}
                  style={{ padding: '0.3rem 0.55rem', borderRadius: '6px', border: 'none', backgroundColor: 'rgba(16,185,129,0.15)', color: '#10B981', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}>
                  Re-invite
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <div style={head}>WHAT EACH ROLE CAN DO</div>
        {!perms ? (
          <div style={{ color: '#B6C2D6', fontSize: '0.8rem' }}>Loading</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.3rem 0' }}>
              <span style={{ flex: '1 1 auto', minWidth: 0 }} />
              <span style={{ width: '64px', textAlign: 'center', color: '#FDE68A', fontSize: '0.7rem', fontWeight: 900 }}>CO-HOST</span>
              <span style={{ width: '64px', textAlign: 'center', color: '#FDE68A', fontSize: '0.7rem', fontWeight: 900 }}>MODERATOR</span>
            </div>
            {PERM_LABELS.map(([perm, label]) => (
              <div key={perm} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.32rem 0', borderTop: '1px solid #1E293B' }}>
                <span style={{ flex: '1 1 auto', minWidth: 0, color: 'white', fontSize: '0.82rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
                {(['CoHost', 'Moderator'] as const).map(roleName => {
                  const on = !!perms[roleName]?.[perm];
                  return (
                    <span key={roleName} style={{ width: '64px', display: 'flex', justifyContent: 'center' }}>
                      <button type="button" aria-pressed={on} aria-label={`${label}, ${roleName}`}
                        onClick={() => toggle(roleName, perm)} disabled={!isHost || busy}
                        style={{
                          width: '40px', height: '22px', borderRadius: '999px', border: 'none',
                          backgroundColor: on ? 'var(--color-accent)' : '#334155',
                          cursor: isHost ? 'pointer' : 'default', position: 'relative', padding: 0,
                        }}>
                        <span style={{
                          position: 'absolute', top: '3px', left: on ? '21px' : '3px',
                          width: '16px', height: '16px', borderRadius: '50%', backgroundColor: 'white',
                          transition: 'left 0.15s ease',
                        }} />
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
