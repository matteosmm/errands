import type { PaymentMethod, PaymentRow, PaymentStatus } from '@/types/database';

/**
 * Payment provider contract.
 *
 * Nothing in the UI knows which provider is in use. Swapping in a real Zambian
 * mobile-money gateway means writing one more implementation of this interface
 * and registering it — no screen changes.
 *
 * Implementations must never accept or store raw card data. Card flows have to
 * hand off to a provider-hosted page or SDK that tokenises on their side.
 */
export type PaymentProviderId = 'mock' | 'airtel_money' | 'mtn_momo' | 'zamtel_kwacha' | 'bank' | 'card';

export type PaymentInitiation = {
  paymentId: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  /** Mobile-money MSISDN or a bank reference. Never card details. */
  accountReference?: string;
  jobId: string;
  description: string;
};

export type PaymentResult = {
  status: PaymentStatus;
  transactionReference: string | null;
  /** Present when the provider needs the user to finish somewhere else. */
  redirectUrl?: string;
  message?: string;
};

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  readonly label: string;
  readonly methods: PaymentMethod[];
  /** Whether this provider can run without extra credentials being configured. */
  readonly isConfigured: boolean;

  initiate(request: PaymentInitiation): Promise<PaymentResult>;
  /** Polled while a payment sits in `processing`. */
  checkStatus(transactionReference: string): Promise<PaymentResult>;
}

export type PaymentWithProvider = PaymentRow & {
  providerLabel: string;
};
