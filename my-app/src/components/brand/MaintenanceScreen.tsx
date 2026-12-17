import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Icon, Text } from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

import { BrandMark } from './BrandMark';

/**
 * Shown over the whole app while an admin has maintenance mode on.
 *
 * Staff never see it. Signed-out staff need a way to reach the login screen,
 * so `onStaffSignIn` reveals it — anyone who signs in that way and is not staff
 * lands straight back here.
 */
export function MaintenanceScreen({
  message,
  onRetry,
  onStaffSignIn,
}: {
  message: string | null;
  onRetry: () => void;
  onStaffSignIn?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const swing = useSharedValue(0);

  useEffect(() => {
    // A slow, gentle wrench turn — alive, not urgent.
    swing.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
        withTiming(-1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
      true,
    );
  }, [swing]);

  const iconStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${swing.value * 14}deg` }] }));

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
      <BrandMark size={32} />

      <View style={styles.body}>
        <Animated.View style={[styles.iconCircle, iconStyle]}>
          <Icon name="construct" size={34} color={colors.accent} />
        </Animated.View>
        <Text variant="title" center>
          Back shortly
        </Text>
        <Text variant="body" tone="secondary" center>
          {message ?? 'Errands is getting an upgrade. We will be back shortly.'}
        </Text>
        <Button label="Check again" variant="secondary" icon="refresh" fullWidth={false} onPress={onRetry} />
      </View>

      {onStaffSignIn ? (
        <Button label="Staff sign-in" variant="ghost" size="sm" fullWidth={false} onPress={onStaffSignIn} />
      ) : (
        <View />
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 20,
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: layout.screenPadding,
      backgroundColor: colors.background,
    },
    body: { alignItems: 'center', gap: spacing.lg, maxWidth: 420 },
    iconCircle: {
      width: 84,
      height: 84,
      borderRadius: 42,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
  });
