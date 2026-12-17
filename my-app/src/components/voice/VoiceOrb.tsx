import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { PressableScale } from '@/components/motion';
import { Icon } from '@/components/ui';
import { useTheme } from '@/theme';

export type VoiceOrbState = 'idle' | 'listening' | 'thinking';

const SIZE = 116;

/**
 * The microphone button for voice search.
 *
 * Idle, it breathes slowly so it reads as "tap me". Listening, ripples run out
 * of it and a halo swells with the speaker's voice, so people can see they are
 * being heard. Thinking, an arc circles it while the request is understood.
 */
export function VoiceOrb({
  state,
  level,
  onPress,
  disabled,
}: {
  state: VoiceOrbState;
  /** 0–1 loudness while listening. */
  level: number;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const ripple = useSharedValue(0);
  const spin = useSharedValue(0);
  const loudness = useSharedValue(0);

  useEffect(() => {
    ripple.value = 0;
    ripple.value = withRepeat(
      withTiming(1, { duration: state === 'listening' ? 1300 : 2600, easing: Easing.out(Easing.quad) }),
      -1,
      false,
    );
    if (state === 'thinking') {
      spin.value = 0;
      spin.value = withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1, false);
    } else {
      cancelAnimation(spin);
    }
    return () => {
      cancelAnimation(ripple);
      cancelAnimation(spin);
    };
  }, [state, ripple, spin]);

  useEffect(() => {
    loudness.value = withSpring(state === 'listening' ? level : 0, { damping: 14, stiffness: 200 });
  }, [level, state, loudness]);

  const listening = state === 'listening';

  const outerRing = useAnimatedStyle(() => ({
    opacity: (1 - ripple.value) * (listening ? 0.5 : 0.28),
    transform: [{ scale: 1 + ripple.value * (listening ? 0.75 : 0.32) }],
  }));
  const innerRing = useAnimatedStyle(() => {
    const phase = (ripple.value + 0.5) % 1;
    return {
      opacity: listening ? (1 - phase) * 0.45 : 0,
      transform: [{ scale: 1 + phase * 0.75 }],
    };
  });
  const halo = useAnimatedStyle(() => ({
    opacity: 0.18 + loudness.value * 0.4,
    transform: [{ scale: 1.04 + loudness.value * 0.38 }],
  }));
  const arc = useAnimatedStyle(() => ({
    opacity: state === 'thinking' ? 1 : 0,
    transform: [{ rotate: `${spin.value * 360}deg` }],
  }));

  const icon = state === 'listening' ? 'stop' : state === 'thinking' ? 'sparkles' : 'mic';
  const label =
    state === 'listening' ? 'Stop and search' : state === 'thinking' ? 'Understanding your request' : 'Start speaking';

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <Animated.View pointerEvents="none" style={[styles.ring, { backgroundColor: colors.lime }, outerRing]} />
      <Animated.View pointerEvents="none" style={[styles.ring, { backgroundColor: colors.lime }, innerRing]} />
      <Animated.View pointerEvents="none" style={[styles.ring, { backgroundColor: colors.lime }, halo]} />
      <Animated.View
        pointerEvents="none"
        style={[styles.arc, { borderTopColor: colors.lime, borderRightColor: colors.lime }, arc]}
      />
      <PressableScale
        onPress={onPress}
        disabled={disabled || state === 'thinking'}
        haptic="light"
        scaleTo={0.93}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy: state === 'thinking' }}
        style={[styles.core, { backgroundColor: colors.lime, shadowColor: colors.lime }]}
      >
        <Icon name={icon} size={state === 'listening' ? 34 : 42} color={colors.onPrimary} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: SIZE * 2, height: SIZE * 2, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
  arc: {
    position: 'absolute',
    width: SIZE + 22,
    height: SIZE + 22,
    borderRadius: (SIZE + 22) / 2,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  core: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 22,
    elevation: 10,
  },
});
