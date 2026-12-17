import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { PressableScale } from '@/components/motion';
import { radii, spacing } from '@/constants/theme';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type CardProps = {
  children: ReactNode;
  onPress?: () => void;
  padded?: boolean;
  raised?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export function Card({
  children,
  onPress,
  padded = true,
  raised = false,
  style,
  accessibilityLabel,
}: CardProps) {
  const styles = useThemedStyles(createStyles);
  const { elevation } = useTheme();

  const content = (
    <View style={[styles.card, padded && styles.padded, raised ? elevation.floating : elevation.card, style]}>
      {children}
    </View>
  );

  if (!onPress) return content;

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {content}
    </PressableScale>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  padded: { padding: spacing.lg },
});
