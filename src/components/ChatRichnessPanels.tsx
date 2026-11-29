// Parity Wave H, Chat Centre richness panels.
// Every panel here opens a real flow: forward picks a real thread,
// stickers send a real sticker message, tasks are real records,
// location/contact/event/meeting-link send real cards, the AI helper
// shows the honest NOT_CONNECTED state (no key, no fake summary).
// No panel is a toast-only shortcut.
import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, X } from 'lucide-react';
import { t } from '../i18n';
import { STICKER_PACKS, plainMessageText } from '../utils/chatRichness';
import type { RichScheduled, RichStore, RichTask } from '../utils/chatRichness';

export interface SimpleMessage {
  id: string;
  sender: string;
  text: string;
  time: string;
  self: boolean;
}

export interface SimpleThread {
  id: string;
  name: string;
  avatar: string;
  avatarBg: string;
  isGroup: boolean;
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000,
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
};

const cardStyle: React.CSSProperties = {
  backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '12px',
  boxShadow: 'var(--shadow-lg)', width: '100%', maxWidth: '480px', maxHeight: '85vh',
  display: 'flex', flexDirection: 'column', overflow: 'hidden',
};

const headStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
  padding: '1rem 1.25rem', borderBottom: '1px solid var(--border-color)',
};

const bodyStyle: React.CSSProperties = { padding: '1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem' };

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px',
  border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)',
  color: 'var(--text-main)', fontSize: '0.9rem',
};

const primaryBtn: React.CSSProperties = {
  padding: '0.6rem 1.25rem', borderRadius: '9999px', border: 'none',
  backgroundColor: 'var(--color-primary)', color: 'white', fontWeight: 700,
  fontSize: '0.85rem', cursor: 'pointer',
};

const ghostBtn: React.CSSProperties = {
  padding: '0.6rem 1rem', borderRadius: '9999px', border: '1px solid var(--border-color)',
  backgroundColor: 'transparent', color: 'var(--text-main)', fontWeight: 600,
  fontSize: '0.85rem', cursor: 'pointer',
};

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={cardStyle} onClick={(e) => e.stopPropagation()}>
        <div style={headStyle}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontFamily: 'var(--font-heading)' }}>{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}>
            <X size={20} />
          </button>
        </div>
        <div style={bodyStyle}>{children}</div>
      </div>
    </div>
  );
}

function Note({ text }: { text: string }) {
  return (
    <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{text}</p>
  );
}

