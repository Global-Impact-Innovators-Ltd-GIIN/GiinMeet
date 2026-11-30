// Parity Wave K, New 43: the Offline mode screen.
//
// What is saved on this device (chats and notes opened while
// online), what is waiting to send, and a Reconnect and send button.
// The outbox sends automatically on reconnect from Chat Centre; this
// screen offers the same send by hand and shows the result per
// message. Meetings, calls and video are NOT offline-capable and the
// screen says so. Notes are read-only offline. No service worker is
// involved: a previous stale service worker broke the live site, so
// offline works through on-device data caching plus the outbox only.
import React, { useCallback, useEffect, useState } from 'react';
import { CloudOff, FileText, MessageSquare, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import {
  clearOfflineData,
  flushOutbox,
  isOnlineNow,
  listOutbox,
  loadChatSnapshot,
  loadOfflineNotes,
  type OfflineChatSnapshot,
  type OfflineNotesSnapshot,
  type OfflineOutboxItem,
} from '../utils/offline';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface OfflinePanelProps {
  onOpenChat: (threadId: string) => void;
}

export const OfflinePanel: React.FC<OfflinePanelProps> = ({ onOpenChat }) => {
  const online = useOnlineStatus();
  const [chats, setChats] = useState<OfflineChatSnapshot>({ savedAt: '', threads: [] });
  const [notes, setNotes] = useState<OfflineNotesSnapshot>({ savedAt: '', notes: [] });
  const [outbox, setOutbox] = useState<OfflineOutboxItem[]>([]);
  const [flushMessage, setFlushMessage] = useState('');
  const [flushBusy, setFlushBusy] = useState(false);
  const [clearedMessage, setClearedMessage] = useState('');

  const refresh = useCallback(() => {
    setChats(loadChatSnapshot());
    setNotes(loadOfflineNotes());
    setOutbox(listOutbox());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleFlush = async () => {
    setFlushMessage('');
    setClearedMessage('');
    if (!isOnlineNow()) {
      setFlushMessage(t('offline.meetings_need_connection'));
      return;
    }
    setFlushBusy(true);
    const result = await flushOutbox(async (item) => {
      await giinApi.sendMessage({
        thread_id: item.threadId,
        sender_name: item.senderName,
        text: item.text,
        user_id: item.userId || undefined,
      });
    });
    setFlushBusy(false);
    refresh();
    if (result.failed === 0 && result.sent > 0) {
      setFlushMessage(t('offline.all_sent'));
    } else if (result.sent === 0 && result.failed === 0) {
      setFlushMessage(t('offline.no_queued'));
    } else if (result.failed > 0) {
      setFlushMessage(t('offline.still_failed', { v1: result.failed }));
    } else {
      setFlushMessage(t('offline.sent_count', { v1: result.sent, v2: result.failed }));
    }
  };

  const handleClear = () => {
    clearOfflineData();
    setClearedMessage(t('offline.cleared'));
    refresh();
  };

  const fmtSavedAt = (iso: string): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const statusPill = (item: OfflineOutboxItem) => {
    if (item.status === 'sending') {
      return <span className="badge" style={{ fontSize: '0.65rem', padding: '2px 8px' }}>{t('offline.sending')}</span>;
    }
    if (item.status === 'failed') {
      return <span className="badge badge-danger" style={{ fontSize: '0.65rem', padding: '2px 8px' }}>{t('offline.send_failed')}</span>;
    }
    return <span className="badge badge-warning" style={{ fontSize: '0.65rem', padding: '2px 8px' }}>{t('offline.waiting_to_send')}</span>;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '780px', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <div style={{ width: '44px', height: '44px', borderRadius: '12px', backgroundColor: 'rgba(250,189,2,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-accent)', flexShrink: 0 }}>
          <CloudOff size={22} />
        </div>
        <div>
          <h2 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', margin: 0, lineHeight: 1.2 }}>{t('offline.title')}</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.25rem 0 0' }}>{t('offline.subtitle')}</p>
        </div>
        <span
          className={online ? 'badge badge-success' : 'badge badge-warning'}
          style={{ marginLeft: 'auto', fontSize: '0.7rem', padding: '3px 10px', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
        >
          <WifiOff size={12} />
          {online ? t('offline.online') : t('offline.offline')}
        </span>
      </div>

      <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>
        {t('offline.meetings_need_connection')} {t('offline.notes_read_only')}
      </p>

      {/* Messages waiting to send */}
      <section style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-card)', padding: '1rem 1.25rem' }}>
        <strong style={{ fontSize: '0.95rem', display: 'block', marginBottom: '0.25rem' }}>{t('offline.queued_messages')}</strong>
        {outbox.length === 0 && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('offline.no_queued')}</p>
        )}
        {outbox.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem' }}>
            {outbox.map((item) => (
              <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                <MessageSquare size={16} color="var(--color-primary)" style={{ flexShrink: 0 }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: '0.85rem', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.displayText}</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block' }}>
                    {item.threadTitle} • {fmtSavedAt(item.createdAt)}
                    {item.error ? ` • ${item.error}` : ''}
                  </span>
                </span>
                {statusPill(item)}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '1rem' }}>
          <button
            type="button"
            onClick={handleFlush}
            disabled={flushBusy || outbox.length === 0 || !online}
            style={{
              padding: '0.6rem 1rem',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: 'white',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: flushBusy || outbox.length === 0 || !online ? 'not-allowed' : 'pointer',
              opacity: flushBusy || outbox.length === 0 || !online ? 0.6 : 1,
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <RefreshCw size={14} />
            {t('offline.reconnect_send')}
          </button>
          <button
            type="button"
            onClick={refresh}
            disabled={flushBusy}
            style={{
              padding: '0.6rem 1rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-app)',
              color: 'var(--text-main)',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t('offline.retry')}
          </button>
        </div>
        {flushMessage && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.6, margin: '0.75rem 0 0' }}>{flushMessage}</p>
        )}
      </section>

      {/* Chats saved on this device */}
      <section style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-card)', padding: '1rem 1.25rem' }}>
        <strong style={{ fontSize: '0.95rem', display: 'block' }}>{t('offline.saved_chats')}</strong>
        {chats.savedAt && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('offline.saved_at', { v1: fmtSavedAt(chats.savedAt) })}</span>
        )}
        {chats.threads.length === 0 && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('offline.no_chats_saved')}</p>
        )}
        {chats.threads.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem' }}>
            {chats.threads.map((thread) => (
              <div key={thread.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                <MessageSquare size={16} color="var(--color-primary)" style={{ flexShrink: 0 }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block' }}>{thread.name}</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {thread.lastText || t('offline.messages_count', { v1: thread.messageCount })}
                  </span>
                </span>
                <span className="badge badge-success" style={{ fontSize: '0.65rem', padding: '2px 8px', flexShrink: 0 }}>{t('offline.readable_offline')}</span>
                <button
                  type="button"
                  onClick={() => onOpenChat(thread.id)}
                  style={{
                    padding: '0.35rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-app)',
                    color: 'var(--text-main)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {t('offline.open_chat')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Notes saved on this device */}
      <section style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-card)', padding: '1rem 1.25rem' }}>
        <strong style={{ fontSize: '0.95rem', display: 'block' }}>{t('offline.saved_notes')}</strong>
        {notes.savedAt && (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('offline.saved_at', { v1: fmtSavedAt(notes.savedAt) })}</span>
        )}
        {notes.notes.length === 0 && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('offline.no_notes_saved')}</p>
        )}
        {notes.notes.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem' }}>
            {notes.notes.map((note) => (
              <div key={note.id} style={{ padding: '0.6rem 0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block' }}>{note.meetingTitle}</span>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-main)', display: 'block', lineHeight: 1.5, marginTop: '0.25rem' }}>{note.body}</span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.25rem' }}>
                  {note.visibility}
                  {note.updatedAt ? ` • ${fmtSavedAt(note.updatedAt)}` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.6, margin: '0.75rem 0 0' }}>
          <FileText size={13} style={{ verticalAlign: '-2px', marginRight: '0.3rem' }} />
          {t('offline.notes_read_only')}
        </p>
      </section>

      <button
        type="button"
        onClick={handleClear}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          alignSelf: 'flex-start',
          padding: '0.6rem 1rem',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-color)',
          backgroundColor: 'var(--bg-app)',
          color: '#B91C1C',
          fontSize: '0.85rem',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        <Trash2 size={14} />
        {t('offline.clear_saved')}
      </button>
      {clearedMessage && (
        <p style={{ fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.6, margin: 0 }}>{clearedMessage}</p>
      )}
    </div>
  );
};
