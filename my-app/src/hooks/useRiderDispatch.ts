import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { dispatchApi, type DeliveryOffer, type DispatchState } from '@/lib/api/dispatch';
import { useAuthStore } from '@/store/authStore';
import type { LatLng } from '@/types/models';

import { useRiderAccount } from './useRider';

export const dispatchKeys = {
  state: (userId: string) => ['rider', 'dispatch', userId] as const,
  sender: (errandId: string) => ['dispatch', 'sender', errandId] as const,
};

/** How often an online rider checks in: their position, and any request for them. */
const HEARTBEAT_MS = 20_000;

/** The rider's dispatch panel: online or not, requests nearby, the live offer. */
export function useDispatchState() {
  const userId = useAuthStore((state) => state.session?.user.id ?? '');
  const rider = useRiderAccount();
  return useQuery<DispatchState>({
    queryKey: dispatchKeys.state(userId),
    enabled: Boolean(userId) && rider.data?.status === 'active',
    queryFn: dispatchApi.state,
    refetchInterval: 60_000,
    retry: false,
  });
}

/** One position fix, asking for permission if needed. Null when refused or unavailable. */
export async function currentPosition(): Promise<LatLng | null> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') return null;
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { latitude: fix.coords.latitude, longitude: fix.coords.longitude };
  } catch {
    return null;
  }
}

/**
 * While the rider is online and the app is open: report where they are every
 * 20 seconds and pick up any request offered to them. Each check-in also moves
 * on requests other riders let expire, which is what keeps dispatch flowing
 * without a server-side scheduler.
 *
 * Foreground only, like the courier broadcast — background location needs a
 * separate permission and a persistent notification.
 */
export function useRiderPresence(onOffer: (offer: DeliveryOffer | null) => void) {
  const stateQuery = useDispatchState();
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? '');
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const lastPosition = useRef<LatLng | null>(null);
  const onOfferRef = useRef(onOffer);
  onOfferRef.current = onOffer;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => setAppActive(next === 'active'));
    return () => subscription.remove();
  }, []);

  const online = Boolean(stateQuery.data?.is_online);

  const beat = useCallback(async () => {
    const position = (await currentPosition()) ?? lastPosition.current;
    if (!position) return;
    lastPosition.current = position;
    try {
      onOfferRef.current(await dispatchApi.heartbeat(position));
    } catch {
      // Patchy data: the next beat will try again.
    }
  }, []);

  useEffect(() => {
    if (!online || !appActive) return;
    void beat();
    const timer = setInterval(() => void beat(), HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [online, appActive, beat]);

  // Coming back to the app: refresh the panel straight away.
  useEffect(() => {
    if (appActive && userId) void queryClient.invalidateQueries({ queryKey: dispatchKeys.state(userId) });
  }, [appActive, userId, queryClient]);

  return { online, state: stateQuery.data };
}
