import * as Haptics from 'expo-haptics';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { radii, spacing } from '@/constants/theme';

import { Text } from './Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type Segment<T extends string> = {
  value: T;
  label: string;
  /** Optional count shown after the label, e.g. unread messages. */
  badge?: number;
};

export type SegmentedControlProps<T extends string> = {
  segments: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  scrollable?: boolean;
};

export function SegmentedControl<T extends string>({
  segments,
  value,
  onChange,
  scrollable = false,
}: SegmentedControlProps<T>) {
  const styles = useThemedStyles(createStyles);
  const items = segments.map((segment) => {
    const selected = segment.value === value;
    return (
      <Pressable
        key={segment.value}
        accessibilityRole="tab"
        accessibilityState={{ selected }}
        onPress={() => {
          if (selected) return;
          void Haptics.selectionAsync();
          onChange(segment.value);
        }}
        style={[styles.segment, scrollable && styles.segmentAuto, selected && styles.selected]}
      >
        <Text variant="captionStrong" tone={selected ? 'accent' : 'secondary'}>
          {segment.label}
          {segment.badge ? ` · ${segment.badge}` : ''}
        </Text>
      </Pressable>
    );
  });

  if (scrollable) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollTrack}>
        {items}
      </ScrollView>
    );
  }

  return <View style={styles.track}>{items}</View>;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scrollTrack: { flexDirection: 'row', gap: spacing.sm },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
  },
  segmentAuto: {
    flex: 0,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selected: { backgroundColor: colors.limeSoft, borderColor: colors.accent },
});
