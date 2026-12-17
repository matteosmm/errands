import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState, Icon, Text } from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useIsFullAdmin } from '@/hooks/useAdmin';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * Header and frame shared by every console screen.
 *
 * `adminOnly` screens deal with money or platform-wide controls. Moderators can
 * reach the route by URL, so it says why it is empty rather than failing every
 * request — the RPCs refuse them regardless.
 */
export function AdminScaffold({
  title,
  subtitle,
  right,
  adminOnly = false,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  adminOnly?: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const goBack = useGoBack('/admin');
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const isFullAdmin = useIsFullAdmin();

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.titles}>
          <Text variant="heading" numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="micro" tone="muted" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right}
      </View>

      {adminOnly && !isFullAdmin ? (
        <EmptyState
          icon="lock-closed-outline"
          title="Administrators only"
          message="Moderators handle complaints, users, verifications and support. Ask an administrator if you need this."
        />
      ) : (
        children
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.lg,
    },
    titles: { flex: 1, gap: 2 },
  });
