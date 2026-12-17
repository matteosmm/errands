import * as Location from 'expo-location';

import { config } from '@/constants/config';
import type { LatLng, PlaceSelection } from '@/types/models';

export type LocationPermission = 'granted' | 'denied' | 'undetermined';

export type ResolvedLocation = {
  coords: LatLng;
  label: string;
  city: string | null;
  /** True when this is the Lusaka fallback rather than a real GPS fix. */
  isFallback: boolean;
};

export const fallbackLocation: ResolvedLocation = {
  coords: {
    latitude: config.defaultRegion.latitude,
    longitude: config.defaultRegion.longitude,
  },
  label: config.defaultRegion.label,
  city: 'Lusaka',
  isFallback: true,
};

export const locationService = {
  async getPermissionStatus(): Promise<LocationPermission> {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status === Location.PermissionStatus.GRANTED) return 'granted';
    if (status === Location.PermissionStatus.DENIED) return 'denied';
    return 'undetermined';
  },

  async requestPermission(): Promise<LocationPermission> {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === Location.PermissionStatus.GRANTED) return 'granted';
    if (status === Location.PermissionStatus.DENIED) return 'denied';
    return 'undetermined';
  },

  /**
   * Best-effort current position.
   *
   * Denied permission is a normal state, not an error: the app keeps working
   * with a manually chosen location, so this resolves to the Lusaka fallback
   * instead of throwing.
   */
  async getCurrentLocation(options?: { requestIfNeeded?: boolean }): Promise<ResolvedLocation> {
    try {
      let permission = await locationService.getPermissionStatus();
      if (permission !== 'granted' && options?.requestIfNeeded) {
        permission = await locationService.requestPermission();
      }
      if (permission !== 'granted') return fallbackLocation;

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const coords = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      const place = await locationService.reverseGeocode(coords);

      return {
        coords,
        label: place?.label ?? 'Current location',
        city: place?.city ?? null,
        isFallback: false,
      };
    } catch (error) {
      console.warn('[errands] location lookup failed', error);
      return fallbackLocation;
    }
  },

  async reverseGeocode(coords: LatLng): Promise<PlaceSelection | null> {
    try {
      const [result] = await Location.reverseGeocodeAsync(coords);
      if (!result) return null;

      const parts = [result.name, result.district, result.city, result.region].filter(
        (part): part is string => Boolean(part),
      );
      // Keep it short — these strings sit in one line on a card.
      const label = Array.from(new Set(parts)).slice(0, 2).join(', ') || 'Selected location';

      return { ...coords, label, city: result.city ?? result.region ?? null };
    } catch (error) {
      console.warn('[errands] reverse geocode failed', error);
      return null;
    }
  },

  async searchPlaces(query: string): Promise<PlaceSelection[]> {
    const trimmed = query.trim();
    if (trimmed.length < 3) return [];

    try {
      const results = await Location.geocodeAsync(trimmed);
      const detailed = await Promise.all(
        results.slice(0, 5).map(async (result) => {
          const place = await locationService.reverseGeocode({
            latitude: result.latitude,
            longitude: result.longitude,
          });
          return (
            place ?? {
              latitude: result.latitude,
              longitude: result.longitude,
              label: trimmed,
              city: null,
            }
          );
        }),
      );
      return detailed;
    } catch (error) {
      console.warn('[errands] place search failed', error);
      return [];
    }
  },
};

/** Haversine distance in km — the same formula the database uses. */
export function distanceKm(from: LatLng, to: LatLng): number {
  const R = 6371;
  const dLat = ((to.latitude - from.latitude) * Math.PI) / 180;
  const dLon = ((to.longitude - from.longitude) * Math.PI) / 180;
  const lat1 = (from.latitude * Math.PI) / 180;
  const lat2 = (to.latitude * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLon / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function formatDistance(km: number | null | undefined): string {
  if (km == null || Number.isNaN(km)) return '';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}
