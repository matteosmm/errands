import { supabase } from '@/lib/supabase/client';
import type { DeliveryService, DeliveryVehicle, ParcelSize } from '@/types/database';
import type { LatLng } from '@/types/models';

import { AppError, isMissingSchema, toAppError } from './errors';

/** A delivery request offered to this rider, waiting for Accept or Decline. */
export type DeliveryOffer = {
  id: string;
  errand_id: string;
  title: string;
  pickup_label: string | null;
  dropoff_label: string | null;
  pickup: LatLng;
  dropoff: Partial<LatLng>;
  /** From the rider to the pickup. */
  distance_km: number | null;
  /** Pickup to drop-off, by road. */
  trip_km: number | null;
  trip_min: number | null;
  price: number | null;
  earnings: number | null;
  vehicle: DeliveryVehicle | null;
  parcel_size: ParcelSize | null;
  service: DeliveryService | null;
  offered_at: string;
  expires_at: string;
};

export type DispatchState = {
  status: 'none' | 'pending' | 'code_sent' | 'active' | 'revoked';
  is_online?: boolean;
  online_since?: string | null;
  last_seen_at?: string | null;
  reach_km?: number;
  vehicle?: DeliveryVehicle | null;
  waiting_nearby?: number;
  current_job_id?: string | null;
  has_pass?: boolean;
  offer?: DeliveryOffer | null;
};

export type SenderDispatch =
  | { state: 'assigned' }
  | { state: 'closed' }
  | { state: 'unlocated' }
  | { state: 'searching'; tried: number; online_nearby: number }
  | { state: 'offered'; distance_km: number | null; expires_at: string; tried: number; online_nearby: number };

const NOT_SET_UP = 'Rider dispatch needs the latest database update (patch 016).';

function dispatchError(error: { code?: string; message: string }, fallback: string): AppError {
  if (isMissingSchema(error)) return new AppError(NOT_SET_UP, 'server', { code: error.code, cause: error });
  // Messages raised by patch 016 are written for people.
  if (error.code === 'P0001') return new AppError(error.message, 'validation', { code: error.code, cause: error });
  return toAppError(error, fallback);
}

/**
 * Rider dispatch (patch 016): riders go online, the server offers each
 * delivery request to the nearest free rider, and they accept or decline.
 */
export const dispatchApi = {
  async state(): Promise<DispatchState> {
    const { data, error } = await supabase.rpc('my_dispatch_state', {});
    if (error) throw dispatchError(error, 'Could not load your rider status.');
    return (data ?? { status: 'none' }) as DispatchState;
  },

  async setOnline(online: boolean, position?: LatLng | null): Promise<DispatchState> {
    const { data, error } = await supabase.rpc('rider_set_online', {
      p_online: online,
      p_lat: position?.latitude ?? null,
      p_lng: position?.longitude ?? null,
    });
    if (error) throw dispatchError(error, online ? 'Could not go online.' : 'Could not go offline.');
    return data as DispatchState;
  },

  /** Reports where the rider is; returns any request waiting for them. */
  async heartbeat(position: LatLng): Promise<DeliveryOffer | null> {
    const { data, error } = await supabase.rpc('rider_heartbeat', {
      p_lat: position.latitude,
      p_lng: position.longitude,
    });
    if (error) throw dispatchError(error, 'Could not reach dispatch.');
    return (data ?? null) as DeliveryOffer | null;
  },

  async offer(): Promise<DeliveryOffer | null> {
    const { data, error } = await supabase.rpc('my_delivery_offer', {});
    if (error) throw dispatchError(error, 'Could not load the request.');
    return (data ?? null) as DeliveryOffer | null;
  },

  async respond(
    offerId: string,
    accept: boolean,
  ): Promise<{ ok: boolean; message: string; job_id?: string; conversation_id?: string }> {
    const { data, error } = await supabase.rpc('respond_delivery_offer', { p_offer_id: offerId, p_accept: accept });
    if (error) throw dispatchError(error, 'Could not answer the request.');
    return data as { ok: boolean; message: string; job_id?: string; conversation_id?: string };
  },

  /** The sender's view; also moves the request on to the next rider when needed. */
  async advance(errandId: string): Promise<SenderDispatch> {
    const { data, error } = await supabase.rpc('advance_dispatch', { p_errand_id: errandId });
    if (error) throw dispatchError(error, 'Could not check on your delivery.');
    return data as SenderDispatch;
  },
};
