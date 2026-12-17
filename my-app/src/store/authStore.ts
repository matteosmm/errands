import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';

import { authApi } from '@/lib/api/auth';
import { profilesApi } from '@/lib/api/profiles';
import { withTimeout, withTimeoutOr } from '@/lib/async/timeout';
import { notificationService } from '@/lib/notifications';
import { cacheKeys, offlineCache } from '@/lib/offline/cache';
import { useStaffViewStore } from '@/store/staffViewStore';
import type { ProfileRow, WorkerProfileRow } from '@/types/database';

type AuthState = {
  status: 'loading' | 'signed_out' | 'signed_in';
  session: Session | null;
  profile: ProfileRow | null;
  workerProfile: WorkerProfileRow | null;
  pushToken: string | null;
  /** Set when the profile shown came from disk rather than the network. */
  isStaleProfile: boolean;
  /**
   * True once a profile fetch has finished for the current session, however it
   * finished. Routing waits for this: a null profile means "no row exists" only
   * after it is set, and "still loading" before.
   */
  isProfileResolved: boolean;

  initialize: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  setProfile: (profile: ProfileRow) => void;
  setWorkerProfile: (workerProfile: WorkerProfileRow | null) => void;
  /** `everywhere` also ends the session on every other device. */
  signOut: (options?: { everywhere?: boolean }) => Promise<void>;
};

let unsubscribeAuth: (() => void) | null = null;

async function loadProfileBundle(userId: string) {
  const [profile, workerProfile] = await Promise.all([
    profilesApi.getMyProfile(),
    profilesApi.getWorkerProfile(userId).catch(() => null),
  ]);
  return { profile, workerProfile };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'loading',
  session: null,
  profile: null,
  workerProfile: null,
  pushToken: null,
  isStaleProfile: false,
  isProfileResolved: false,

  /**
   * Restores the persisted session, loads the profile and starts listening for
   * auth changes. Safe to call more than once — the listener is replaced.
   */
  async initialize() {
    try {
      // Bounded on purpose. `getSession()` refreshes an expiring token over the
      // network, and on a stalled mobile connection that await never settles —
      // which pins `status` at 'loading' and leaves the splash screen up
      // permanently, with no error anywhere to explain it. Eight seconds is
      // long enough for a slow 3G round trip and short enough that a dead
      // connection still lets the app open.
      const session = await withTimeout(authApi.getSession(), 8000, 'session restore');

      unsubscribeAuth?.();
      unsubscribeAuth = authApi.onAuthStateChange(async (nextSession) => {
        if (!nextSession) {
          set({
            status: 'signed_out',
            session: null,
            profile: null,
            workerProfile: null,
            isProfileResolved: true,
          });
          return;
        }
        if (nextSession.user.id === get().session?.user.id && get().profile) {
          set({ session: nextSession });
          return;
        }
        set({ session: nextSession, status: 'signed_in', isProfileResolved: false });
        await get().refreshProfile();
      });

      if (!session) {
        set({ status: 'signed_out', session: null, profile: null, workerProfile: null });
        return;
      }

      set({ session, status: 'signed_in', isProfileResolved: false });
      // Same reasoning — and `refreshProfile` already falls back to the cached
      // profile, so a timeout here degrades to offline mode rather than a hang.
      await withTimeoutOr(get().refreshProfile(), 8000, 'profile load', undefined);
      if (!get().isProfileResolved) {
        const cached = await offlineCache.get<ProfileRow>(cacheKeys.myProfile);
        set({ profile: cached, isStaleProfile: Boolean(cached), isProfileResolved: true });
      }

      // Push registration is best-effort and must never block startup.
      void notificationService.register(session.user.id).then((token) => set({ pushToken: token }));
    } catch (error) {
      console.warn('[errands] auth init failed', error);
      // Fall back to whatever profile we cached so the app is still usable.
      const cached = await offlineCache.get<ProfileRow>(cacheKeys.myProfile);
      set({
        status: cached ? 'signed_in' : 'signed_out',
        profile: cached,
        isStaleProfile: Boolean(cached),
        isProfileResolved: true,
      });
    }
  },

  async refreshProfile() {
    const userId = get().session?.user.id;
    if (!userId) return;

    try {
      const { profile, workerProfile } = await loadProfileBundle(userId);
      set({ profile, workerProfile, isStaleProfile: false, isProfileResolved: true });
      if (profile) void offlineCache.set(cacheKeys.myProfile, profile);
    } catch (error) {
      console.warn('[errands] profile refresh failed', error);
      const cached = await offlineCache.get<ProfileRow>(cacheKeys.myProfile);
      set({ isProfileResolved: true });
      if (cached) set({ profile: cached, isStaleProfile: true });
    }
  },

  setProfile(profile) {
    set({ profile, isStaleProfile: false });
    void offlineCache.set(cacheKeys.myProfile, profile);
  },

  setWorkerProfile(workerProfile) {
    set({ workerProfile });
  },

  async signOut(options) {
    const { pushToken } = get();
    await notificationService.unregister(pushToken).catch(() => undefined);
    await authApi.signOut(options?.everywhere ? 'global' : 'local');
    await offlineCache.clear();
    useStaffViewStore.getState().reset();
    set({
      status: 'signed_out',
      session: null,
      profile: null,
      workerProfile: null,
      pushToken: null,
      isStaleProfile: false,
      isProfileResolved: true,
    });
  },
}));

/** Convenience selectors — components subscribe to the narrowest slice. */
export const useSession = () => useAuthStore((state) => state.session);
export const useCurrentUserId = () => useAuthStore((state) => state.session?.user.id ?? null);
export const useProfile = () => useAuthStore((state) => state.profile);
export const useIsWorker = () => useAuthStore((state) => Boolean(state.workerProfile));
