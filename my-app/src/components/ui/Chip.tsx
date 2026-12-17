import * as Haptics from 'expo-haptics';
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radii, spacing } from '@/constants/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type ChipProps = {
  label: string;
  selected?: boolean;
  icon?: IconName;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function Chip({ label, selected = false, icon, onPress, style }: ChipProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        if (!onPress) return;
        void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.selected,
        pressed && styles.pressed,
        style,
      ]}
    >
      {icon ? (
        <Icon name={icon} size={14} color={selected ? colors.textInverse : colors.textSecondary} />
      ) : null}
      <Text variant="captionStrong" style={{ color: selected ? colors.textInverse : colors.textSecondary }}>
        {label}
      </Text>
    </Pressable>
  );
}

export type ChipGroupProps = {
  children: React.ReactNode;
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function ChipGroup({ children, scroll = true, style }: ChipGroupProps) {
  const styles = useThemedStyles(createStyles);
  if (!scroll) return <View style={[styles.group, style]}>{children}</View>;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.group, style]}
    >
      {children}
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selected: { backgroundColor: colors.lime, borderColor: colors.lime },
  pressed: { opacity: 0.8 },
  group: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
