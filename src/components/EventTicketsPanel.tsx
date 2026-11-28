import React, { useEffect, useState } from 'react';
import { giinApi } from '../supabaseClient';
import { t } from '../i18n';
import { formatMoney, PAYMENT_CURRENCIES, PAYMENT_METHODS } from '../utils/payments';

// Phase 7 (E6), ticketed events with registration.
//
// The host adds ticket types (name, price, quantity) to an event,
// guests register with a name and email, and the host checks people
// in at the door from the list here. A registration is 'reserved'
// until a payment provider verifies it, so until a provider is
// connected no ticket is ever shown as paid and no ticket can be
// checked in on a paid type: the panel says so in plain words.
// Free tickets can be checked in. The meeting link is the ticket:
// it is sent on payment, which today means the host shares it with
// registered guests by hand.
interface Props {
  meetingId: string;
  isHost: boolean;
  guestName?: string;
  guestEmail?: string;
}

export const EventTicketsPanel: React.FC<Props> = ({ meetingId, isHost, guestName = '', guestEmail = '' }) => {
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [data, setData] = useState<any | null>(null);
  const [typeName, setTypeName] = useState('');
  const [typePrice, setTypePrice] = useState('');
  const [typeCurrency, setTypeCurrency] = useState('RWF');
  const [typeQuantity, setTypeQuantity] = useState('');
  const [creating, setCreating] = useState(false);
  const [selectedType, setSelectedType] = useState('');
  const [regName, setRegName] = useState(guestName);
  const [regEmail, setRegEmail] = useState(guestEmail);
  const [regQuantity, setRegQuantity] = useState(1);
  const [regMethod, setRegMethod] = useState('mobile_money');
  const [registering, setRegistering] = useState(false);
  const [regNote, setRegNote] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState('');

  const load = async () => {
    setLoading(true);
    const result: any = await giinApi.getEventTickets(meetingId);
    setLoading(false);
    if (result?.ok) {
      setData(result);
      setNote(null);
      if (!selectedType && result.ticketTypes?.length) setSelectedType(result.ticketTypes[0].id);
    } else {
      setNote(result?.message || t('pay.could_not_load'));
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const handleCreateType = async () => {
    const price = Math.floor(Number(typePrice || 0));
    if (!Number.isFinite(price) || price < 0) {
      setNote(t('pay.price_must_be_zero_or_more'));
      return;
    }
    setCreating(true);
    const result: any = await giinApi.createTicketType(meetingId, {
      name: typeName.trim() || 'General',
      priceCents: price,
      currency: typeCurrency,
      quantityTotal: typeQuantity.trim() === '' ? null : Math.floor(Number(typeQuantity)),
    });
    setCreating(false);
    if (result?.ok) {
      setNote(t('pay.ticket_type_added'));
      setTypeName('');
      setTypePrice('');
      setTypeQuantity('');
      void load();
    } else {
      setNote(result?.message || t('pay.could_not_add_ticket_type'));
    }
  };

  const handleRegister = async () => {
    if (!selectedType) {
      setRegNote(t('pay.choose_ticket_type_first'));
      return;
    }
    if (!regEmail.trim()) {
      setRegNote(t('pay.email_needed'));
      return;
    }
    setRegistering(true);
    const result: any = await giinApi.registerForEvent(meetingId, {
      ticketTypeId: selectedType,
      registrantName: regName.trim() || 'Guest',
      registrantEmail: regEmail.trim(),
      quantity: regQuantity,
      paymentMethod: regMethod,
    });
    setRegistering(false);
    if (result?.ok) {
      setRegNote(result.message || t('pay.registered'));
      void load();
    } else {
      setRegNote(result?.message || t('pay.could_not_register'));
    }
  };

  const handleCheckIn = async (registrationId: string) => {
    setCheckingIn(registrationId);
    const result: any = await giinApi.checkInRegistration(meetingId, registrationId);
    setCheckingIn('');
    if (result?.ok) {
      setNote(t('pay.checked_in'));
      void load();
    } else {
      setNote(result?.message || t('pay.could_not_check_in'));
    }
  };

  if (loading) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('common.loading')}</p>;
  }
  if (!data) {
    return <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note || t('pay.could_not_load')}</p>;
  }

  const types: any[] = data.ticketTypes || [];
  const registrations: any[] = data.registrations || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }} aria-label={t('pay.ticketed_event')}>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
        {data.paymentsConnected ? t('pay.payments_live_note') : t('pay.not_live_note')}
      </p>
      {note && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{note}</p>}

      <h5 style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0.5rem 0 0' }}>{t('pay.ticket_types')}</h5>
      {types.length === 0 ? (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('pay.no_ticket_types_yet')}</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {types.map((ty) => (
            <li key={ty.id}>
              {ty.name} · {ty.priceCents > 0 ? formatMoney(ty.priceCents, ty.currency) : t('pay.free')}
              {ty.quantityTotal != null ? ` · ${t('pay.tickets_left', { v1: ty.left ?? 0, v2: ty.quantityTotal })}` : ` · ${t('pay.unlimited')}`}
            </li>
          ))}
        </ul>
      )}

      {isHost && (
        <>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              value={typeName}
              onChange={(e) => setTypeName(e.target.value)}
              placeholder={t('pay.ticket_name')}
              aria-label={t('pay.ticket_name')}
              style={{ flex: '1 1 120px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <input
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={typePrice}
              onChange={(e) => setTypePrice(e.target.value)}
              placeholder="0"
              aria-label={t('pay.price_in_minor_units')}
              style={{ width: '100px', padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <select
              value={typeCurrency}
              onChange={(e) => setTypeCurrency(e.target.value)}
              aria-label={t('pay.currency')}
              style={{ padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            >
              {PAYMENT_CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={typeQuantity}
              onChange={(e) => setTypeQuantity(e.target.value)}
              placeholder={t('pay.quantity_unlimited')}
              aria-label={t('pay.quantity_unlimited')}
              style={{ width: '110px', padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <button
              type="button"
              className="premium-btn premium-btn-primary"
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
              disabled={creating}
              onClick={() => void handleCreateType()}
            >
              {creating ? t('common.loading') : t('pay.add_ticket_type')}
            </button>
          </div>
        </>
      )}

      {types.length > 0 && (
        <>
          <h5 style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0.5rem 0 0' }}>{t('pay.register_for_event')}</h5>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              aria-label={t('pay.ticket_type')}
              style={{ flex: '1 1 160px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            >
              {types.map((ty) => (
                <option key={ty.id} value={ty.id}>
                  {ty.name} · {ty.priceCents > 0 ? formatMoney(ty.priceCents, ty.currency) : t('pay.free')}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder={t('pay.name')}
              aria-label={t('pay.name')}
              style={{ flex: '1 1 120px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <input
              type="email"
              value={regEmail}
              onChange={(e) => setRegEmail(e.target.value)}
              placeholder={t('pay.email')}
              aria-label={t('pay.email')}
              style={{ flex: '1 1 160px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <label htmlFor={`pay-qty-${meetingId}`} style={{ fontSize: '0.8rem', fontWeight: 700 }}>{t('pay.quantity')}</label>
            <input
              id={`pay-qty-${meetingId}`}
              type="number"
              min={1}
              max={10}
              step={1}
              value={regQuantity}
              onChange={(e) => setRegQuantity(Math.floor(Number(e.target.value) || 1))}
              aria-label={t('pay.quantity')}
              style={{ width: '70px', padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            />
            <select
              value={regMethod}
              onChange={(e) => setRegMethod(e.target.value)}
              aria-label={t('pay.how_would_you_like_to_pay')}
              style={{ padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>{t(m.labelKey)}</option>
              ))}
            </select>
            <button
              type="button"
              className="premium-btn premium-btn-primary"
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
              disabled={registering}
              onClick={() => void handleRegister()}
            >
              {registering ? t('common.loading') : t('pay.register')}
            </button>
          </div>
          {regNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{regNote}</p>}
        </>
      )}

      {isHost && (
        <>
          <h5 style={{ fontSize: '0.85rem', fontWeight: 700, margin: '0.5rem 0 0' }}>
            {t('pay.check_in_list', { v1: data.checkedInCount || 0, v2: registrations.length })}
          </h5>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
            {t('pay.check_in_counts', { v1: data.paidCount || 0, v2: data.reservedCount || 0 })}
          </p>
          {registrations.length === 0 ? (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('pay.no_registrations_yet')}</p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {registrations.map((r) => (
                <li key={r.id} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>
                    {r.registrantName || r.registrantEmail} ({r.registrantEmail}) · {r.quantity} · {r.amountCents > 0 ? formatMoney(r.amountCents, r.currency) : t('pay.free')} · {t(`pay.status_${r.status}`)}
                  </span>
                  {r.status !== 'checked_in' && r.status !== 'cancelled' && (
                    <button
                      type="button"
                      className="premium-btn premium-btn-primary"
                      style={{ padding: '0.3rem 0.7rem', fontSize: '0.8rem' }}
                      disabled={checkingIn === r.id}
                      onClick={() => void handleCheckIn(r.id)}
                    >
                      {checkingIn === r.id ? t('common.loading') : t('pay.check_in')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};
