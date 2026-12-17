import { supabase } from '@/lib/supabase/client';
import type { DeliveryVehicle, VerificationStatus } from '@/types/database';

import { AppError, isMissingSchema, toAppError } from './errors';

/** none → pending (waiting for ID) → code_sent → active; revoked by staff. */
export type RiderStatus = 'none' | 'pending' | 'code_sent' | 'active' | 'revoked';

export type RiderAccount = {
  status: RiderStatus;
  vehicle: DeliveryVehicle | null;
  requested_at: string | null;
  code_sent_at: string | null;
  code_expires_at: string | null;
  attempts_left: number | null;
  activated_at: string | null;
  verification_status: VerificationStatus;
};

export type AdminRider = {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  phone: string | null;
  verification_status: VerificationStatus;
  status: Exclude<RiderStatus, 'none'>;
  vehicle: DeliveryVehicle | null;
  requested_at: string;
  code_sent_at: string | null;
  code_expires_at: string | null;
  code_attempts: number;
  activated_at: string | null;
};

const NOT_SET_UP = 'Rider accounts need the latest database update (patch 015). Ask an admin to run it.';

/** Raised messages from patch 015 are written for people; keep them. */
function riderError(error: { code?: string; message: string }, fallback: string): AppError {
  if (isMissingSchema(error)) return new AppError(NOT_SET_UP, 'server', { code: error.code, cause: error });
  if (error.code === 'P0001' || (error.message && !/permission denied/i.test(error.message) && error.code !== '42501')) {
    return new AppError(error.message, 'validation', { code: error.code, cause: error });
  }
  return toAppError(error, fallback);
}

/**
 * Delivery riders are activated with a code sent when their ID is verified
 * (patch 015). The code itself never reaches the app except in the
 * notification to the rider and, once, to the staff member who resends it.
 */
export const ridersApi = {
  async mine(): Promise<RiderAccount> {
    const { data, error } = await supabase.rpc('my_rider_account', {});
    if (error) throw riderError(error, 'Could not load your rider account.');
    return data as RiderAccount;
  },

  async request(vehicle: DeliveryVehicle): Promise<RiderAccount> {
    const { data, error } = await supabase.rpc('request_rider_account', { p_vehicle: vehicle });
    if (error) throw riderError(error, 'Could not send your rider request.');
    return data as RiderAccount;
  },

  /** Wrong codes come back as { ok: false } so each try is counted. */
  async activate(code: string): Promise<{ ok: boolean; message: string; attempts_left?: number }> {
    const { data, error } = await supabase.rpc('activate_rider', { p_code: code });
    if (error) throw riderError(error, 'Could not check that code.');
    return data as { ok: boolean; message: string; attempts_left?: number };
  },

  /* ------------------------------------------------------------------ staff */

  async adminList(status?: Exclude<RiderStatus, 'none'> | null): Promise<AdminRider[]> {
    const { data, error } = await supabase.rpc('admin_list_riders', { p_status: status ?? null, p_limit: 200 });
    if (error) throw riderError(error, 'Could not load riders.');
    return (data ?? []) as AdminRider[];
  },

  /** Sends a new code and returns it once, to read out to the rider. */
  async adminSendCode(userId: string): Promise<string> {
    const { data, error } = await supabase.rpc('admin_send_rider_code', { p_user_id: userId });
    if (error) throw riderError(error, 'Could not send a code.');
    return String(data);
  },

  async adminSetActive(userId: string, active: boolean): Promise<void> {
    const { error } = await supabase.rpc('admin_set_rider_active', { p_user_id: userId, p_active: active });
    if (error) throw riderError(error, 'Could not update that rider.');
  },
};
