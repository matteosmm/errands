import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { featuresApi, OFF_BY_DEFAULT } from '@/lib/api/features';
import type { AppFeatureKey, AppFeatureRow } from '@/types/database';

const FEATURES_KEY = ['features'] as const;

/** Every switch, keyed. Cached for a minute and refreshed live by `useFeatureSync`. */
export function useFeatureFlags() {
  return useQuery({
    queryKey: FEATURES_KEY,
    queryFn: featuresApi.list,
    staleTime: 60_000,
    // A failed read must never take features away; `useFeature` falls back to
    // the defaults while this retries quietly.
    retry: 2,
  });
}

export type FeatureState = {
  enabled: boolean;
  /** The admin-written message, for switches that carry one. */
  message: string | null;
  row: AppFeatureRow | null;
};

export function useFeature(key: AppFeatureKey): FeatureState {
  const { data } = useFeatureFlags();

  return useMemo(() => {
    const row = data?.find((feature) => feature.key === key) ?? null;
    if (!row) return { enabled: !OFF_BY_DEFAULT.has(key), message: null, row: null };
    const message = typeof row.value?.message === 'string' && row.value.message.trim() ? row.value.message.trim() : null;
    return { enabled: row.enabled, message, row };
  }, [data, key]);
}

/** For screens that gate several things at once, e.g. a list of shortcuts. */
export function useFeatureCheck(): (key: AppFeatureKey) => boolean {
  const { data } = useFeatureFlags();

  return useMemo(() => {
    const enabled = new Map((data ?? []).map((row) => [row.key, row.enabled]));
    return (key: AppFeatureKey) => enabled.get(key) ?? !OFF_BY_DEFAULT.has(key);
  }, [data]);
}

/**
 * Mounted once at the root: a switch flipped in the console reaches every open
 * app within a second, rather than on the next cold start. Matters most for
 * maintenance mode, which is only useful if it takes effect now.
 */
export function useFeatureSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    return featuresApi.subscribe(() => {
      void queryClient.invalidateQueries({ queryKey: FEATURES_KEY });
    });
  }, [queryClient]);
}
