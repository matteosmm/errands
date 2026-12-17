import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';

/**
 * The app's motion vocabulary.
 *
 * Everything animated goes through these few pieces so the whole app moves the
 * same way: springs rather than linear tweens (they settle the way physical
 * things do and never feel mechanical), short distances, and nothing that
 * makes a user wait. Reanimated runs them on the UI thread, so they stay smooth
 * on the mid-range Android phones the app is built for even while JS is busy,
 * and every one honours the system "reduce motion" setting by default.
 */

export const springs = {
  /** Press feedback: quick to sink, a touch of bounce on release. */
  press: { damping: 18, stiffness: 340, mass: 0.6 },
  /** Things arriving on screen. */
  enter: { damping: 20, stiffness: 190, mass: 0.85 },
} as const;

/* -------------------------------------------------------------------------- */
/* Press                                                                       */
/* -------------------------------------------------------------------------- */

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type PressableScaleProps = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  /** How far it sinks while held. 0.97 suits cards; buttons use a little more. */
  scaleTo?: number;
  haptic?: 'light' | 'selection' | false;
  children?: ReactNode;
};

/** A Pressable that sinks under the finger and springs back on release. */
export function PressableScale({
  style,
  scaleTo = 0.97,
  haptic = false,
  onPressIn,
  onPressOut,
  onPress,
  disabled,
  children,
  ...rest
}: PressableScaleProps) {
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - (1 - scaleTo) * pressed.value }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(event) => {
        pressed.value = withSpring(1, springs.press);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        pressed.value = withSpring(0, springs.press);
        onPressOut?.(event);
      }}
      onPress={(event) => {
        if (haptic && process.env.EXPO_OS !== 'web') {
          void (haptic === 'selection'
            ? Haptics.selectionAsync()
            : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
        }
        onPress?.(event);
      }}
      style={[style, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

/* -------------------------------------------------------------------------- */
/* Enter                                                                       */
/* -------------------------------------------------------------------------- */

/** Beyond this many rows the stagger stops growing — nobody waits for row 30. */
const MAX_STAGGERED = 8;
const STAGGER_MS = 45;

export type AppearProps = {
  children: ReactNode;
  /** Position in a list; staggers the entrance so rows cascade in. */
  index?: number;
  delay?: number;
  from?: 'below' | 'above' | 'fade' | 'scale';
  style?: StyleProp<ViewStyle>;
};

/** Mount animation for cards, rows and panels. */
export function Appear({ children, index = 0, delay = 0, from = 'below', style }: AppearProps) {
  const wait = delay + Math.min(index, MAX_STAGGERED) * STAGGER_MS;

  const entering =
    from === 'fade'
      ? FadeIn.delay(wait).duration(260)
      : from === 'scale'
        ? ZoomIn.delay(wait).springify().damping(springs.enter.damping).stiffness(springs.enter.stiffness)
        : (from === 'above' ? FadeInUp : FadeInDown)
            .delay(wait)
            .springify()
            .damping(springs.enter.damping)
            .stiffness(springs.enter.stiffness)
            .mass(springs.enter.mass);

  return (
    <Animated.View entering={entering} style={style}>
      {children}
    </Animated.View>
  );
}

/* -------------------------------------------------------------------------- */
/* Ambient loops                                                               */
/* -------------------------------------------------------------------------- */
//
// Slow, small, and always optional: every loop below stands still when the
// system "reduce motion" setting is on, and none of them carries meaning a
// user could miss by not seeing it move.

/** Drifts its child gently up and down — for badges and chips floating on a photo. */
export function Floating({
  children,
  distance = 6,
  duration = 2600,
  delay = 0,
  style,
}: {
  children: ReactNode;
  distance?: number;
  duration?: number;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduceMotion = useReducedMotion();
  const phase = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    phase.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true),
    );
    return () => cancelAnimation(phase);
  }, [reduceMotion, phase, duration, delay]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (phase.value - 0.5) * distance * 2 }],
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

/**
 * A very slow zoom and drift on a photograph — the "Ken Burns" move that keeps
 * a hero image alive without ever pulling attention. Fills its parent.
 */
