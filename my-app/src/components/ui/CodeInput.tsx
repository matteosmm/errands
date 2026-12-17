import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View, type TextStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { radii, spacing } from '@/constants/theme';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

import { Text } from './Text';

export type CodeInputHandle = {
  /** Shakes the boxes — a wrong code. */
  shake: () => void;
  focus: () => void;
};

const WEB_NO_OUTLINE = { outlineStyle: 'none' } as unknown as TextStyle;

/**
 * One box per digit, the way banks and mobile money ask for codes. A single
 * hidden field takes the input, so paste, autofill from SMS and backspace all
 * behave normally; the boxes only draw it.
 */
export const CodeInput = forwardRef<CodeInputHandle, {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  onComplete?: (value: string) => void;
  error?: boolean;
  disabled?: boolean;
}>(function CodeInput({ value, onChange, length = 6, onComplete, error = false, disabled = false }, ref) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const inputRef = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  const offset = useSharedValue(0);
  const caret = useSharedValue(1);

  useImperativeHandle(ref, () => ({
    shake: () => {
      offset.value = withSequence(
        withTiming(-10, { duration: 50 }),
        withTiming(10, { duration: 50 }),
        withTiming(-7, { duration: 50 }),
        withTiming(7, { duration: 50 }),
        withTiming(0, { duration: 50 }),
      );
    },
    focus: () => inputRef.current?.focus(),
  }));

  useEffect(() => {
    caret.value = withRepeat(withSequence(withTiming(0, { duration: 450 }), withTiming(1, { duration: 450 })), -1, false);
  }, [caret]);

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }] }));
  const caretStyle = useAnimatedStyle(() => ({ opacity: caret.value }));

  const digits = value.split('');
  const activeIndex = Math.min(value.length, length - 1);

  return (
    <Pressable onPress={() => inputRef.current?.focus()} disabled={disabled} accessibilityRole="none">
      <Animated.View style={[styles.row, rowStyle]}>
        {Array.from({ length }, (_, index) => {
          const filled = index < digits.length;
          const active = focused && index === activeIndex && value.length < length;
          return (
            <View
              key={index}
              style={[
                styles.box,
                filled && styles.boxFilled,
                active && styles.boxActive,
                error && styles.boxError,
              ]}
            >
              {filled ? (
                <Text variant="heading" style={styles.digit}>
                  {digits[index]}
                </Text>
              ) : active ? (
                <Animated.View style={[styles.caret, { backgroundColor: colors.accent }, caretStyle]} />
              ) : null}
            </View>
          );
        })}
      </Animated.View>

      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={(text) => {
          const next = text.replace(/\D/g, '').slice(0, length);
          onChange(next);
          if (next.length === length) onComplete?.(next);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        maxLength={length}
        editable={!disabled}
        caretHidden
        accessibilityLabel={`${length}-digit code`}
        style={[styles.hidden, Platform.OS === 'web' && WEB_NO_OUTLINE]}
      />
    </Pressable>
  );
});

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
    box: {
      width: 46,
      height: 56,
      borderRadius: radii.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
    },
    boxFilled: { borderColor: colors.textSecondary },
    boxActive: { borderColor: colors.accent, boxShadow: `0 0 0 3px ${colors.limeSoft}` },
    boxError: { borderColor: colors.danger },
    digit: { fontVariant: ['tabular-nums'] },
    caret: { width: 2, height: 24, borderRadius: 1 },
    // Kept in the layout (not display:none) so it can take focus and paste.
    hidden: { position: 'absolute', opacity: 0, width: 1, height: 1, left: 0, top: 0 },
  });
