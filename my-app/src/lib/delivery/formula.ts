import type {
  DeliveryService,
  DeliverySettingsRow,
  DeliveryVehicleRateRow,
} from '@/types/database';

/**
 * The delivery price formula — the same arithmetic as quote_delivery() in
 * supabase/patches/010_delivery_pricing.sql. The server is the one that
 * prices real deliveries; this copy powers the admin preview, so a rate change
 * can be seen before it is saved.
 *
 *   Trip fare = Base + Distance fare + Time fare (+ return leg)
 *   Adjusted  = Trip fare × Town factor × Busy factor × (1 − Saver discount)
 *   Charged   = max(Minimum fare, Adjusted), rounded to the nearest K1
 *   Total     = Charged + Extra stops + Booking fee
 */

export type FormulaSettings = Pick<
  DeliverySettingsRow,
  | 'petrol_price'
  | 'diesel_price'
  | 'booking_fee'
  | 'commission_rate'
  | 'busy_cap'
  | 'pamodzi_discount'
  | 'scheduled_discount'
  | 'extra_stop_fee'
  | 'return_trip_rate'
>;

export type FormulaVehicle = Pick<
  DeliveryVehicleRateRow,
  | 'fuel'
  | 'km_per_litre'
  | 'base_fare'
  | 'allowance_short'
  | 'allowance_mid'
  | 'allowance_long'
  | 'per_minute'
  | 'minimum_fare'
>;

export type FormulaTrip = {
  distanceKm: number;
  minutes: number;
  service?: DeliveryService;
  townFactor?: number;
  busyFactor?: number;
  extraStops?: number;
  returnTrip?: boolean;
};

export type FormulaResult = {
  rates: { short: number; mid: number; long: number };
  bands: { short: number; mid: number; long: number };
  baseFare: number;
  distanceFare: number;
  timeFare: number;
  returnFare: number;
  busyFactor: number;
  discountRate: number;
  minimumApplied: boolean;
  tripFare: number;
  extras: number;
  bookingFee: number;
  total: number;
  riderEarnings: number;
  platformFee: number;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Postgres rounds halves away from zero; Math.round does too for positive numbers. */
const roundKwacha = (value: number) => Math.round(value);

/** Pump price ÷ km per litre + the vehicle's allowance, per band. */
export function perKmRates(vehicle: FormulaVehicle, settings: Pick<FormulaSettings, 'petrol_price' | 'diesel_price'>) {
  const fuel =
    vehicle.fuel === 'petrol' && vehicle.km_per_litre
      ? settings.petrol_price / vehicle.km_per_litre
      : vehicle.fuel === 'diesel' && vehicle.km_per_litre
        ? settings.diesel_price / vehicle.km_per_litre
        : 0;
  return {
    short: round2(fuel + vehicle.allowance_short),
    mid: round2(fuel + vehicle.allowance_mid),
    long: round2(fuel + vehicle.allowance_long),
  };
}

/** Kilometres in each band: the first 5, the next 10, and the rest. */
export function distanceBands(distanceKm: number) {
  return {
    short: Math.min(distanceKm, 5),
    mid: Math.min(Math.max(distanceKm - 5, 0), 10),
    long: Math.max(distanceKm - 15, 0),
  };
}

export function priceDelivery(vehicle: FormulaVehicle, settings: FormulaSettings, trip: FormulaTrip): FormulaResult {
  const service = trip.service ?? 'standard';
  const rates = perKmRates(vehicle, settings);
  const bands = distanceBands(trip.distanceKm);

  const distanceFare = round2(bands.short * rates.short + bands.mid * rates.mid + bands.long * rates.long);
  const timeFare = round2(trip.minutes * vehicle.per_minute);
  const returnFare = trip.returnTrip ? round2(distanceFare * settings.return_trip_rate) : 0;

  const busyFactor = service === 'standard' ? Math.min(Math.max(trip.busyFactor ?? 1, 1), settings.busy_cap) : 1;
  const discountRate =
    service === 'pamodzi' ? settings.pamodzi_discount : service === 'scheduled' ? settings.scheduled_discount : 0;

  const adjusted =
    (vehicle.base_fare + distanceFare + timeFare + returnFare) * (trip.townFactor ?? 1) * busyFactor * (1 - discountRate);
  const tripFare = roundKwacha(Math.max(vehicle.minimum_fare, adjusted));
  const extras = (trip.extraStops ?? 0) * settings.extra_stop_fee;
  const total = tripFare + extras + settings.booking_fee;
  const riderEarnings = round2(tripFare * (1 - settings.commission_rate) + extras);

  return {
    rates,
    bands,
    baseFare: vehicle.base_fare,
    distanceFare,
    timeFare,
    returnFare,
    busyFactor,
    discountRate,
    minimumApplied: vehicle.minimum_fare > adjusted,
    tripFare,
    extras,
    bookingFee: settings.booking_fee,
    total,
    riderEarnings,
    platformFee: round2(total - riderEarnings),
  };
}
