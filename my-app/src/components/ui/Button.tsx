import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { PressableScale } from '@/components/motion';
import { radii, spacing } from '@/constants/theme';
import { useTheme, type ThemeColors } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type Size = 'sm' | 'md' | 'lg';

export type ButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  iconPosition?: 'left' | 'right';
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

const HEIGHTS: Record<Size, number> = { sm: 44, md: 50, lg: 56 };

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  iconPosition = 'left',
  loading = false,
  disabled = false,
  fullWidth = true,
  haptic = true,
  style,
  testID,
}: ButtonProps) {
  const { colors } = useTheme();
  const VARIANTS = variantStyles(colors);
  const isDisabled = disabled || loading;

  const handlePress = () => {
    if (isDisabled) return;
    if (haptic && process.env.EXPO_OS === 'ios') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onPress?.();
  };

  const contentColor =
    variant === 'primary' ? colors.textInverse : variant === 'danger' ? '#fff' : colors.textPrimary;

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      accessibilityLabel={label}
      onPress={handlePress}
      disabled={isDisabled}
      scaleTo={0.96}
      style={[
        styles.base,
        { minHeight: HEIGHTS[size] },
        VARIANTS[variant],
        fullWidth && styles.fullWidth,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={contentColor} size="small" />
      ) : (
        <View style={styles.content}>
          {icon && iconPosition === 'left' ? (
            <Icon name={icon} size={size === 'sm' ? 16 : 18} color={contentColor} />
          ) : null}
          <Text
            variant={size === 'sm' ? 'captionStrong' : 'bodyStrong'}
            style={{ color: contentColor, flexShrink: 1, textAlign: 'center' }}
          >
            {label}
          </Text>
          {icon && iconPosition === 'right' ? (
            <Icon name={icon} size={size === 'sm' ? 16 : 18} color={contentColor} />
          ) : null}
        </View>
      )}
    </PressableScale>
  );
}

const variantStyles = (colors: ThemeColors): Record<Variant, ViewStyle> => ({
  // `lime` deliberately does not change between schemes — a primary button is
  // the brand, and it reads well on both backgrounds.
  primary: { backgroundColor: colors.lime },
  secondary: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  ghost: { backgroundColor: 'transparent' },
  outline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.borderStrong },
  danger: { backgroundColor: colors.danger },
});

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderCurve: 'continuous',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  fullWidth: { alignSelf: 'stretch' },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  disabled: { opacity: 0.45 },
});
