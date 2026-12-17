import { config } from '@/constants/config';
import { toAppError } from '@/lib/api/errors';
import { supabase } from '@/lib/supabase/client';
import type { PaymentMethod, PaymentRow } from '@/types/database';
import type { PaymentRequest } from '@/types/models';

import { mockPaymentProvider } from './mockProvider';
import type { PaymentProvider, PaymentProviderId, PaymentResult } from './types';

/**
 * Provider registry. Real gateways register here once their adapter exists;
 * everything above this line stays unchanged.
 */
const providers = new Map<PaymentProviderId, PaymentProvider>([
  [mockPaymentProvider.id, mockPaymentProvider],
]);

export function registerPaymentProvider(provider: PaymentProvider): void {
  providers.set(provider.id, provider);
}

export function getPaymentProvider(id?: string): PaymentProvider {
  const requested = (id ?? config.payments.provider) as PaymentProviderId;
  return providers.get(requested) ?? mockPaymentProvider;
}

export function availablePaymentMethods(): PaymentMethod[] {
  return getPaymentProvider().methods;
}

/**
 * Creates the ledger row through an RPC (so the client cannot invent payments),
 * then asks the provider to collect the money and records the outcome.
 *
 * Status is only ever advanced from what the provider actually reported — a
 * failed charge never renders as paid.
 */
export const paymentsApi = {
  async pay(request: PaymentRequest): Promise<{ payment: PaymentRow; result: PaymentResult }> {
    const provider = getPaymentProvider();

    const { data, error } = await supabase.rpc('create_payment_intent', {
      p_job_id: request.jobId,
      p_method: request.method,
      p_provider: provider.id,
      p_amount: request.amount,
    });
    if (error) throw toAppError(error, 'Could not start the payment.');

    const payment = data as PaymentRow;

    let result: PaymentResult;
    try {
      result = await provider.initiate({
        paymentId: payment.id,
        amount: Number(payment.amount),
        currency: payment.currency,
        method: request.method,
        accountReference: request.accountReference,
        jobId: request.jobId,
        description: `Errands job ${request.jobId.slice(0, 8)}`,
      });
    } catch (providerError) {
      await paymentsApi.recordOutcome(payment.id, {
        status: 'failed',
        transactionReference: null,
        message: toAppError(providerError).message,
      });
      throw toAppError(providerError, 'The payment could not be started.');
    }

    const updated = await paymentsApi.recordOutcome(payment.id, result);
    return { payment: updated, result };
  },

  async recordOutcome(paymentId: string, result: PaymentResult): Promise<PaymentRow> {
    const { data, error } = await supabase
      .from('payments')
      .update({
        status: result.status,
        transaction_reference: result.transactionReference,
        failure_reason: result.status === 'failed' ? (result.message ?? null) : null,
      })
      .eq('id', paymentId)
      .select('*')
      .single();

    if (error) {
      // Writing payments is admin-only under RLS in production, where an Edge
      // Function receiving the provider webhook owns this update instead.
      console.warn('[errands] could not persist payment outcome locally', error.message);
      const { data: existing } = await supabase
        .from('payments')
        .select('*')
        .eq('id', paymentId)
        .single();
      if (existing) return existing;
      throw toAppError(error, 'Could not record the payment result.');
    }
    return data;
  },

  async poll(paymentId: string, transactionReference: string): Promise<PaymentRow> {
    const provider = getPaymentProvider();
    const result = await provider.checkStatus(transactionReference);
    return paymentsApi.recordOutcome(paymentId, result);
  },

  async listForJob(jobId: string): Promise<PaymentRow[]> {
    const { data, error } = await supabase
      .from('payments')
      .select('*')
      .eq('job_id', jobId)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load payments.');
    return data ?? [];
  },

  async listForUser(userId: string): Promise<PaymentRow[]> {
    const { data, error } = await supabase
      .from('payments')
      .select('*')
      .or(`client_id.eq.${userId},worker_id.eq.${userId}`)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your transactions.');
    return data ?? [];
  },
};

export type { PaymentProvider, PaymentResult } from './types';
