import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const KEY = 'errands.staff.viewingAs';

export type StaffView = 'staff' | 'member';

type StaffViewState = {
  viewingAs: StaffView;
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  setViewingAs: (view: StaffView) => void;
  reset: () => void;
};

/**
 * Which side of the app a staff account is currently using.
 *
 * Staff default to the console. Without a stored preference the routing effect
 * could only redirect from the auth group or the root, so an account already
 * sitting in the member tabs — after a session restore, or after being promoted
 * mid-session — never moved. This makes the choice explicit and sticky, so the
 * shift happens from wherever they are and stays put once they switch.
 */
export const useStaffViewStore = create<StaffViewState>((set, get) => ({
  viewingAs: 'staff',
  isHydrated: false,

  async hydrate() {
    if (get().isHydrated) return;
    try {
      const stored = await AsyncStorage.getItem(KEY);
      set({
        viewingAs: stored === 'member' ? 'member' : 'staff',
        isHydrated: true,
      });
    } catch {
      set({ isHydrated: true });
    }
  },

  setViewingAs(view) {
    set({ viewingAs: view, isHydrated: true });
    void AsyncStorage.setItem(KEY, view).catch(() => undefined);
  },

  /**
   * Cleared on sign-out. The preference belongs to the account, not the phone —
   * without this, one moderator's "switch to the member app" would follow the
   * next person who signs in on a shared device.
   */
  reset() {
    set({ viewingAs: 'staff', isHydrated: true });
    void AsyncStorage.removeItem(KEY).catch(() => undefined);
  },
}));
