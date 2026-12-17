import { Linking, Platform } from 'react-native';

import type { LatLng } from '@/types/models';

import type { TravelMode } from './routing';

/**
 * Hands turn-by-turn navigation to the phone's own maps app — Google Maps on
 * Android and the web, Apple Maps on iOS. The app draws the route and the
 * travel time itself; the drive is better left to an app built for it.
 */
export function openExternalDirections(to: LatLng, mode: TravelMode = 'driving'): void {
  const destination = `${to.latitude},${to.longitude}`;
  const google = `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=${
    mode === 'cycling' ? 'bicycling' : mode
  }`;
  const url =
    Platform.OS === 'ios'
      ? `http://maps.apple.com/?daddr=${destination}&dirflg=${mode === 'walking' ? 'w' : 'd'}`
      : google;
  void Linking.openURL(url).catch(() => void Linking.openURL(google));
}

export function externalMapsName(): string {
  return Platform.OS === 'ios' ? 'Apple Maps' : 'Google Maps';
}
