import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/ui';

const RINGS = 3;
const DURATION = 2400;

/**
 * Rings that keep expanding out of an icon — "searching nearby". Used while a
 * rider waits for requests and while a sender waits for a rider. Stands still
 * with "reduce motion" on.
 */
export function Radar({
  icon,
  color,
  background,
  size = 120,
  active = true,
}: {
  icon: IconName;
  color: string;
  background: string;
  size?: number;
  active?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const phases = [useSharedValue(0), useSharedValue(0), useSharedValue(0)];

  useEffect(() => {
    if (!active || reduceMotion) {
      phases.forEach((phase) => cancelAnimation(phase));
      return;
    }
    phases.forEach((phase, index) => {
      phase.value = 0;
      phase.value = withDelay(
        (DURATION / RINGS) * index,
        withRepeat(withTiming(1, { duration: DURATION, easing: Easing.out(Easing.quad) }), -1, false),
      );
    });
    return () => phases.forEach((phase) => cancelAnimation(phase));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reduceMotion]);

  const core = size * 0.42;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {phases.slice(0, RINGS).map((phase, index) => (
        <Ring key={index} phase={phase} size={size} color={color} visible={active && !reduceMotion} />
      ))}
      <View style={[styles.core, { width: core, height: core, borderRadius: core / 2, backgroundColor: background }]}>
        <Icon name={icon} size={core * 0.48} color={color} />
      </View>
    </View>
  );
}

function Ring({ phase, size, color, visible }: { phase: SharedValue<number>; size: number; color: string; visible: boolean }) {
  const style = useAnimatedStyle(() => ({
    opacity: visible ? (1 - phase.value) * 0.5 : 0,
    transform: [{ scale: 0.42 + phase.value * 0.58 }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.ring, { width: size, height: size, borderRadius: size / 2, borderColor: color }, style]}
    />
  );
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', borderWidth: 2 },
  core: { alignItems: 'center', justifyContent: 'center' },
});
