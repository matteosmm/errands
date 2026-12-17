import { Redirect, Stack } from 'expo-router';

import { useIsAdmin } from '@/hooks/useAdmin';
import { useAuthStore } from '@/store/authStore';
import { useTheme } from '@/theme';

/**
 * Gate for the admin console.
 *
 * This is convenience only — every screen behind it calls RPCs that check
 * `is_admin()` in the database, so a user who reached these routes by other
 * means would still get nothing back.
 */
export default function AdminLayout() {
  const { colors } = useTheme();
  const isAdmin = useIsAdmin();
  const isResolved = useAuthStore((state) => state.isProfileResolved);

  // Wait for the profile before deciding, or a slow load bounces an admin out.
  if (!isResolved) return null;
  if (!isAdmin) return <Redirect href="/(tabs)" />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
