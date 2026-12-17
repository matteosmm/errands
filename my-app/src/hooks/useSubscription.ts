import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';

import { subscriptionsApi, type AccessStatus } from '@/lib/api/subscriptions';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { formatPlanPrice } from '@/utils/format';

/**
 * Job Seeker Pass state for the signed-in account.
 *
 * Only looking for work is paid: applying for errands and jobs needs the pass
 * (free for the first two weeks). Posting, selling, buying and sending parcels
 * are free for everyone, so nothing else checks this.
 */
export function useAccessStatus() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery<AccessStatus>({
    queryKey: ['subscription', 'status', userId],
    enabled: Boolean(userId),
    queryFn: subscriptionsApi.status,
    // Access can lapse mid-session, so do not cache it for long.
    staleTime: 60_000,
    refetchOnMount: true,
  });
}

export function useRefreshAccess() {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['subscription'] }),
    [queryClient],
  );
}

/**
 * Gate for applying for work — the one paid action.
 *
 * Returns a function that returns `true` when the action may proceed, and
 * otherwise sends the user to the Job Seeker Pass screen with an explanation.
 *
 * This is a courtesy, not the enforcement — the database rejects the write
 * regardless (see supabase/patches/011_job_seeker_pass.sql). Its job is to
 * explain *why* before the user fills in a whole form and loses the work.
 */
export function useRequireAccess() {
  const router = useRouter();
  const showToast = useUIStore((state) => state.showToast);
  const { data } = useAccessStatus();

  return useCallback(
    (action = 'apply for work') => {
      // Unknown state (still loading, or offline) is treated as allowed: the
      // database is the real gate, and blocking on a failed check would lock
      // out paying users whenever the network hiccups.
      if (!data || data.has_access) return true;

      const price = formatPlanPrice(data.plan);
      showToast(
        `Your free trial is over. Get the Job Seeker Pass${price ? ` (${price})` : ''} to ${action}.`,
        'info',
        4500,
      );
      router.push('/subscription');
      return false;
    },
    [data, router, showToast],
  );
}

/** Days left in the trial, or null when it is over or already paid. */
export function useTrialDaysLeft(): number | null {
  const { data } = useAccessStatus();
  if (!data?.in_trial || !data.trial_ends_at) return null;

  const ms = new Date(data.trial_ends_at).getTime() - Date.now();
  if (ms <= 0) return null;
  return Math.ceil(ms / (24 * 60 * 60 * 1000));
}
