// Parity Wave E (New 37), payout dashboard for hosts.
//
// GET  (Authorization: Bearer)
//   What the host earned, split by source (paid meetings, ticketed
//   events, tips, creator subscriptions), the amount available to
//   pay out, and the payout history. Sign-in is required (401 without
//   it). Every total is labelled pledged or reserved until a provider
//   verifies it, because no payment provider is connected. Until
//   giinmeet_parity_wallet.sql runs, answers NOT_CONFIGURED and the
//   panel falls back to its on-device copy honestly.
// POST { action: 'request-payout', accessToken, amountCents,
//   currency, destination, destinationDetail }
//   Records a payout request. It does not move money: with no
//   provider connected there is nothing to send, and the receipt says
//   the payout arrives only once a provider is connected.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  jsonWithSecurity,
  readJsonBody,
} from '../_lib/security';
import { getPaymentProvider } from '../../../src/utils/payments';
import { bearerToken } from '../_lib/bearer';

const TABLE_MISSING =
  'Payouts need the database setup first (run giinmeet_parity_wallet.sql). Until then payout requests are kept on this device only.';
const NOT_CONNECTED_MESSAGE =
  'Payouts are not live yet. No payment provider is connected, so no money can be sent. This request is recorded, and the payout will arrive only once a provider is connected.';

const DESTINATIONS = ['mobile_money', 'card', 'bank_transfer', 'other'];

function newReference(): string {
  const year = new Date().getFullYear();
  return `GM-PAY-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function toRequest(row: any) {
  return {
    id: row.id,
    amountCents: row.amount_cents || 0,
    currency: row.currency || 'RWF',
    destination: row.destination || 'mobile_money',
    destinationDetail: row.destination_detail || '',
    status: row.status || 'requested',
    reference: row.reference || '',
    createdAt: row.created_at || null,
  };
}

async function sumColumn(admin: any, table: string, meetingIds: string[], statusValues: string[]): Promise<Record<string, number>> {
  const totals: Record<string, number> = {};
  if (meetingIds.length === 0) return totals;
  try {
    const { data, error } = await admin
      .from(table)
      .select('amount_cents, currency, status')
      .in('meeting_id', meetingIds);
    if (error || !data) return totals;
    (data as any[]).forEach((row) => {
      if (!statusValues.includes(row.status)) return;
      totals[row.currency || 'RWF'] = (totals[row.currency || 'RWF'] || 0) + (row.amount_cents || 0);
    });
  } catch (e) {
    // A missing Phase 7 table means that source simply has no
    // earnings yet; the other sources still report.
  }
  return totals;
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'payouts', 60, 60 * 1000);
    if (limited) return limited;
    const accessToken = bearerToken(req) || undefined;
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, accessToken);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to see your payouts.', 401);
    }
    let history: any[] = [];
    try {
      const { data, error } = await admin
        .from('payout_requests')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      history = (data || []).map(toRequest);
    } catch (e) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, configured: false });
    }
    // Meetings this user hosts (admin_id is the host, see
    // app/api/_lib/meetingAccess.ts), then the Phase 7 earnings on
    // those meetings. Each source is read on its own so a missing
    // Phase 7 table only empties that source.
    let meetingIds: string[] = [];
    try {
      const { data } = await admin.from('meetings').select('id').eq('admin_id', user.id);
      meetingIds = ((data as any[]) || []).map((row) => row.id).filter(Boolean);
    } catch (e) {
      meetingIds = [];
    }
    const paidMeetings = await sumColumn(admin, 'meeting_payments', meetingIds, ['reserved', 'paid']);
    const tickets = await sumColumn(admin, 'event_registrations', meetingIds, ['reserved', 'paid', 'checked_in']);
    const tips = await sumColumn(admin, 'stream_tips', meetingIds, ['pledged', 'paid']);
    let subscriptions: Record<string, number> = {};
    try {
      const { data, error } = await admin
        .from('creator_subscriptions')
        .select('amount_cents, currency, status')
        .eq('creator_user_id', user.id);
      if (!error && data) {
        (data as any[]).forEach((row) => {
          if (row.status === 'cancelled') return;
          subscriptions[row.currency || 'RWF'] = (subscriptions[row.currency || 'RWF'] || 0) + (row.amount_cents || 0);
        });
      }
    } catch (e) {
      subscriptions = {};
    }
    const currency = 'RWF';
    const requestedCents = history
      .filter((h) => h.status === 'requested' && h.currency === currency)
      .reduce((sum, h) => sum + h.amountCents, 0);
    const availableCents = Math.max(
      0,
      (paidMeetings[currency] || 0) + (tickets[currency] || 0) + (tips[currency] || 0) + (subscriptions[currency] || 0) - requestedCents,
    );
    return jsonWithSecurity({
      ok: true,
      configured: true,
      paymentsConnected: getPaymentProvider().connected,
      currency,
      earned: { paidMeetings, tickets, tips, subscriptions },
      availableCents,
      requestedCents,
      history,
      message: NOT_CONNECTED_MESSAGE,
    });
  } catch (err) {
    return internalError('Payouts API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'payouts', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to request a payout.', 401);
    }
    if (String(body.action || '') !== 'request-payout') {
      return errorWithSecurity('BAD_REQUEST', 'Unknown payout action.', 400);
    }
    const amountCents = Math.floor(Number(body.amountCents ?? 0));
    const currency = String(body.currency || 'RWF').toUpperCase().slice(0, 3);
    const destination = String(body.destination || 'mobile_money');
    const destinationDetail = cleanText(body.destinationDetail, 120);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      return errorWithSecurity('BAD_REQUEST', 'Enter an amount above zero.', 400);
    }
    if (!DESTINATIONS.includes(destination)) {
      return errorWithSecurity('BAD_REQUEST', 'Choose where the payout goes: Mobile Money, card, bank transfer, or another method.', 400);
    }
    const reference = newReference();
    try {
      const { data, error } = await admin
        .from('payout_requests')
        .insert({
          user_id: user.id,
          amount_cents: amountCents,
          currency,
          destination,
          destination_detail: destinationDetail,
          status: 'requested',
          reference,
        })
        .select('*')
        .maybeSingle();
      if (error || !data) throw error || new Error('insert failed');
      return jsonWithSecurity({ ok: true, request: toRequest(data), reference, message: NOT_CONNECTED_MESSAGE });
    } catch (e) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
  } catch (err) {
    return internalError('Payouts API', err);
  }
}
