import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useTravelEstimate } from '@/hooks/useTravelEstimate';
import { deliveryApi, type DeliveryQuoteRequest } from '@/lib/api/delivery';
import { useUIStore } from '@/store/uiStore';
import type { DeliverySettingsRow, DeliveryVehicle, DeliveryVehicleRateRow } from '@/types/database';
import type { LatLng } from '@/types/models';

const RATE_CARD_STALE = 5 * 60 * 1000;

export function useDeliverySettings() {
  return useQuery({ queryKey: ['delivery', 'settings'], queryFn: deliveryApi.settings, staleTime: RATE_CARD_STALE });
}

export function useDeliveryVehicles() {
  return useQuery({ queryKey: ['delivery', 'vehicles'], queryFn: deliveryApi.vehicles, staleTime: RATE_CARD_STALE });
}

export function useDeliveryTowns(enabled = true) {
  return useQuery({ queryKey: ['delivery', 'towns'], queryFn: deliveryApi.towns, staleTime: RATE_CARD_STALE, enabled });
}

/** Road distance (km) and time (min) for a trip, from the app's routing. */
export function useTripRoute(from: LatLng | null, to: LatLng | null) {
  const travel = useTravelEstimate(from, to, 'driving', Boolean(from && to));
  return {
    distanceKm: travel.data ? travel.data.distanceMeters / 1000 : null,
    durationMin: travel.data ? travel.data.durationSeconds / 60 : null,
    geometry: travel.data?.geometry ?? null,
    // Settled once routing has answered or given up; quotes wait for it so
    // the first price shown is the road price, not a straight-line guess.
    settled: !from || !to || !travel.isFetching,
  };
}

const round = (value: number | null | undefined, places: number) =>
  value == null ? null : Number(value.toFixed(places));

/**
 * Prices every vehicle for a trip. Quotes are held server-side for a few
 * minutes, so they refresh well before they expire.
 */
export function useDeliveryQuote(request: DeliveryQuoteRequest | null) {
  return useQuery({
    queryKey: [
      'delivery',
      'quote',
      request && {
        pickup: [round(request.pickup.latitude, 5), round(request.pickup.longitude, 5)],
        dropoff: [round(request.dropoff.latitude, 5), round(request.dropoff.longitude, 5)],
        distance: round(request.distanceKm, 1),
        duration: round(request.durationMin, 0),
        town: request.pickup.city ?? request.dropoff.city ?? null,
        size: request.parcelSize,
        service: request.service,
        returnTrip: request.returnTrip ?? false,
        stops: request.extraStops ?? 0,
      },
    ],
    queryFn: () => deliveryApi.quote(request!),
    enabled: request !== null,
    staleTime: 4 * 60 * 1000,
    refetchInterval: 8 * 60 * 1000,
    placeholderData: (previous) => previous,
  });
}

export function useCreateParcelErrand() {
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: ({ quoteId, details }: { quoteId: string; details: string }) =>
      deliveryApi.createParcelErrand(quoteId, details),
    onSuccess: () => {
      showToast('Delivery posted. Riders nearby can accept it now.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['errands'] });
    },
    onError: (error) => {
      showError(error, 'Could not send that parcel request.');
      // An expired or used quote: fetch fresh prices.
      void queryClient.invalidateQueries({ queryKey: ['delivery', 'quote'] });
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Admin                                                                       */
/* -------------------------------------------------------------------------- */

export function useUpdateDeliverySettings() {
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  return useMutation({
    mutationFn: (patch: Partial<DeliverySettingsRow>) => deliveryApi.updateSettings(patch),
    onSuccess: (settings) => {
      queryClient.setQueryData(['delivery', 'settings'], settings);
      void queryClient.invalidateQueries({ queryKey: ['delivery', 'quote'] });
      showToast('Delivery pricing saved.', 'success');
    },
    onError: (error) => showError(error, 'Could not save delivery settings.'),
  });
}

export function useUpdateDeliveryVehicle() {
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  return useMutation({
    mutationFn: ({ vehicle, patch }: { vehicle: DeliveryVehicle; patch: Partial<DeliveryVehicleRateRow> }) =>
      deliveryApi.updateVehicle(vehicle, patch),
    onSuccess: (row) => {
      queryClient.setQueryData<DeliveryVehicleRateRow[]>(['delivery', 'vehicles'], (current) =>
        current?.map((entry) => (entry.vehicle === row.vehicle ? row : entry)),
      );
      void queryClient.invalidateQueries({ queryKey: ['delivery', 'quote'] });
      showToast(`${row.label} rates saved.`, 'success');
    },
    onError: (error) => showError(error, 'Could not save those rates.'),
  });
}

export function useUpsertDeliveryTown() {
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  return useMutation({
    mutationFn: ({ town, factor, busyOverride }: { town: string; factor: number; busyOverride: number | null }) =>
      deliveryApi.upsertTown(town, factor, busyOverride),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['delivery', 'towns'] });
      showToast(`${row.label} saved.`, 'success');
    },
    onError: (error) => showError(error, 'Could not save that town.'),
  });
}

export function useDeleteDeliveryTown() {
  const queryClient = useQueryClient();
  const showError = useUIStore((state) => state.showError);
  return useMutation({
    mutationFn: (town: string) => deliveryApi.deleteTown(town),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['delivery', 'towns'] }),
    onError: (error) => showError(error, 'Could not remove that town.'),
  });
}
