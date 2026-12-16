// Phase 7 (E5), paid meetings and classes.
//
// GET ?meetingId=...
//   Anyone with the meeting link may read the price (a guest must see
//   it before joining); the paid attendee list is host only. Returns
//   the price, the currency, whether the meeting is paid, the
//   caller's own payment status, and the GiinMeet share setting.
// POST { action, meetingId, accessToken, ... }
//   set-price    { amountCents, currency }  Host only. Sets the price
//     on the meeting. Zero clears the price and makes it free again.
//   reserve      { payerName, payerEmail, paymentMethod }  A guest or
//     signed-in user records that they want to pay. No provider is
//     connected, so the payment is stored 'reserved', never 'paid',
//     and no money moves. The guest is told so in plain words.
//   grant-access { payerName, payerEmail }  Host only. Lets someone
//     in without payment (a complimentary seat, a speaker, a
//     scholarship place): a 'paid' row with method 'host_granted',
//     no money taken, and the host who granted it recorded.
//   refund       { paymentId }  Host only. Marks a 'paid' row
//     'refunded'. With no provider connected there is no money to
//     send back, so a refund of a host grant only removes access;
//     a real provider refund is follow-up work for when one is live.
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
import {
  getPaymentProvider,
  isPriced,
  splitPayment,
} from '../../../../src/utils/payments';
import { bearerToken } from '../../_lib/bearer';

const TABLE_MISSING =
  'Paid meetings need the Phase 7 database setup first (run giinmeet_phase7_payments.sql).';

const NOT_CONNECTED_MESSAGE =
  'Payments are not live yet. No payment provider is connected, so nothing can be charged. Your place is recorded as reserved, and the host will share payment details once a provider is connected.';

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function toPayment(row: any) {
  if (!row) return null;
  return {
    id: row.id,
    payerName: row.payer_name || '',
    payerEmail: row.payer_email || '',
    amountCents: row.amount_cents || 0,
    currency: row.currency || 'RWF',
    paymentMethod: row.payment_method || 'other',
    status: row.status || 'reserved',
    platformFeeCents: row.platform_fee_cents || 0,
    hostAmountCents: row.host_amount_cents || 0,
    createdAt: row.created_at || null,
    paidAt: row.paid_at || null,
  };
}

async function readPrice(admin: any, meetingId: string) {
  try {
    const { data, error } = await admin
      .from('meetings')
      .select('id, price_amount_cents, price_currency, is_paid')
      .eq('id', meetingId)
      .maybeSingle();
    if (error || !data) return null;
    return data;
  } catch (e) {
    return null;
  }
}

async function readFeePercent(admin: any): Promise<number> {
  try {
    const { data } = await admin
      .from('giinmeet_payment_settings')
      .select('platform_fee_percent')
      .eq('id', 1)
      .maybeSingle();
    const fee = Number((data as any)?.platform_fee_percent ?? 0);
    return Number.isFinite(fee) ? fee : 0;
  } catch (e) {
    return 0;
  }
}

