import { useQuery } from '@tanstack/react-query';

import { fetchRoute, type TravelMode } from '@/lib/maps/routing';
import type { LatLng } from '@/types/models';

/** ~100 m: close enough that a route through it is the same route. */
const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Route, distance and travel time between two points, cached.
 *
 * Keyed on rounded coordinates so a courier creeping along, or a user standing
 * still with a jittery GPS, does not trigger a directions request every few
 * seconds — only real movement does.
 */
export function useTravelEstimate(
  from: LatLng | null | undefined,
  to: LatLng | null | undefined,
  mode: TravelMode = 'driving',
  enabled = true,
) {
  return useQuery({
    queryKey: [
      'route',
      mode,
      from ? round(from.latitude) : null,
      from ? round(from.longitude) : null,
      to ? round(to.latitude) : null,
      to ? round(to.longitude) : null,
    ],
    enabled: enabled && Boolean(from && to),
    queryFn: () => fetchRoute(from as LatLng, to as LatLng, mode),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
