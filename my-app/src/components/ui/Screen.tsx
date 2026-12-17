import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAvoidingView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { layout, spacing } from '@/constants/theme';

import { ListSkeleton } from './States';
import { OfflineBanner } from './OfflineBanner';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type ScreenProps = {
  children?: ReactNode;
  loading?: boolean;
  /** Applies the standard horizontal gutter. Turn off for edge-to-edge heroes. */
  padded?: boolean;
  /** Adds top inset. Off when the screen draws its own image behind the status bar. */
  safeTop?: boolean;
  safeBottom?: boolean;
  avoidKeyboard?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Screen({
  children,
  loading = false,
  padded = true,
  safeTop = true,
  safeBottom = false,
  avoidKeyboard = false,
  style,
}: ScreenProps) {
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();

  const content = (
    <View
      style={[
        styles.screen,
        padded && { paddingHorizontal: layout.screenPadding },
        safeTop && { paddingTop: insets.top + spacing.sm },
        safeBottom && { paddingBottom: insets.bottom },
        style,
      ]}
    >
      <OfflineBanner />
      {loading ? <ListSkeleton count={3} /> : children}
    </View>
  );

  if (!avoidKeyboard) return content;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
    >
      {content}
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.background },
});
