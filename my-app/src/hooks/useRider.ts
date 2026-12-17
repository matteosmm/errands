import { useQuery } from '@tanstack/react-query';

import { ridersApi } from '@/lib/api/riders';
import { useAuthStore } from '@/store/authStore';

export const riderKeys = {
  mine: (userId: string) => ['rider', 'me', userId] as const,
  admin: (status: string | null) => ['admin', 'riders', status] as const,
};

/** The signed-in member's rider state (patch 015). */
export function useRiderAccount() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  return useQuery({
    queryKey: riderKeys.mine(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: ridersApi.mine,
    staleTime: 30_000,
    retry: false,
  });
}

/** True only when the database says this account may take delivery jobs. */
export function useIsActiveRider(): boolean {
  return useRiderAccount().data?.status === 'active';
}
