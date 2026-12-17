import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/motion';
import { Icon, Text } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { businessTypeMeta, deliveryFeeLabel, storeTerms, type MarketStore, type NearbyStore } from '@/lib/api/marketplace';
import { formatDistance } from '@/lib/location';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatMoney } from '@/utils/format';

/**
 * A store at a glance: what it is, whether it is open, how far, and how it
 * hands goods over. `wide` is the horizontal-rail card with a cover image;
 * `row` is the compact list entry.
 */
function StoreCardComponent({
  store,
  onPress,
  variant = 'wide',
}: {
  store: NearbyStore | (MarketStore & { distance_km?: number | null; product_count?: number });
  onPress: (id: string) => void;
  variant?: 'wide' | 'row';
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const type = businessTypeMeta(store.business_type);
  const terms = storeTerms(store);
  const distance = store.distance_km != null ? formatDistance(store.distance_km) : null;

  const logo = (size: number) => (
    <View style={[styles.logo, { width: size, height: size, borderRadius: size * 0.28 }]}>
      {store.logo_url ? (
        <Image source={{ uri: store.logo_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <Icon name={type.icon} size={size * 0.46} color={colors.accent} />
      )}
    </View>
  );

  const meta = (
    <View style={styles.metaRow}>
      <View style={[styles.openDot, { backgroundColor: store.is_open ? colors.success : colors.textMuted }]} />
      <Text variant="micro" tone={store.is_open ? 'success' : 'muted'}>
        {store.is_open ? 'Open' : 'Closed'}
      </Text>
      {distance ? (
        <Text variant="micro" tone="muted">
          · {distance}
        </Text>
      ) : null}
      <Text variant="micro" tone="muted" numberOfLines={1} style={styles.shrink}>
        · {type.label}
      </Text>
    </View>
  );

  const handover = (
    <View style={styles.handover}>
      {terms.delivery ? (
        <View style={styles.pill}>
          <Icon name="bicycle-outline" size={12} color={colors.textSecondary} />
          <Text variant="micro" tone="secondary">
            {deliveryFeeLabel(terms)}
          </Text>
        </View>
      ) : null}
      {terms.pickup ? (
        <View style={styles.pill}>
          <Icon name="bag-handle-outline" size={12} color={colors.textSecondary} />
          <Text variant="micro" tone="secondary">
            Pickup
          </Text>
        </View>
      ) : null}
    </View>
  );

  if (variant === 'row') {
    return (
      <PressableScale
        onPress={() => onPress(store.id)}
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={`${store.name}, ${store.is_open ? 'open' : 'closed'}${distance ? `, ${distance} away` : ''}`}
      >
        {logo(52)}
        <View style={styles.flex}>
          <View style={styles.nameRow}>
            <Text variant="bodyStrong" numberOfLines={1} style={styles.shrink}>
              {store.name}
            </Text>
            {store.is_verified ? <Icon name="shield-checkmark" size={14} color={colors.success} /> : null}
          </View>
          {meta}
          {handover}
        </View>
        <Icon name="chevron-forward" size={16} color={colors.textMuted} />
      </PressableScale>
    );
  }

  return (
    <PressableScale
      onPress={() => onPress(store.id)}
      style={styles.wide}
      accessibilityRole="button"
      accessibilityLabel={`Open ${store.name}`}
    >
      <View style={styles.cover}>
        {store.cover_url ? (
          <Image source={{ uri: store.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={160} />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.coverFallback]}>
            <Icon name={type.icon} size={44} color="rgba(255,255,255,0.18)" />
          </View>
        )}
        {!store.is_open ? (
          <View style={styles.closedVeil}>
            <Text variant="captionStrong" style={{ color: '#FFFFFF' }}>
              Closed now
            </Text>
          </View>
        ) : null}
        {typeof store.product_count === 'number' && store.product_count > 0 ? (
          <View style={styles.countTag}>
            <Text variant="micro" style={{ color: '#FFFFFF' }}>
              {store.product_count} item{store.product_count === 1 ? '' : 's'}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.wideBody}>
        <View style={styles.wideLogo}>{logo(48)}</View>
        <View style={styles.nameRow}>
          <Text variant="bodyStrong" numberOfLines={1} style={styles.shrink}>
            {store.name}
          </Text>
          {store.is_verified ? <Icon name="shield-checkmark" size={14} color={colors.success} /> : null}
        </View>
        {meta}
        {handover}
      </View>
    </PressableScale>
  );
}

export const StoreCard = memo(StoreCardComponent);

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    flex: { flex: 1, gap: 4 },
    shrink: { flexShrink: 1 },
    logo: {
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      backgroundColor: colors.limeSoft,
      borderWidth: 2,
      borderColor: colors.surface,
    },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    openDot: { width: 7, height: 7, borderRadius: 4 },
    handover: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: 2 },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceSunken,
    },

    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },

    wide: {
      width: 260,
      borderRadius: radii.lg,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cover: { height: 104, backgroundColor: '#163D2B' },
    coverFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#163D2B' },
    closedVeil: {
      ...StyleSheet.absoluteFillObject,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.45)',
    },
    countTag: {
      position: 'absolute',
      right: spacing.sm,
      top: spacing.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radii.pill,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    wideBody: { padding: spacing.md, paddingTop: spacing.xl, gap: 4 },
    wideLogo: { position: 'absolute', top: -26, left: spacing.md },
  });
