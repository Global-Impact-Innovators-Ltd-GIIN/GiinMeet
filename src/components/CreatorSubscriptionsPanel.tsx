import React, { useEffect, useState } from 'react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { formatMoney, PAYMENT_CURRENCIES, PAYMENT_METHODS } from '../utils/payments';
import {
  loadLocalMoneyState,
  newLocalId,
  newReference,
  saveLocalMoneyState,
  shortDate,
  type CreatorSubscription,
  type SubscriptionTier,
} from '../utils/walletStore';

// Parity Wave E (New 35), creator subscriptions.
//
// Prototype scr-creator: a channel card with its monthly price and
// a Subscribe button, plus the creator's own page with its
// subscriber count and a link to Payouts. The web version adds what
// the prototype only implies: tier setup (name, monthly price,
// perks), a subscribe flow (tier, method, confirm, receipt), a
// subscriber list for the creator, and unsubscribe.
//
// Honest money rule, same as Phase 7 (E5 to E7): no payment provider
// is connected, so every subscription is recorded as 'reserved', the
// creator sees subscribers as reserved, never as paying, and the
// screens say so in plain words. Until giinmeet_parity_wallet.sql
// runs, the server answers NOT_CONFIGURED and subscriptions are kept
// on this device only, saying so.
//
// There is no channel screen in the web app yet (Channels, New 10,
// belong to another parity wave), so this panel is the channel's
// subscription home for now: it lives in the Wallet hub and on its
// own side panel entry, and the Channels wave can mount it on a
// channel screen with the channel slug and title.
interface Props {
  channelSlug?: string;
  channelTitle?: string;
  userName?: string;
  userEmail?: string;
  onNavigate: (view: string) => void;
}

