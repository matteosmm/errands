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
  type SharedValue,
} from 'react-native-reanimated';

const BAR_COUNT = 29;
const MAX_HEIGHT = 44;
const MIN_HEIGHT = 4;

/**
 * A live waveform under the voice orb.
 *
 * One looping clock drives every bar on the UI thread; each bar offsets it by
 * its own phase and is shaped by an envelope that is tallest in the middle, so
 * the whole thing reads as one voice rather than 29 random bars. Loudness
 * scales the amplitude with a spring, so it swells and settles like speech.
 */
export function VoiceWaveform({ active, level, color }: { active: boolean; level: number; color: string }) {
  const clock = useSharedValue(0);
  const amplitude = useSharedValue(0);

  useEffect(() => {
    if (!active) {
      cancelAnimation(clock);
      return;
    }
    clock.value = 0;
    clock.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(clock);
  }, [active, clock]);

  useEffect(() => {
    // Platforms without metering still get a gentle, visible "listening" swell.
    const target = active ? Math.max(level, 0.22) : 0.04;
    amplitude.value = withSpring(target, { damping: 12, stiffness: 160, mass: 0.7 });
  }, [active, level, amplitude]);

  return (
    <View style={styles.row} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: BAR_COUNT }, (_, index) => (
        <Bar key={index} index={index} clock={clock} amplitude={amplitude} color={color} />
      ))}
    </View>
  );
}

function Bar({
  index,
  clock,
  amplitude,
  color,
}: {
  index: number;
  clock: SharedValue<number>;
  amplitude: SharedValue<number>;
  color: string;
}) {
  const envelope = Math.sin((Math.PI * (index + 0.5)) / BAR_COUNT);
  const phase = (index * 0.137) % 1;
  const speed = 1 + (index % 3) * 0.35;

  const style = useAnimatedStyle(() => {
    const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * (clock.value * speed + phase));
    const energy = Math.min(1, amplitude.value * envelope * (0.35 + 0.65 * wave) * 1.6);
    return {
      height: MIN_HEIGHT + (MAX_HEIGHT - MIN_HEIGHT) * energy,
      opacity: 0.35 + 0.65 * Math.min(1, amplitude.value * 1.4 + 0.1),
    };
  });

  return <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  row: {
    height: MAX_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  bar: { width: 4, borderRadius: 2 },
});
