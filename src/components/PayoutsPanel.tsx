import React, { useEffect, useState } from 'react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { formatMoney, PAYMENT_METHODS } from '../utils/payments';
import {
  loadLocalMoneyState,
  newLocalId,
  newReference,
  saveLocalMoneyState,
  shortDate,
  type PayoutRequest,
} from '../utils/walletStore';

// Parity Wave E (New 37), payout dashboard for hosts.
//
// Prototype scr-payouts, scr-payout-ask, scr-payout-review,
// scr-wallet-done: what was earned (paid meetings, ticketed events,
// tips, creator subscriptions), when it arrives, payout history,
// and a request-payout flow (amount and destination, review,
// confirm, receipt, history entry).
//
// Honest money rule, same as Phase 7 (E5 to E7): no payment provider
// is connected, so every total is labelled pledged or reserved, a
// payout request only records the request, and the arrival date is
// honest: not until a provider is connected. Until
// giinmeet_parity_wallet.sql runs, the server answers NOT_CONFIGURED
// and the dashboard keeps its copy on this device only, saying so.
interface Props {
  onNavigate: (view: string) => void;
}

type Flow = 'hub' | 'ask' | 'review' | 'receipt';

export const PayoutsPanel: React.FC<Props> = ({ onNavigate }) => {
  const [loading, setLoading] = useState(true);
  const [serverOk, setServerOk] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [earned, setEarned] = useState<Record<string, Record<string, number>>>({ paidMeetings: {}, tickets: {}, tips: {}, subscriptions: {} });
  const [availableCents, setAvailableCents] = useState(0);
  const [history, setHistory] = useState<PayoutRequest[]>(() => loadLocalMoneyState().payoutRequests);
  const [flow, setFlow] = useState<Flow>('hub');
  const [amount, setAmount] = useState('');
  const [destination, setDestination] = useState('mobile_money');
  const [destinationDetail, setDestinationDetail] = useState('MTN MoMo');
  const [flowNote, setFlowNote] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ reference: string; amount: string; destination: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const currency = 'RWF';

  const load = async () => {
    setLoading(true);
    const result: any = await giinApi.getPayouts();
    setLoading(false);
    if (result?.ok && result.configured) {
      setServerOk(true);
      setEarned(result.earned || { paidMeetings: {}, tickets: {}, tips: {}, subscriptions: {} });
      setAvailableCents(typeof result.availableCents === 'number' ? result.availableCents : 0);
      setHistory((result.history || []).map((h: any) => ({
        id: h.id, amountCents: h.amountCents, currency: h.currency, destination: h.destination,
        destinationDetail: h.destinationDetail, status: h.status, reference: h.reference, createdAt: h.createdAt,
      })));
      setNote(null);
    } else {
      setServerOk(false);
      setNote(result?.message || t('payout.server_not_setup'));
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalFor = (source: string) => {
    const byCurrency = earned[source] || {};
    return Object.entries(byCurrency).reduce((sum, [code, cents]) => sum + (code === currency ? cents : 0), 0);
  };

  const handleRequestConfirm = async () => {
    const amountCents = Math.floor(Number(amount || 0));
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      setFlowNote(t('wallet.amount_above_zero'));
      return;
    }
    if (serverOk && amountCents > availableCents) {
      setFlowNote(t('payout.more_than_available'));
      return;
    }
    setSaving(true);
    const result: any = await giinApi.requestPayout({ amountCents, currency, destination, destinationDetail: destinationDetail.trim() });
    setSaving(false);
    const reference = result?.reference || newReference('PAY');
    const entry: PayoutRequest = {
      id: result?.request?.id || newLocalId('payout'), amountCents, currency, destination,
      destinationDetail: destinationDetail.trim(), status: 'requested', reference, createdAt: new Date().toISOString(),
    };
    if (result?.ok) {
      setHistory((prev) => [entry, ...prev]);
    } else {
      setHistory((prev) => {
        const next = [entry, ...prev];
        const state = loadLocalMoneyState();
        saveLocalMoneyState({ ...state, payoutRequests: next });
        return next;
      });
      setFlowNote(t('wallet.saved_on_device'));
    }
    setReceipt({ reference, amount: formatMoney(amountCents, currency), destination: destinationDetail.trim() || destination });
    setFlow('receipt');
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('common.loading')}</p>;
  }

  const inputStyle: React.CSSProperties = { padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' };
  const labelStyle: React.CSSProperties = { fontSize: '0.8rem', fontWeight: 700 };
  const requestedTotal = history.filter((h) => h.status === 'requested').reduce((sum, h) => sum + (h.currency === currency ? h.amountCents : 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '720px' }} aria-label={t('payout.payouts_for_hosts')}>
      <div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 0.25rem' }}>{t('payout.payouts_for_hosts')}</h2>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('payout.payouts_subtitle')}</p>
      </div>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
        {serverOk ? t('payout.not_live_note') : (note || t('payout.server_not_setup'))}
      </p>
      {note && serverOk && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note}</p>}

      {flow === 'receipt' && receipt && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.receipt')}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0 }}>{t('payout.payout_requested')}</h3>
          <p style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0 }}>{receipt.amount}</p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('payout.payout_receipt_sub', { v1: receipt.destination })}</p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.reference')}: <strong>{receipt.reference}</strong></p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('payout.not_live_note')}</p>
          {flowNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{flowNote}</p>}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => { setFlow('hub'); setFlowNote(null); }}>{t('payout.back_to_payouts')}</button>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => onNavigate('wallet')}>{t('wallet.wallet')}</button>
          </div>
        </div>
      )}

      {flow === 'ask' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('payout.request_payout')}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>{t('payout.request_payout')} · {t('wallet.step_one_of_two')}</h3>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('payout.available_to_pay_out')}: <strong>{formatMoney(serverOk ? availableCents : totalFor('paidMeetings') + totalFor('tickets') + totalFor('tips') + totalFor('subscriptions') - requestedTotal, currency)}</strong></p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('payout.available_hint')}</p>
          <label style={labelStyle} htmlFor="payout-amount">{t('wallet.how_much')}</label>
          <input id="payout-amount" type="number" min={1} step={1} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={t('wallet.how_much')} style={inputStyle} />
          <label style={labelStyle} htmlFor="payout-destination">{t('payout.pay_it_to')}</label>
          <select id="payout-destination" value={destination} onChange={(e) => setDestination(e.target.value)} aria-label={t('payout.pay_it_to')} style={inputStyle}>
            {PAYMENT_METHODS.map((m) => (<option key={m.value} value={m.value}>{t(m.labelKey)}</option>))}
          </select>
          <label style={labelStyle} htmlFor="payout-detail">{t('wallet.method_detail')}</label>
          <input id="payout-detail" type="text" value={destinationDetail} onChange={(e) => setDestinationDetail(e.target.value)} placeholder="MTN MoMo 078..." aria-label={t('wallet.method_detail')} style={inputStyle} />
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => { setFlowNote(null); setFlow('review'); }}>{t('common.continue')}</button>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setFlow('hub')}>{t('common.back')}</button>
          </div>
        </div>
      )}

      {flow === 'review' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.check_and_confirm')}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>{t('wallet.check_and_confirm')} · {t('wallet.step_two_of_two')}</h3>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('payout.payout_amount')}: <strong>{formatMoney(Math.floor(Number(amount || 0)), currency)}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('payout.pay_it_to')}: <strong>{destinationDetail.trim() || destination}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('payout.arrives')}: <strong>{t('payout.arrives_not_live')}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.fee')}: <strong>{formatMoney(0, currency)}</strong></p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('payout.not_live_note')}</p>
          {flowNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{flowNote}</p>}
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="premium-btn premium-btn-accent" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} disabled={saving} onClick={() => void handleRequestConfirm()}>{saving ? t('common.loading') : t('payout.confirm_payout')}</button>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setFlow('ask')}>{t('common.back')}</button>
          </div>
        </div>
      )}

      {flow === 'hub' && (
        <>
          <div style={{ padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }}>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('payout.available_to_pay_out')}</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, marginTop: '0.25rem' }}>
              {formatMoney(serverOk ? availableCents : Math.max(0, totalFor('paidMeetings') + totalFor('tickets') + totalFor('tips') + totalFor('subscriptions') - requestedTotal), currency)}
            </div>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('payout.arrives')}: <strong>{t('payout.arrives_not_live')}</strong></p>
            <button type="button" className="premium-btn premium-btn-accent" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', marginTop: '0.75rem' }} onClick={() => { setAmount(serverOk ? String(availableCents) : ''); setFlowNote(null); setFlow('ask'); }}>{t('payout.request_payout')}</button>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('payout.what_you_earned')}</h3>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
              <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}><span>{t('payout.earned_paid_meetings')}</span><strong>{formatMoney(totalFor('paidMeetings'), currency)} · {t('pay.status_pledged')}</strong></li>
              <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}><span>{t('payout.earned_tickets')}</span><strong>{formatMoney(totalFor('tickets'), currency)} · {t('pay.status_pledged')}</strong></li>
              <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}><span>{t('payout.earned_tips')}</span><strong>{formatMoney(totalFor('tips'), currency)} · {t('pay.status_pledged')}</strong></li>
              <li style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}><span>{t('payout.earned_subscriptions')}</span><strong>{formatMoney(totalFor('subscriptions'), currency)} · {t('pay.status_pledged')}</strong></li>
            </ul>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('payout.earned_hint')}</p>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('payout.payout_history')}</h3>
            {history.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('payout.no_payouts_yet')}</p>
            ) : (
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
                {history.map((h) => (
                  <li key={h.id} style={{ display: 'flex', gap: '0.5rem', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>
                    <span><strong>{t('payout.payout_request')} · {formatMoney(h.amountCents, h.currency)}</strong><br /><span style={{ color: 'var(--text-muted)' }}>{shortDate(h.createdAt)}{h.destinationDetail ? ` · ${h.destinationDetail}` : ''} · {h.reference}</span></span>
                    <strong style={{ whiteSpace: 'nowrap' }}>{h.status === 'sent' ? t('payout.status_sent') : t('payout.status_requested')}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', alignSelf: 'flex-start' }} onClick={() => onNavigate('wallet')}>{t('wallet.wallet')}</button>
        </>
      )}
    </div>
  );
};
