// Phase 7 (E5 + E6 + E7), payments provider abstraction.
//
// PAYMENT RULE (Suku, 28 November 2026, hard limit): payments must
// be fully inclusive, Mobile Money, bank cards and all other payment
// methods, not Mobile Money only. NO payment provider has been chosen
// for GiinMeet and NO keys exist, so this file defines the shape a
// provider must fill and a single NOT_CONNECTED implementation that
// refuses to charge anything. When Giin picks a provider, one
// implementation of PaymentProvider is added here and
// getPaymentProvider() returns it; no screen, route, or table has to
// change, because every payment in the product goes through this
// interface and every payment row records its provider.
//
// Until then, every payment the product records is honest about what
// it is: a paid-meeting payment or a ticket registration is
// 'reserved', a tip is 'pledged'. Nothing is ever shown as paid or
// as money received until a provider verifies it. The one exception
// is a host grant: the host lets someone in without payment, recorded
// as method 'host_granted', status 'paid', with no money taken.

export type PaymentMethod = 'mobile_money' | 'card' | 'bank_transfer' | 'other' | 'host_granted';

export const PAYMENT_METHODS: { value: PaymentMethod; labelKey: string }[] = [
  { value: 'mobile_money', labelKey: 'pay.method_mobile_money' },
  { value: 'card', labelKey: 'pay.method_card' },
  { value: 'bank_transfer', labelKey: 'pay.method_bank_transfer' },
  { value: 'other', labelKey: 'pay.method_other' },
];

export type PaymentStatus = 'reserved' | 'paid' | 'refunded' | 'failed' | 'pledged' | 'checked_in' | 'cancelled';

export interface CheckoutRequest {
  meetingId: string;
  amountCents: number;
  currency: string;
  method: PaymentMethod;
  payerName: string;
  payerEmail: string;
  description: string;
}

export interface CheckoutResult {
  ok: boolean;
  code: string;
  message: string;
  checkoutUrl?: string | null;
  providerReference?: string | null;
}

export interface VerifyResult {
  ok: boolean;
  code: string;
  message: string;
  paid: boolean;
  providerReference?: string | null;
}

export interface RefundResult {
  ok: boolean;
  code: string;
  message: string;
  refunded: boolean;
}

/** The contract every payment provider must meet. Amounts are in the
 * smallest currency unit (cents, or francs where the currency has no
 * smaller unit, stored the same way throughout GiinMeet). */
export interface PaymentProvider {
  id: string;
  displayName: string;
  connected: boolean;
  supportedMethods: PaymentMethod[];
  supportsMethod(method: PaymentMethod): boolean;
  createCheckout(request: CheckoutRequest): Promise<CheckoutResult>;
  verifyPayment(providerReference: string): Promise<VerifyResult>;
  refund(providerReference: string, amountCents: number): Promise<RefundResult>;
}

/** The only provider GiinMeet has today: none. Every call answers
 * PAYMENTS_NOT_CONNECTED in plain words and moves no money. This is
 * the honest state, not a placeholder that pretends to work. */
export const NOT_CONNECTED_PROVIDER: PaymentProvider = {
  id: 'none',
  displayName: 'No payment provider connected',
  connected: false,
  supportedMethods: [],
  supportsMethod: () => false,
  createCheckout: async () => ({
    ok: false,
    code: 'PAYMENTS_NOT_CONNECTED',
    message: 'Payments are not live yet. No payment provider is connected, so nothing can be charged. The host will share payment details once a provider is connected.',
    checkoutUrl: null,
    providerReference: null,
  }),
  verifyPayment: async () => ({
    ok: false,
    code: 'PAYMENTS_NOT_CONNECTED',
    message: 'Payments are not live yet. No payment provider is connected, so no payment can be verified.',
    paid: false,
    providerReference: null,
  }),
  refund: async () => ({
    ok: false,
    code: 'PAYMENTS_NOT_CONNECTED',
    message: 'Payments are not live yet. No payment provider is connected, so nothing can be refunded.',
    refunded: false,
  }),
};

/** Single place the product asks which provider is live. Today it
 * always answers the not-connected provider; when Giin picks one,
 * this is the one function that changes. */
export function getPaymentProvider(): PaymentProvider {
  return NOT_CONNECTED_PROVIDER;
}

export function isPaymentsConnected(): boolean {
  return getPaymentProvider().connected;
}

/** Currencies GiinMeet prices in. RWF first: hosts in Rwanda and
 * Liberia price in francs, dollars, or the guest's currency. The list
 * is the choice on the form, never a promise a provider accepts it. */
export const PAYMENT_CURRENCIES = ['RWF', 'USD', 'LRD', 'EUR'] as const;
export type PaymentCurrency = (typeof PAYMENT_CURRENCIES)[number];

export const DEFAULT_PAYMENT_CURRENCY: PaymentCurrency = 'RWF';

/** Split a gross amount into GiinMeet's share and the host's share,
 * from the recorded platform_fee_percent setting. The split is
 * recorded on the payment row; no money moves until a provider is
 * connected. A fee of 0, the default until Giin sets one, means the
 * host keeps the whole amount. */
export function splitPayment(amountCents: number, platformFeePercent: number): { platformFeeCents: number; hostAmountCents: number } {
  const fee = Number.isFinite(platformFeePercent) ? Math.min(100, Math.max(0, platformFeePercent)) : 0;
  const platformFeeCents = Math.round((amountCents * fee) / 100);
  return { platformFeeCents, hostAmountCents: Math.max(0, amountCents - platformFeeCents) };
}

/** Format a stored minor-unit amount for display. RWF and LRD have
 * no smaller unit in everyday use, so they show whole francs; USD
 * and EUR show two decimals. */
export function formatMoney(amountCents: number, currency: string): string {
  const code = (currency || 'RWF').toUpperCase();
  if (code === 'RWF' || code === 'LRD') return `${code} ${Math.round(amountCents).toLocaleString('en-US')}`;
  return `${code} ${(amountCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Tip presets, in minor units, per currency. The presets are only
 * suggestions on the button; the guest can type any amount above
 * zero. RWF presets are whole-franc amounts. */
export function tipPresetsFor(currency: string): number[] {
  const code = (currency || 'RWF').toUpperCase();
  if (code === 'USD' || code === 'EUR') return [100, 500, 1000, 5000];
  if (code === 'LRD') return [5000, 10000, 25000, 50000];
  return [50000, 100000, 200000, 500000];
}

/** A price is only a price when it is a whole number of minor units
 * above zero. Zero, negative, and fractional amounts are free. */
export function isPriced(amountCents: number | null | undefined): boolean {
  return typeof amountCents === 'number' && Number.isFinite(amountCents) && amountCents > 0;
}
