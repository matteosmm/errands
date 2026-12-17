import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, View } from 'react-native';

import { spacing } from '@/constants/theme';
import { useTheme } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';

export type RatingProps = {
  /** 0–5. Text from the database (numeric columns) is accepted and converted. */
  value: number | string | null | undefined;
  count?: number | string | null;
  size?: number;
  showValue?: boolean;
  compact?: boolean;
  /** Says what the rating is for, e.g. "as a worker". */
  label?: string;
};

/**
 * Read-only star display used on cards and profiles.
 *
 * Someone nobody has rated yet shows "New" with empty stars — never a
 * misleading 0.0 — and the count always says how many people the average
 * rests on.
 */
export function Rating({ value, count, size = 14, showValue = true, compact = false, label }: RatingProps) {
  const { colors } = useTheme();
  const stars = Math.min(5, Math.max(0, Number(value) || 0));
  const total = Math.max(0, Math.round(Number(count) || 0));
  const unrated = stars <= 0 || (count != null && total === 0);
  const rounded = Math.round(stars * 10) / 10;
  const countText = total > 0 ? `${total} review${total === 1 ? '' : 's'}` : '';
  const accessibilityLabel = unrated
    ? `Not rated yet${label ? ` ${label}` : ''}`
    : `Rated ${rounded.toFixed(1)} out of 5${total ? ` from ${countText}` : ''}${label ? ` ${label}` : ''}`;

  if (compact) {
    return (
      <View style={styles.row} accessible accessibilityLabel={accessibilityLabel}>
        <Icon name={unrated ? 'star-outline' : 'star'} size={size} color={unrated ? colors.textMuted : colors.star} />
        <Text variant="captionStrong" tone={unrated ? 'muted' : 'secondary'}>
          {unrated ? 'New' : rounded.toFixed(1)}
        </Text>
        {!unrated && total > 0 ? (
          <Text variant="caption" tone="muted">
            ({total})
          </Text>
        ) : null}
        {label ? (
          <Text variant="caption" tone="muted">
            {label}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.row} accessible accessibilityLabel={accessibilityLabel}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Icon
          key={star}
          name={unrated ? 'star-outline' : stars >= star - 0.25 ? 'star' : stars >= star - 0.75 ? 'star-half' : 'star-outline'}
          size={size}
          color={unrated ? colors.borderStrong : colors.star}
        />
      ))}
      {showValue ? (
        <Text variant="caption" tone="secondary" style={styles.value}>
          {unrated ? 'No ratings yet' : rounded.toFixed(1)}
          {!unrated && countText ? ` · ${countText}` : ''}
          {label ? ` ${label}` : ''}
        </Text>
      ) : null}
    </View>
  );
}

export type RatingInputProps = {
  value: number;
  onChange: (stars: number) => void;
  size?: number;
};

/** Tappable star picker used when rating a completed job. */
export function RatingInput({ value, onChange, size = 40 }: RatingInputProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.inputRow} accessibilityRole="adjustable" accessibilityValue={{ now: value, min: 1, max: 5 }}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Pressable
          key={star}
          accessibilityRole="button"
          accessibilityLabel={`${star} star${star === 1 ? '' : 's'}`}
          hitSlop={6}
          onPress={() => {
            void Haptics.selectionAsync();
            onChange(star);
          }}
        >
          <Icon
            name={value >= star ? 'star' : 'star-outline'}
            size={size}
            color={value >= star ? colors.star : colors.textMuted}
          />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  value: { marginLeft: spacing.xs },
  inputRow: { flexDirection: 'row', gap: spacing.md, justifyContent: 'center' },
});

