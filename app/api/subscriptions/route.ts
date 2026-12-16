// Parity Wave E (New 35), creator subscriptions.
//
// GET ?channel=...&creatorId=...
//   The tiers for a channel, the creator's subscriber list, and the
//   caller's own subscriptions. Sign-in is required (401 without
//   it). Until giinmeet_parity_wallet.sql runs, answers NOT_CONFIGURED
//   and the panel falls back to its on-device copy honestly.
// POST { action, accessToken, ... }
//   create-tier  { channelSlug, channelTitle, name, priceCents,
//     currency, perks[] }  The caller becomes the creator of the tier.
//   update-tier  { tierId, name, priceCents, currency, perks, active }
//     Creator only.
//   subscribe    { tierId, paymentMethod, subscriberName,
//     subscriberEmail }  Records a monthly subscription as
//     'reserved'. No provider is connected, so no money moves and the
//     subscriber is shown as reserved, never as paying.
//   unsubscribe  { subscriptionId }  Subscriber only. Marks the
//     subscription 'cancelled'; the creator keeps the record.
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
  'Creator subscriptions need the database setup first (run giinmeet_parity_wallet.sql). Until then subscriptions are kept on this device only.';
const NOT_CONNECTED_MESSAGE =
  'Recorded as reserved, not paid: no payment provider is connected yet, so no money has moved. The subscriber is reserved, not paying, until a provider is connected.';

