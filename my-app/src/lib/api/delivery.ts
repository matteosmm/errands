import { supabase } from '@/lib/supabase/client';
import type {
  DeliveryOptionRow,
  DeliveryService,
  DeliverySettingsRow,
  DeliveryTownRow,
  DeliveryVehicle,
  DeliveryVehicleRateRow,
  ErrandRow,
  Json,
  ParcelSize,
} from '@/types/database';
import type { PlaceSelection } from '@/types/models';

import { AppError, isMissingSchema, toAppError } from './errors';

export type DeliveryOption = DeliveryOptionRow;

export type DeliveryQuoteRequest = {
  pickup: PlaceSelection;
  dropoff: PlaceSelection;
  /** Road distance and time from the app's route; the server checks both. */
  distanceKm?: number | null;
  durationMin?: number | null;
  parcelSize: ParcelSize;
  service: DeliveryService;
  returnTrip?: boolean;
  extraStops?: number;
};

export const PARCEL_SIZES: { value: ParcelSize; label: string; hint: string }[] = [
  { value: 'small', label: 'Small', hint: 'Fits in a bag · up to 5 kg' },
  { value: 'medium', label: 'Medium', hint: 'A box · up to 20 kg' },
  { value: 'large', label: 'Large', hint: 'Several boxes · up to 60 kg' },
  { value: 'bulky', label: 'Bulky', hint: 'Furniture or appliances' },
];

export const VEHICLE_LABEL: Record<DeliveryVehicle, string> = {
  bicycle: 'Bicycle',
  motorbike: 'Motorbike',
  car: 'Car',
  van: 'Van / Canter',
};

export const SERVICE_META: Record<DeliveryService, { label: string; hint: string }> = {
  standard: { label: 'Now', hint: 'Fastest' },
  pamodzi: { label: 'Pamodzi', hint: 'Shared with other deliveries on the way' },
  scheduled: { label: 'Within 3 h', hint: 'No rush, lower price' },
};

const NOT_INSTALLED = 'Delivery pricing needs the latest database update (patch 010).';

function pricingError(error: unknown, fallback: string): AppError {
  if (isMissingSchema(error)) {
    return new AppError(NOT_INSTALLED, 'server', { code: 'not_installed', cause: error, retryable: false });
  }
  return toAppError(error, fallback);
}

export const deliveryApi = {
  /**
   * Prices every vehicle for one trip. Available options come back with a
   * quote id, held for a few minutes — the price the customer picks is the
   * price they pay.
   */
  async quote(request: DeliveryQuoteRequest): Promise<DeliveryOption[]> {
    const { data, error } = await supabase.rpc('quote_delivery', {
      p_pickup_lat: request.pickup.latitude,
      p_pickup_lng: request.pickup.longitude,
      p_dropoff_lat: request.dropoff.latitude,
      p_dropoff_lng: request.dropoff.longitude,
      p_distance_km: request.distanceKm ?? null,
      p_duration_min: request.durationMin ?? null,
      // The town sets the local price level; the pickup is where the rider starts.
      p_town: request.pickup.city ?? request.dropoff.city ?? null,
      p_parcel_size: request.parcelSize,
      p_service: request.service,
      p_extra_stops: request.extraStops ?? 0,
      p_return_trip: request.returnTrip ?? false,
      p_pickup_label: request.pickup.label,
      p_dropoff_label: request.dropoff.label,
    });
    if (error) throw pricingError(error, 'Could not work out the delivery price.');
    return (data ?? []) as DeliveryOption[];
  },

  /** Posts a "Send a parcel" request as a delivery errand at the quoted price. */
  async createParcelErrand(quoteId: string, details: string): Promise<ErrandRow> {
    const { data, error } = await supabase.rpc('create_delivery_errand', {
      p_quote_id: quoteId,
      p_details: details.trim() || null,
    });
    if (error) throw pricingError(error, 'Could not send that parcel request.');
    return data as ErrandRow;
  },

  /* ------------------------------------------------------------------------ */
  /* Rate card                                                                 */
  /* ------------------------------------------------------------------------ */

  async settings(): Promise<DeliverySettingsRow | null> {
    const { data, error } = await supabase.from('delivery_settings').select('*').eq('id', 1).maybeSingle();
    if (error && isMissingSchema(error)) return null;
    if (error) throw toAppError(error, 'Could not load delivery settings.');
    return data;
  },

  async vehicles(): Promise<DeliveryVehicleRateRow[]> {
    const { data, error } = await supabase.from('delivery_vehicle_rates').select('*').order('sort_order');
    if (error && isMissingSchema(error)) return [];
    if (error) throw toAppError(error, 'Could not load delivery rates.');
    return data ?? [];
  },

  async towns(): Promise<DeliveryTownRow[]> {
    const { data, error } = await supabase.from('delivery_towns').select('*').order('label');
    if (error && isMissingSchema(error)) return [];
    if (error) throw toAppError(error, 'Could not load delivery towns.');
    return data ?? [];
  },

  /* ------------------------------------------------------------------------ */
  /* Admin                                                                     */
  /* ------------------------------------------------------------------------ */

  async updateSettings(patch: Partial<DeliverySettingsRow>): Promise<DeliverySettingsRow> {
    const { data, error } = await supabase.rpc('admin_update_delivery_settings', { p_patch: patch as Json });
    if (error) throw pricingError(error, 'Could not save delivery settings.');
    return data as DeliverySettingsRow;
  },

  async updateVehicle(vehicle: DeliveryVehicle, patch: Partial<DeliveryVehicleRateRow>): Promise<DeliveryVehicleRateRow> {
    const { data, error } = await supabase.rpc('admin_update_delivery_vehicle', {
      p_vehicle: vehicle,
      p_patch: patch as Json,
    });
    if (error) throw pricingError(error, 'Could not save those rates.');
    return data as DeliveryVehicleRateRow;
  },

  async upsertTown(town: string, factor: number, busyOverride: number | null): Promise<DeliveryTownRow> {
    const { data, error } = await supabase.rpc('admin_upsert_delivery_town', {
      p_town: town,
      p_factor: factor,
      p_busy_override: busyOverride,
    });
    if (error) throw pricingError(error, 'Could not save that town.');
    return data as DeliveryTownRow;
  },

  async deleteTown(town: string): Promise<void> {
    const { error } = await supabase.rpc('admin_delete_delivery_town', { p_town: town });
    if (error) throw pricingError(error, 'Could not remove that town.');
  },
};
