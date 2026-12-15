import React, { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { TableDownloadMenu } from './TableDownloadMenu';
import {
  DETAIL_CAP,
  buildImpactReport,
  heldMeetings,
  impactReportTable,
  type ImpactDetail,
  type ImpactMeeting,
  type ImpactReport,
} from '../utils/impactReport';

// Item 50: impact report. Meetings held, hours together, people reached and
// action items closed, built from records the app already keeps. It looks up
// attendance and action items for the most recent meetings only, and says
// how many it checked. Nothing is stored or sent anywhere.
const PERIODS: { days: number; key: string }[] = [
  { days: 30, key: 'impact.period_30' },
  { days: 90, key: 'impact.period_90' },
  { days: 365, key: 'impact.period_365' },
];

async function loadDetail(id: string): Promise<ImpactDetail> {
  const [att, act]: any[] = await Promise.all([giinApi.getAttendanceEvents(id), giinApi.getActionItems(id)]);
  const attendees = att?.ok && Array.isArray(att.people) ? att.people.map((p: any) => String(p?.name || '')) : null;
  const items =
    act?.ok && Array.isArray(act.items)
      ? {
          done: act.items.filter((i: any) => i?.status === 'done').length,
          open: act.items.filter((i: any) => i?.status === 'open').length,
        }
      : null;
  return { attendees, items };
}

export const ImpactReportPanel: React.FC<{ meetings: ImpactMeeting[] }> = ({ meetings }) => {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(30);
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [report, setReport] = useState<ImpactReport | null>(null);

  const build = async () => {
    setState('loading');
    try {
      const now = Date.now();
      const since = now - days * 86400000;
      const toCheck = heldMeetings(meetings, since, now).slice(0, DETAIL_CAP);
      const details: Record<string, ImpactDetail> = {};
      // Four at a time, so a long list does not flood the server.
      for (let i = 0; i < toCheck.length; i += 4) {
        const batch = toCheck.slice(i, i + 4);
        const got = await Promise.all(batch.map((m) => loadDetail(m.id)));
        batch.forEach((m, k) => { details[m.id] = got[k]; });
      }
      setReport(buildImpactReport(meetings, details, { sinceMs: since, nowMs: now }));
      setState('done');
    } catch (e) {
      setState('error');
    }
  };

  const periodLabel = t(PERIODS.find((p) => p.days === days)?.key || 'impact.period_30');
  const card = (label: string, value: string, hint?: string) => (
    <div key={label} style={{ flex: '1 1 130px', minWidth: 0, border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.7rem 0.8rem' }}>
      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--color-accent, #FABD02)' }}>{value}</div>
      <div style={{ fontSize: '0.78rem', fontWeight: 700 }}>{label}</div>
      {hint && <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>{hint}</div>}
    </div>
  );

  return (
    <div data-testid="impact-report">
      <button
        type="button"
        className="premium-btn premium-btn-secondary"
        style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <BarChart3 size={14} /> {t('impact.title')}
      </button>
      {open && (
        <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              value={days}
              onChange={(e) => { setDays(parseInt(e.target.value, 10)); setState('idle'); setReport(null); }}
              aria-label={t('impact.period')}
              style={{ padding: '0.4rem 0.6rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app, transparent)', color: 'inherit', fontSize: '0.8rem' }}
            >
              {PERIODS.map((p) => <option key={p.days} value={p.days}>{t(p.key)}</option>)}
            </select>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} disabled={state === 'loading'} onClick={() => void build()}>
              {state === 'loading' ? t('impact.loading') : t('impact.build')}
            </button>
          </div>
          {state === 'error' && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('impact.error')}</p>}
          {state === 'done' && report && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                {card(t('impact.meetings_held'), String(report.meetingsHeld))}
                {card(t('impact.hours_together'), String(report.hoursTogether), t('impact.hours_hint', { v1: report.meetingsWithKnownLength, v2: report.meetingsHeld }))}
                {card(t('impact.people_reached'), String(report.peopleReached), t('impact.people_hint'))}
                {card(t('impact.action_items_closed'), report.donePct === null ? t('impact.none_tracked') : report.itemsDone + '/' + report.itemsTotal, report.donePct === null ? undefined : report.donePct + '%')}
              </div>
              <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)', margin: 0 }}>
                {t('impact.checked_note', { v1: report.checked.meetings, v2: report.meetingsHeld, v3: report.checked.withAttendance, v4: report.checked.withItems })}
                {report.checked.capped ? ' ' + t('impact.capped_note', { v1: DETAIL_CAP }) : ''}
              </p>
              <div>
                <TableDownloadMenu
                  label={t('impact.download')}
                  variant="secondary"
                  getData={() => impactReportTable(report, { periodLabel, dateLabel: new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) })}
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
