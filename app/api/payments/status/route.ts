// Phase 7 (E5 + E6 + E7), payment status.
//
// GET /api/payments/status
//   No sign-in needed: every payment screen in the product asks this
//   first, so it can say plainly whether payments are live. Today the
//   answer is always NOT_CONNECTED: no provider has been chosen and
//   no keys exist, so nothing can be charged. When Giin connects a
//   provider, this route reads the stored setting and reports it;
//   the screens do not change.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  getAdminClient,
  internalError,
  jsonWithSecurity,
} from '../../_lib/security';
import { getPaymentProvider } from '../../../../src/utils/payments';

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'payments-status', 60, 60 * 1000);
    if (limited) return limited;
    const provider = getPaymentProvider();
    let platformFeePercent: number | null = null;
    const admin = getAdminClient();
    if (admin) {
      try {
        const { data } = await admin
          .from('giinmeet_payment_settings')
          .select('platform_fee_percent, provider_name, provider_connected')
          .eq('id', 1)
          .maybeSingle();
        if (data) {
          platformFeePercent = typeof (data as any).platform_fee_percent === 'number'
            ? (data as any).platform_fee_percent
            : Number((data as any).platform_fee_percent ?? 0);
        }
      } catch (e) {
        // Settings table not set up yet: the provider state below is
        // still the truth, the fee is simply unknown.
      }
    }
    return jsonWithSecurity({
      ok: true,
      connected: provider.connected,
      provider: provider.connected ? { id: provider.id, displayName: provider.displayName } : null,
      methods: provider.supportedMethods,
      platformFeePercent,
      message: provider.connected
        ? 'Payments are live.'
        : 'Payments are not live yet. No payment provider is connected, so nothing can be charged. Mobile Money, bank cards and all other payment methods will be offered once a provider is connected.',
    });
  } catch (err) {
    return internalError('Payments Status API', err);
  }
}
