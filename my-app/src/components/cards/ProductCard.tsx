import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { PressableScale } from '@/components/motion';
import { radii, spacing } from '@/constants/theme';
import { formatDistance } from '@/lib/location';
import { CONDITION_LABEL, type ProductSummary } from '@/lib/api/marketplace';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatMoney, formatRelativeTime } from '@/utils/format';

import { Badge } from '../ui/Badge';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

export type ProductCardProps = {
  product: ProductSummary;
  onPress: (id: string) => void;
  /** Fixed width for horizontal rails; grids leave it unset and flex. */
  width?: number;
  style?: StyleProp<ViewStyle>;
};

/** "2d left", "5h left", "Ending soon" — how a quick sale reads at a glance. */
export function timeLeft(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return 'Ended';
  const hours = ms / 3_600_000;
  if (hours < 1) return 'Ending soon';
  if (hours < 24) return `${Math.floor(hours)}h left`;
  return `${Math.floor(hours / 24)}d left`;
}

/** Smart Market tile. Half-width in a grid, fixed-width in a rail. */
function ProductCardComponent({ product, onPress, width, style }: ProductCardProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const distance = formatDistance(product.distance_km);
  const quick = product.listing_type === 'quick_sale';
  const remaining = quick ? timeLeft(product.expires_at) : null;

  return (
    <PressableScale
      onPress={() => onPress(product.id)}
      accessibilityRole="button"
      accessibilityLabel={`${product.title}, ${formatMoney(product.price, product.currency)}`}
      style={[styles.card, width ? { width, flex: 0 } : null, style]}
    >
      <View style={styles.cover}>
        {product.cover_image ? (
          <Image
            source={{ uri: product.cover_image }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={160}
            recyclingKey={product.id}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={styles.coverEmpty}>
            <Icon name="image-outline" size={24} color={colors.textMuted} />
          </View>
        )}

        {product.quantity <= 0 ? (
          <Badge label="Sold" tone="danger" style={styles.cornerBadge} />
        ) : quick ? (
          <View style={styles.quickTag}>
            <Icon name="flash" size={11} color="#2A1B00" />
            <Text variant="micro" style={{ color: '#2A1B00' }}>
              {remaining ?? 'Quick sale'}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <Text variant="captionStrong" numberOfLines={2}>
          {product.title}
        </Text>

        <Text variant="subheading" tone="accent">
          {formatMoney(product.price, product.currency)}
        </Text>

        {product.store_name ? (
          <View style={styles.metaRow}>
            <Icon name="storefront-outline" size={11} color={colors.accent} />
            <Text variant="micro" tone="accent" numberOfLines={1} style={styles.flex}>
              {product.store_name}
            </Text>
          </View>
        ) : (
          <View style={styles.metaRow}>
            <Text variant="micro" tone="muted" numberOfLines={1}>
              {CONDITION_LABEL[product.condition]}
            </Text>
            {product.is_negotiable ? (
              <Text variant="micro" tone="muted">
                · Negotiable
              </Text>
            ) : null}
          </View>
        )}

        <View style={styles.footer}>
          <Icon name="location-outline" size={11} color={colors.textMuted} />
          <Text variant="micro" tone="muted" numberOfLines={1} style={styles.flex}>
            {distance || product.city || 'Nearby'}
          </Text>
          <Text variant="micro" tone="muted">
            {formatRelativeTime(product.created_at)}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}

export const ProductCard = memo(ProductCardComponent);

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    cover: { aspectRatio: 1, backgroundColor: colors.surfaceRaised },
    coverEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    cornerBadge: { position: 'absolute', top: spacing.sm, left: spacing.sm },
    quickTag: {
      position: 'absolute',
      top: spacing.sm,
      left: spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderRadius: radii.pill,
      backgroundColor: '#F5A524',
    },
    body: { padding: spacing.md, gap: spacing.sm },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      marginTop: spacing.xs,
    },
    flex: { flex: 1 },
  });
