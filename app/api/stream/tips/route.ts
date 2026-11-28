// Phase 7 (E7), tips and gifting during a live stream.
//
// GET ?meetingId=...&accessToken=...
//   The tip feed for the room and the totals. Anyone in the meeting
//   may read it; a guest reads it with the meeting link alone.
// POST { meetingId, accessToken, tipperName, amountCents, currency,
//   paymentMethod, message }
//   Records one tip. No provider is connected, so the tip is stored
//   'pledged', never 'paid', and the totals are labelled pledged:
//   the streamer has been promised the money, nobody has sent it
//   yet, and the interface says so. A tip is only a tip above zero,
//   the message is capped at 200 characters, and the name defaults
//   to Anonymous.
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
import { getPaymentProvider, tipPresetsFor } from '../../../../src/utils/payments';

const TABLE_MISSING =
  'Tips need the Phase 7 database setup first (run giinmeet_phase7_payments.sql).';

const NOT_CONNECTED_MESSAGE =
  'Thank you. Your tip is recorded as pledged, not paid: no payment provider is connected yet, so no money has moved. The streamer will receive it once a provider is connected.';

function toTip(row: any) {
  return {
    id: row.id,
    tipperName: row.tipper_name || 'Anonymous',
    amountCents: row.amount_cents || 0,
    currency: row.currency || 'RWF',
    paymentMethod: row.payment_method || 'other',
    message: row.message || '',
    status: row.status || 'pledged',
    createdAt: row.created_at || null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'stream-tips', 60, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    let tips: any[] = [];
    try {
      const { data, error } = await admin
        .from('stream_tips')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      tips = (data || []).map(toTip);
    } catch (e) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, tips: [], totals: null });
    }
    const byCurrency: Record<string, { pledgedCents: number; paidCents: number; count: number }> = {};
    tips.forEach((tip) => {
      const entry = byCurrency[tip.currency] || { pledgedCents: 0, paidCents: 0, count: 0 };
      entry.count += 1;
      if (tip.status === 'paid') entry.paidCents += tip.amountCents;
      else if (tip.status === 'pledged') entry.pledgedCents += tip.amountCents;
      byCurrency[tip.currency] = entry;
    });
    return jsonWithSecurity({
      ok: true,
      paymentsConnected: getPaymentProvider().connected,
      tips,
      totals: byCurrency,
      presets: tipPresetsFor(tips[0]?.currency || 'RWF'),
    });
  } catch (err) {
    return internalError('Stream Tips API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'stream-tips', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const amountCents = Math.floor(Number(body.amountCents ?? 0));
    const currency = String(body.currency || 'RWF').toUpperCase().slice(0, 3);
    const paymentMethod = String(body.paymentMethod || 'other');
    const tipperName = cleanText(String(body.tipperName || ''), 80) || 'Anonymous';
    const message = cleanText(String(body.message || ''), 200);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      return errorWithSecurity('BAD_REQUEST', 'Choose a tip amount above zero.', 400);
    }
    if (!['mobile_money', 'card', 'bank_transfer', 'other'].includes(paymentMethod)) {
      return errorWithSecurity('BAD_REQUEST', 'Choose how you would like to pay: Mobile Money, card, bank transfer, or another method.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = body.accessToken ? await getCaller(admin, body.accessToken as string | undefined) : null;
    const { data, error } = await admin
      .from('stream_tips')
      .insert({
        meeting_id: meetingId,
        tipper_user_id: user?.id || null,
        tipper_name: tipperName,
        amount_cents: amountCents,
        currency,
        payment_method: paymentMethod,
        message,
        status: 'pledged',
        provider: getPaymentProvider().id,
      })
      .select('*')
      .maybeSingle();
    if (error || !data) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    return jsonWithSecurity({ ok: true, tip: toTip(data), message: NOT_CONNECTED_MESSAGE });
  } catch (err) {
    return internalError('Stream Tips API', err);
  }
}