// ---------------------------------------------------------------------------
// Forward: pick a real thread, the message lands there with a Forwarded label.
// ---------------------------------------------------------------------------
export function ForwardModal({ threads, fromSender, onPick, onClose }: {
  threads: SimpleThread[];
  fromSender: string;
  onPick: (threadId: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const list = threads.filter((th) => th.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <ModalShell title={t('chat.forward_message')} onClose={onClose}>
      <Note text={t('chat.forward_note')} />
      <input type="search" placeholder={t('chat.search_chats')} value={q} onChange={(e) => setQ(e.target.value)} style={inputStyle} aria-label={t('chat.search_chats')} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        {list.map((th) => (
          <button key={th.id} type="button" onClick={() => onPick(th.id)} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem', borderRadius: '8px', border: 'none', background: 'none', color: 'var(--text-main)', cursor: 'pointer', textAlign: 'left' }}>
            <span style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: th.avatarBg, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.8rem', flexShrink: 0 }}>{th.avatar}</span>
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>{th.name}</span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{th.isGroup ? t('chat.group') : ''}</span>
          </button>
        ))}
        {list.length === 0 && <Note text={t('chat.no_chats_found')} />}
      </div>
      <Note text={t('chat.forward_from_note', { v1: fromSender })} />
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Thread view: the parent message plus every reply to it, with a reply box.
// ---------------------------------------------------------------------------
export function ThreadViewModal({ parent, replies, onReply, onClose }: {
  parent: SimpleMessage;
  replies: SimpleMessage[];
  onReply: (text: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState('');
  return (
    <ModalShell title={t('chat.view_thread')} onClose={onClose}>
      <div style={{ padding: '0.75rem', borderRadius: '8px', backgroundColor: 'rgba(var(--color-primary-rgb), 0.06)', border: '1px solid var(--border-color)' }}>
        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{parent.sender} · {parent.time}</div>
        <div style={{ fontSize: '0.9rem', marginTop: '0.25rem' }}>{plainMessageText(parent.text)}</div>
      </div>
      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>
        {replies.length === 0 ? t('chat.no_replies_yet') : t('chat.replies_count', { v1: replies.length })}
      </div>
      {replies.map((r) => (
        <div key={r.id} style={{ padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{r.sender} · {r.time}</div>
          <div style={{ fontSize: '0.9rem', marginTop: '0.2rem' }}>{plainMessageText(r.text)}</div>
        </div>
      ))}
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('chat.reply_to', { v1: parent.sender })} style={{ ...inputStyle, flex: 1 }} />
        <button type="button" disabled={!draft.trim()} onClick={() => { onReply(draft.trim()); setDraft(''); }} style={{ ...primaryBtn, opacity: draft.trim() ? 1 : 0.5 }}>{t('chat.reply')}</button>
      </div>
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Starred messages: everything starred, from every chat, in one place.
// ---------------------------------------------------------------------------
export function StarredModal({ store, onOpenThread, onUnstar, onClose }: {
  store: RichStore;
  onOpenThread: (threadId: string) => void;
  onUnstar: (threadId: string, messageId: string) => void;
  onClose: () => void;
}) {
  const starred = Object.entries(store.flags).filter(([, f]) => f.starred);
  return (
    <ModalShell title={t('chat.starred_messages')} onClose={onClose}>
      {starred.length === 0 && <Note text={t('chat.no_starred_yet')} />}
      {starred.map(([key, f]) => {
        const threadId = key.split('::')[0];
        const messageId = key.split('::').slice(1).join('::');
        return (
          <div key={key} style={{ padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: '0.9rem' }}>{plainMessageText(f.snapshotText)}</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>{f.snapshotSender} · {t('chat.in_thread', { v1: f.threadName })} · {f.time}</div>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
              <button type="button" onClick={() => { onOpenThread(threadId); onClose(); }} style={ghostBtn}>{t('chat.open_chat')}</button>
              <button type="button" onClick={() => onUnstar(threadId, messageId)} style={ghostBtn}>{t('chat.unstar_message')}</button>
            </div>
          </div>
        );
      })}
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Pinned messages in this thread.
// ---------------------------------------------------------------------------
export function PinnedModal({ store, threadId, onUnpin, onClose }: {
  store: RichStore;
  threadId: string;
  onUnpin: (messageId: string) => void;
  onClose: () => void;
}) {
  const pinned = Object.entries(store.flags).filter(([key, f]) => f.pinned && key.startsWith(`${threadId}::`));
  return (
    <ModalShell title={t('chat.pinned_messages')} onClose={onClose}>
      {pinned.length === 0 && <Note text={t('chat.no_pinned_yet')} />}
      {pinned.map(([key, f]) => {
        const messageId = key.split('::').slice(1).join('::');
        return (
          <div key={key} style={{ padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: '0.9rem' }}>{plainMessageText(f.snapshotText)}</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>{f.snapshotSender} · {f.time}</div>
            <button type="button" onClick={() => onUnpin(messageId)} style={{ ...ghostBtn, marginTop: '0.5rem' }}>{t('chat.unpin_message')}</button>
          </div>
        );
      })}
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Edit history for one message.
// ---------------------------------------------------------------------------
export function EditHistoryModal({ edits, currentText, onClose }: {
  edits: { text: string; at: string }[];
  currentText: string;
  onClose: () => void;
}) {
  return (
    <ModalShell title={t('chat.edit_history')} onClose={onClose}>
      {edits.length === 0 && <Note text={t('chat.no_edits_yet')} />}
      {edits.map((e, i) => (
        <div key={i} style={{ padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '0.9rem' }}>{e.text}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>{e.at}</div>
        </div>
      ))}
      <Note text={t('chat.current_version_note', { v1: currentText.slice(0, 120) })} />
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Schedule a message: write now, send later. Sends only while this
// device is open at the send time; the modal says so plainly.
// ---------------------------------------------------------------------------
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ScheduleMessageModal({ draft, onSave, onClose }: {
  draft: string;
  onSave: (text: string, sendAt: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(draft);
  const min = toLocalInput(new Date(Date.now() + 5 * 60000).toISOString());
  const [when, setWhen] = useState(toLocalInput(new Date(Date.now() + 60 * 60000).toISOString()));
  return (
    <ModalShell title={t('chat.schedule_message')} onClose={onClose}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} style={{ ...inputStyle, resize: 'vertical' }} />
      <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('chat.schedule_send_at')}</label>
      <input type="datetime-local" value={when} min={min} onChange={(e) => setWhen(e.target.value)} style={inputStyle} />
      <Note text={t('chat.schedule_note')} />
      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
        <button type="button" onClick={onClose} style={ghostBtn}>{t('chat.cancel')}</button>
        <button type="button" disabled={!text.trim() || !when} onClick={() => onSave(text.trim(), new Date(when).toISOString())} style={{ ...primaryBtn, opacity: text.trim() && when ? 1 : 0.5 }}>{t('chat.schedule_message')}</button>
      </div>
    </ModalShell>
  );
}

export function ScheduledListModal({ scheduled, onCancel, onClose }: {
  scheduled: RichScheduled[];
  onCancel: (id: string) => void;
  onClose: () => void;
}) {
  const pending = scheduled.filter((s) => s.status === 'pending');
  return (
    <ModalShell title={t('chat.scheduled_messages')} onClose={onClose}>
      {pending.length === 0 && <Note text={t('chat.no_scheduled_yet')} />}
      {pending.map((s) => (
        <div key={s.id} style={{ padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '0.9rem' }}>{s.text}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            {t('chat.in_thread', { v1: s.threadName })} · {new Date(s.sendAt).toLocaleString()}
            {!s.serverSaved ? ` · ${t('chat.on_this_device_only')}` : ''}
          </div>
          <button type="button" onClick={() => onCancel(s.id)} style={{ ...ghostBtn, marginTop: '0.5rem' }}>{t('chat.schedule_cancel')}</button>
        </div>
      ))}
      <Note text={t('chat.schedule_note')} />
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Stickers: local starter packs with drawn text stickers. The picker
// says plainly these are starter packs and real packs can be added later.
// ---------------------------------------------------------------------------
export function StickerPicker({ enabledPacks, onTogglePack, onPick, onClose }: {
  enabledPacks: string[];
  onTogglePack: (packId: string) => void;
  onPick: (packId: string, label: string) => void;
  onClose: () => void;
}) {
  const [packId, setPackId] = useState(enabledPacks[0] || STICKER_PACKS[0].id);
  const pack = STICKER_PACKS.find((p) => p.id === packId) || STICKER_PACKS[0];
  return (
    <ModalShell title={t('chat.stickers')} onClose={onClose}>
      <Note text={t('chat.sticker_starter_note')} />
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {STICKER_PACKS.map((p) => (
          <button key={p.id} type="button" onClick={() => setPackId(p.id)} style={{ ...ghostBtn, backgroundColor: packId === p.id ? 'rgba(var(--color-primary-rgb), 0.1)' : 'transparent', borderColor: packId === p.id ? 'var(--color-primary)' : 'var(--border-color)' }}>
            {p.title} · {p.language}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {pack.stickers.map((label) => (
          <button key={label} type="button" onClick={() => onPick(pack.id, label)} style={{
            padding: '0.75rem 1rem', borderRadius: '16px', border: '2px solid var(--color-accent)',
            backgroundColor: 'rgba(250, 189, 2, 0.12)', color: 'var(--text-main)',
            fontSize: '0.95rem', fontWeight: 800, cursor: 'pointer',
          }}>
            {label}
          </button>
        ))}
      </div>
      <Note text={t('chat.sticker_pack_count', { v1: pack.count, v2: pack.title })} />
      <button type="button" onClick={() => onTogglePack(pack.id)} style={ghostBtn}>
        {enabledPacks.includes(pack.id) ? t('chat.pack_added') : t('chat.add_pack')}
      </button>
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Tasks from a message.
// ---------------------------------------------------------------------------
export interface AssigneeOption { id: string; name: string; }

export function TaskCreateModal({ sourceText, sourceSender, assignees, onSave, onClose }: {
  sourceText: string;
  sourceSender: string;
  assignees: AssigneeOption[];
  onSave: (title: string, assigneeId: string, assigneeName: string, dueAt: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(plainMessageText(sourceText).slice(0, 200));
  const [assigneeId, setAssigneeId] = useState(assignees[0]?.id || '');
  const [due, setDue] = useState('');
  return (
    <ModalShell title={t('chat.make_a_task')} onClose={onClose}>
      <Note text={t('chat.task_from_note', { v1: sourceSender })} />
      <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('chat.task_title')}</label>
      <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} style={inputStyle} />
      <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('chat.assign_to')}</label>
      <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} style={inputStyle}>
        {assignees.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
        {assignees.length === 0 && <option value="">{t('chat.no_assignees')}</option>}
      </select>
      <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('chat.due_date')}</label>
      <input type="date" value={due} onChange={(e) => setDue(e.target.value)} style={inputStyle} />
      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
        <button type="button" onClick={onClose} style={ghostBtn}>{t('chat.cancel')}</button>
        <button type="button" disabled={!title.trim()} onClick={() => {
          const a = assignees.find((x) => x.id === assigneeId);
          onSave(title.trim(), assigneeId, a?.name || '', due ? new Date(`${due}T17:00:00`).toISOString() : '');
        }} style={{ ...primaryBtn, opacity: title.trim() ? 1 : 0.5 }}>{t('chat.make_a_task')}</button>
      </div>
    </ModalShell>
  );
}

export function TasksListModal({ tasks, onToggle, onDelete, onOpenThread, onClose }: {
  tasks: RichTask[];
  onToggle: (id: string, done: boolean) => void;
  onDelete: (id: string) => void;
  onOpenThread: (threadId: string) => void;
  onClose: () => void;
}) {
  return (
    <ModalShell title={t('chat.tasks_from_messages')} onClose={onClose}>
      {tasks.length === 0 && <Note text={t('chat.no_tasks_yet')} />}
      {tasks.map((task) => (
        <div key={task.id} style={{ padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', opacity: task.status === 'done' ? 0.65 : 1 }}>
          <div style={{ fontSize: '0.9rem', fontWeight: 700, textDecoration: task.status === 'done' ? 'line-through' : 'none' }}>{task.title}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            {t('chat.assigned_to', { v1: task.assigneeName || t('chat.unassigned') })}
            {task.dueAt ? ` · ${new Date(task.dueAt).toLocaleDateString()}` : ''}
            {!task.serverSaved ? ` · ${t('chat.on_this_device_only')}` : ''}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('chat.from_message_in', { v1: task.threadName })}: {plainMessageText(task.sourceText).slice(0, 100)}</div>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => onToggle(task.id, task.status !== 'done')} style={ghostBtn}>{task.status === 'done' ? t('chat.mark_open') : t('chat.mark_done')}</button>
            <button type="button" onClick={() => { onOpenThread(task.threadId); onClose(); }} style={ghostBtn}>{t('chat.open_chat')}</button>
            <button type="button" onClick={() => onDelete(task.id)} style={ghostBtn}>{t('chat.delete')}</button>
          </div>
        </div>
      ))}
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// AI helper. KEY-BLOCKED: no LLM key exists, so this panel explains
// plainly that no AI service is connected yet and offers nothing fake.
// The one real action is copying the thread text, so the person can
// paste it into an AI of their own choice.
// ---------------------------------------------------------------------------
export function AiHelperPanel({ threadName, messageCount, onCopyThread, onClose }: {
  threadName: string;
  messageCount: number;
  onCopyThread: () => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <ModalShell title={t('chat.ai_helper')} onClose={onClose}>
      <Note text={t('chat.ai_not_connected')} />
      <Note text={t('chat.ai_not_connected_detail')} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <button type="button" disabled style={{ ...ghostBtn, opacity: 0.5, cursor: 'not-allowed', textAlign: 'left' }}>
          {t('chat.summarise_thread')} · {threadName} ({messageCount})
        </button>
        <button type="button" disabled style={{ ...ghostBtn, opacity: 0.5, cursor: 'not-allowed', textAlign: 'left' }}>
          {t('chat.draft_reply')}
        </button>
      </div>
      <button type="button" onClick={() => { onCopyThread(); setCopied(true); setTimeout(() => setCopied(false), 2500); }} style={primaryBtn}>
        {copied ? t('chat.thread_copied') : t('chat.copy_thread_text')}
      </button>
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Location: real GPS position from the device, pin once or a timed share.
// The timed share is honest: the card shows where you were when you
// sent it, it does not follow you, and Stop sharing marks it stopped.
// ---------------------------------------------------------------------------
export function LocationModal({ onSend, onClose }: {
  onSend: (lat: number, lng: number, label: string, duration: string) => void;
  onClose: () => void;
}) {
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [label, setLabel] = useState('');
  const [duration, setDuration] = useState('pin-once');
  useEffect(() => {
    if (!('geolocation' in navigator)) {
      setError(t('chat.location_unavailable'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude);
        setLng(pos.coords.longitude);
        setAccuracy(Math.round(pos.coords.accuracy));
      },
      () => setError(t('chat.location_denied')),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }, []);
  const durations = [
    { id: 'pin-once', label: t('chat.location_pin_once') },
    { id: '15m', label: t('chat.location_15_min') },
    { id: '1h', label: t('chat.location_1_hour') },
    { id: '8h', label: t('chat.location_8_hours') },
  ];
  return (
    <ModalShell title={t('chat.share_location')} onClose={onClose}>
      {lat !== null && lng !== null ? (
        <Note text={t('chat.location_found', { v1: lat.toFixed(5), v2: lng.toFixed(5), v3: accuracy ?? 0 })} />
      ) : (
        <Note text={error || t('chat.location_loading')} />
      )}
      <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t('chat.location_label_placeholder')} style={inputStyle} />
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {durations.map((d) => (
          <button key={d.id} type="button" onClick={() => setDuration(d.id)} style={{ ...ghostBtn, backgroundColor: duration === d.id ? 'rgba(var(--color-primary-rgb), 0.1)' : 'transparent', borderColor: duration === d.id ? 'var(--color-primary)' : 'var(--border-color)' }}>{d.label}</button>
        ))}
      </div>
      <Note text={t('chat.location_live_note')} />
      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
        <button type="button" onClick={onClose} style={ghostBtn}>{t('chat.cancel')}</button>
        <button type="button" disabled={lat === null && !label.trim()} onClick={() => onSend(lat ?? NaN, lng ?? NaN, label.trim() || t('chat.location_my_location'), duration)} style={primaryBtn}>{t('chat.send_location')}</button>
      </div>
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Contact: pick a real person from the workspace contacts and send a card.
// ---------------------------------------------------------------------------
export interface ContactOption { id: string; name: string; email: string; }

export function ContactModal({ contacts, onSend, onClose }: {
  contacts: ContactOption[];
  onSend: (contact: ContactOption) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<ContactOption | null>(null);
  const list = contacts.filter((c) => `${c.name} ${c.email}`.toLowerCase().includes(q.toLowerCase())).slice(0, 30);
  return (
    <ModalShell title={t('chat.share_contact')} onClose={onClose}>
      <input type="search" placeholder={t('chat.search_contacts')} value={q} onChange={(e) => setQ(e.target.value)} style={inputStyle} aria-label={t('chat.search_contacts')} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', maxHeight: '260px', overflowY: 'auto' }}>
        {list.map((c) => (
          <button key={c.id} type="button" onClick={() => setPicked(c)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.1rem', padding: '0.6rem', borderRadius: '8px', border: picked?.id === c.id ? '1px solid var(--color-primary)' : '1px solid transparent', background: picked?.id === c.id ? 'rgba(var(--color-primary-rgb), 0.08)' : 'none', color: 'var(--text-main)', cursor: 'pointer', textAlign: 'left' }}>
            <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>{c.name}</span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{c.email}</span>
          </button>
        ))}
        {list.length === 0 && <Note text={t('chat.no_contacts_found')} />}
      </div>
      <Note text={t('chat.contact_card_note')} />
      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
        <button type="button" onClick={onClose} style={ghostBtn}>{t('chat.cancel')}</button>
        <button type="button" disabled={!picked} onClick={() => picked && onSend(picked)} style={{ ...primaryBtn, opacity: picked ? 1 : 0.5 }}>{t('chat.send_contact')}</button>
      </div>
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Event: creates a real meeting through giinApi.createMeeting (the same
// engine the Schedule view uses), so the event lands in the Schedule
// list, and sends an event card in this chat with Join and calendar actions.
// ---------------------------------------------------------------------------
export interface EventFields {
  title: string;
  date: string;
  start: string;
  end: string;
  where: string;
  details: string;
  addToCalendar: boolean;
}

export function EventModal({ onCreate, onClose }: {
  onCreate: (fields: EventFields) => void;
  onClose: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(today);
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('11:00');
  const [where, setWhere] = useState('');
  const [details, setDetails] = useState('');
  const [addToCalendar, setAddToCalendar] = useState(true);
  return (
    <ModalShell title={t('chat.create_event')} onClose={onClose}>
      <Note text={t('chat.event_note')} />
      <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('chat.event_title')} style={inputStyle} />
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ ...inputStyle, flex: 1 }} aria-label={t('chat.event_date')} />
        <input type="time" value={start} onChange={(e) => setStart(e.target.value)} style={{ ...inputStyle, flex: 1 }} aria-label={t('chat.event_start')} />
        <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} style={{ ...inputStyle, flex: 1 }} aria-label={t('chat.event_end')} />
      </div>
      <input type="text" value={where} onChange={(e) => setWhere(e.target.value)} placeholder={t('chat.event_where')} style={inputStyle} />
      <textarea value={details} onChange={(e) => setDetails(e.target.value)} placeholder={t('chat.event_details')} rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
        <input type="checkbox" checked={addToCalendar} onChange={(e) => setAddToCalendar(e.target.checked)} />
        {t('chat.add_to_my_calendar')}
      </label>
      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
        <button type="button" onClick={onClose} style={ghostBtn}>{t('chat.cancel')}</button>
        <button type="button" disabled={!title.trim() || !date || !start || !end} onClick={() => onCreate({ title: title.trim(), date, start, end, where: where.trim(), details: details.trim(), addToCalendar })} style={primaryBtn}>{t('chat.share_event')}</button>
      </div>
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Meeting link: creates a real meeting row (giinApi.createMeeting) with
// the chosen passcode and waiting room, and sends the join card. The
// link dies when the meeting ends, and the meeting is scheduled to end
// after the chosen window, so the window is real.
// ---------------------------------------------------------------------------
export interface MeetingLinkFields {
  title: string;
  expiry: '1h' | '24h' | '7d';
  requirePasscode: boolean;
  passcode: string;
  waitingRoom: boolean;
}

export function MeetingLinkModal({ defaultTitle, onCreate, onClose }: {
  defaultTitle: string;
  onCreate: (fields: MeetingLinkFields) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(defaultTitle);
  const [expiry, setExpiry] = useState<'1h' | '24h' | '7d'>('24h');
  const [requirePasscode, setRequirePasscode] = useState(true);
  const [passcode, setPasscode] = useState(() => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    return code;
  });
  const [waitingRoom, setWaitingRoom] = useState(true);
  return (
    <ModalShell title={t('chat.create_meeting_link')} onClose={onClose}>
      <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('chat.meeting_title')} style={inputStyle} />
      <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>{t('chat.link_expires_after')}</label>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {(['1h', '24h', '7d'] as const).map((e) => (
          <button key={e} type="button" onClick={() => setExpiry(e)} style={{ ...ghostBtn, backgroundColor: expiry === e ? 'rgba(var(--color-primary-rgb), 0.1)' : 'transparent', borderColor: expiry === e ? 'var(--color-primary)' : 'var(--border-color)' }}>
            {e === '1h' ? t('chat.expiry_1_hour') : e === '24h' ? t('chat.expiry_24_hours') : t('chat.expiry_7_days')}
          </button>
        ))}
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
        <input type="checkbox" checked={requirePasscode} onChange={(e) => setRequirePasscode(e.target.checked)} />
        {t('chat.require_passcode')}
      </label>
      {requirePasscode && (
        <input type="text" value={passcode} onChange={(e) => setPasscode(e.target.value.toUpperCase().slice(0, 12))} style={inputStyle} aria-label={t('chat.require_passcode')} />
      )}
      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
        <input type="checkbox" checked={waitingRoom} onChange={(e) => setWaitingRoom(e.target.checked)} />
        {t('chat.waiting_room')}
      </label>
      <Note text={t('chat.meeting_link_note')} />
      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
        <button type="button" onClick={onClose} style={ghostBtn}>{t('chat.cancel')}</button>
        <button type="button" disabled={!title.trim()} onClick={() => onCreate({ title: title.trim(), expiry, requirePasscode, passcode: requirePasscode ? passcode.trim() : '', waitingRoom })} style={primaryBtn}>{t('chat.create_and_send_link')}</button>
      </div>
    </ModalShell>
  );
}

// ---------------------------------------------------------------------------
// Voice note composer for Chat Centre threads. Same pattern as the
// meeting chat VoiceNoteButton (MediaRecorder, 60 second cap, tap to
// start, tap to stop and send), but the audio travels as a file
// message, the way file attachments already travel in this chat.
// ---------------------------------------------------------------------------
export function ChatVoiceNoteButton({ onAudio, disabled }: {
  onAudio: (dataUrl: string, durationSeconds: number) => void;
  disabled?: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const startRef = useRef(0);

  const stopAndSend = async () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    setRecording(false);
    if (timerRef.current) clearInterval(timerRef.current);
    const done = new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' }));
    });
    try {
      rec.stop();
    } catch (e) {
      return;
    }
    const blob = await done;
    const duration = Math.min(60, Math.max(1, Math.round((Date.now() - startRef.current) / 1000)));
    if (blob.size === 0) {
      setError(t('chat.voice_note_empty'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      onAudio(reader.result as string, duration);
      chunksRef.current = [];
    };
    reader.readAsDataURL(blob);
  };

  const startRecording = async () => {
    if (disabled || recording) return;
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : undefined });
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = () => { try { stream.getTracks().forEach((track) => track.stop()); } catch (e) { /* ignore */ } };
      recorderRef.current = rec;
      startRef.current = Date.now();
      setSeconds(0);
      setRecording(true);
      rec.start(250);
      timerRef.current = setInterval(() => {
        const s = Math.floor((Date.now() - startRef.current) / 1000);
        setSeconds(s);
        if (s >= 60) void stopAndSend();
      }, 500);
    } catch (e) {
      setError(t('chat.voice_note_mic_needed'));
    }
  };

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }} title={t('chat.voice_note')}>
      {recording && <span style={{ fontSize: '0.7rem', color: '#F87171', fontWeight: 700 }}>{seconds}s / 60s</span>}
      <button
        type="button"
        disabled={!!disabled}
        onClick={() => { if (recording) void stopAndSend(); else void startRecording(); }}
        aria-label={t('chat.voice_note')}
        style={{
          background: recording ? '#EF4444' : 'none', border: 'none', borderRadius: '50%',
          width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: recording ? 'white' : 'var(--text-muted)', cursor: disabled ? 'not-allowed' : 'pointer',
          flexShrink: 0,
        }}
      >
        {recording ? <Square size={18} /> : <Mic size={20} />}
      </button>
      {error && <span style={{ fontSize: '0.7rem', color: '#F87171' }}>{error}</span>}
    </span>
  );
}
