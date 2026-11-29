import React, { useEffect, useState } from 'react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { formatMoney, PAYMENT_CURRENCIES, PAYMENT_METHODS } from '../utils/payments';
import {
  DEFAULT_FREQUENT_PEOPLE,
  loadLocalMoneyState,
  newLocalId,
  newReference,
  pledgedBalanceCents,
  saveLocalMoneyState,
  shortDate,
  todayOutCents,
  type LocalMoneyState,
  type WalletTx,
} from '../utils/walletStore';

// Parity Wave E (New 36), in-app wallet.
//
// Prototype scr-wallet, scr-wallet-add, scr-wallet-add2,
// scr-wallet-send, scr-wallet-send2, scr-wallet-done: balance card,
// Add money (two steps, receipt), Send money (two steps, receipt),
// activity with All / Money in / Money out filters, frequent people
// with one-tap send, auto top-up, daily limit, default method,
// display currency, add a method.
//
// Honest money rule, same as Phase 7 (E5 to E7): no payment provider
// is connected, so every top-up and send is recorded as 'reserved',
// the balance is a pledged balance, never real money received, and
// the hub says so in plain words. Until giinmeet_parity_wallet.sql
// runs, the server answers NOT_CONFIGURED and the wallet keeps its
// copy on this device only, saying so; nothing is ever shown as
// saved on the server when it is not.
interface Props {
  onNavigate: (view: string) => void;
}

type Flow = 'hub' | 'add' | 'add2' | 'send' | 'send2' | 'receipt';

