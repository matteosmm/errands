import type { PaymentInitiation, PaymentProvider, PaymentResult } from './types';

/**
 * Stand-in provider used until live credentials exist.
 *
 * It behaves like a real mobile-money gateway — asynchronous, occasionally
 * failing — so the UI is built against realistic timing instead of an
 * always-instant, always-successful happy path.
 */
const pending = new Map<string, { settleAt: number; willSucceed: boolean }>();

const SETTLE_DELAY_MS = 6000;

function reference(): string {
  return `MOCK-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;
}

export const mockPaymentProvider: PaymentProvider = {
  id: 'mock',
  label: 'Test payments',
  methods: ['mobile_money', 'bank_transfer', 'cash'],
  isConfigured: true,

  async initiate(request: PaymentInitiation): Promise<PaymentResult> {
    if (request.amount <= 0) {
      return { status: 'failed', transactionReference: null, message: 'Invalid amount.' };
    }
    if (request.method === 'mobile_money' && !request.accountReference) {
      return {
        status: 'failed',
        transactionReference: null,
        message: 'Enter the mobile money number to charge.',
      };
    }
    if (request.method === 'cash') {
      return {
        status: 'successful',
        transactionReference: reference(),
        message: 'Marked as paid in cash.',
      };
    }

    const ref = reference();
    // Deterministic-ish failure so the failure path is actually exercised.
    const willSucceed = !request.accountReference?.endsWith('0');
    pending.set(ref, { settleAt: Date.now() + SETTLE_DELAY_MS, willSucceed });

    return {
      status: 'processing',
      transactionReference: ref,
      message: 'Approve the prompt on your phone to complete the payment.',
    };
  },

  async checkStatus(transactionReference: string): Promise<PaymentResult> {
    const entry = pending.get(transactionReference);
    if (!entry) {
      return { status: 'successful', transactionReference, message: 'Payment settled.' };
    }
    if (Date.now() < entry.settleAt) {
      return { status: 'processing', transactionReference, message: 'Waiting for confirmation…' };
    }

    pending.delete(transactionReference);
    return entry.willSucceed
      ? { status: 'successful', transactionReference, message: 'Payment received.' }
      : {
          status: 'failed',
          transactionReference,
          message: 'The payment was declined. Try another number.',
        };
  },
};
