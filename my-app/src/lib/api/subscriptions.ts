import { supabase } from '@/lib/supabase/client';

import { toAppError } from './errors';

export type AccessStatus = {
  has_access: boolean;
  in_trial: boolean;
  trial_ends_at: string | null;
  expires_at: string | null;
  plan: {
    code: string;
    name: string;
    amount: number;
    currency: string;
    period_hours: number;
    trial_days: number;
  } | null;
};

/** Operators Bila accepts in Zambia (spec also lists 'vodacom' for Nigeria). */
export type MobileMoneyProvider = 'airtel' | 'mtn' | 'zamtel';

export const subscriptionsApi = {
  /** Trial state, paid period and the plan, in one round trip. */
  async status(): Promise<AccessStatus> {
    const { data, error } = await supabase.rpc('my_access_status', {});
    if (error) throw toAppError(error, 'Could not check your subscription.');
    return data as unknown as AccessStatus;
  },

  /**
   * Starts a Bila mobile-money collection through the Edge Function.
   *
   * The app never sees the Bila secret key and never names a price — the
   * function reads the amount from the plan. All this returns is "we asked";
   * the money is only confirmed by the webhook.
   */
  async subscribe(
    phoneNumber: string,
    provider: MobileMoneyProvider,
  ): Promise<{ paymentId: string; reference: string; message: string }> {
    const { data, error } = await supabase.functions.invoke('bila-collect', {
      body: { purpose: 'subscription', phoneNumber: phoneNumber.trim(), provider },
    });
    if (error) throw toAppError(error, 'Could not start the payment.');
    if ((data as { error?: string })?.error) {
      throw toAppError(new Error((data as { error: string }).error));
    }
    return data as { paymentId: string; reference: string; message: string };
  },

  /**
   * Polls our own payments row while the customer approves the prompt.
   * Deliberately reads our database rather than Bila: the webhook is the only
   * thing allowed to declare success.
   */
  async paymentStatus(paymentId: string): Promise<'pending' | 'processing' | 'successful' | 'failed'> {
    const { data, error } = await supabase
      .from('payments')
      .select('status')
      .eq('id', paymentId)
      .single();
    if (error) throw toAppError(error, 'Could not check the payment.');
    return data.status as 'pending' | 'processing' | 'successful' | 'failed';
  },
};