export const WalletPanel: React.FC<Props> = ({ onNavigate }) => {
  const [loading, setLoading] = useState(true);
  const [serverOk, setServerOk] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [local, setLocal] = useState<LocalMoneyState>(() => loadLocalMoneyState());
  const [serverTxs, setServerTxs] = useState<WalletTx[] | null>(null);
  const [serverSettings, setServerSettings] = useState<LocalMoneyState['walletSettings'] | null>(null);
  const [serverMethods, setServerMethods] = useState<LocalMoneyState['walletMethods'] | null>(null);
  const [flow, setFlow] = useState<Flow>('hub');
  const [filter, setFilter] = useState<'all' | 'in' | 'out'>('all');
  const [addAmount, setAddAmount] = useState('20000');
  const [addMethod, setAddMethod] = useState('mobile_money');
  const [addMethodDetail, setAddMethodDetail] = useState('MTN MoMo');
  const [sendPerson, setSendPerson] = useState('amina');
  const [sendName, setSendName] = useState('');
  const [sendDetail, setSendDetail] = useState('');
  const [sendAmount, setSendAmount] = useState('5000');
  const [sendNote, setSendNote] = useState('');
  const [flowNote, setFlowNote] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ title: string; amount: string; sub: string; reference: string; balance: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<LocalMoneyState['walletSettings'] | null>(null);
  const [methodKind, setMethodKind] = useState('mobile_money');
  const [methodLabel, setMethodLabel] = useState('');
  const [methodDetail, setMethodDetail] = useState('');
  const [methodLastFour, setMethodLastFour] = useState('');

  const txs: WalletTx[] = serverOk && serverTxs ? serverTxs : local.walletTxs;
  const settings = serverOk && serverSettings ? serverSettings : local.walletSettings;
  const methods = serverOk && serverMethods ? serverMethods : local.walletMethods;
  const currency = settings.displayCurrency || 'RWF';
  const balance = pledgedBalanceCents(txs, currency);
  const spentToday = todayOutCents(txs, currency);

  const load = async () => {
    setLoading(true);
    const result: any = await giinApi.getWallet();
    setLoading(false);
    if (result?.ok && result.configured) {
      setServerOk(true);
      setServerTxs((result.transactions || []) as WalletTx[]);
      setServerSettings(result.settings);
      setServerMethods((result.methods || []).map((m: any) => ({ id: m.id, kind: m.kind, label: m.label, detail: m.detail })));
      setNote(null);
    } else {
      setServerOk(false);
      setNote(result?.message || t('wallet.server_not_setup'));
    }
    const subs: any = await giinApi.getSubscriptions('my-channel');
    if (subs?.ok && subs.configured) {
      setLocal((prev) => {
        const next = { ...prev, mySubscriptions: subs.mySubscriptions || prev.mySubscriptions };
        saveLocalMoneyState(next);
        return next;
      });
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!settingsDraft) setSettingsDraft(settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const applyLocalTx = (tx: WalletTx) => {
    setLocal((prev) => {
      const next = { ...prev, walletTxs: [tx, ...prev.walletTxs] };
      saveLocalMoneyState(next);
      return next;
    });
    setServerTxs((prev) => (prev ? [tx, ...prev] : prev));
  };

  const methodLabelFor = (value: string) => {
    const found = PAYMENT_METHODS.find((m) => m.value === value);
    return found ? t(found.labelKey) : value;
  };

  const handleAddConfirm = async () => {
    const amount = Math.floor(Number(addAmount || 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      setFlowNote(t('wallet.amount_above_zero'));
      return;
    }
    setSaving(true);
    const result: any = await giinApi.walletAction('add-money', { amountCents: amount, currency, method: addMethod, methodDetail: addMethodDetail });
    setSaving(false);
    const reference = result?.reference || newReference('WAL');
    const newBalance = typeof result?.newBalanceCents === 'number' ? result.newBalanceCents : balance + amount;
    if (!result?.ok) {
      applyLocalTx({
        id: newLocalId('tx'), kind: 'top_up', direction: 'in', label: t('wallet.money_added'),
        detail: addMethodDetail || methodLabelFor(addMethod), amountCents: amount, currency,
        status: 'reserved', reference, createdAt: new Date().toISOString(),
      });
      setFlowNote(t('wallet.saved_on_device'));
    }
    setReceipt({
      title: t('wallet.money_added'), amount: formatMoney(amount, currency),
      sub: t('wallet.add_receipt_sub', { v1: methodLabelFor(addMethod) }),
      reference, balance: formatMoney(newBalance, currency),
    });
    setFlow('receipt');
  };

  const handleSendConfirm = async () => {
    const amount = Math.floor(Number(sendAmount || 0));
    const person = DEFAULT_FREQUENT_PEOPLE.find((p) => p.id === sendPerson);
    const name = person ? person.name : sendName.trim();
    const detail = person ? person.detail : sendDetail.trim();
    if (!name) {
      setFlowNote(t('wallet.send_who_needed'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFlowNote(t('wallet.amount_above_zero'));
      return;
    }
    if (amount > balance) {
      setFlowNote(t('wallet.not_enough_balance'));
      return;
    }
    if (settings.dailyLimitCents != null && spentToday + amount > settings.dailyLimitCents) {
      setFlowNote(t('wallet.daily_limit_reached'));
      return;
    }
    setSaving(true);
    const result: any = await giinApi.walletAction('send-money', { recipientName: name, recipientDetail: detail, amountCents: amount, currency, note: sendNote.trim() });
    setSaving(false);
    const reference = result?.reference || newReference('WAL');
    const newBalance = typeof result?.newBalanceCents === 'number' ? result.newBalanceCents : balance - amount;
    if (!result?.ok) {
      applyLocalTx({
        id: newLocalId('tx'), kind: 'send', direction: 'out', label: t('wallet.sent_to', { v1: name }),
        detail: [detail, sendNote.trim()].filter(Boolean).join(' - '), amountCents: amount, currency,
        status: 'reserved', reference, createdAt: new Date().toISOString(),
      });
      setFlowNote(t('wallet.saved_on_device'));
    }
    setReceipt({
      title: t('wallet.money_sent'), amount: formatMoney(amount, currency),
      sub: t('wallet.send_receipt_sub', { v1: name }),
      reference, balance: formatMoney(newBalance, currency),
    });
    setFlow('receipt');
  };

  const handleSaveSettings = async () => {
    if (!settingsDraft) return;
    setSaving(true);
    const result: any = await giinApi.walletAction('save-settings', {
      autoTopupEnabled: settingsDraft.autoTopupEnabled,
      autoTopupBelowCents: settingsDraft.autoTopupBelowCents,
      dailyLimitCents: settingsDraft.dailyLimitCents,
      defaultMethod: settingsDraft.defaultMethod,
      displayCurrency: settingsDraft.displayCurrency,
    });
    setSaving(false);
    setLocal((prev) => {
      const next = { ...prev, walletSettings: settingsDraft };
      saveLocalMoneyState(next);
      return next;
    });
    if (serverOk) setServerSettings(settingsDraft);
    setNote(result?.ok ? t('wallet.settings_saved') : t('wallet.saved_on_device'));
  };

  const handleAddMethod = async () => {
    if (!methodLabel.trim()) {
      setNote(t('wallet.method_name_needed'));
      return;
    }
    setSaving(true);
    const result: any = await giinApi.walletAction('add-method', { kind: methodKind, label: methodLabel.trim(), detail: methodDetail.trim(), lastFour: methodLastFour.replace(/[^0-9]/g, '') });
    setSaving(false);
    const method = { id: result?.method?.id || newLocalId('method'), kind: methodKind, label: methodLabel.trim(), detail: methodDetail.trim() };
    setLocal((prev) => {
      const next = { ...prev, walletMethods: [...prev.walletMethods, method] };
      saveLocalMoneyState(next);
      return next;
    });
    if (serverOk) setServerMethods((prev) => (prev ? [...prev, method] : prev));
    setMethodLabel('');
    setMethodDetail('');
    setMethodLastFour('');
    setNote(result?.ok ? t('wallet.method_added') : t('wallet.saved_on_device'));
  };

  const handleUnsubscribe = async (subscriptionId: string) => {
    const result: any = await giinApi.subscriptionAction('unsubscribe', { subscriptionId });
    setLocal((prev) => {
      const next = {
        ...prev,
        mySubscriptions: prev.mySubscriptions.map((s) => (s.id === subscriptionId ? { ...s, status: 'cancelled' } : s)),
      };
      saveLocalMoneyState(next);
      return next;
    });
    setNote(result?.ok ? t('subs.unsubscribed') : t('wallet.saved_on_device'));
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('common.loading')}</p>;
  }

  const visibleTxs = txs.filter((tx) => filter === 'all' || tx.direction === filter);
  const draft = settingsDraft || settings;
  const mySubs = local.mySubscriptions.filter((s) => s.status !== 'cancelled');

  const inputStyle: React.CSSProperties = { padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' };
  const labelStyle: React.CSSProperties = { fontSize: '0.8rem', fontWeight: 700 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '720px' }} aria-label={t('wallet.wallet')}>
      <div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 0.25rem' }}>{t('wallet.wallet')}</h2>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.wallet_subtitle')}</p>
      </div>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
        {serverOk ? t('wallet.not_live_note') : (note || t('wallet.server_not_setup'))}
      </p>
      {note && serverOk && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note}</p>}

      {flow === 'receipt' && receipt && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.receipt')}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0 }}>{receipt.title}</h3>
          <p style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0 }}>{receipt.amount}</p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{receipt.sub}</p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.reference')}: <strong>{receipt.reference}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.pledged_balance')}: <strong>{receipt.balance}</strong></p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.reserved_note')}</p>
          {flowNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{flowNote}</p>}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => { setFlow('hub'); setFlowNote(null); }}>{t('wallet.back_to_wallet')}</button>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => onNavigate('payouts')}>{t('payout.payouts_for_hosts')}</button>
          </div>
        </div>
      )}

      {flow === 'add' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.add_money')}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>{t('wallet.add_money')} · {t('wallet.step_one_of_two')}</h3>
          <label style={labelStyle} htmlFor="wallet-add-method">{t('wallet.pay_with')}</label>
          <select id="wallet-add-method" value={addMethod} onChange={(e) => setAddMethod(e.target.value)} aria-label={t('wallet.pay_with')} style={inputStyle}>
            {PAYMENT_METHODS.map((m) => (<option key={m.value} value={m.value}>{t(m.labelKey)}</option>))}
          </select>
          <label style={labelStyle} htmlFor="wallet-add-detail">{t('wallet.method_detail')}</label>
          <input id="wallet-add-detail" type="text" value={addMethodDetail} onChange={(e) => setAddMethodDetail(e.target.value)} placeholder="MTN MoMo 078..." aria-label={t('wallet.method_detail')} style={inputStyle} />
          <label style={labelStyle} htmlFor="wallet-add-amount">{t('wallet.how_much')}</label>
          <input id="wallet-add-amount" type="number" min={1} step={1} inputMode="numeric" value={addAmount} onChange={(e) => setAddAmount(e.target.value)} aria-label={t('wallet.how_much')} style={inputStyle} />
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {[5000, 10000, 20000, 50000].map((quick) => (
              <button key={quick} type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.35rem 0.7rem', fontSize: '0.8rem' }} onClick={() => setAddAmount(String(quick))}>{formatMoney(quick, currency)}</button>
            ))}
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.no_fee_add')}</p>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => { setFlowNote(null); setFlow('add2'); }}>{t('common.continue')}</button>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setFlow('hub')}>{t('common.back')}</button>
          </div>
        </div>
      )}

      {flow === 'add2' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.check_and_confirm')}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>{t('wallet.check_and_confirm')} · {t('wallet.step_two_of_two')}</h3>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.you_are_adding')}: <strong>{formatMoney(Math.floor(Number(addAmount || 0)), currency)}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.from')}: <strong>{addMethodDetail || methodLabelFor(addMethod)}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.fee')}: <strong>{formatMoney(0, currency)}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.new_pledged_balance')}: <strong>{formatMoney(balance + Math.floor(Number(addAmount || 0)), currency)}</strong></p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.reserved_note')}</p>
          {flowNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{flowNote}</p>}
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="premium-btn premium-btn-accent" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} disabled={saving} onClick={() => void handleAddConfirm()}>{saving ? t('common.loading') : t('wallet.approve_add')}</button>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setFlow('add')}>{t('common.back')}</button>
          </div>
        </div>
      )}

      {flow === 'send' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.send_money')}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>{t('wallet.send_money')} · {t('wallet.step_one_of_two')}</h3>
          <label style={labelStyle} htmlFor="wallet-send-person">{t('wallet.send_to')}</label>
          <select id="wallet-send-person" value={sendPerson} onChange={(e) => setSendPerson(e.target.value)} aria-label={t('wallet.send_to')} style={inputStyle}>
            {DEFAULT_FREQUENT_PEOPLE.map((p) => (<option key={p.id} value={p.id}>{p.name} · {p.detail}</option>))}
            <option value="other">{t('wallet.someone_else')}</option>
          </select>
          {sendPerson === 'other' && (
            <>
              <input type="text" value={sendName} onChange={(e) => setSendName(e.target.value)} placeholder={t('pay.name')} aria-label={t('pay.name')} style={inputStyle} />
              <input type="text" value={sendDetail} onChange={(e) => setSendDetail(e.target.value)} placeholder={t('wallet.method_detail')} aria-label={t('wallet.method_detail')} style={inputStyle} />
            </>
          )}
          <label style={labelStyle} htmlFor="wallet-send-amount">{t('wallet.how_much')}</label>
          <input id="wallet-send-amount" type="number" min={1} step={1} inputMode="numeric" value={sendAmount} onChange={(e) => setSendAmount(e.target.value)} aria-label={t('wallet.how_much')} style={inputStyle} />
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.pledged_balance')}: {formatMoney(balance, currency)}</p>
          <label style={labelStyle} htmlFor="wallet-send-note">{t('wallet.note_optional')}</label>
          <input id="wallet-send-note" type="text" value={sendNote} onChange={(e) => setSendNote(e.target.value)} placeholder={t('wallet.note_example')} aria-label={t('wallet.note_optional')} maxLength={200} style={inputStyle} />
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => { setFlowNote(null); setFlow('send2'); }}>{t('common.continue')}</button>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setFlow('hub')}>{t('common.back')}</button>
          </div>
        </div>
      )}

      {flow === 'send2' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.check_and_confirm')}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>{t('wallet.check_and_confirm')} · {t('wallet.step_two_of_two')}</h3>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.send_to')}: <strong>{DEFAULT_FREQUENT_PEOPLE.find((p) => p.id === sendPerson)?.name || sendName.trim()}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.amount')}: <strong>{formatMoney(Math.floor(Number(sendAmount || 0)), currency)}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.fee')}: <strong>{formatMoney(0, currency)}</strong></p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.total_leaving')}: <strong>{formatMoney(Math.floor(Number(sendAmount || 0)), currency)}</strong></p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.send_warning')}</p>
          {flowNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{flowNote}</p>}
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="premium-btn premium-btn-accent" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} disabled={saving} onClick={() => void handleSendConfirm()}>{saving ? t('common.loading') : t('wallet.send_now')}</button>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setFlow('send')}>{t('common.back')}</button>
          </div>
        </div>
      )}

      {flow === 'hub' && (
        <>
          <div style={{ padding: '1rem', borderRadius: '12px', backgroundColor: 'var(--color-primary)', color: '#fff' }}>
            <div style={{ fontSize: '0.8rem', opacity: 0.85 }}>{t('wallet.pledged_balance')}</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '0.25rem' }}>{formatMoney(balance, currency)}</div>
            <p style={{ fontSize: '0.8rem', margin: '0.5rem 0 0', opacity: 0.9 }}>{t('wallet.balance_is_pledged')}</p>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
              <button type="button" className="premium-btn premium-btn-accent" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => { setFlowNote(null); setFlow('add'); }}>{t('wallet.add_money')}</button>
              <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => { setFlowNote(null); setFlow('send'); }}>{t('wallet.send_money')}</button>
            </div>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('wallet.payment_methods')}</h3>
            {methods.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.no_methods_yet')}</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                {methods.map((m) => (<li key={m.id}>{m.label} · {m.detail || methodLabelFor(m.kind)}</li>))}
              </ul>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('wallet.recent_activity')}</h3>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }} role="group" aria-label={t('wallet.recent_activity')}>
              {(['all', 'in', 'out'] as const).map((f) => (
                <button key={f} type="button" className="premium-btn premium-btn-secondary" aria-pressed={filter === f} style={{ padding: '0.35rem 0.7rem', fontSize: '0.8rem', outline: filter === f ? '2px solid var(--color-accent)' : undefined, outlineOffset: '2px' }} onClick={() => setFilter(f)}>
                  {f === 'all' ? t('wallet.filter_all') : f === 'in' ? t('wallet.filter_in') : t('wallet.filter_out')}
                </button>
              ))}
            </div>
            {visibleTxs.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.no_activity_yet')}</p>
            ) : (
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {visibleTxs.map((tx) => (
                  <li key={tx.id} style={{ display: 'flex', gap: '0.5rem', justifyContent: 'space-between', fontSize: '0.85rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>
                    <span><strong>{tx.label}</strong><br /><span style={{ color: 'var(--text-muted)' }}>{shortDate(tx.createdAt)}{tx.detail ? ` · ${tx.detail}` : ''} · {tx.status === 'paid' ? t('pay.status_paid') : t('pay.status_pledged')}</span></span>
                    <strong style={{ color: tx.direction === 'in' ? 'var(--color-secondary)' : undefined, whiteSpace: 'nowrap' }}>
                      {tx.direction === 'in' ? '+ ' : '- '}{formatMoney(tx.amountCents, tx.currency)}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('wallet.people_you_send_to')}</h3>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {DEFAULT_FREQUENT_PEOPLE.map((p) => (
                <li key={p.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                  <span><strong>{p.name}</strong> · <span style={{ color: 'var(--text-muted)' }}>{p.detail}</span></span>
                  <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.35rem 0.7rem', fontSize: '0.8rem' }} onClick={() => { setSendPerson(p.id); setSendName(''); setSendDetail(''); setFlowNote(null); setFlow('send'); }}>{t('wallet.send_money')}</button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('subs.my_subscriptions')}</h3>
            {mySubs.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('subs.no_subscriptions_yet')}</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                {mySubs.map((s) => (
                  <li key={s.id}>
                    {s.tierName || s.channelTitle} · {formatMoney(s.amountCents, s.currency)} {t('subs.per_month')} · {t('pay.status_pledged')}
                    {' '}
                    <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', marginLeft: '0.25rem' }} onClick={() => void handleUnsubscribe(s.id)}>{t('subs.unsubscribe')}</button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', marginTop: '0.5rem' }} onClick={() => onNavigate('subscriptions')}>{t('subs.creator_subscriptions')}</button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }}>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: 0 }}>{t('wallet.wallet_tools')}</h3>
            <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem' }}>
              <input type="checkbox" checked={draft.autoTopupEnabled} onChange={(e) => setSettingsDraft({ ...draft, autoTopupEnabled: e.target.checked })} />
              <span><strong>{t('wallet.auto_topup')}</strong><br /><span style={{ color: 'var(--text-muted)' }}>{t('wallet.auto_topup_hint')}</span></span>
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={labelStyle} htmlFor="wallet-topup-below">{t('wallet.topup_when_below')}</label>
              <input id="wallet-topup-below" type="number" min={0} step={1} value={draft.autoTopupBelowCents} onChange={(e) => setSettingsDraft({ ...draft, autoTopupBelowCents: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} aria-label={t('wallet.topup_when_below')} style={{ ...inputStyle, width: '130px' }} />
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={labelStyle} htmlFor="wallet-daily-limit">{t('wallet.daily_limit')}</label>
              <input id="wallet-daily-limit" type="number" min={0} step={1} value={draft.dailyLimitCents ?? ''} onChange={(e) => setSettingsDraft({ ...draft, dailyLimitCents: e.target.value.trim() === '' ? null : Math.max(0, Math.floor(Number(e.target.value) || 0)) })} placeholder={t('wallet.no_limit')} aria-label={t('wallet.daily_limit')} style={{ ...inputStyle, width: '130px' }} />
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('wallet.spent_today', { v1: formatMoney(spentToday, currency) })}</span>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={labelStyle} htmlFor="wallet-default-method">{t('wallet.default_method')}</label>
              <select id="wallet-default-method" value={draft.defaultMethod} onChange={(e) => setSettingsDraft({ ...draft, defaultMethod: e.target.value })} aria-label={t('wallet.default_method')} style={inputStyle}>
                {PAYMENT_METHODS.map((m) => (<option key={m.value} value={m.value}>{t(m.labelKey)}</option>))}
              </select>
              <label style={labelStyle} htmlFor="wallet-currency">{t('wallet.display_currency')}</label>
              <select id="wallet-currency" value={draft.displayCurrency} onChange={(e) => setSettingsDraft({ ...draft, displayCurrency: e.target.value })} aria-label={t('wallet.display_currency')} style={inputStyle}>
                {PAYMENT_CURRENCIES.map((c) => (<option key={c} value={c}>{c}</option>))}
              </select>
            </div>
            <div>
              <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} disabled={saving} onClick={() => void handleSaveSettings()}>{saving ? t('common.loading') : t('wallet.save_settings')}</button>
            </div>
            <h4 style={{ fontSize: '0.9rem', fontWeight: 800, margin: '0.5rem 0 0' }}>{t('wallet.add_method')}</h4>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('wallet.add_method_hint')}</p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <select value={methodKind} onChange={(e) => setMethodKind(e.target.value)} aria-label={t('wallet.method_type')} style={inputStyle}>
                {PAYMENT_METHODS.map((m) => (<option key={m.value} value={m.value}>{t(m.labelKey)}</option>))}
              </select>
              <input type="text" value={methodLabel} onChange={(e) => setMethodLabel(e.target.value)} placeholder={t('wallet.method_name')} aria-label={t('wallet.method_name')} style={{ ...inputStyle, flex: '1 1 140px', minWidth: 0 }} />
              <input type="text" value={methodDetail} onChange={(e) => setMethodDetail(e.target.value)} placeholder={t('wallet.method_detail')} aria-label={t('wallet.method_detail')} style={{ ...inputStyle, flex: '1 1 140px', minWidth: 0 }} />
              <input type="text" value={methodLastFour} onChange={(e) => setMethodLastFour(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} placeholder={t('wallet.last_four')} aria-label={t('wallet.last_four')} inputMode="numeric" style={{ ...inputStyle, width: '90px' }} />
              <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} disabled={saving} onClick={() => void handleAddMethod()}>{saving ? t('common.loading') : t('wallet.add_method')}</button>
            </div>
          </div>

          <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', alignSelf: 'flex-start' }} onClick={() => onNavigate('payouts')}>{t('payout.payouts_for_hosts')}</button>
        </>
      )}
    </div>
  );
};
