import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const KEY = 'errands.voice.handsFree';

/**
 * - `off`: not listening — switched off, or paused (app in the background, or
 *   the voice screen itself has the microphone)
 * - `listening`: waiting for someone to say "Errand"
 * - `denied`: microphone or speech permission was refused
 * - `unavailable`: no speech recogniser on this phone or in this build
 *   (Expo Go does not include one)
 */
export type WakeStatus = 'off' | 'listening' | 'denied' | 'unavailable';

type VoiceWakeState = {
  /** The member's choice, remembered on this phone. Off until they opt in. */
  handsFree: boolean;
  isHydrated: boolean;
  status: WakeStatus;
  hydrate: () => Promise<void>;
  setHandsFree: (on: boolean) => void;
  setStatus: (status: WakeStatus) => void;
};

/**
 * Hands-free voice search: say "Errand" anywhere in the app to start it.
 *
 * Opt-in, because it keeps the microphone open while the app is on screen.
 */
export const useVoiceWakeStore = create<VoiceWakeState>((set, get) => ({
  handsFree: false,
  isHydrated: false,
  status: 'off',

  async hydrate() {
    if (get().isHydrated) return;
    try {
      const stored = await AsyncStorage.getItem(KEY);
      set({ handsFree: stored === 'on', isHydrated: true });
    } catch {
      set({ isHydrated: true });
    }
  },

  setHandsFree(on) {
    set({ handsFree: on, isHydrated: true, ...(on ? {} : { status: 'off' as const }) });
    void AsyncStorage.setItem(KEY, on ? 'on' : 'off').catch(() => undefined);
  },

  setStatus(status) {
    if (get().status !== status) set({ status });
  },
}));