function newReference(): string {
  const year = new Date().getFullYear();
  return `GM-SUB-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function toTier(row: any) {
  return {
    id: row.id,
    channelSlug: row.channel_slug || 'my-channel',
    channelTitle: row.channel_title || '',
    name: row.name || '',
    priceCents: row.price_cents || 0,
    currency: row.currency || 'RWF',
    perks: Array.isArray(row.perks) ? row.perks : [],
    active: !!row.active,
    createdAt: row.created_at || null,
  };
}

function toSubscription(row: any, tierName: string) {
  return {
    id: row.id,
    tierId: row.tier_id || '',
    tierName,
    channelSlug: row.channel_slug || 'my-channel',
    channelTitle: row.channel_title || '',
    subscriberName: row.subscriber_name || '',
    subscriberEmail: row.subscriber_email || '',
    amountCents: row.amount_cents || 0,
    currency: row.currency || 'RWF',
    paymentMethod: row.payment_method || 'other',
    status: row.status || 'reserved',
    reference: row.reference || '',
    createdAt: row.created_at || null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'subscriptions', 60, 60 * 1000);
    if (limited) return limited;
    const accessToken = bearerToken(req) || undefined;
    const channel = cleanText(req.nextUrl.searchParams.get('channel') || 'my-channel', 80) || 'my-channel';
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, accessToken);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to see creator subscriptions.', 401);
    }
    let tiers: any[] = [];
    let subscribers: any[] = [];
    let mine: any[] = [];
    try {
      const { data: tierRows, error: tierError } = await admin
        .from('subscription_tiers')
        .select('*')
        .eq('channel_slug', channel)
        .order('price_cents', { ascending: true });
      if (tierError) throw tierError;
      tiers = (tierRows || []).map(toTier);
      const tierIds = tiers.map((t) => t.id);
      if (tierIds.length > 0) {
        const { data: subRows, error: subError } = await admin
          .from('creator_subscriptions')
          .select('*')
          .in('tier_id', tierIds)
          .order('created_at', { ascending: false });
        if (subError) throw subError;
        const byId = new Map(tiers.map((t) => [t.id, t.name]));
        subscribers = (subRows || []).map((row: any) => toSubscription(row, byId.get(row.tier_id) || ''));
      }
      const { data: mineRows, error: mineError } = await admin
        .from('creator_subscriptions')
        .select('*')
        .eq('subscriber_user_id', user.id)
        .order('created_at', { ascending: false });
      if (mineError) throw mineError;
      const allTiers = new Map<string, string>();
      try {
        const { data: allTierRows } = await admin.from('subscription_tiers').select('id, name');
        ((allTierRows as any[]) || []).forEach((row: any) => allTiers.set(row.id, row.name));
      } catch (e) {
        // Tier names are best effort on the caller's own list.
      }
      mine = (mineRows || []).map((row: any) => toSubscription(row, allTiers.get(row.tier_id) || ''));
    } catch (e) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, configured: false });
    }
    return jsonWithSecurity({
      ok: true,
      configured: true,
      paymentsConnected: getPaymentProvider().connected,
      channel,
      tiers,
      subscribers,
      mySubscriptions: mine,
      message: NOT_CONNECTED_MESSAGE,
    });
  } catch (err) {
    return internalError('Subscriptions API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'subscriptions', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to manage creator subscriptions.', 401);
    }
    const action = String(body.action || '');
    if (action === 'create-tier') {
      const channelSlug = cleanText(body.channelSlug, 80) || 'my-channel';
      const channelTitle = cleanText(body.channelTitle, 120);
      const name = cleanText(body.name, 80);
      const priceCents = Math.floor(Number(body.priceCents ?? 0));
      const currency = String(body.currency || 'RWF').toUpperCase().slice(0, 3);
      const perks = Array.isArray(body.perks) ? body.perks.map((p: unknown) => cleanText(p, 120)).filter(Boolean).slice(0, 10) : [];
      if (!name) {
        return errorWithSecurity('BAD_REQUEST', 'Give the tier a name, for example Supporter or Class pass.', 400);
      }
      if (!Number.isFinite(priceCents) || priceCents < 0) {
        return errorWithSecurity('BAD_REQUEST', 'The monthly price must be zero or more.', 400);
      }
      try {
        const { data, error } = await admin
          .from('subscription_tiers')
          .insert({ creator_user_id: user.id, channel_slug: channelSlug, channel_title: channelTitle, name, price_cents: priceCents, currency, perks, active: true })
          .select('*')
          .maybeSingle();
        if (error || !data) throw error || new Error('insert failed');
        return jsonWithSecurity({ ok: true, tier: toTier(data), message: 'Tier created. Followers can reserve it now; nobody pays until a provider is connected.' });
      } catch (e) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    if (action === 'update-tier') {
      const tierId = cleanText(body.tierId, 80);
      if (!tierId) {
        return errorWithSecurity('BAD_REQUEST', 'A tier is required.', 400);
      }
      try {
        const { data: existing, error: readError } = await admin
          .from('subscription_tiers')
          .select('*')
          .eq('id', tierId)
          .maybeSingle();
        if (readError || !existing) throw readError || new Error('tier not found');
        if ((existing as any).creator_user_id !== user.id) {
          return errorWithSecurity('FORBIDDEN', 'Only the creator of this tier can change it.', 403);
        }
        const patch: Record<string, unknown> = {};
        if (typeof body.name === 'string') patch.name = cleanText(body.name, 80) || (existing as any).name;
        if (body.priceCents !== undefined) patch.price_cents = Math.max(0, Math.floor(Number(body.priceCents)));
        if (typeof body.currency === 'string') patch.currency = String(body.currency).toUpperCase().slice(0, 3);
        if (Array.isArray(body.perks)) patch.perks = body.perks.map((p: unknown) => cleanText(p, 120)).filter(Boolean).slice(0, 10);
        if (typeof body.active === 'boolean') patch.active = body.active;
        const { data, error } = await admin
          .from('subscription_tiers')
          .update(patch)
          .eq('id', tierId)
          .select('*')
          .maybeSingle();
        if (error || !data) throw error || new Error('update failed');
        return jsonWithSecurity({ ok: true, tier: toTier(data), message: 'Tier updated.' });
      } catch (e: any) {
        if (e && typeof e === 'object' && 'status' in (e as any)) throw e;
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    if (action === 'subscribe') {
      const tierId = cleanText(body.tierId, 80);
      const paymentMethod = String(body.paymentMethod || 'mobile_money');
      const subscriberName = cleanText(body.subscriberName, 80);
      const subscriberEmail = cleanText(body.subscriberEmail, 120);
      if (!tierId) {
        return errorWithSecurity('BAD_REQUEST', 'Choose a tier first.', 400);
      }
      if (!['mobile_money', 'card', 'bank_transfer', 'other'].includes(paymentMethod)) {
        return errorWithSecurity('BAD_REQUEST', 'Choose how you would like to pay: Mobile Money, card, bank transfer, or another method.', 400);
      }
      try {
        const { data: tier, error: tierError } = await admin
          .from('subscription_tiers')
          .select('*')
          .eq('id', tierId)
          .maybeSingle();
        if (tierError || !tier) throw tierError || new Error('tier not found');
        if (!(tier as any).active) {
          return errorWithSecurity('BAD_REQUEST', 'That tier is no longer open for new subscribers.', 400);
        }
        const { data: existing } = await admin
          .from('creator_subscriptions')
          .select('id')
          .eq('tier_id', tierId)
          .eq('subscriber_user_id', user.id)
          .in('status', ['reserved', 'active'])
          .maybeSingle();
        if (existing) {
          return errorWithSecurity('BAD_REQUEST', 'You already have a reservation for this tier.', 400);
        }
        const reference = newReference();
        const { data, error } = await admin
          .from('creator_subscriptions')
          .insert({
            tier_id: tierId,
            creator_user_id: (tier as any).creator_user_id,
            subscriber_user_id: user.id,
            subscriber_name: subscriberName,
            subscriber_email: subscriberEmail,
            channel_slug: (tier as any).channel_slug,
            channel_title: (tier as any).channel_title,
            amount_cents: (tier as any).price_cents,
            currency: (tier as any).currency,
            payment_method: paymentMethod,
            status: 'reserved',
            reference,
          })
          .select('*')
          .maybeSingle();
        if (error || !data) throw error || new Error('insert failed');
        return jsonWithSecurity({ ok: true, subscription: toSubscription(data, (tier as any).name), reference, message: NOT_CONNECTED_MESSAGE });
      } catch (e: any) {
        if (e && typeof e === 'object' && 'status' in (e as any)) throw e;
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    if (action === 'unsubscribe') {
      const subscriptionId = cleanText(body.subscriptionId, 80);
      if (!subscriptionId) {
        return errorWithSecurity('BAD_REQUEST', 'A subscription is required.', 400);
      }
      try {
        const { data: existing, error: readError } = await admin
          .from('creator_subscriptions')
          .select('*')
          .eq('id', subscriptionId)
          .maybeSingle();
        if (readError || !existing) throw readError || new Error('subscription not found');
        if ((existing as any).subscriber_user_id !== user.id) {
          return errorWithSecurity('FORBIDDEN', 'Only the subscriber can cancel this subscription.', 403);
        }
        const { data, error } = await admin
          .from('creator_subscriptions')
          .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
          .eq('id', subscriptionId)
          .select('*')
          .maybeSingle();
        if (error || !data) throw error || new Error('update failed');
        return jsonWithSecurity({ ok: true, message: 'Subscription cancelled. No further monthly charge is reserved.' });
      } catch (e: any) {
        if (e && typeof e === 'object' && 'status' in (e as any)) throw e;
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    return errorWithSecurity('BAD_REQUEST', 'Unknown subscription action.', 400);
  } catch (err) {
    return internalError('Subscriptions API', err);
  }
}
