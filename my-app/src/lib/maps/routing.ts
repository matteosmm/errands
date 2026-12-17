import { config } from '@/constants/config';
import { AppError } from '@/lib/api/errors';
import type { LatLng } from '@/types/models';

/**
 * Turn-by-turn routing, kept behind the same kind of abstraction as the map
 * renderer and the payment gateway.
 *
 * The default is OSRM's public server: keyless, so directions work out of the
 * box with no billing account. Mapbox Directions is used instead when a public
 * token is configured, since that is a supported service with an SLA — the
 * OSRM demo server explicitly is not, and should not be relied on in
 * production.
 */

export type TravelMode = 'driving' | 'walking' | 'cycling';

export type Route = {
  /** Decoded polyline, ready to hand to the map. */
  geometry: LatLng[];
  distanceMeters: number;
  durationSeconds: number;
  mode: TravelMode;
};

type DirectionsResponse = {
  code?: string;
  routes?: {
    distance: number;
    duration: number;
    geometry: { coordinates: [number, number][] };
  }[];
};

const OSRM_PROFILE: Record<TravelMode, string> = {
  driving: 'driving',
  walking: 'foot',
  cycling: 'bike',
};

const MAPBOX_PROFILE: Record<TravelMode, string> = {
  driving: 'driving',
  walking: 'walking',
  cycling: 'cycling',
};

function buildUrl(from: LatLng, to: LatLng, mode: TravelMode): string {
  const pair = `${from.longitude},${from.latitude};${to.longitude},${to.latitude}`;
  const token = config.map.apiKey;

  if (token.startsWith('pk.')) {
    return (
      `https://api.mapbox.com/directions/v5/mapbox/${MAPBOX_PROFILE[mode]}/${pair}` +
      `?geometries=geojson&overview=full&access_token=${token}`
    );
  }

  return (
    `https://router.project-osrm.org/route/v1/${OSRM_PROFILE[mode]}/${pair}` +
    `?overview=full&geometries=geojson`
  );
}

/**
 * Fetches a route between two points. Times out rather than hanging, because a
 * stalled directions request on a weak mobile connection should surface as a
 * retryable error, not a spinner that never resolves.
 */
export async function fetchRoute(
  from: LatLng,
  to: LatLng,
  mode: TravelMode = 'driving',
  timeoutMs = 12_000,
): Promise<Route> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(buildUrl(from, to, mode), { signal: controller.signal });
    if (!response.ok) {
      throw new AppError('Could not work out directions right now.', 'server', {
        code: String(response.status),
        retryable: true,
      });
    }

    const data = (await response.json()) as DirectionsResponse;
    const route = data.routes?.[0];

    if (!route || !route.geometry?.coordinates?.length) {
      throw new AppError('No route found between those two points.', 'not_found');
    }

    return {
      geometry: route.geometry.coordinates.map(([longitude, latitude]) => ({
        latitude,
        longitude,
      })),
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      mode,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AppError('Directions took too long. Check your connection.', 'network', {
        retryable: true,
      });
    }
    throw new AppError('Could not work out directions right now.', 'network', {
      cause: error,
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'less than a min';
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

export function formatRouteDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  if (meters < 10_000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 1000)} km`;
}
