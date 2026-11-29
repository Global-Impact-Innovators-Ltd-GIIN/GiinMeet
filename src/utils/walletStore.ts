// Parity Wave E (New 35, 36, 37): wallet, payouts, creator subscriptions.
//
// On-device fallback store. The server routes (/api/wallet,
// /api/payouts, /api/subscriptions) are the source of truth once
// giinmeet_parity_wallet.sql has run in Supabase. Until then every
// hub says so plainly and keeps its copy here, on this device only,
// labelled honestly: top-ups and sends are 'reserved', tips and
// subscriptions are 'pledged', nothing is ever shown as real money
// received, because no payment provider is connected.
import { formatMoney } from './payments';

export type WalletTxKind = 'top_up' | 'send' | 'receive' | 'ticket' | 'subscription' | 'payout' | 'tip';
export type WalletTxStatus = 'reserved' | 'pledged' | 'paid' | 'cancelled';

export interface WalletTx {
  id: string;
  kind: WalletTxKind;
  direction: 'in' | 'out';
  label: string;
  detail: string;
  amountCents: number;
  currency: string;
  status: WalletTxStatus;
  reference: string;
  createdAt: string;
}

export interface WalletSettings {
  autoTopupEnabled: boolean;
  autoTopupBelowCents: number;
  dailyLimitCents: number | null;
  defaultMethod: string;
  displayCurrency: string;
}

export interface WalletMethod {
  id: string;
  kind: string;
  label: string;
  detail: string;
}

export interface FrequentPerson {
  id: string;
  name: string;
  detail: string;
}

export interface SubscriptionTier {
  id: string;
  channelSlug: string;
  channelTitle: string;
  name: string;
  priceCents: number;
  currency: string;
  perks: string[];
  active: boolean;
  createdAt: string;
}

export interface CreatorSubscription {
  id: string;
  tierId: string;
  tierName: string;
  channelSlug: string;
  channelTitle: string;
  subscriberName: string;
  subscriberEmail: string;
  amountCents: number;
  currency: string;
  paymentMethod: string;
  status: string;
  reference: string;
  createdAt: string;
}

export interface PayoutRequest {
  id: string;
  amountCents: number;
  currency: string;
  destination: string;
  destinationDetail: string;
  status: string;
  reference: string;
  createdAt: string;
}

export interface LocalMoneyState {
  walletTxs: WalletTx[];
  walletSettings: WalletSettings;
  walletMethods: WalletMethod[];
  tiers: SubscriptionTier[];
  mySubscriptions: CreatorSubscription[];
  creatorSubscribers: CreatorSubscription[];
  payoutRequests: PayoutRequest[];
}

const STORAGE_KEY = 'giinmeet_wallet_parity_local_v1';

export const DEFAULT_WALLET_SETTINGS: WalletSettings = {
  autoTopupEnabled: false,
  autoTopupBelowCents: 1000000,
  dailyLimitCents: 10000000,
  defaultMethod: 'mobile_money',
  displayCurrency: 'RWF',
};

export const DEFAULT_WALLET_METHODS: WalletMethod[] = [
  { id: 'local-momo', kind: 'mobile_money', label: 'Mobile Money', detail: 'MTN MoMo' },
  { id: 'local-card', kind: 'card', label: 'Card', detail: 'Visa' },
  { id: 'local-bank', kind: 'bank_transfer', label: 'Bank transfer', detail: 'Bank of Kigali' },
];

// Frequent people from the prototype wallet screen (scr-wallet).
// They are the people this device sends to often; the send flow
// also accepts any other name and details typed in.
export const DEFAULT_FREQUENT_PEOPLE: FrequentPerson[] = [
  { id: 'amina', name: 'Amina Diallo', detail: 'MoMo 2081' },
  { id: 'elena', name: 'Elena N.', detail: 'MoMo 0193' },
  { id: 'diallo', name: 'Mr. Diallo', detail: 'Bank of Kigali' },
];

export function emptyLocalMoneyState(): LocalMoneyState {
  return {
    walletTxs: [],
    walletSettings: { ...DEFAULT_WALLET_SETTINGS },
    walletMethods: [...DEFAULT_WALLET_METHODS],
    tiers: [],
    mySubscriptions: [],
    creatorSubscribers: [],
    payoutRequests: [],
  };
}

export function loadLocalMoneyState(): LocalMoneyState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyLocalMoneyState();
    const parsed = JSON.parse(raw) as Partial<LocalMoneyState>;
    const base = emptyLocalMoneyState();
    return {
      walletTxs: Array.isArray(parsed.walletTxs) ? parsed.walletTxs : base.walletTxs,
      walletSettings: { ...base.walletSettings, ...(parsed.walletSettings || {}) },
      walletMethods: Array.isArray(parsed.walletMethods) && parsed.walletMethods.length > 0 ? parsed.walletMethods : base.walletMethods,
      tiers: Array.isArray(parsed.tiers) ? parsed.tiers : base.tiers,
      mySubscriptions: Array.isArray(parsed.mySubscriptions) ? parsed.mySubscriptions : base.mySubscriptions,
      creatorSubscribers: Array.isArray(parsed.creatorSubscribers) ? parsed.creatorSubscribers : base.creatorSubscribers,
      payoutRequests: Array.isArray(parsed.payoutRequests) ? parsed.payoutRequests : base.payoutRequests,
    };
  } catch (e) {
    return emptyLocalMoneyState();
  }
}

export function saveLocalMoneyState(state: LocalMoneyState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    // Storage is best effort; the in-memory copy still shows.
  }
}

export function newReference(prefix: string): string {
  const year = new Date().getFullYear();
  const n = Math.floor(1000 + Math.random() * 9000);
  return `GM-${prefix}-${year}-${n}`;
}

export function newLocalId(prefix: string): string {
  return `local-${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 10000)}`;
}

/** Pledged balance: money in (reserved top-ups) minus money out
 * (reserved sends). It is a pledge total, never real money received. */
export function pledgedBalanceCents(txs: WalletTx[], currency: string): number {
  let total = 0;
  txs.forEach((tx) => {
    if (tx.currency !== currency) return;
    if (tx.status === 'cancelled') return;
    total += tx.direction === 'in' ? tx.amountCents : -tx.amountCents;
  });
  return Math.max(0, total);
}

export function todayOutCents(txs: WalletTx[], currency: string): number {
  const today = new Date().toISOString().slice(0, 10);
  let total = 0;
  txs.forEach((tx) => {
    if (tx.direction !== 'out' || tx.currency !== currency || tx.status === 'cancelled') return;
    if (String(tx.createdAt || '').slice(0, 10) === today) total += tx.amountCents;
  });
  return total;
}

export function formatTxAmount(tx: WalletTx): string {
  const sign = tx.direction === 'in' ? '+ ' : '- ';
  return sign + formatMoney(tx.amountCents, tx.currency);
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
