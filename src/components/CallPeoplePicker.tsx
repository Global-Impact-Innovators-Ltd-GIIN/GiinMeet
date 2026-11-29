// Parity Wave B (Calls): pick people, then start a group call.
// Used by the Calls hub and by the call menu in a chat. The picker
// lists people in the signed-in user's workspace (profiles), with a
// search box. Nothing here rings anyone: confirming hands the picked
// people to the app, which starts the real call.
import { useEffect, useState } from 'react';
import { Check, Phone, Search, Users, Video, X } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';

export interface PickablePerson {
  id: string;
  name: string;
  email?: string;
  phone?: string;
}

interface CallPeoplePickerProps {
  userId: string;
  domain: string;
  title: string;
  onConfirm: (people: PickablePerson[], isVideo: boolean) => void;
  onClose: () => void;
}

export const CallPeoplePicker: React.FC<CallPeoplePickerProps> = ({ userId, domain, title, onConfirm, onClose }) => {
  const [people, setPeople] = useState<PickablePerson[]>([]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [isVideo, setIsVideo] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows: any[] = await giinApi.getContacts(domain);
        if (cancelled) return;
        setPeople(
          (rows || [])
            .filter((r) => r.id && r.id !== userId)
            .map((r) => ({ id: String(r.id), name: String(r.name || r.email || 'Contact'), email: r.email || '', phone: r.phone || '' })),
        );
      } catch (e: any) {
        if (!cancelled) setLoadError(e?.message || t('calls.could_not_load_people'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [domain, userId]);

  const q = query.trim().toLowerCase();
  const shown = people.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || (p.email || '').toLowerCase().includes(q) || (p.phone || '').includes(q),
  );
  const pickedPeople = people.filter((p) => picked[p.id]);

  const toggle = (id: string) => setPicked((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(2, 6, 23, 0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={title}
        style={{ width: '100%', maxWidth: '480px', maxHeight: '85vh', overflowY: 'auto', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '1.25rem' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontFamily: 'var(--font-heading)' }}>{title}</h3>
          <button onClick={onClose} aria-label={t('common.close')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>
        <p style={{ margin: '0 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.pick_people_hint')}</p>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.4rem 0.6rem', marginBottom: '0.75rem' }}>
          <Search size={16} color="var(--text-muted)" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('calls.search_people')}
            style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--text-main)', fontSize: '0.9rem' }}
          />
        </div>
        {loading && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('common.loading')}</p>}
        {loadError && <p style={{ fontSize: '0.85rem', color: '#EF4444' }}>{loadError}</p>}
        {!loading && !loadError && shown.length === 0 && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('calls.no_people_found')}</p>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginBottom: '1rem' }}>
          {shown.map((p) => (
            <button
              key={p.id}
              onClick={() => toggle(p.id)}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%', textAlign: 'left',
                background: picked[p.id] ? 'rgba(11, 35, 65, 0.08)' : 'transparent',
                border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.55rem 0.65rem', cursor: 'pointer',
              }}
            >
              <span
                style={{
                  width: '36px', height: '36px', borderRadius: '50%', backgroundColor: 'var(--color-primary)', color: 'white',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.8rem', flexShrink: 0,
                }}
              >
                {p.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.email || p.phone || ''}</span>
              </span>
              {picked[p.id] && <Check size={18} color="var(--color-primary)" />}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <button
            onClick={() => setIsVideo(true)}
            className="premium-btn premium-btn-secondary"
            style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', backgroundColor: isVideo ? 'var(--color-primary)' : undefined, color: isVideo ? 'white' : undefined }}
          >
            <Video size={16} /> {t('chat.call_video')}
          </button>
          <button
            onClick={() => setIsVideo(false)}
            className="premium-btn premium-btn-secondary"
            style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', backgroundColor: !isVideo ? 'var(--color-primary)' : undefined, color: !isVideo ? 'white' : undefined }}
          >
            <Phone size={16} /> {t('chat.call_voice')}
          </button>
        </div>
        <button
          onClick={() => pickedPeople.length > 0 && onConfirm(pickedPeople, isVideo)}
          disabled={pickedPeople.length === 0}
          className="premium-btn premium-btn-primary"
          style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', opacity: pickedPeople.length === 0 ? 0.5 : 1 }}
        >
          <Users size={16} /> {t('calls.start_group_call_with', { v1: pickedPeople.length })}
        </button>
      </div>
    </div>
  );
};
