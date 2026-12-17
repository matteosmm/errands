import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import { useTabBarStore } from '@/store/tabBarStore';

/** Ignore anything smaller than this, or the bar flickers on tiny movements. */
const THRESHOLD = 10;
/** Never hide the bar while still near the top of the list. */
const TOP_GRACE = 24;

/**
 * Spreads onto a scrollable to hide the bottom navigation as the user reads
 * downwards and bring it back the moment they scroll up:
 *
 *     <ScrollView {...useTabBarAutoHide()} />
 *
 * The bar is always restored when the screen regains focus, so it can never be
 * left hidden on a screen the user navigated back to.
 */
export function useTabBarAutoHide() {
  const setHidden = useTabBarStore((state) => state.setHidden);
  const reveal = useTabBarStore((state) => state.reveal);
  const lastY = useRef(0);

  useFocusEffect(
    useCallback(() => {
      reveal();
      lastY.current = 0;
      return reveal;
    }, [reveal]),
  );

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      const delta = y - lastY.current;

      if (y <= TOP_GRACE) {
        lastY.current = y;
        setHidden(false);
        return;
      }
      if (Math.abs(delta) < THRESHOLD) return;

      lastY.current = y;
      setHidden(delta > 0);
    },
    [setHidden],
  );

  return { onScroll, scrollEventThrottle: 16 } as const;
}
