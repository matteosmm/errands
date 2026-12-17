import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { radii, spacing } from '@/constants/theme';
import { formatDistance } from '@/lib/location';
import type { WorkerSummary } from '@/types/models';
import { formatMoney } from '@/utils/format';

import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { Icon } from '../ui/Icon';
import { Rating } from '../ui/Rating';
import { Text } from '../ui/Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type WorkerCardProps = {
  worker: WorkerSummary;
  onPress: (userId: string) => void;
};

const AVAILABILITY_TONE = {
  available: { label: 'Available', tone: 'success' as const },
  busy: { label: 'Busy', tone: 'warning' as const },
  unavailable: { label: 'Unavailable', tone: 'neutral' as const },
};

function WorkerCardComponent({ worker, onPress }: WorkerCardProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const availability = AVAILABILITY_TONE[worker.availability];
  const distance = formatDistance(worker.distance_km);

  return (
    <Pressable
      onPress={() => onPress(worker.user_id)}
      accessibilityRole="button"
      accessibilityLabel={`${worker.full_name}, ${worker.headline ?? 'worker'}`}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.header}>
        <Avatar
          uri={worker.avatar_url}
          name={worker.full_name}
          size={54}
          verified={worker.verification_status === 'verified'}
        />

        <View style={styles.identity}>
          <Text variant="subheading" numberOfLines={1}>
            {worker.full_name}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {worker.headline ?? worker.skills[0] ?? 'Available for errands'}
          </Text>
          <Rating value={worker.rating_avg} count={worker.rating_count} compact size={12} />
        </View>

        <Badge label={availability.label} tone={availability.tone} />
      </View>

      {worker.skills.length > 0 ? (
        <View style={styles.skills}>
          {worker.skills.slice(0, 3).map((skill) => (
            <View key={skill} style={styles.skillPill}>
              <Text variant="micro" tone="secondary">
                {skill}
              </Text>
            </View>
          ))}
          {worker.skills.length > 3 ? (
            <View style={styles.skillPill}>
              <Text variant="micro" tone="muted">
                +{worker.skills.length - 3}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.footer}>
        <View style={styles.stat}>
          <Icon name="checkmark-done-outline" size={14} color={colors.textMuted} />
          <Text variant="micro" tone="muted">
            {worker.completed_jobs} job{worker.completed_jobs === 1 ? '' : 's'} done
          </Text>
        </View>

        {distance ? (
          <View style={styles.stat}>
            <Icon name="navigate-outline" size={14} color={colors.textMuted} />
            <Text variant="micro" tone="muted">
              {distance} away
            </Text>
          </View>
        ) : null}

        {worker.hourly_rate != null ? (
          <Text variant="captionStrong" tone="accent">
            {formatMoney(worker.hourly_rate)}/hr
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export const WorkerCard = memo(WorkerCardComponent);

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: { opacity: 0.9 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  identity: { flex: 1, gap: 2 },
  skills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  skillPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceRaised,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  stat: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