async function readOwnStatus(admin: any, meetingId: string, userId: string | null, email: string, participantRowId: string | null) {
  try {
    let query = admin.from('meeting_payments').select('status').eq('meeting_id', meetingId);
    if (userId) query = query.eq('payer_user_id', userId);
    else if (participantRowId) query = query.eq('payer_participant_row_id', participantRowId);
    else if (email) query = query.eq('payer_email', email.toLowerCase());
    else return 'none';
    const { data } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();
    return (data as any)?.status || 'none';
  } catch (e) {
    return 'none';
  }
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-paid', 60, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    const accessToken = bearerToken(req) || undefined;
    const participantRowId = req.nextUrl.searchParams.get('participantRowId') || undefined;
    const email = req.nextUrl.searchParams.get('email') || '';
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const price = await readPrice(admin, meetingId);
    if (!price) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, paid: null });
    }
    const user = accessToken ? await getCaller(admin, accessToken) : null;
    const host = user ? await isHost(admin, meetingId, user.id) : false;
    const ownStatus = await readOwnStatus(admin, meetingId, user?.id || null, email, participantRowId || null);
    const provider = getPaymentProvider();
    let payments: any[] = [];
    if (host) {
      try {
        const { data } = await admin
          .from('meeting_payments')
          .select('*')
          .eq('meeting_id', meetingId)
          .order('created_at', { ascending: false });
        payments = (data || []).map(toPayment);
      } catch (e) {
        payments = [];
      }
    }
    return jsonWithSecurity({
      ok: true,
      paid: {
        isPaid: !!(price as any).is_paid && isPriced((price as any).price_amount_cents),
        amountCents: (price as any).price_amount_cents || 0,
        currency: (price as any).price_currency || 'RWF',
        platformFeePercent: await readFeePercent(admin),
        paymentsConnected: provider.connected,
        ownStatus,
        isHost: host,
        payments: host ? payments : undefined,
        paidCount: payments.filter((p) => p.status === 'paid').length,
        reservedCount: payments.filter((p) => p.status === 'reserved').length,
      },
    });
  } catch (err) {
    return internalError('Paid Meetings API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'meetings-paid', 30, 60 * 1000);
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
    const price = await readPrice(admin, meetingId);
    if (!price) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    const user = body.accessToken ? await getCaller(admin, body.accessToken as string | undefined) : null;

    if (action === 'set-price') {
      if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to set a price.', 401);
      if (!(await isHost(admin, meetingId, user.id))) {
        return errorWithSecurity('FORBIDDEN', 'Only the meeting host can set a price.', 403);
      }
      const amountCents = Math.floor(Number(body.amountCents ?? 0));
      const currency = String(body.currency || 'RWF').toUpperCase().slice(0, 3);
      if (!Number.isFinite(amountCents) || amountCents < 0) {
        return errorWithSecurity('BAD_REQUEST', 'The price must be a whole amount of zero or more.', 400);
      }
      const { error } = await admin
        .from('meetings')
        .update({ price_amount_cents: amountCents, price_currency: currency, is_paid: amountCents > 0 })
        .eq('id', meetingId);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({
        ok: true,
        paid: { isPaid: amountCents > 0, amountCents, currency },
        message: amountCents > 0
          ? 'Price set. Join is gated on payment, and payments are not live yet, so new guests cannot pay until a provider is connected.'
          : 'Price cleared. The meeting is free again.',
      });
    }

    if (action === 'reserve') {
      const payerName = cleanText(String(body.payerName || ''), 120) || 'Guest';
      const payerEmail = String(body.payerEmail || '').trim().toLowerCase();
      const paymentMethod = String(body.paymentMethod || 'other');
      if (!isEmail(payerEmail)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid email address is needed to record the reservation.', 400);
      }
      if (!['mobile_money', 'card', 'bank_transfer', 'other'].includes(paymentMethod)) {
        return errorWithSecurity('BAD_REQUEST', 'Choose how you would like to pay: Mobile Money, card, bank transfer, or another method.', 400);
      }
      if (!isPriced((price as any).price_amount_cents) || !(price as any).is_paid) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_PAID_MEETING', message: 'This meeting is free, so there is nothing to reserve.' });
      }
      const provider = getPaymentProvider();
      if (provider.connected) {
        // A connected provider would create a real checkout here and
        // return its URL. No provider is connected today, so this
        // branch cannot run until Giin picks one and the checkout
        // wiring is added in src/utils/payments.ts; until then the
        // reservation below is the honest record.
        return jsonWithSecurity({ ok: false, reason: 'CHECKOUT_NOT_WIRED', message: 'A payment provider is connected, but checkout is not wired up yet, so no payment can be taken. Your place has not been recorded.' });
      }
      const feePercent = await readFeePercent(admin);
      const split = splitPayment((price as any).price_amount_cents, feePercent);
      const participantRowId = typeof body.participantRowId === 'string' && isUuid(body.participantRowId) ? body.participantRowId : null;
      const { data, error } = await admin
        .from('meeting_payments')
        .insert({
          meeting_id: meetingId,
          payer_user_id: user?.id || null,
          payer_participant_row_id: participantRowId,
          payer_name: payerName,
          payer_email: payerEmail,
          amount_cents: (price as any).price_amount_cents,
          currency: (price as any).price_currency || 'RWF',
          payment_method: paymentMethod,
          status: 'reserved',
          provider: provider.id,
          platform_fee_cents: split.platformFeeCents,
          host_amount_cents: split.hostAmountCents,
        })
        .select('*')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, payment: toPayment(data), message: NOT_CONNECTED_MESSAGE });
    }

    if (action === 'grant-access') {
      if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to grant access.', 401);
      if (!(await isHost(admin, meetingId, user.id))) {
        return errorWithSecurity('FORBIDDEN', 'Only the meeting host can grant access.', 403);
      }
      const payerName = cleanText(String(body.payerName || ''), 120) || 'Guest';
      const payerEmail = String(body.payerEmail || '').trim().toLowerCase();
      if (!isEmail(payerEmail)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid email address is needed to grant access.', 400);
      }
      const feePercent = await readFeePercent(admin);
      const split = splitPayment((price as any).price_amount_cents || 0, feePercent);
      const { data, error } = await admin
        .from('meeting_payments')
        .insert({
          meeting_id: meetingId,
          payer_user_id: null,
          payer_name: payerName,
          payer_email: payerEmail,
          amount_cents: (price as any).price_amount_cents || 0,
          currency: (price as any).price_currency || 'RWF',
          payment_method: 'host_granted',
          status: 'paid',
          provider: 'none',
          platform_fee_cents: split.platformFeeCents,
          host_amount_cents: split.hostAmountCents,
          granted_by: user.id,
          paid_at: new Date().toISOString(),
        })
        .select('*')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, payment: toPayment(data), message: 'Access granted by the host. No money was taken.' });
    }

    if (action === 'link-participant') {
      // A guest proved a paid email in the waiting room and now holds
      // a participant row: link the paid row to that row, so the token
      // route can match it. The row id itself is the admission
      // credential, so linking grants nothing the email had not
      // already paid (or been granted) for.
      const participantRowId = body.participantRowId as string | undefined;
      const payerEmail = String(body.payerEmail || '').trim().toLowerCase();
      if (!isUuid(participantRowId) || !isEmail(payerEmail)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid participant row and email are required.', 400);
      }
      const { data: prow } = await admin
        .from('meeting_participants')
        .select('id')
        .eq('id', participantRowId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!prow) {
        return errorWithSecurity('BAD_REQUEST', 'That participant row was not found for this meeting.', 400);
      }
      const { data, error } = await admin
        .from('meeting_payments')
        .update({ payer_participant_row_id: participantRowId })
        .eq('meeting_id', meetingId)
        .eq('payer_email', payerEmail)
        .eq('status', 'paid')
        .select('*')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_PAID', message: 'No paid entry was found for that email for this meeting.' });
      }
      return jsonWithSecurity({ ok: true, payment: toPayment(data) });
    }

    if (action === 'refund') {
      if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to refund a payment.', 401);
      if (!(await isHost(admin, meetingId, user.id))) {
        return errorWithSecurity('FORBIDDEN', 'Only the meeting host can refund a payment.', 403);
      }
      const paymentId = body.paymentId as string | undefined;
      if (!isUuid(paymentId)) {
        return errorWithSecurity('BAD_REQUEST', 'A valid payment is required.', 400);
      }
      const { data: row } = await admin
        .from('meeting_payments')
        .select('id, status, payment_method')
        .eq('id', paymentId)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!row || (row as any).status !== 'paid') {
        return jsonWithSecurity({ ok: false, reason: 'NOT_PAID', message: 'Only a paid entry can be refunded. Reserved entries were never charged.' });
      }
      if ((row as any).payment_method !== 'host_granted') {
        return jsonWithSecurity({ ok: false, reason: 'PAYMENTS_NOT_CONNECTED', message: 'This payment was taken through a provider, and no provider is connected, so no money can be sent back from here. Refunds wait for a connected provider.' });
      }
      const { error } = await admin
        .from('meeting_payments')
        .update({ status: 'refunded' })
        .eq('id', paymentId);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, message: 'Host-granted access removed. No money was taken, so there was nothing to send back.' });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown action.', 400);
  } catch (err) {
    return internalError('Paid Meetings API', err);
  }
}
