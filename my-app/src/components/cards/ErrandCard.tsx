import { Image } from 'expo-image';
import { memo, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { PressableScale, PulseDot, springs } from '@/components/motion';
import { radii, spacing } from '@/constants/theme';
import { formatDistance } from '@/lib/location';
import type { ErrandSummary } from '@/types/models';
import { formatMoney, formatRelativeTime, truncate } from '@/utils/format';

import { Avatar } from '../ui/Avatar';
import { Icon } from '../ui/Icon';
import { Rating } from '../ui/Rating';
import { Text } from '../ui/Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export type ErrandCardProps = {
  errand: ErrandSummary;
  onPress: (errandId: string) => void;
  onToggleSave?: (errandId: string) => void;
  isSaved?: boolean;
  /** Compact layout drops the cover image — used in dense lists and map sheets. */
  compact?: boolean;
};

function ErrandCardComponent({
  errand,
  onPress,
  onToggleSave,
  isSaved = false,
  compact = false,
}: ErrandCardProps) {
  const { colors, elevation } = useTheme();
  const styles = useThemedStyles(createStyles);
  const location = errand.address_label ?? errand.city ?? 'Location on request';
  const distance = formatDistance(errand.distance_km);

  return (
    <PressableScale
      onPress={() => onPress(errand.id)}
      scaleTo={0.985}
      accessibilityRole="button"
      accessibilityLabel={`${errand.title}, ${formatMoney(errand.budget_amount, errand.currency)}`}
      style={[styles.card, elevation.card]}
    >
      {!compact && errand.cover_image ? (
        <View style={styles.cover}>
          <Image
            source={{ uri: errand.cover_image }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={220}
            recyclingKey={errand.id}
            cachePolicy="memory-disk"
          />
          {errand.is_urgent ? <UrgentTag style={styles.urgentBadge} /> : null}
        </View>
      ) : null}

      <View style={styles.body}>
        {errand.is_urgent && (compact || !errand.cover_image) ? <UrgentTag /> : null}
        <View style={styles.headerRow}>
          <View style={styles.titleBlock}>
            <Text variant="subheading" numberOfLines={2}>
              {errand.title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={compact ? 1 : 2}>
              {truncate(errand.description, compact ? 60 : 110)}
            </Text>
          </View>

          <View style={styles.priceBlock}>
            <Text variant="micro" tone="muted">BUDGET</Text>
            <Text variant="subheading" tone="accent" style={{ fontVariant: ['tabular-nums'] }}>
              {formatMoney(errand.budget_amount, errand.currency)}
            </Text>
            {distance ? (
              <Text variant="micro" tone="muted">
                {distance}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Icon name="location-outline" size={13} color={colors.textMuted} />
            <Text variant="micro" tone="muted" numberOfLines={1}>
              {location}
            </Text>
          </View>
          {errand.category_name ? (
            <View style={styles.metaItem}>
              <Icon name="pricetag-outline" size={13} color={colors.textMuted} />
              <Text variant="micro" tone="muted">
                {errand.category_name}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.footer}>
          <View style={styles.client}>
            <Avatar uri={errand.client.avatar_url} name={errand.client.full_name} size={30} />
            <View style={styles.clientText}>
              <Text variant="caption" numberOfLines={1}>
                {errand.client.full_name}
              </Text>
              <Rating value={errand.client.rating_avg} count={errand.client.rating_count} compact size={11} />
            </View>
          </View>

          <View style={styles.footerRight}>
            <Text variant="micro" tone="muted">
              {formatRelativeTime(errand.published_at)}
            </Text>
            {onToggleSave ? (
              <Pressable
                onPress={(event) => { event.stopPropagation(); onToggleSave(errand.id); }}
                style={[styles.saveButton, isSaved && styles.saveButtonOn]}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={isSaved ? 'Remove from saved' : 'Save errand'}
              >
                <SaveIcon saved={isSaved} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </PressableScale>
  );
}

/** Memoized: feed rows re-render constantly as location and save state change. */
export const ErrandCard = memo(ErrandCardComponent);

/** "Urgent", with a live pulse so it reads as time-sensitive at a glance. */
function UrgentTag({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.urgent, style]}>
      <PulseDot color={colors.danger} size={7} />
      <Text variant="micro" style={{ color: colors.danger }}>
        Urgent
      </Text>
    </View>
  );
}

/** The bookmark pops when it is saved — a small, physical confirmation. */
function SaveIcon({ saved }: { saved: boolean }) {
  const { colors } = useTheme();
  const scale = useSharedValue(1);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (saved) scale.value = withSequence(withTiming(1.35, { duration: 120 }), withSpring(1, springs.press));
  }, [saved, scale]);

  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View style={animatedStyle}>
      <Icon name={saved ? 'bookmark' : 'bookmark-outline'} size={18} color={saved ? colors.accent : colors.textMuted} />
    </Animated.View>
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
  cover: { height: 136, backgroundColor: colors.surfaceRaised },
  urgentBadge: { position: 'absolute', top: spacing.md, left: spacing.md },
  urgent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(255, 92, 92, 0.35)',
  },
  body: { padding: spacing.xl, gap: spacing.lg },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  titleBlock: { flex: 1, minWidth: 140, gap: spacing.xs },
  priceBlock: { alignItems: 'flex-end', gap: 2, flexShrink: 1, backgroundColor: colors.limeSoft, padding: spacing.sm, borderRadius: radii.sm },
  metaRow: { flexDirection: 'row', gap: spacing.lg, flexWrap: 'wrap' },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  client: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  clientText: { flex: 1, minWidth: 0 },
  saveButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm, backgroundColor: colors.surfaceRaised },
  saveButtonOn: { backgroundColor: colors.limeSoft },
  footerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
