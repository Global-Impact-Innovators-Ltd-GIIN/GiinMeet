import React, { useEffect, useState } from 'react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { formatMoney, PAYMENT_CURRENCIES } from '../utils/payments';

// Phase 7 (E5), paid meetings and classes.
//
// The host sets a price and a currency on a meeting; join is gated
// on a 'paid' payment row (the LiveKit token route enforces it, the
// waiting room shows the price first). The host sees the paid
// attendee list here, with reserved entries kept separate from paid
// ones, and the GiinMeet share, which is a recorded setting, a
// percentage, not money taken. Payments are NOT live: no provider
// is connected, so every panel here says so in plain words, a
// reservation is never shown as a payment, and nothing here can
// charge anyone. The host can grant free access by hand for a
// complimentary seat, recorded as such, with no money taken.
interface Props {
  meetingId: string;
  isHost: boolean;
}

export const PaidMeetingPanel: React.FC<Props> = ({ meetingId, isHost }) => {
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [paid, setPaid] = useState<any | null>(null);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('RWF');
  const [saving, setSaving] = useState(false);
  const [grantName, setGrantName] = useState('');
  const [grantEmail, setGrantEmail] = useState('');
  const [granting, setGranting] = useState(false);
  const [grantNote, setGrantNote] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const result: any = await giinApi.getPaidMeeting(meetingId);
    setLoading(false);
    if (result?.ok && result.paid) {
      setPaid(result.paid);
      setAmount(result.paid.amountCents > 0 ? String(result.paid.amountCents) : '');
      setCurrency(result.paid.currency || 'RWF');
      setNote(null);
    } else {
      setNote(result?.message || t('pay.could_not_load'));
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const handleSavePrice = async () => {
    const cents = Math.floor(Number(amount || 0));
    if (!Number.isFinite(cents) || cents < 0) {
      setNote(t('pay.price_must_be_zero_or_more'));
      return;
    }
    setSaving(true);
    const result: any = await giinApi.setMeetingPrice(meetingId, cents, currency);
    setSaving(false);
    if (result?.ok) {
      setNote(result.message || t('pay.price_saved'));
      void load();
    } else {
      setNote(result?.message || t('pay.could_not_save_price'));
    }
  };

  const handleGrant = async () => {
    if (!grantEmail.trim()) {
      setGrantNote(t('pay.email_needed'));
      return;
    }
    setGranting(true);
    const result: any = await giinApi.grantPaidAccess(meetingId, grantName.trim() || 'Guest', grantEmail.trim());
    setGranting(false);
    if (result?.ok) {
      setGrantNote(result.message || t('pay.access_granted'));
      setGrantName('');
      setGrantEmail('');
      void load();
    } else {
      setGrantNote(result?.message || t('pay.could_not_grant_access'));
    }
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('common.loading')}</p>;
  }
  if (!paid) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note || t('pay.could_not_load')}</p>;
  }

  const payments: any[] = paid.payments || [];
  const paidList = payments.filter((p) => p.status === 'paid');
  const reservedList = payments.filter((p) => p.status === 'reserved');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }} aria-label={t('pay.paid_meeting')}>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
        {paid.paymentsConnected
          ? t('pay.payments_live_note')
          : t('pay.not_live_note')}
      </p>
      {paid.isPaid ? (
        <p style={{ fontSize: '0.85rem', margin: 0 }}>
          <strong>{t('pay.price')}: {formatMoney(paid.amountCents, paid.currency)}</strong>
          {' · '}
          {t('pay.giinmeet_share', { v1: String(paid.platformFeePercent ?? 0) })}
        </p>
      ) : (
        <p style={{ fontSize: '0.85rem', margin: 0 }}>{t('pay.meeting_is_free')}</p>
      )}
      {isHost && (
        <>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <label htmlFor={`pay-price-${meetingId}`} style={{ fontSize: '0.8rem', fontWeight: 700 }}>{t('pay.price')}</label>
            <input
              id={`pay-price-${meetingId}`}
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              aria-label={t('pay.price_in_minor_units')}
              style={{ width: '120px', padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <label htmlFor={`pay-currency-${meetingId}`} style={{ fontSize: '0.8rem', fontWeight: 700 }}>{t('pay.currency')}</label>
            <select
              id={`pay-currency-${meetingId}`}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              aria-label={t('pay.currency')}
              style={{ padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            >
              {PAYMENT_CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <button
              type="button"
              className="premium-btn premium-btn-primary"
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
              disabled={saving}
              onClick={() => void handleSavePrice()}
            >
              {saving ? t('common.loading') : t('common.save')}
            </button>
          </div>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>{t('pay.price_hint')}</p>
          {note && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note}</p>}

          <h5 style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0.5rem 0 0' }}>
            {t('pay.paid_attendees', { v1: paidList.length })}
          </h5>
          {paidList.length === 0 ? (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('pay.no_paid_attendees_yet')}</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              {paidList.map((p) => (
                <li key={p.id}>
                  {p.payerName || p.payerEmail} ({p.payerEmail}) · {formatMoney(p.amountCents, p.currency)}
                  {p.paymentMethod === 'host_granted' ? ` · ${t('pay.granted_by_host')}` : ''}
                </li>
              ))}
            </ul>
          )}
          {reservedList.length > 0 && (
            <>
              <h5 style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0.5rem 0 0' }}>
                {t('pay.reserved_awaiting_payment', { v1: reservedList.length })}
              </h5>
              <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                {reservedList.map((p) => (
                  <li key={p.id}>
                    {p.payerName || p.payerEmail} ({p.payerEmail}) · {formatMoney(p.amountCents, p.currency)} · {p.paymentMethod}
                  </li>
                ))}
              </ul>
            </>
          )}

          <h5 style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0.5rem 0 0' }}>{t('pay.grant_free_access')}</h5>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>{t('pay.grant_free_access_hint')}</p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              value={grantName}
              onChange={(e) => setGrantName(e.target.value)}
              placeholder={t('pay.name')}
              aria-label={t('pay.name')}
              style={{ flex: '1 1 140px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <input
              type="email"
              value={grantEmail}
              onChange={(e) => setGrantEmail(e.target.value)}
              placeholder={t('pay.email')}
              aria-label={t('pay.email')}
              style={{ flex: '1 1 180px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <button
              type="button"
              className="premium-btn premium-btn-primary"
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
              disabled={granting}
              onClick={() => void handleGrant()}
            >
              {granting ? t('common.loading') : t('pay.grant_access')}
            </button>
          </div>
          {grantNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{grantNote}</p>}
        </>
      )}
      {!isHost && paid.isPaid && (
        <p style={{ fontSize: '0.85rem', margin: 0 }}>
          {paid.ownStatus === 'paid'
            ? t('pay.you_have_paid')
            : paid.ownStatus === 'reserved'
              ? t('pay.you_are_reserved')
              : t('pay.join_needs_payment')}
        </p>
      )}
    </div>
  );
};
