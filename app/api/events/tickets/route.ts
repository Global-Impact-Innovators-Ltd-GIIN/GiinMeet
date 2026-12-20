// Phase 7 (E6), ticketed events with registration.
//
// An event is a meeting: the ticket types belong to the meeting, and
// the meeting link is the ticket, sent on payment. Until a provider
// is connected no ticket can be paid for, so a registration is stored
// 'reserved' and the interface says so in plain words; the host
// still sees who registered, and checks people in at the door.
//
// GET ?meetingId=...
//   Public ticket list (name, price, how many are left) for anyone
//   with the link; the registration list is host only.
// POST { action, meetingId, accessToken, ... }
//   create-type { name, priceCents, currency, quantityTotal }
//     Host only. Adds a ticket type. quantityTotal empty means
//     unlimited.
//   register    { ticketTypeId, registrantName, registrantEmail,
//     quantity, paymentMethod }  Anyone with the link. Records a
//     reservation, never a sale, until a provider verifies payment.
//     A sold-out type refuses new registrations honestly.
//   check-in    { registrationId }  Host only. Marks one
//     registration 'checked_in' at the door, with the time.
//   cancel      { registrationId }  Host only, or the registrant
//     (same email, signed in). Marks a registration 'cancelled'.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';
import { isHost } from '../../_lib/meetingAccess';
import { getPaymentProvider } from '../../../../src/utils/payments';
import { bearerToken } from '../../_lib/bearer';

const TABLE_MISSING =
  'Ticketed events need the Phase 7 database setup first (run giinmeet_phase7_payments.sql).';

const NOT_CONNECTED_MESSAGE =
  'Payments are not live yet. No payment provider is connected, so this ticket is reserved, not paid. The host will share payment details once a provider is connected.';

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function toType(row: any, sold: number) {
  return {
    id: row.id,
    name: row.name || 'General',
    priceCents: row.price_cents || 0,
    currency: row.currency || 'RWF',
    quantityTotal: row.quantity_total ?? null,
    sold,
    left: row.quantity_total == null ? null : Math.max(0, row.quantity_total - sold),
    createdAt: row.created_at || null,
  };
}

function toRegistration(row: any) {
  return {
    id: row.id,
    ticketTypeId: row.ticket_type_id || null,
    registrantName: row.registrant_name || '',
    registrantEmail: row.registrant_email || '',
    quantity: row.quantity || 1,
    amountCents: row.amount_cents || 0,
    currency: row.currency || 'RWF',
    paymentMethod: row.payment_method || 'other',
    status: row.status || 'reserved',
    checkedInAt: row.checked_in_at || null,
    createdAt: row.created_at || null,
  };
}

