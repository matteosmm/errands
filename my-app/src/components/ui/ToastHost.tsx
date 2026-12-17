import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radii, spacing } from '@/constants/theme';
import { useUIStore, type ToastTone } from '@/store/uiStore';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const TONE_ICON: Record<ToastTone, IconName> = {
  info: 'information-circle',
  success: 'checkmark-circle',
  error: 'alert-circle',
};

const toneColor = (colors: ThemeColors): Record<ToastTone, string> => ({
  info: colors.info,
  success: colors.success,
  error: colors.danger,
});

/** Mounted once in the root layout; every screen posts through `useUIStore`. */
export function ToastHost() {
  const { colors, elevation } = useTheme();
  const styles = useThemedStyles(createStyles);
  const TONE_COLOR = toneColor(colors);
  const insets = useSafeAreaInsets();
  const toasts = useUIStore((state) => state.toasts);
  const dismiss = useUIStore((state) => state.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <View pointerEvents="box-none" style={[styles.host, { bottom: insets.bottom + 96 }]}>
      {toasts.map((item) => (
        <Animated.View key={item.id} entering={FadeInDown.duration(180)} exiting={FadeOutDown.duration(140)}>
          <Pressable
            onPress={() => dismiss(item.id)}
            accessibilityRole="alert"
            style={[styles.toast, elevation.floating]}
          >
            <Icon name={TONE_ICON[item.tone]} size={18} color={TONE_COLOR[item.tone]} />
            <Text variant="caption" style={styles.message}>
              {item.message}
            </Text>
          </Pressable>
        </Animated.View>
      ))}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  host: {
    position: 'absolute',
    left: spacing.xl,
    right: spacing.xl,
    gap: spacing.sm,
    zIndex: 1000,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  message: { flex: 1, color: colors.textPrimary },
});
