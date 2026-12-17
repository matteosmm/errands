import { Text as RNText, StyleSheet, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { typography } from '@/constants/theme';
import { useTheme, type ThemeColors } from '@/theme';

type Variant = keyof typeof typography;
type Tone = 'primary' | 'secondary' | 'muted' | 'accent' | 'danger' | 'success' | 'inverse';

export type TextProps = RNTextProps & {
  variant?: Variant;
  tone?: Tone;
  center?: boolean;
  weight?: TextStyle['fontWeight'];
};

function toneColor(colors: ThemeColors, tone: Tone): string {
  switch (tone) {
    case 'secondary':
      return colors.textSecondary;
    case 'muted':
      return colors.textMuted;
    // `accent`, not `lime`: lime is a fill colour and fails contrast as text on
    // a light background. The accent token tracks the scheme.
    case 'accent':
      return colors.accent;
    case 'danger':
      return colors.danger;
    case 'success':
      return colors.success;
    case 'inverse':
      return colors.textInverse;
    default:
      return colors.textPrimary;
  }
}

/**
 * Every piece of text in the app goes through here so the type scale stays
 * consistent and colour is chosen from a named tone, never an ad-hoc hex.
 */
export function Text({
  variant = 'body',
  tone = 'primary',
  center,
  weight,
  style,
  ...rest
}: TextProps) {
  const { colors } = useTheme();

  return (
    <RNText
      {...rest}
      style={[
        typography[variant] as TextStyle,
        { color: toneColor(colors, tone) },
        center && styles.center,
        weight ? { fontWeight: weight } : null,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
});
