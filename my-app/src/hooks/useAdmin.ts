import { useQuery } from '@tanstack/react-query';

import { adminApi } from '@/lib/api/admin';
import { useAuthStore } from '@/store/authStore';
import type { PaymentStatus, ReportStatus, SupportStatus, VerificationStatus } from '@/types/database';

/**
 * Whether the signed-in account can reach the admin console.
 *
 * Read straight off the profile, which the client cannot write: `role` is
 * revoked at the column level and a trigger rejects any change arriving through
 * the API. So this is a safe thing to branch the UI on — and every RPC behind
 * it re-checks `is_admin()` regardless.
 */
export function useIsAdmin(): boolean {
  const role = useAuthStore((state) => state.profile?.role);
  return role === 'admin' || role === 'moderator';
}

/**
 * Admins proper, as opposed to moderators. Gates money, platform switches,
 * staff roles, broadcasts and the audit log — mirrored by `is_full_admin()` in
 * every one of those RPCs.
 */
export function useIsFullAdmin(): boolean {
  return useAuthStore((state) => state.profile?.role === 'admin');
}

export function useAdminStats() {
  const isAdmin = useIsAdmin();

  return useQuery({
    queryKey: ['admin', 'stats'],
    enabled: isAdmin,
    queryFn: adminApi.stats,
    staleTime: 60_000,
  });
}

export function useAdminReports(status: ReportStatus = 'open') {
  const isAdmin = useIsAdmin();

  return useQuery({
    queryKey: ['admin', 'reports', status],
    enabled: isAdmin,
    queryFn: () => adminApi.listReports(status),
  });
}

export function useAdminUsers(search: string) {
  const isAdmin = useIsAdmin();

  return useQuery({
    queryKey: ['admin', 'users', search],
    enabled: isAdmin,
    queryFn: () => adminApi.listUsers(search),
  });
}

export function useAdminVerifications(status: VerificationStatus = 'pending') {
  const isAdmin = useIsAdmin();

  return useQuery({
    queryKey: ['admin', 'verifications', status],
    enabled: isAdmin,
    queryFn: () => adminApi.listVerifications(status),
  });
}

export function useAdminFinance(days: number) {
  const isFullAdmin = useIsFullAdmin();

  return useQuery({
    queryKey: ['admin', 'finance', days],
    enabled: isFullAdmin,
    queryFn: () => adminApi.finance(days),
    staleTime: 60_000,
  });
}

export function useAdminPayments(status: PaymentStatus | null, search: string) {
  const isFullAdmin = useIsFullAdmin();

  return useQuery({
    queryKey: ['admin', 'payments', status, search],
    enabled: isFullAdmin,
    queryFn: () => adminApi.listPayments(status, search),
  });
}

export function useAdminTickets(status: SupportStatus | 'active' = 'active') {
  const isAdmin = useIsAdmin();

  return useQuery({
    queryKey: ['admin', 'tickets', status],
    enabled: isAdmin,
    queryFn: () => adminApi.listTickets(status),
  });
}

export function useAdminActions() {
  const isFullAdmin = useIsFullAdmin();

  return useQuery({
    queryKey: ['admin', 'actions'],
    enabled: isFullAdmin,
    queryFn: () => adminApi.listActions(150),
  });
}
