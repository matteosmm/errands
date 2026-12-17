import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Appear, ShimmerSweep } from '@/components/motion';
import { radii, spacing } from '@/constants/theme';
import { AppError } from '@/lib/api/errors';

import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/* -------------------------------------------------------------------------- */
/* Empty                                                                       */
/* -------------------------------------------------------------------------- */

export type EmptyStateProps = {
  icon?: IconName;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function EmptyState({
  icon = 'file-tray-outline',
  title,
  message,
  actionLabel,
  onAction,
  style,
}: EmptyStateProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.centered, style]}>
      <Appear from="scale">
        <View style={styles.iconHalo}>
          <View style={styles.iconCircle}>
            <Icon name={icon} size={26} color={colors.accent} />
          </View>
        </View>
      </Appear>
      <Appear index={1}>
        <Text variant="subheading" center>
          {title}
        </Text>
      </Appear>
      {message ? (
        <Appear index={2}>
          <Text variant="body" tone="secondary" center style={styles.message}>
            {message}
          </Text>
        </Appear>
      ) : null}
      {actionLabel && onAction ? (
        <Appear index={3}>
          <Button label={actionLabel} onPress={onAction} fullWidth={false} size="sm" style={styles.action} />
        </Appear>
      ) : null}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Error                                                                       */
/* -------------------------------------------------------------------------- */

export type ErrorStateProps = {
  error: unknown;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * Never shows a raw stack trace. Offline gets its own copy because the fix is
 * different from a server-side failure.
 */
export function ErrorState({ error, onRetry, style }: ErrorStateProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const appError = error instanceof AppError ? error : null;
  const isOffline = appError?.kind === 'network';

  return (
    <View style={[styles.centered, style]}>
      <View style={[styles.iconCircle, styles.errorCircle]}>
        <Icon name={isOffline ? 'cloud-offline-outline' : 'alert-circle-outline'} size={26} color={colors.danger} />
      </View>
      <Text variant="subheading" center>
        {isOffline ? 'You are offline' : 'Something went wrong'}
      </Text>
      <Text variant="body" tone="secondary" center style={styles.message}>
        {appError?.message ?? 'Please try again in a moment.'}
      </Text>
      {onRetry ? (
        <Button
          label="Try again"
          variant="secondary"
          onPress={onRetry}
          fullWidth={false}
          size="sm"
          style={styles.action}
        />
      ) : null}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Skeleton                                                                    */
/* -------------------------------------------------------------------------- */

export type SkeletonProps = {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * A placeholder block with a band of light sweeping across it — reads as
 * "loading" far more clearly than a flat grey box, and every block on screen
 * sweeps in step because they share the same timing.
 */
export function Skeleton({ width = '100%', height = 16, radius = radii.sm, style }: SkeletonProps) {
  const { colors, isDark } = useTheme();
  const opacity = useSharedValue(0.55);

  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.9, { duration: 900 }), -1, true);
    return () => cancelAnimation(opacity);
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      style={[
        { width, height, borderRadius: radius, backgroundColor: isDark ? colors.surfaceRaised : colors.border, overflow: 'hidden' },
        animatedStyle,
        style,
      ]}
    >
      <ShimmerSweep color={isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.7)'} width={90} />
    </Animated.View>
  );
}

/** Placeholder matching the shape of an errand card, used while the feed loads. */
export function ErrandCardSkeleton() {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.skeletonCard}>
      <Skeleton height={132} radius={radii.md} />
      <View style={styles.skeletonRow}>
        <Skeleton width={38} height={38} radius={19} />
        <View style={styles.skeletonLines}>
          <Skeleton width="72%" height={14} />
          <Skeleton width="44%" height={12} />
        </View>
      </View>
    </View>
  );
}

export function ListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={{ gap: spacing.lg }}>
      {Array.from({ length: count }, (_, index) => (
        <ErrandCardSkeleton key={index} />
      ))}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.huge,
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
  },
  iconHalo: {
    padding: 8,
    borderRadius: 48,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  iconCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeSoft,
  },
  errorCircle: { backgroundColor: 'rgba(255, 92, 92, 0.14)' },
  message: { maxWidth: 300 },
  action: { marginTop: spacing.sm, paddingHorizontal: spacing.xxl },
  skeletonCard: {
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  skeletonLines: { flex: 1, gap: spacing.sm },
});
