// Phase 7 (E9), webinar registrations: the host-only list of who
// registered for a webinar. Loads on demand from the server route
// (host-only, enforced server-side); a missing table answers
// NOT_CONFIGURED and the panel says so instead of showing an empty
// list. No registration data is ever invented here.
import React, { useState } from 'react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';

interface WebinarRegistrationsProps {
  meetingId: string;
}

export const WebinarRegistrations: React.FC<WebinarRegistrationsProps> = ({ meetingId }) => {
  const [registrations, setRegistrations] = useState<{ name: string; email: string; createdAt: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notWebinar, setNotWebinar] = useState(false);

  const load = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotWebinar(false);
    try {
      const data: any = await giinApi.listWebinarRegistrations(meetingId);
      if (!data || data.ok === false) {
        setError(data?.message || data?.reason || t('web.could_not_load_registrations'));
        setRegistrations(null);
      } else if (!data.isWebinar) {
        setNotWebinar(true);
        setRegistrations([]);
      } else {
        setRegistrations((data.registrations || []) as { name: string; email: string; createdAt: string }[]);
      }
    } catch (e: any) {
      setError(e?.message || t('web.could_not_load_registrations'));
      setRegistrations(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 0.75rem' }}>
        {t('web.registrations_hint')}
      </p>
      <button
        type="button"
        className="premium-btn premium-btn-secondary"
        disabled={busy}
        onClick={() => void load()}
        style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
      >
        {busy ? t('common.loading') : t('web.load_registrations')}
      </button>
      {error && (
        <p role="alert" style={{ fontSize: '0.85rem', color: '#FCA5A5', marginTop: '0.5rem' }}>{error}</p>
      )}
      {notWebinar && (
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>{t('web.not_a_webinar')}</p>
      )}
      {registrations !== null && !notWebinar && registrations.length === 0 && (
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>{t('web.no_registrations_yet')}</p>
      )}
      {registrations !== null && registrations.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0.75rem 0 0', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {registrations.map((r, i) => (
            <li key={`${r.email}-${i}`} style={{ fontSize: '0.85rem', padding: '0.5rem 0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
              <span style={{ fontWeight: 600 }}>{r.name}</span>
              <span style={{ color: 'var(--text-muted)' }}> &bull; {r.email}</span>
              {r.createdAt && (
                <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {new Date(r.createdAt).toLocaleString()}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