export function KenBurns({ children, duration = 16000, zoom = 0.08 }: { children: ReactNode; duration?: number; zoom?: number }) {
  const reduceMotion = useReducedMotion();
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    t.value = withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(t);
  }, [reduceMotion, t, duration]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + t.value * zoom }, { translateX: t.value * -8 }, { translateY: t.value * -4 }],
  }));

  return <Animated.View style={[StyleSheet.absoluteFill, animatedStyle]}>{children}</Animated.View>;
}

/** A dot with a ring that keeps expanding out of it — "this is live". */
export function PulseDot({ color, size = 8 }: { color: string; size?: number }) {
  const reduceMotion = useReducedMotion();
  const ring = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    ring.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.out(Easing.quad) }), -1, false);
    return () => cancelAnimation(ring);
  }, [reduceMotion, ring]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: (1 - ring.value) * 0.55,
    transform: [{ scale: 1 + ring.value * 1.8 }],
  }));

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color }, ringStyle]}
      />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

/**
 * A soft band of light that sweeps across its parent — loading placeholders
 * and premium surfaces. The parent needs `overflow: 'hidden'`.
 */
export function ShimmerSweep({
  color = 'rgba(255, 255, 255, 0.45)',
  width = 120,
  duration = 1300,
  pause = 300,
}: {
  color?: string;
  width?: number;
  duration?: number;
  pause?: number;
}) {
  const reduceMotion = useReducedMotion();
  const sweep = useSharedValue(0);
  const [span, setSpan] = useState(0);

  useEffect(() => {
    if (reduceMotion || span === 0) return;
    sweep.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 0 }),
        withTiming(1, { duration, easing: Easing.inOut(Easing.quad) }),
        withTiming(1, { duration: pause }),
      ),
      -1,
      false,
    );
    return () => cancelAnimation(sweep);
  }, [reduceMotion, sweep, span, duration, pause]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -width + sweep.value * (span + width * 2) }, { skewX: '-18deg' }],
  }));

  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(event) => setSpan(event.nativeEvent.layout.width)}
    >
      {span > 0 && !reduceMotion ? (
        <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, width, backgroundColor: color }, animatedStyle]} />
      ) : null}
    </View>
  );
}

/**
 * Large, blurred-looking colour fields drifting slowly behind a screen — the
 * sign-in and welcome backdrops. Pure transforms on plain views, so it costs
 * next to nothing on a mid-range phone.
 */
export function AuroraBackground({ colors: blobColors }: { colors: [string, string, string] }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <AuroraBlob color={blobColors[0]} size={340} top={-120} left={-110} dx={40} dy={30} duration={9000} />
      <AuroraBlob color={blobColors[1]} size={280} top={120} left={180} dx={-50} dy={40} duration={11000} delay={600} />
      <AuroraBlob color={blobColors[2]} size={260} top={460} left={-60} dx={60} dy={-30} duration={13000} delay={1200} />
    </View>
  );
}

function AuroraBlob({
  color,
  size,
  top,
  left,
  dx,
  dy,
  duration,
  delay = 0,
}: {
  color: string;
  size: number;
  top: number;
  left: number;
  dx: number;
  dy: number;
  duration: number;
  delay?: number;
}) {
  const reduceMotion = useReducedMotion();
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(t);
  }, [reduceMotion, t, duration, delay]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: t.value * dx }, { translateY: t.value * dy }, { scale: 1 + t.value * 0.12 }],
  }));

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top,
          left,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          // Web renders a real blur; native gets the soft, translucent field.
          ...(process.env.EXPO_OS === 'web' ? ({ filter: 'blur(48px)' } as object) : null),
        },
        animatedStyle,
      ]}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Numbers                                                                     */
/* -------------------------------------------------------------------------- */

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * Counts from the previous value to `target`. Driven from JS on purpose: a
 * handful of dashboard figures do not justify a native text driver, and it
 * keeps formatting (currency, separators) in ordinary React.
 */
export function useCountUp(target: number, duration = 700): number {
  const [value, setValue] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    if (!Number.isFinite(target) || from === target) {
      setValue(target);
      return;
    }

    let frame = 0;
    const start = Date.now();
    const tick = () => {
      const progress = Math.min(1, (Date.now() - start) / duration);
      const next = from + (target - from) * easeOutCubic(progress);
      setValue(next);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
      }
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      fromRef.current = target;
    };
  }, [target, duration]);

  return value;
}
