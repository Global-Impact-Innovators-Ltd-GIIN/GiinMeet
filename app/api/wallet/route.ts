// Parity Wave E (New 36), in-app wallet.
//
// GET  (Authorization: Bearer)
//   The caller's wallet: pledged balance, activity, saved methods,
//   settings and frequent people. Sign-in is required (401 without
//   it). Until giinmeet_parity_wallet.sql runs, answers NOT_CONFIGURED
//   and the panel falls back to its on-device copy honestly.
// POST { action, accessToken, ... }
//   add-money    { amountCents, currency, method, methodDetail }
//     Records a top-up as 'reserved'. No provider is connected, so
//     no money moves; the receipt says the top-up is reserved and
//     the new balance is a pledged balance.
//   send-money   { recipientName, recipientDetail, amountCents,
//     currency, note }  Records a send as 'reserved', checks the
//     pledged balance and the daily limit first. No money moves.
//   save-settings { autoTopupEnabled, autoTopupBelowCents,
//     dailyLimitCents, defaultMethod, displayCurrency }
//   add-method   { kind, label, detail, lastFour }
//     Saves a payment method (last four digits only, never a full
//     number or a PIN).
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
  'The wallet needs the database setup first (run giinmeet_parity_wallet.sql). Until then your wallet is kept on this device only.';
const NOT_CONNECTED_MESSAGE =
  'Recorded as reserved, not paid: no payment provider is connected yet, so no money has moved. The balance shown is a pledged balance, not real money received.';

const METHODS = ['mobile_money', 'card', 'bank_transfer', 'other'];

