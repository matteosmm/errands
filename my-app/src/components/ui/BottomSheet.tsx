import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radii, spacing } from '@/constants/theme';
import { useTheme } from '@/theme';
import { Icon } from './Icon';
import { Text } from './Text';

type BottomSheetProps = {
  children: ReactNode;
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** Fraction of the available window height. */
  height?: number;
};

/** Native modal presentation keeps forms above navigation and handles Android Back. */
export function BottomSheet({ children, visible, onClose, title, height = 0.75 }: BottomSheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const availableHeight = window.height - insets.top - spacing.lg;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close dialog" onPress={onClose}
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
          <View accessibilityViewIsModal style={{
            height: Math.min(availableHeight, window.height * Math.max(0.3, Math.min(height, 0.95))),
            maxHeight: '100%', width: '100%', maxWidth: 680, alignSelf: 'center',
            backgroundColor: colors.surface, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl,
            paddingBottom: Math.max(insets.bottom, spacing.lg), overflow: 'hidden',
          }}>
            <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, marginTop: spacing.md }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.xl, paddingVertical: spacing.md, gap: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{title ?? 'Options'}</Text>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close dialog"
                style={{ width: 44, height: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSunken }}>
                <Icon name="close" size={21} color={colors.textSecondary} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.lg }}>{children}</ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
