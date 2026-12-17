import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { spacing } from '@/constants/theme';
import { useTheme } from '@/theme';

import { Text } from '../ui/Text';

export type BrandFooterProps = {
  /** Slightly brighter, for use over photography rather than a flat surface. */
  onImage?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Maker's credit.
 *
 * Deliberately quiet: small, letter-spaced and low contrast, so it reads as a
 * signature on the product rather than competing with the Errands wordmark.
 */
export function BrandFooter({ onImage = false, style }: BrandFooterProps) {
  const { colors } = useTheme();

  return (
    <View style={[styles.container, style]} pointerEvents="none">
      <Text
        variant="micro"
        style={[
          styles.text,
          { color: onImage ? 'rgba(255, 255, 255, 0.72)' : colors.textMuted },
        ]}
      >
        from
      </Text>
      <Text
        variant="micro"
        style={[
          styles.brand,
          { color: onImage ? 'rgba(255, 255, 255, 0.9)' : colors.textSecondary },
        ]}
      >
        ZENEXA DIGITAL LABS
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', gap: 1, paddingVertical: spacing.sm },
  text: { letterSpacing: 0.6, textTransform: 'lowercase' },
  brand: { letterSpacing: 1.6, fontWeight: '700' },
});