export const CreatorSubscriptionsPanel: React.FC<Props> = ({
  channelSlug = 'my-channel',
  channelTitle = '',
  userName = '',
  userEmail = '',
  onNavigate,
}) => {
  const [loading, setLoading] = useState(true);
  const [serverOk, setServerOk] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [tiers, setTiers] = useState<SubscriptionTier[]>(() => loadLocalMoneyState().tiers);
  const [subscribers, setSubscribers] = useState<CreatorSubscription[]>(() => loadLocalMoneyState().creatorSubscribers);
  const [mySubscriptions, setMySubscriptions] = useState<CreatorSubscription[]>(() => loadLocalMoneyState().mySubscriptions);
  const [tab, setTab] = useState<'browse' | 'creator'>('browse');
  const [selectedTier, setSelectedTier] = useState<SubscriptionTier | null>(null);
  const [subscribeMethod, setSubscribeMethod] = useState('mobile_money');
  const [receipt, setReceipt] = useState<{ tierName: string; amount: string; reference: string } | null>(null);
  const [tierName, setTierName] = useState('');
  const [tierPrice, setTierPrice] = useState('2500');
  const [tierCurrency, setTierCurrency] = useState('RWF');
  const [tierPerks, setTierPerks] = useState('');
  const [saving, setSaving] = useState(false);
  const [flowNote, setFlowNote] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const result: any = await giinApi.getSubscriptions(channelSlug);
    setLoading(false);
    if (result?.ok && result.configured) {
      setServerOk(true);
      setTiers(result.tiers || []);
      setSubscribers(result.subscribers || []);
      setMySubscriptions(result.mySubscriptions || []);
      setNote(null);
    } else {
      setServerOk(false);
      setNote(result?.message || t('subs.server_not_setup'));
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelSlug]);

  const persistLocal = (patch: { tiers?: SubscriptionTier[]; mySubscriptions?: CreatorSubscription[]; creatorSubscribers?: CreatorSubscription[] }) => {
    const state = loadLocalMoneyState();
    saveLocalMoneyState({ ...state, ...patch });
  };

  const handleSubscribe = async () => {
    if (!selectedTier) return;
    setSaving(true);
    const result: any = await giinApi.subscriptionAction('subscribe', {
      tierId: selectedTier.id, paymentMethod: subscribeMethod,
      subscriberName: userName, subscriberEmail: userEmail,
    });
    setSaving(false);
    const reference = result?.reference || newReference('SUB');
    if (result?.ok && result.subscription) {
      const sub = result.subscription as CreatorSubscription;
      setMySubscriptions((prev) => [sub, ...prev]);
      setSubscribers((prev) => [sub, ...prev]);
    } else {
      const sub: CreatorSubscription = {
        id: newLocalId('sub'), tierId: selectedTier.id, tierName: selectedTier.name,
        channelSlug, channelTitle, subscriberName: userName || 'You', subscriberEmail: userEmail,
        amountCents: selectedTier.priceCents, currency: selectedTier.currency, paymentMethod: subscribeMethod,
        status: 'reserved', reference, createdAt: new Date().toISOString(),
      };
      setMySubscriptions((prev) => {
        const next = [sub, ...prev];
        persistLocal({ mySubscriptions: next });
        return next;
      });
      setSubscribers((prev) => {
        const next = [sub, ...prev];
        persistLocal({ creatorSubscribers: next });
        return next;
      });
      setFlowNote(t('wallet.saved_on_device'));
    }
    setReceipt({ tierName: selectedTier.name, amount: formatMoney(selectedTier.priceCents, selectedTier.currency), reference });
  };

  const handleCreateTier = async () => {
    if (!tierName.trim()) {
      setFlowNote(t('subs.tier_name_needed'));
      return;
    }
    const price = Math.floor(Number(tierPrice || 0));
    if (!Number.isFinite(price) || price < 0) {
      setFlowNote(t('subs.price_zero_or_more'));
      return;
    }
    setSaving(true);
    const perks = tierPerks.split(',').map((p) => p.trim()).filter(Boolean);
    const result: any = await giinApi.subscriptionAction('create-tier', {
      channelSlug, channelTitle, name: tierName.trim(), priceCents: price, currency: tierCurrency, perks,
    });
    setSaving(false);
    if (result?.ok && result.tier) {
      setTiers((prev) => [...prev, result.tier as SubscriptionTier]);
    } else {
      const tier: SubscriptionTier = {
        id: newLocalId('tier'), channelSlug, channelTitle, name: tierName.trim(),
        priceCents: price, currency: tierCurrency, perks, active: true, createdAt: new Date().toISOString(),
      };
      setTiers((prev) => {
        const next = [...prev, tier];
        persistLocal({ tiers: next });
        return next;
      });
      setFlowNote(t('wallet.saved_on_device'));
    }
    setTierName('');
    setTierPrice('2500');
    setTierPerks('');
    setNote(result?.ok ? t('subs.tier_created') : t('wallet.saved_on_device'));
  };

  const handleToggleTier = async (tier: SubscriptionTier) => {
    const result: any = await giinApi.subscriptionAction('update-tier', { tierId: tier.id, active: !tier.active });
    setTiers((prev) => {
      const next = prev.map((t) => (t.id === tier.id ? { ...t, active: !t.active } : t));
      if (!result?.ok) persistLocal({ tiers: next });
      return next;
    });
    if (!result?.ok) setNote(t('wallet.saved_on_device'));
  };

  const handleUnsubscribe = async (subscriptionId: string) => {
    const result: any = await giinApi.subscriptionAction('unsubscribe', { subscriptionId });
    const mark = (list: CreatorSubscription[]) => list.map((s) => (s.id === subscriptionId ? { ...s, status: 'cancelled' } : s));
    setMySubscriptions((prev) => {
      const next = mark(prev);
      if (!result?.ok) persistLocal({ mySubscriptions: next });
      return next;
    });
    setSubscribers((prev) => mark(prev));
    setNote(result?.ok ? t('subs.unsubscribed') : t('wallet.saved_on_device'));
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('common.loading')}</p>;
  }

  const inputStyle: React.CSSProperties = { padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' };
  const labelStyle: React.CSSProperties = { fontSize: '0.8rem', fontWeight: 700 };
  const activeTiers = tiers.filter((tier) => tier.active);
  const activeSubscribers = subscribers.filter((s) => s.status !== 'cancelled');
  const myActive = mySubscriptions.filter((s) => s.status !== 'cancelled');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '720px' }} aria-label={t('subs.creator_subscriptions')}>
      <div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0 0 0.25rem' }}>{t('subs.creator_subscriptions')}</h2>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('subs.creator_subtitle')}</p>
      </div>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
        {serverOk ? t('subs.not_live_note') : (note || t('subs.server_not_setup'))}
      </p>
      {note && serverOk && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note}</p>}

      <div style={{ display: 'flex', gap: '0.5rem' }} role="group" aria-label={t('subs.creator_subscriptions')}>
        <button type="button" className="premium-btn premium-btn-primary" aria-pressed={tab === 'browse'} style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', outline: tab === 'browse' ? '2px solid var(--color-accent)' : undefined, outlineOffset: '2px' }} onClick={() => setTab('browse')}>{t('subs.subscribe_tab')}</button>
        <button type="button" className="premium-btn premium-btn-primary" aria-pressed={tab === 'creator'} style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', outline: tab === 'creator' ? '2px solid var(--color-accent)' : undefined, outlineOffset: '2px' }} onClick={() => setTab('creator')}>{t('subs.creator_tab')}</button>
      </div>

      {receipt && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.receipt')}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>{t('subs.subscription_reserved')}</h3>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{receipt.tierName} · <strong>{receipt.amount}</strong> {t('subs.per_month')}</p>
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('wallet.reference')}: <strong>{receipt.reference}</strong></p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('subs.not_live_note')}</p>
          {flowNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{flowNote}</p>}
          <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', alignSelf: 'flex-start' }} onClick={() => { setReceipt(null); setSelectedTier(null); }}>{t('common.back')}</button>
        </div>
      )}

      {tab === 'browse' && !receipt && (
        <>
          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{channelTitle || t('subs.channel_tiers')}</h3>
            {activeTiers.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('subs.no_tiers_yet')}</p>
            ) : (
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {activeTiers.map((tier) => (
                  <li key={tier.id} style={{ padding: '0.75rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'baseline' }}>
                      <strong style={{ fontSize: '0.95rem' }}>{tier.name}</strong>
                      <strong style={{ fontSize: '0.95rem' }}>{formatMoney(tier.priceCents, tier.currency)} <span style={{ fontWeight: 400, fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('subs.per_month')}</span></strong>
                    </div>
                    {tier.perks.length > 0 && (
                      <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem', fontSize: '0.85rem' }}>
                        {tier.perks.map((perk, i) => (<li key={i}>{perk}</li>))}
                      </ul>
                    )}
                    <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', marginTop: '0.5rem' }} onClick={() => { setSelectedTier(tier); setFlowNote(null); }}>{t('subs.subscribe')}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {selectedTier && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }} aria-label={t('wallet.check_and_confirm')}>
              <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>{t('wallet.check_and_confirm')}</h3>
              <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('subs.subscribe_to', { v1: selectedTier.name })}: <strong>{formatMoney(selectedTier.priceCents, selectedTier.currency)}</strong> {t('subs.per_month')}</p>
              <label style={labelStyle} htmlFor="subs-method">{t('pay.how_would_you_like_to_pay')}</label>
              <select id="subs-method" value={subscribeMethod} onChange={(e) => setSubscribeMethod(e.target.value)} aria-label={t('pay.how_would_you_like_to_pay')} style={inputStyle}>
                {PAYMENT_METHODS.map((m) => (<option key={m.value} value={m.value}>{t(m.labelKey)}</option>))}
              </select>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('subs.not_live_note')}</p>
              {flowNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{flowNote}</p>}
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="button" className="premium-btn premium-btn-accent" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} disabled={saving} onClick={() => void handleSubscribe()}>{saving ? t('common.loading') : t('subs.confirm_subscribe')}</button>
                <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }} onClick={() => setSelectedTier(null)}>{t('common.back')}</button>
              </div>
            </div>
          )}

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('subs.my_subscriptions')}</h3>
            {myActive.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('subs.no_subscriptions_yet')}</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                {myActive.map((s) => (
                  <li key={s.id}>
                    {s.tierName || s.channelTitle} · {formatMoney(s.amountCents, s.currency)} {t('subs.per_month')} · {t('pay.status_pledged')}
                    {' '}
                    <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', marginLeft: '0.25rem' }} onClick={() => void handleUnsubscribe(s.id)}>{t('subs.unsubscribe')}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {tab === 'creator' && (
        <>
          <div style={{ padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }}>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.25rem' }}>{t('subs.your_creator_page')}</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
              {t('subs.subscriber_count', { v1: String(activeSubscribers.length) })}
            </p>
            <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', marginTop: '0.75rem' }} onClick={() => onNavigate('payouts')}>{t('payout.payouts_for_hosts')}</button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)' }}>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: 0 }}>{t('subs.create_tier')}</h3>
            <label style={labelStyle} htmlFor="subs-tier-name">{t('subs.tier_name')}</label>
            <input id="subs-tier-name" type="text" value={tierName} onChange={(e) => setTierName(e.target.value)} placeholder={t('subs.tier_name_example')} aria-label={t('subs.tier_name')} style={inputStyle} />
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={labelStyle} htmlFor="subs-tier-price">{t('subs.monthly_price')}</label>
              <input id="subs-tier-price" type="number" min={0} step={1} inputMode="numeric" value={tierPrice} onChange={(e) => setTierPrice(e.target.value)} aria-label={t('subs.monthly_price')} style={{ ...inputStyle, width: '130px' }} />
              <select value={tierCurrency} onChange={(e) => setTierCurrency(e.target.value)} aria-label={t('pay.currency')} style={inputStyle}>
                {PAYMENT_CURRENCIES.map((c) => (<option key={c} value={c}>{c}</option>))}
              </select>
            </div>
            <label style={labelStyle} htmlFor="subs-tier-perks">{t('subs.perks')}</label>
            <input id="subs-tier-perks" type="text" value={tierPerks} onChange={(e) => setTierPerks(e.target.value)} placeholder={t('subs.perks_example')} aria-label={t('subs.perks')} style={inputStyle} />
            {flowNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{flowNote}</p>}
            <button type="button" className="premium-btn premium-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', alignSelf: 'flex-start' }} disabled={saving} onClick={() => void handleCreateTier()}>{saving ? t('common.loading') : t('subs.create_tier')}</button>
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('subs.your_tiers')}</h3>
            {tiers.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('subs.no_tiers_yet')}</p>
            ) : (
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
                {tiers.map((tier) => (
                  <li key={tier.id} style={{ display: 'flex', gap: '0.5rem', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span><strong>{tier.name}</strong> · {formatMoney(tier.priceCents, tier.currency)} {t('subs.per_month')} · {tier.active ? t('subs.open') : t('subs.closed')}</span>
                    <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.8rem' }} onClick={() => void handleToggleTier(tier)}>{tier.active ? t('subs.close_tier') : t('subs.open_tier')}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 800, margin: '0 0 0.5rem' }}>{t('subs.subscriber_list')}</h3>
            {activeSubscribers.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('subs.no_subscribers_yet')}</p>
            ) : (
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
                {activeSubscribers.map((s) => (
                  <li key={s.id} style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>
                    <strong>{s.subscriberName || s.subscriberEmail}</strong> · {s.tierName} · {formatMoney(s.amountCents, s.currency)} {t('subs.per_month')} · {t('pay.status_pledged')} · {shortDate(s.createdAt)}
                  </li>
                ))}
              </ul>
            )}
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>{t('subs.subscribers_reserved_note')}</p>
          </div>
        </>
      )}
    </div>
  );
};
