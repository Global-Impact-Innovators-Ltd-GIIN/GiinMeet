import React, { useEffect, useState } from 'react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { formatMoney, PAYMENT_CURRENCIES, PAYMENT_METHODS, tipPresetsFor } from '../utils/payments';

// Phase 7 (E7), tips and gifting during a live stream.
//
// Viewers send a tip while watching: preset amounts or their own,
// with a short message. The tip feed shows who tipped and what they
// said, and the totals per stream are shown at the top. Money moves
// only through the payment abstraction, and no provider is connected,
// so every tip is recorded as 'pledged', never 'paid', the totals
// are labelled pledged, and the panel says so in plain words: the
// streamer has been promised the money, nobody has sent it yet.
interface Props {
  meetingId: string;
  tipperName?: string;
  currency?: string;
}

export const TipPanel: React.FC<Props> = ({ meetingId, tipperName = '', currency = 'RWF' }) => {
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [tips, setTips] = useState<any[]>([]);
  const [totals, setTotals] = useState<Record<string, { pledgedCents: number; paidCents: number; count: number }>>({});
  const [paymentsConnected, setPaymentsConnected] = useState(false);
  const [tipCurrency, setTipCurrency] = useState(currency);
  const [amount, setAmount] = useState<number | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [name, setName] = useState(tipperName);
  const [message, setMessage] = useState('');
  const [method, setMethod] = useState('mobile_money');
  const [sending, setSending] = useState(false);
  const [sendNote, setSendNote] = useState<string | null>(null);

  const load = async () => {
    const result: any = await giinApi.getStreamTips(meetingId);
    setLoading(false);
    if (result?.ok) {
      setTips(result.tips || []);
      setTotals(result.totals || {});
      setPaymentsConnected(!!result.paymentsConnected);
      setNote(null);
    } else {
      setNote(result?.message || t('pay.could_not_load'));
    }
  };

  useEffect(() => {
    void load();
    const id = setInterval(() => { void load(); }, 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const presets = tipPresetsFor(tipCurrency);
  const chosenAmount = customAmount.trim() !== '' ? Math.floor(Number(customAmount) || 0) : (amount ?? 0);

  const handleSend = async () => {
    if (!chosenAmount || chosenAmount <= 0) {
      setSendNote(t('pay.choose_tip_amount'));
      return;
    }
    setSending(true);
    const result: any = await giinApi.sendStreamTip(meetingId, {
      tipperName: name.trim() || 'Anonymous',
      amountCents: chosenAmount,
      currency: tipCurrency,
      paymentMethod: method,
      message: message.trim(),
    });
    setSending(false);
    if (result?.ok) {
      setSendNote(result.message || t('pay.tip_recorded'));
      setAmount(null);
      setCustomAmount('');
      setMessage('');
      void load();
    } else {
      setSendNote(result?.message || t('pay.could_not_send_tip'));
    }
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: '#B6C2D6', margin: 0 }}>{t('common.loading')}</p>;
  }

  const totalEntries = Object.entries(totals);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }} aria-label={t('pay.tips')}>
      <h4 style={{ fontSize: '0.95rem', fontWeight: 800, margin: 0, color: '#FFFFFF' }}>{t('pay.tips')}</h4>
      <p style={{ fontSize: '0.8rem', color: '#B6C2D6', margin: 0 }}>
        {paymentsConnected ? t('pay.payments_live_note') : t('pay.tips_not_live_note')}
      </p>
      {note && <p role="status" style={{ fontSize: '0.8rem', color: '#B6C2D6', margin: 0 }}>{note}</p>}

      <div aria-live="polite">
        {totalEntries.length === 0 ? (
          <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('pay.no_tips_yet')}</p>
        ) : (
          totalEntries.map(([code, total]) => (
            <p key={code} style={{ fontSize: '0.85rem', margin: 0 }}>
              <strong>
                {total.paidCents > 0
                  ? t('pay.tips_total_paid', { v1: formatMoney(total.paidCents, code), v2: total.count })
                  : t('pay.tips_total_pledged', { v1: formatMoney(total.pledgedCents, code), v2: total.count })}
              </strong>
            </p>
          ))
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label={t('pay.tip_amount')}>
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            className="premium-btn premium-btn-primary"
            style={{
              padding: '0.4rem 0.8rem',
              fontSize: '0.8rem',
              outline: amount === preset && customAmount.trim() === '' ? '2px solid var(--color-accent)' : '1px solid #3B4A6B', backgroundColor: amount === preset && customAmount.trim() === '' ? 'rgba(250,189,2,0.22)' : '#16213A', color: amount === preset && customAmount.trim() === '' ? '#FDE68A' : '#F1F5F9', fontWeight: 800,
              outlineOffset: '2px',
            }}
            aria-pressed={amount === preset && customAmount.trim() === ''}
            onClick={() => { setAmount(preset); setCustomAmount(''); }}
          >
            {formatMoney(preset, tipCurrency)}
          </button>
        ))}
        <input
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={customAmount}
          onChange={(e) => { setCustomAmount(e.target.value); setAmount(null); }}
          placeholder={t('pay.other_amount')}
          aria-label={t('pay.other_amount')}
          style={{ width: '130px', padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid #3B4A6B', backgroundColor: '#16213A', color: '#F1F5F9', fontSize: '0.85rem' }}
        />
        <select
          value={tipCurrency}
          onChange={(e) => setTipCurrency(e.target.value)}
          aria-label={t('pay.currency')}
          style={{ padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid #3B4A6B', backgroundColor: '#16213A', color: '#F1F5F9', fontSize: '0.85rem' }}
        >
          {PAYMENT_CURRENCIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('pay.your_name_optional')}
          aria-label={t('pay.your_name_optional')}
          style={{ flex: '1 1 120px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid #3B4A6B', backgroundColor: '#16213A', color: '#F1F5F9', fontSize: '0.85rem' }}
        />
        <input
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t('pay.tip_message_optional')}
          aria-label={t('pay.tip_message_optional')}
          maxLength={200}
          style={{ flex: '2 1 180px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid #3B4A6B', backgroundColor: '#16213A', color: '#F1F5F9', fontSize: '0.85rem' }}
        />
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          aria-label={t('pay.how_would_you_like_to_pay')}
          style={{ padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid #3B4A6B', backgroundColor: '#16213A', color: '#F1F5F9', fontSize: '0.85rem' }}
        >
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>{t(m.labelKey)}</option>
          ))}
        </select>
        <button
          type="button"
          className="premium-btn premium-btn-accent"
          style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
          disabled={sending}
          onClick={() => void handleSend()}
        >
          {sending ? t('common.loading') : t('pay.send_tip')}
        </button>
      </div>
      {sendNote && <p role="status" style={{ fontSize: '0.8rem', color: '#B6C2D6', margin: 0 }}>{sendNote}</p>}

      <h5 style={{ fontSize: '0.85rem', fontWeight: 800, margin: '0.5rem 0 0', color: '#FFFFFF' }}>{t('pay.tip_feed')}</h5>
      {tips.length === 0 ? (
        <p style={{ fontSize: '0.8rem', color: '#B6C2D6', margin: 0 }}>{t('pay.no_tips_yet')}</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '260px', overflowY: 'auto' }}>
          {tips.map((tip) => (
            <li key={tip.id} style={{ fontSize: '0.85rem', borderLeft: '2px solid var(--color-accent)', paddingLeft: '0.6rem' }}>
              <strong>{tip.tipperName}</strong>{' · '}{formatMoney(tip.amountCents, tip.currency)}
              {' · '}{tip.status === 'paid' ? t('pay.status_paid') : t('pay.status_pledged')}
              {tip.message ? <div style={{ color: '#B6C2D6' }}>{tip.message}</div> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
