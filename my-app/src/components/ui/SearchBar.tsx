import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { radii, spacing, typography } from '@/constants/theme';

import { Icon } from './Icon';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type SearchBarProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  onFilterPress?: () => void;
  onLeadingPress?: () => void;
  /** Renders a map pill on the left, matching the home hero treatment. */
  leading?: 'map' | 'back' | 'none';
  autoFocus?: boolean;
  editable?: boolean;
  /** When false the bar acts as a button — used on the hero. */
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  filtersActive?: boolean;
  /** Shows a microphone that opens smart voice search. */
  onVoicePress?: () => void;
  /** Pulses the microphone while hands-free is listening for "Errand". */
  voiceListening?: boolean;
};

/** The bar draws its own focus state; the browser's outline would double it. */
const WEB_NO_OUTLINE = { outlineStyle: 'none' } as unknown as TextStyle;

export function SearchBar({
  value,
  onChangeText,
  placeholder = 'Search for errands…',
  onSubmit,
  onFilterPress,
  onLeadingPress,
  leading = 'none',
  autoFocus = false,
  editable = true,
  onPress,
  style,
  filtersActive = false,
  onVoicePress,
  voiceListening = false,
}: SearchBarProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const hasActions = Boolean(onVoicePress || onFilterPress);
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.row, style]}>
      {leading !== 'none' ? (
        <Pressable
          onPress={onLeadingPress}
          accessibilityRole="button"
          accessibilityLabel={leading === 'map' ? 'Open map' : 'Go back'}
          style={styles.leading}
        >
          <Icon
            name={leading === 'map' ? 'map' : 'chevron-back'}
            size={20}
            color={leading === 'map' ? colors.accent : colors.textPrimary}
          />
        </Pressable>
      ) : null}

      <View style={[styles.bar, focused && styles.barFocused]}>
        <Pressable
          onPress={onPress}
          disabled={!onPress}
          style={[styles.field, hasActions && styles.fieldBeforeActions]}
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={onPress ? placeholder : undefined}
        >
          <Icon name="search" size={18} color={colors.textSecondary} />

          <TextInput
            accessibilityLabel={placeholder}
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.lime}
            autoFocus={autoFocus}
            editable={editable && !onPress}
            returnKeyType="search"
            onSubmitEditing={onSubmit}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            pointerEvents={onPress ? 'none' : 'auto'}
            style={[styles.input, Platform.OS === 'web' && WEB_NO_OUTLINE]}
          />

          {value.length > 0 && !onPress ? (
            <Pressable onPress={() => onChangeText('')} hitSlop={10} accessibilityLabel="Clear search">
              <Icon name="close-circle" size={17} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </Pressable>

        {/* Beside the field, never inside it: when the whole bar is a button
            it renders as <button> on the web, and buttons cannot nest. */}
        {hasActions ? (
          <View style={styles.actions}>
            {onVoicePress ? <VoiceButton onPress={onVoicePress} listening={voiceListening} /> : null}

            {onFilterPress ? (
              <>
                <View style={styles.divider} />
                <Pressable onPress={onFilterPress} hitSlop={8} accessibilityLabel="Filters">
                  <Icon name="options-outline" size={20} color={filtersActive ? colors.accent : colors.textSecondary} />
                </Pressable>
              </>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** The microphone. A soft ring pulses out of it while hands-free is listening. */
function VoiceButton({ onPress, listening }: { onPress: () => void; listening: boolean }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (listening) {
      pulse.value = withRepeat(withTiming(1, { duration: 1700, easing: Easing.out(Easing.quad) }), -1, false);
    } else {
      cancelAnimation(pulse);
      pulse.value = 0;
    }
    return () => cancelAnimation(pulse);
  }, [listening, pulse]);

  const ring = useAnimatedStyle(() => ({
    opacity: listening ? (1 - pulse.value) * 0.5 : 0,
    transform: [{ scale: 1 + pulse.value * 0.6 }],
  }));

  return (
    <View style={styles.voiceWrap}>
      <Animated.View pointerEvents="none" style={[styles.voiceRing, ring]} />
      <Pressable
        onPress={onPress}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={listening ? 'Search by voice. Listening for “Errand”' : 'Search by voice'}
        style={styles.voice}
      >
        <Icon name="mic" size={17} color={colors.onPrimary} />
      </Pressable>
    </View>
  );
}

/** Debounces keystrokes so a slow connection is not hammered per character. */
export function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  leading: {
    width: 52,
    height: 52,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  bar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  barFocused: { borderColor: colors.accent, boxShadow: `0 0 0 3px ${colors.limeSoft}` },
  field: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  fieldBeforeActions: { paddingRight: spacing.md },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingRight: spacing.xl },
  input: {
    flex: 1,
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: typography.body.fontSize,
    padding: 0,
  },
  divider: { width: 1, height: 22, backgroundColor: colors.borderStrong },
  voiceWrap: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  voiceRing: { position: 'absolute', width: 32, height: 32, borderRadius: 16, backgroundColor: colors.lime },
  voice: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lime,
  },
});
