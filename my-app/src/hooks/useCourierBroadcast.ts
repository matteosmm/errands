import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';

import { marketplaceApi } from '@/lib/api/marketplace';
import type { LatLng } from '@/types/models';

export type CourierBroadcastState = 'idle' | 'starting' | 'sharing' | 'denied' | 'error';

/** Minimum gap between reports, and minimum movement worth reporting. */
const MIN_INTERVAL_MS = 8_000;
const MIN_MOVE_M = 20;
const HEARTBEAT_MS = 30_000;

/**
 * While a delivery is on its way, the seller's phone reports its position so
 * the customer can watch it approach.
 *
 * Foreground only, deliberately: background location needs a separate,
 * heavily scrutinised permission and a persistent notification, which is a lot
 * to ask of a shop owner for a ten-minute drive. The screen says "keep this
 * open", and that is honest about what works.
 *
 * Reports are throttled (8 s and 20 m, with a 30 s heartbeat) — enough for a
 * smooth-looking map without spending the seller's data on a stationary phone.
 */
export function useCourierBroadcast(orderId: string | undefined, active: boolean) {
  const [state, setState] = useState<CourierBroadcastState>('idle');
  const [lastSent, setLastSent] = useState<{ at: number; position: LatLng } | null>(null);
  const lastRef = useRef<{ at: number; position: LatLng } | null>(null);

  useEffect(() => {
    if (!orderId || !active) {
      setState('idle');
      return;
    }

    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;

    const report = async (position: Location.LocationObject) => {
      const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      const previous = lastRef.current;
      const now = Date.now();
      if (previous) {
        const elapsed = now - previous.at;
        const moved = haversineMeters(previous.position, point);
        // Send when the courier has really moved, or as a heartbeat so the
        // customer's "updated … ago" never goes stale at a red light.
        const movedEnough = elapsed >= MIN_INTERVAL_MS && moved >= MIN_MOVE_M;
        if (!movedEnough && elapsed < HEARTBEAT_MS) return;
      }
      lastRef.current = { at: now, position: point };
      try {
        await marketplaceApi.updateCourierLocation(orderId, point, position.coords.heading ?? null);
        if (!cancelled) {
          setLastSent({ at: now, position: point });
          setState('sharing');
        }
      } catch {
        if (!cancelled) setState('error');
      }
    };

    void (async () => {
      setState('starting');
      const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (cancelled) return;
      if (!permission || permission.status !== 'granted') {
        setState('denied');
        return;
      }
      try {
        subscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: MIN_INTERVAL_MS, distanceInterval: MIN_MOVE_M },
          (position) => void report(position),
        );
        if (cancelled) subscription.remove();
      } catch {
        if (!cancelled) setState('error');
      }
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [orderId, active]);

  return { state, lastSent };
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
