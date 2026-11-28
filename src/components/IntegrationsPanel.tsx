import React, { useState, useEffect, useCallback } from 'react';
import { Plug, MessageSquare, FileText, GraduationCap, AlertCircle, Trash2, Send } from 'lucide-react';
import { giinApi, PHASED_NOT_SET_UP_MESSAGE } from '../supabaseClient';
import { t } from '../i18n';

// Phase 7 (E15), per-organisation integrations. Slack is the only
// live one: the organisation's owner or admin pastes their own
// Slack incoming webhook URL, picks which meeting events send a
// notice, and can send a test notice. WhatsApp, Google Drive and
// Moodle/Canvas are shown as honest blocked states, never as working
// connections: WhatsApp needs a provider key that does not exist,
// Drive needs Google OAuth keys that do not exist, and LTI is
// follow-up work. Nothing about those three is sent or stored.
const SLACK_EVENT_OPTIONS = ['meeting.created', 'meeting.started', 'meeting.ended'] as const;
const SLACK_EVENT_LABELS: Record<string, string> = {
  'meeting.created': 'int.slack_event_created',
  'meeting.started': 'int.slack_event_started',
  'meeting.ended': 'int.slack_event_ended',
};

type Org = { id: string; name: string; slug: string; role: string };

export const IntegrationsPanel: React.FC = () => {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [slackUrl, setSlackUrl] = useState('');
  const [slackEvents, setSlackEvents] = useState<string[]>([...SLACK_EVENT_OPTIONS]);
  const [slackSaved, setSlackSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadOrgs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await giinApi.getMyOrganisations();
      const rows = (list || []) as Org[];
      setOrgs(rows);
      if (rows.length > 0) setSelectedOrgId((prev) => prev || rows[0].id);
      setNotice(null);
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || PHASED_NOT_SET_UP_MESSAGE });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSlack = useCallback(async (orgId: string) => {
    if (!orgId) return;
    try {
      const rows = await giinApi.getOrgIntegrations(orgId);
      const slack = rows.find((r) => r.kind === 'slack');
      if (slack && slack.active) {
        setSlackUrl(slack.url || '');
        setSlackEvents(slack.events.length > 0 ? slack.events : [...SLACK_EVENT_OPTIONS]);
        setSlackSaved(true);
      } else {
        setSlackUrl('');
        setSlackEvents([...SLACK_EVENT_OPTIONS]);
        setSlackSaved(false);
      }
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || PHASED_NOT_SET_UP_MESSAGE });
    }
  }, []);

  useEffect(() => { void loadOrgs(); }, [loadOrgs]);
  useEffect(() => { void loadSlack(selectedOrgId); }, [selectedOrgId, loadSlack]);

  const saveSlack = async () => {
    if (!slackUrl.startsWith('https://hooks.slack.com/services/')) {
      setNotice({ kind: 'error', text: t('int.slack_url_invalid') });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await giinApi.saveSlackIntegration(selectedOrgId, slackUrl.trim(), slackEvents);
      setSlackSaved(true);
      setNotice({ kind: 'ok', text: t('int.slack_saved') });
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || 'Could not save the Slack integration.' });
    } finally {
      setBusy(false);
    }
  };

  const testSlack = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await giinApi.testSlackIntegration(selectedOrgId);
      if ((data as any).ok) {
        setNotice({ kind: 'ok', text: t('int.slack_test_sent') });
      } else {
        setNotice({ kind: 'error', text: (data as any).message || t('int.slack_test_failed') });
      }
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || t('int.slack_test_failed') });
    } finally {
      setBusy(false);
    }
  };

  const removeSlack = async () => {
    if (!confirm(t('int.confirm_remove'))) return;
    setBusy(true);
    setNotice(null);
    try {
      await giinApi.deleteSlackIntegration(selectedOrgId);
      setSlackUrl('');
      setSlackEvents([...SLACK_EVENT_OPTIONS]);
      setSlackSaved(false);
      setNotice({ kind: 'ok', text: t('int.slack_removed') });
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || 'Could not remove the Slack integration.' });
    } finally {
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    height: '40px', padding: '0 0.75rem', borderRadius: '8px',
    border: '1px solid var(--border-color)', background: 'var(--bg-app)',
    color: 'var(--text-main)', fontSize: '0.9rem', fontFamily: 'var(--font-sans)',
  };

  const blockedStyle: React.CSSProperties = {
    display: 'flex', gap: '0.75rem', alignItems: 'flex-start', padding: '0.75rem 1rem',
    borderRadius: '8px', backgroundColor: 'rgba(245,158,11,0.08)',
    border: '1px solid rgba(245,158,11,0.4)', fontSize: '0.85rem', lineHeight: 1.5,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <Plug size={18} color="var(--color-accent)" />
        <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-main)', fontFamily: 'var(--font-heading)' }}>{t('int.title')}</h3>
      </div>
      <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('int.subtitle')}
      </p>
      {notice && (
        <div role="status" style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', fontSize: '0.85rem', padding: '0.75rem 1rem', borderRadius: '8px', backgroundColor: notice.kind === 'error' ? 'rgba(239,68,68,0.08)' : 'rgba(16,185,129,0.08)', border: `1px solid ${notice.kind === 'error' ? 'rgba(239,68,68,0.4)' : 'rgba(16,185,129,0.4)'}`, color: notice.kind === 'error' ? '#FCA5A5' : '#6EE7B7' }}>
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{notice.text}</span>
        </div>
      )}
      {loading ? (
        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('int.loading')}</p>
      ) : orgs.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('int.no_orgs')}</p>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxWidth: '420px' }}>
            <label htmlFor="int-org-select" style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>{t('int.choose_org')}</label>
            <select
              id="int-org-select"
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              style={{ ...inputStyle, cursor: 'pointer' }}
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>{o.name} ({o.role})</option>
              ))}
            </select>
          </div>

          {/* Slack: the one live integration. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', border: '1px solid var(--border-color)', borderRadius: '8px' }}>
            <h4 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-main)' }}>{t('int.slack_title')}</h4>
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('int.slack_desc')}</p>
            <label htmlFor="int-slack-url" style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>{t('int.slack_url_label')}</label>
            <input
              id="int-slack-url"
              type="url"
              value={slackUrl}
              onChange={(e) => setSlackUrl(e.target.value)}
              maxLength={500}
              placeholder={t('int.slack_url_placeholder')}
              autoComplete="off"
              style={inputStyle}
            />
            <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
              <legend style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)', padding: 0, marginBottom: '0.4rem' }}>{t('int.slack_events_label')}</legend>
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                {SLACK_EVENT_OPTIONS.map((ev) => (
                  <label key={ev} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={slackEvents.includes(ev)}
                      onChange={(e) => setSlackEvents((prev) => e.target.checked ? [...prev, ev] : prev.filter((x) => x !== ev))}
                    />
                    {t(SLACK_EVENT_LABELS[ev])}
                  </label>
                ))}
              </div>
            </fieldset>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button onClick={() => void saveSlack()} disabled={busy} className="premium-btn premium-btn-primary" style={{ height: '40px', padding: '0 1rem', fontSize: '0.85rem', fontWeight: 700, borderRadius: '8px', cursor: 'pointer' }}>
                {t('int.slack_save')}
              </button>
              <button onClick={() => void testSlack()} disabled={busy || !slackSaved} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 1rem', fontSize: '0.85rem', fontWeight: 700, borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Send size={14} /> {t('int.slack_test')}
              </button>
              {slackSaved && (
                <button onClick={() => void removeSlack()} disabled={busy} style={{ background: 'rgba(239,68,68,0.1)', border: 'none', color: '#EF4444', cursor: 'pointer', padding: '0.35rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.3rem', alignSelf: 'center' }}>
                  <Trash2 size={13} /> {t('int.remove')}
                </button>
              )}
            </div>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('int.notices_note')}</p>
          </div>

          {/* WhatsApp: needs a provider key that does not exist. */}
          <div style={blockedStyle}>
            <MessageSquare size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#F59E0B' }} />
            <span>
              <strong style={{ display: 'block', color: 'var(--text-main)' }}>{t('int.whatsapp_title')}</strong>
              {t('int.whatsapp_blocked')}
            </span>
          </div>

          {/* Google Drive: needs OAuth keys that do not exist. */}
          <div style={blockedStyle}>
            <FileText size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#F59E0B' }} />
            <span>
              <strong style={{ display: 'block', color: 'var(--text-main)' }}>{t('int.drive_title')}</strong>
              {t('int.drive_blocked')}
            </span>
          </div>

          {/* Moodle and Canvas via LTI: follow-up, not built. */}
          <div style={blockedStyle}>
            <GraduationCap size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#F59E0B' }} />
            <span>
              <strong style={{ display: 'block', color: 'var(--text-main)' }}>{t('int.lti_title')}</strong>
              {t('int.lti_blocked')}
            </span>
          </div>
        </>
      )}
    </div>
  );
};
