import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { spacing } from '@/constants/theme';

import { Text } from '../ui/Text';

import { BrandFooter } from './BrandFooter';
import { BrandMark } from './BrandMark';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * The branded loading screen.
 *
 * Deliberately an overlay rather than a route. As `app/index.tsx` it collided
 * with `app/(tabs)/index.tsx` — a route group adds no path segment, so both
 * claimed `/` and expo-router rendered them on top of each other, stacking two
 * copies of the wordmark whenever the app opened straight into the tabs.
 */
export function SplashOverlay() {
  const styles = useThemedStyles(createStyles);
  const markOpacity = useSharedValue(0);
  const markScale = useSharedValue(0.92);
  const taglineOpacity = useSharedValue(0);

  useEffect(() => {
    markOpacity.value = withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) });
    markScale.value = withTiming(1, { duration: 640, easing: Easing.out(Easing.back(1.4)) });
    taglineOpacity.value = withDelay(320, withTiming(1, { duration: 460 }));
  }, [markOpacity, markScale, taglineOpacity]);

  const markStyle = useAnimatedStyle(() => ({
    opacity: markOpacity.value,
    transform: [{ scale: markScale.value }],
  }));

  const taglineStyle = useAnimatedStyle(() => ({ opacity: taglineOpacity.value }));

  return (
    <View style={styles.container} pointerEvents="auto">
      <Animated.View style={markStyle}>
        <BrandMark size={56} />
      </Animated.View>

      <Animated.View style={taglineStyle}>
        <Text variant="body" tone="secondary" center style={styles.tagline}>
          Get it done. Nearby.
        </Text>
      </Animated.View>

      <Animated.View style={[styles.footer, taglineStyle]}>
        <BrandFooter />
      </Animated.View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    gap: spacing.lg,
  },
  tagline: { letterSpacing: 0.4 },
  footer: { position: 'absolute', bottom: spacing.huge, left: 0, right: 0 },
});
