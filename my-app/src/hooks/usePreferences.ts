import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

const KEY = 'errands.preferences';

export type Preferences = {
  pushApplications: boolean;
  pushMessages: boolean;
  pushJobUpdates: boolean;
  pushMarketing: boolean;
  shareLocation: boolean;
  showProfileInSearch: boolean;
  dataSaver: boolean;
};

export const defaultPreferences: Preferences = {
  pushApplications: true,
  pushMessages: true,
  pushJobUpdates: true,
  pushMarketing: false,
  shareLocation: true,
  showProfileInSearch: true,
  // Off by default: most users would rather see photos than save a few MB.
  dataSaver: false,
};

/**
 * Device-level preferences. These are not account settings — they describe how
 * this phone behaves, so they live on the phone.
 */
export function usePreferences() {
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!active) return;
        if (raw) setPreferences({ ...defaultPreferences, ...(JSON.parse(raw) as Preferences) });
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const update = useCallback(async <K extends keyof Preferences>(key: K, value: Preferences[K]) => {
    setPreferences((current) => {
      const next = { ...current, [key]: value };
      void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  }, []);

  return { preferences, update, isLoading };
}
