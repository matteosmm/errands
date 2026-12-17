import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const KEY = 'errands.onboarding.seen';

type OnboardingState = {
  /** null while the value is still being read from disk. */
  hasSeen: boolean | null;
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  complete: () => Promise<void>;
  reset: () => Promise<void>;
};

/**
 * Whether the intro carousel has been shown, persisted on the device so
 * returning users skip it even before signing in.
 *
 * This is a store rather than a `useState` hook on purpose. Both the root
 * layout's routing effect and the onboarding screen read it, and with local
 * state each got its own copy: finishing onboarding flipped the screen's copy
 * but not the layout's, so the layout immediately redirected back to
 * onboarding and "Get Started" could never go anywhere.
 */
export const useOnboardingStore = create<OnboardingState>((set, get) => ({
  hasSeen: null,
  isHydrated: false,

  async hydrate() {
    if (get().isHydrated) return;
    try {
      const value = await AsyncStorage.getItem(KEY);
      set({ hasSeen: value === 'true', isHydrated: true });
    } catch {
      set({ hasSeen: false, isHydrated: true });
    }
  },

  async complete() {
    // Set state before persisting: navigation happens immediately after this
    // resolves, and the routing effect must already see the new value.
    set({ hasSeen: true, isHydrated: true });
    await AsyncStorage.setItem(KEY, 'true').catch(() => undefined);
  },

  async reset() {
    set({ hasSeen: false, isHydrated: true });
    await AsyncStorage.removeItem(KEY).catch(() => undefined);
  },
}));

export function useOnboarding() {
  const hasSeen = useOnboardingStore((state) => state.hasSeen);
  const complete = useOnboardingStore((state) => state.complete);
  const reset = useOnboardingStore((state) => state.reset);

  return { hasSeen, isLoading: hasSeen === null, complete, reset };
}