async function soldCounts(admin: any, meetingId: string): Promise<Record<string, number>> {
  try {
    const { data } = await admin
      .from('event_registrations')
      .select('ticket_type_id, quantity')
      .eq('meeting_id', meetingId)
      .in('status', ['paid', 'checked_in']);
    const counts: Record<string, number> = {};
    (data || []).forEach((r: any) => {
      if (r.ticket_type_id) counts[r.ticket_type_id] = (counts[r.ticket_type_id] || 0) + (r.quantity || 1);
    });
    return counts;
  } catch (e) {
    return {};
  }
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'events-tickets', 60, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    const accessToken = bearerToken(req) || undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    let types: any[] = [];
    try {
      const { data, error } = await admin
        .from('event_ticket_types')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      const sold = await soldCounts(admin, meetingId);
      types = (data || []).map((row: any) => toType(row, sold[row.id] || 0));
    } catch (e) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, ticketTypes: [], registrations: [] });
    }
    const user = accessToken ? await getCaller(admin, accessToken) : null;
    const host = user ? await isHost(admin, meetingId, user.id) : false;
    let registrations: any[] = [];
    let checkedInCount = 0;
    let paidCount = 0;
    let reservedCount = 0;
    if (host) {
      const { data } = await admin
        .from('event_registrations')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: false });
      registrations = (data || []).map(toRegistration);
      checkedInCount = registrations.filter((r) => r.status === 'checked_in').length;
      paidCount = registrations.filter((r) => r.status === 'paid').length;
      reservedCount = registrations.filter((r) => r.status === 'reserved').length;
    }
    return jsonWithSecurity({
      ok: true,
      paymentsConnected: getPaymentProvider().connected,
      ticketTypes: types,
      registrations: host ? registrations : undefined,
      isHost: host,
      checkedInCount,
      paidCount,
      reservedCount,
    });
  } catch (err) {
    return internalError('Event Tickets API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'events-tickets', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const action = body.action as string | undefined;
    const meetingId = body.meetingId as string | undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = body.accessToken ? await getCaller(admin, body.accessToken as string | undefined) : null;

    if (action === 'create-type') {
      if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to add a ticket type.', 401);
      if (!(await isHost(admin, meetingId, user.id))) {
        return errorWithSecurity('FORBIDDEN', 'Only the event host can add ticket types.', 403);
      }
      const name = cleanText(String(body.name || ''), 120) || 'General';
      const priceCents = Math.floor(Number(body.priceCents ?? 0));
      const currency = String(body.currency || 'RWF').toUpperCase().slice(0, 3);
      const quantityTotal = body.quantityTotal === null || body.quantityTotal === undefined || body.quantityTotal === ''
        ? null
        : Math.floor(Number(body.quantityTotal));
      if (!Number.isFinite(priceCents) || priceCents < 0) {
        return errorWithSecurity('BAD_REQUEST', 'The ticket price must be a whole amount of zero or more.', 400);
      }
      if (quantityTotal !== null && (!Number.isFinite(quantityTotal) || quantityTotal <= 0)) {
        return errorWithSecurity('BAD_REQUEST', 'The ticket quantity must be a whole number above zero, or left empty for unlimited.', 400);
      }
      const { data, error } = await admin
        .from('event_ticket_types')
        .insert({ meeting_id: meetingId, name, price_cents: priceCents, currency, quantity_total: quantityTotal })
        .select('*')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, ticketType: toType(data, 0) });
    }

    if (action === 'register') {
      const ticketTypeId = body.ticketTypeId as string | undefined;
      if (!isUuid(ticketTypeId)) {
        return errorWithSecurity('BAD_REQUEST', 'Choose a ticket type first.', 400);
      }
      const registrantName = cleanText(String(body.registrantName || ''), 120) || 'Guest';
      const registrantEmail = String(body.registrantEmail || '').trim().toLowerCase();
      const quantity = Math.floor(Number(body.quantity ?? 1));
      const paymentMethod = String(body.paymentMethod || 'other');
      if (!isEmail(registrantEmail)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid email address is needed so the host can send the meeting link.', 400);
      }
      if (!Number.isFinite(quantity) || quantity < 1 || quantity > 10) {
        return errorWithSecurity('BAD_REQUEST', 'Register for 1 to 10 tickets at a time.', 400);
      }
      if (!['mobile_money', 'card', 'bank_transfer', 'other'].includes(paymentMethod)) {
        return errorWithSecurity('BAD_REQUEST', 'Choose how you would like to pay: Mobile Money, card, bank transfer, or another method.', 400);
      }
      const { data: type, error: typeError } = await admin
        .from('event_ticket_types')
        .select('*')
        .eq('id', ticketTypeId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (typeError || !type) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      const sold = await soldCounts(admin, meetingId);
      const soldForType = sold[ticketTypeId] || 0;
      if ((type as any).quantity_total != null && soldForType + quantity > (type as any).quantity_total) {
        return jsonWithSecurity({ ok: false, reason: 'SOLD_OUT', message: 'There are not enough tickets left of this type for that many people.' });
      }
      const priceCents = (type as any).price_cents || 0;
      const { data, error } = await admin
        .from('event_registrations')
        .insert({
          meeting_id: meetingId,
          ticket_type_id: ticketTypeId,
          registrant_user_id: user?.id || null,
          registrant_name: registrantName,
          registrant_email: registrantEmail,
          quantity,
          amount_cents: priceCents * quantity,
          currency: (type as any).currency || 'RWF',
          payment_method: paymentMethod,
          status: 'reserved',
        })
        .select('*')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({
        ok: true,
        registration: toRegistration(data),
        message: priceCents > 0 ? NOT_CONNECTED_MESSAGE : 'Registered. This ticket is free, so no payment is needed.',
      });
    }

    if (action === 'check-in') {
      if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to check people in.', 401);
      if (!(await isHost(admin, meetingId, user.id))) {
        return errorWithSecurity('FORBIDDEN', 'Only the event host can check people in.', 403);
      }
      const registrationId = body.registrationId as string | undefined;
      if (!isUuid(registrationId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid registration is required.', 400);
      }
      const { data: row } = await admin
        .from('event_registrations')
        .select('id, status, amount_cents')
        .eq('id', registrationId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!row) {
        return errorWithSecurity('BAD_REQUEST', 'That registration was not found for this event.', 400);
      }
      if ((row as any).status === 'cancelled') {
        return jsonWithSecurity({ ok: false, reason: 'CANCELLED', message: 'This registration was cancelled, so it cannot be checked in.' });
      }
      if ((row as any).status === 'reserved' && ((row as any).amount_cents || 0) > 0) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_PAID', message: 'This ticket is still reserved, awaiting payment, so it cannot be checked in yet. Mark it paid only once a provider verifies the payment.' });
      }
      const { data, error } = await admin
        .from('event_registrations')
        .update({ status: 'checked_in', checked_in_at: new Date().toISOString() })
        .eq('id', registrationId)
        .select('*')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, registration: toRegistration(data) });
    }

    if (action === 'cancel') {
      const registrationId = body.registrationId as string | undefined;
      if (!isUuid(registrationId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid registration is required.', 400);
      }
      const { data: row } = await admin
        .from('event_registrations')
        .select('id, status, registrant_email, registrant_user_id')
        .eq('id', registrationId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!row) {
        return errorWithSecurity('BAD_REQUEST', 'That registration was not found for this event.', 400);
      }
      const host = user ? await isHost(admin, meetingId, user.id) : false;
      const own = user && ((row as any).registrant_user_id === user.id || (user.email && (row as any).registrant_email === user.email.toLowerCase()));
      if (!host && !own) {
        return errorWithSecurity('FORBIDDEN', 'Only the host or the person who registered can cancel a registration.', 403);
      }
      const { data, error } = await admin
        .from('event_registrations')
        .update({ status: 'cancelled' })
        .eq('id', registrationId)
        .select('*')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, registration: toRegistration(data) });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (err) {
    return internalError('Event Tickets API', err);
  }
}
