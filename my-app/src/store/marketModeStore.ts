import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const KEY = 'errands.market.mode';

export type MarketMode = 'customer' | 'business';

type MarketModeState = {
  /** null until chosen — Smart Market asks on the first visit. */
  mode: MarketMode | null;
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  setMode: (mode: MarketMode) => void;
};

/**
 * Whether the member is in Smart Market to shop or to run a business.
 *
 * Asked once and remembered on the device, with a switch in the header —
 * most people are one or the other most of the time, and the two sides want
 * very different first screens.
 */
export const useMarketModeStore = create<MarketModeState>((set, get) => ({
  mode: null,
  isHydrated: false,

  async hydrate() {
    if (get().isHydrated) return;
    try {
      const stored = await AsyncStorage.getItem(KEY);
      set({
        mode: stored === 'customer' || stored === 'business' ? stored : null,
        isHydrated: true,
      });
    } catch {
      set({ isHydrated: true });
    }
  },

  setMode(mode) {
    set({ mode, isHydrated: true });
    void AsyncStorage.setItem(KEY, mode).catch(() => undefined);
  },
}));
