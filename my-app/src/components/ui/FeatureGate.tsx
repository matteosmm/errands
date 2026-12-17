import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { layout, spacing } from '@/constants/theme';
import { useFeature } from '@/hooks/useFeatures';
import { useGoBack } from '@/hooks/useGoBack';
import { useAuthStore } from '@/store/authStore';
import { useThemedStyles, type ThemeColors } from '@/theme';
import type { AppFeatureKey } from '@/types/database';

import { EmptyState } from './States';

/**
 * Wraps a screen whose feature an admin can switch off.
 *
 * Shortcuts to it are hidden already, but a deep link, a notification or an old
 * back-stack entry can still land here — so the screen itself explains, rather
 * than letting every action fail against the database trigger. Staff see the
 * real screen, so they can check a feature before switching it back on.
 */
export function FeatureGate({
  feature,
  title,
  children,
}: {
  feature: AppFeatureKey;
  /** e.g. "The marketplace" — completes "… is paused right now". */
  title: string;
  children: ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const goBack = useGoBack('/(tabs)');
  const { enabled } = useFeature(feature);
  const role = useAuthStore((state) => state.profile?.role);
  const isStaff = role === 'admin' || role === 'moderator';

  if (enabled || isStaff) return <>{children}</>;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.huge }]}>
      <EmptyState
        icon="pause-circle-outline"
        title={`${title} is paused right now`}
        message="Our team has switched it off for a little while. Please check back soon."
        actionLabel="Go back"
        onAction={() => goBack()}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: layout.screenPadding },
  });