function newReference(prefix: string): string {
  const year = new Date().getFullYear();
  return `GM-${prefix}-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function toTx(row: any) {
  return {
    id: row.id,
    kind: row.kind || 'top_up',
    direction: row.direction || 'in',
    label: row.label || '',
    detail: row.detail || '',
    amountCents: row.amount_cents || 0,
    currency: row.currency || 'RWF',
    status: row.status || 'reserved',
    reference: row.reference || '',
    createdAt: row.created_at || null,
  };
}

function toMethod(row: any) {
  return {
    id: row.id,
    kind: row.kind || 'other',
    label: row.label || '',
    detail: row.detail || '',
    lastFour: row.last_four || '',
    isDefault: !!row.is_default,
  };
}

async function readAccount(admin: any, userId: string) {
  try {
    const { data, error } = await admin
      .from('wallet_accounts')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  } catch (e) {
    return null;
  }
}

async function readTransactions(admin: any, userId: string) {
  const { data, error } = await admin
    .from('wallet_transactions')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data || []).map(toTx);
}

function balanceFrom(txs: any[], currency: string): number {
  let total = 0;
  txs.forEach((tx: any) => {
    if (tx.currency !== currency || tx.status === 'cancelled') return;
    total += tx.direction === 'in' ? tx.amountCents : -tx.amountCents;
  });
  return Math.max(0, total);
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'wallet', 60, 60 * 1000);
    if (limited) return limited;
    const accessToken = bearerToken(req) || undefined;
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, accessToken);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to open your wallet.', 401);
    }
    let account: any = null;
    let txs: any[] = [];
    let methods: any[] = [];
    try {
      account = await readAccount(admin, user.id);
      txs = await readTransactions(admin, user.id);
      const { data, error } = await admin
        .from('wallet_payment_methods')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true });
      if (error) throw error;
      methods = (data || []).map(toMethod);
    } catch (e) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, configured: false });
    }
    const currency = account?.display_currency || account?.currency || 'RWF';
    return jsonWithSecurity({
      ok: true,
      configured: true,
      paymentsConnected: getPaymentProvider().connected,
      balanceCents: balanceFrom(txs, currency),
      currency,
      settings: {
        autoTopupEnabled: !!account?.auto_topup_enabled,
        autoTopupBelowCents: account?.auto_topup_below_cents ?? 1000000,
        dailyLimitCents: account?.daily_limit_cents ?? null,
        defaultMethod: account?.default_method || 'mobile_money',
        displayCurrency: account?.display_currency || 'RWF',
      },
      transactions: txs,
      methods,
      message: NOT_CONNECTED_MESSAGE,
    });
  } catch (err) {
    return internalError('Wallet API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'wallet', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to use your wallet.', 401);
    }
    const action = String(body.action || '');
    if (action === 'add-money') {
      const amountCents = Math.floor(Number(body.amountCents ?? 0));
      const currency = String(body.currency || 'RWF').toUpperCase().slice(0, 3);
      const method = String(body.method || 'mobile_money');
      const methodDetail = cleanText(body.methodDetail, 120);
      if (!Number.isFinite(amountCents) || amountCents <= 0) {
        return errorWithSecurity('BAD_REQUEST', 'Enter an amount above zero.', 400);
      }
      if (!METHODS.includes(method)) {
        return errorWithSecurity('BAD_REQUEST', 'Choose how to add money: Mobile Money, card, bank transfer, or another method.', 400);
      }
      const reference = newReference('WAL');
      try {
        await admin.from('wallet_accounts').upsert(
          { user_id: user.id, currency, display_currency: currency, updated_at: new Date().toISOString() },
          { onConflict: 'user_id' },
        );
        const { data, error } = await admin
          .from('wallet_transactions')
          .insert({
            user_id: user.id,
            kind: 'top_up',
            direction: 'in',
            label: 'Money added',
            detail: methodDetail || method,
            amount_cents: amountCents,
            currency,
            status: 'reserved',
            reference,
          })
          .select('*')
          .maybeSingle();
        if (error || !data) throw error || new Error('insert failed');
        const txs = await readTransactions(admin, user.id);
        return jsonWithSecurity({ ok: true, transaction: toTx(data), reference, newBalanceCents: balanceFrom(txs, currency), currency, message: NOT_CONNECTED_MESSAGE });
      } catch (e) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    if (action === 'send-money') {
      const amountCents = Math.floor(Number(body.amountCents ?? 0));
      const currency = String(body.currency || 'RWF').toUpperCase().slice(0, 3);
      const recipientName = cleanText(body.recipientName, 80);
      const recipientDetail = cleanText(body.recipientDetail, 120);
      const note = cleanText(body.note, 200);
      if (!recipientName) {
        return errorWithSecurity('BAD_REQUEST', 'Enter who the money goes to.', 400);
      }
      if (!Number.isFinite(amountCents) || amountCents <= 0) {
        return errorWithSecurity('BAD_REQUEST', 'Enter an amount above zero.', 400);
      }
      const reference = newReference('WAL');
      try {
        const account = await readAccount(admin, user.id);
        const txs = await readTransactions(admin, user.id);
        const balance = balanceFrom(txs, currency);
        if (amountCents > balance) {
          return errorWithSecurity('BAD_REQUEST', 'That is more than your pledged balance. Lower the amount.', 400);
        }
        const dailyLimit = account?.daily_limit_cents;
        if (typeof dailyLimit === 'number' && dailyLimit > 0) {
          const today = new Date().toISOString().slice(0, 10);
          const spentToday = txs
            .filter((tx: any) => tx.direction === 'out' && tx.currency === currency && tx.status !== 'cancelled' && String(tx.createdAt || '').slice(0, 10) === today)
            .reduce((sum: number, tx: any) => sum + tx.amountCents, 0);
          if (spentToday + amountCents > dailyLimit) {
            return errorWithSecurity('BAD_REQUEST', 'That would pass your daily spending limit for today.', 400);
          }
        }
        const { data, error } = await admin
          .from('wallet_transactions')
          .insert({
            user_id: user.id,
            kind: 'send',
            direction: 'out',
            label: `Sent to ${recipientName}`,
            detail: [recipientDetail, note].filter(Boolean).join(' - '),
            amount_cents: amountCents,
            currency,
            status: 'reserved',
            reference,
          })
          .select('*')
          .maybeSingle();
        if (error || !data) throw error || new Error('insert failed');
        const after = await readTransactions(admin, user.id);
        return jsonWithSecurity({ ok: true, transaction: toTx(data), reference, newBalanceCents: balanceFrom(after, currency), currency, message: NOT_CONNECTED_MESSAGE });
      } catch (e: any) {
        if (e && typeof e === 'object' && 'status' in (e as any)) throw e;
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    if (action === 'save-settings') {
      const settings = {
        auto_topup_enabled: !!body.autoTopupEnabled,
        auto_topup_below_cents: Math.max(0, Math.floor(Number(body.autoTopupBelowCents ?? 1000000))),
        daily_limit_cents: body.dailyLimitCents === null || body.dailyLimitCents === '' ? null : Math.max(0, Math.floor(Number(body.dailyLimitCents))),
        default_method: METHODS.includes(String(body.defaultMethod)) ? String(body.defaultMethod) : 'mobile_money',
        display_currency: String(body.displayCurrency || 'RWF').toUpperCase().slice(0, 3),
        updated_at: new Date().toISOString(),
      };
      try {
        const { error } = await admin.from('wallet_accounts').upsert(
          { user_id: user.id, currency: settings.display_currency, ...settings },
          { onConflict: 'user_id' },
        );
        if (error) throw error;
        return jsonWithSecurity({ ok: true, message: 'Wallet settings saved.' });
      } catch (e) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    if (action === 'add-method') {
      const kind = String(body.kind || 'other');
      const label = cleanText(body.label, 80);
      const detail = cleanText(body.detail, 120);
      const lastFour = cleanText(body.lastFour, 4).replace(/[^0-9]/g, '');
      if (!METHODS.includes(kind)) {
        return errorWithSecurity('BAD_REQUEST', 'Choose a method type: Mobile Money, card, bank transfer, or another method.', 400);
      }
      if (!label) {
        return errorWithSecurity('BAD_REQUEST', 'Give the payment method a name, for example MTN MoMo or Visa.', 400);
      }
      try {
        const { data, error } = await admin
          .from('wallet_payment_methods')
          .insert({ user_id: user.id, kind, label, detail, last_four: lastFour, is_default: false })
          .select('*')
          .maybeSingle();
        if (error || !data) throw error || new Error('insert failed');
        return jsonWithSecurity({ ok: true, method: toMethod(data), message: 'Payment method added. No money moves until a provider is connected.' });
      } catch (e) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
    }
    return errorWithSecurity('BAD_REQUEST', 'Unknown wallet action.', 400);
  } catch (err) {
    return internalError('Wallet API', err);
  }
}
