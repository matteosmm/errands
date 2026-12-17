import { useRouter } from 'expo-router';
import { useCallback } from 'react';

/**
 * A back action that always has somewhere to go.
 *
 * `router.back()` dispatches GO_BACK, which the navigator drops on the floor
 * with "The action 'GO_BACK' was not handled by any navigator" whenever there
 * is no history to pop — after a `router.replace`, on a deep link straight into
 * a detail screen, or on the first screen after sign-in. The user taps the
 * chevron and nothing happens.
 *
 * This falls back to a sensible destination instead, so every back chevron in
 * the app is guaranteed to do something.
 *
 * @param fallback where to land when there is nothing to pop. Defaults to the
 *   home tab; pass a closer parent where one makes sense (an errand's detail
 *   screen from its applicants list, say).
 */
export function useGoBack(fallback: string = '/(tabs)') {
  const router = useRouter();

  return useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(fallback as never);
  }, [router, fallback]);
}
