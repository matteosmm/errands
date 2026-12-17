import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProductCard } from '@/components/cards/ProductCard';
import { MapCanvas } from '@/components/maps/MapCanvas';
import { Appear, PressableScale } from '@/components/motion';
import {
  Badge,
  Button,
  Chip,
  ChipGroup,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  Text,
  type IconName,
} from '@/components/ui';
import { FeatureGate } from '@/components/ui/FeatureGate';
import { layout, mapTheme, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useMarketChat } from '@/hooks/useMarketChat';
import { useMarketStore, useStoreProducts } from '@/hooks/useMarketplace';
import { useTravelEstimate } from '@/hooks/useTravelEstimate';
import { businessTypeMeta, deliveryFeeLabel, storeTerms } from '@/lib/api/marketplace';
import { distanceKm, formatDistance } from '@/lib/location';
import { openExternalDirections } from '@/lib/maps/navigation';
import { formatDuration, type TravelMode } from '@/lib/maps/routing';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatMoney } from '@/utils/format';

const MODES: { value: TravelMode; icon: IconName; label: string }[] = [
  { value: 'driving', icon: 'car-outline', label: 'Drive' },
  { value: 'walking', icon: 'walk-outline', label: 'Walk' },
  { value: 'cycling', icon: 'bicycle-outline', label: 'Cycle' },
];

/**
 * A store's own page: who they are, whether they are open, how long it takes
 * to get there (with the route drawn), how they hand goods over, and
 * everything they sell.
 */
function StoreScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/market');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const location = useLocationStore((state) => state.location);
  const userId = useAuthStore((state) => state.session?.user.id);

  const storeQuery = useMarketStore(id);
  const productsQuery = useStoreProducts(id);
  const chat = useMarketChat();
  const store = storeQuery.data;
  const [mode, setMode] = useState<TravelMode>('driving');
  const [category, setCategory] = useState<string | null>(null);

  const storePoint =
    store?.latitude != null && store.longitude != null ? { latitude: store.latitude, longitude: store.longitude } : null;
  const travel = useTravelEstimate(location.isFallback ? null : location.coords, storePoint, mode, Boolean(storePoint));

  const products = productsQuery.data ?? [];
  const categories = useMemo(
    () => Array.from(new Set(products.map((product) => product.category_name).filter((name): name is string => Boolean(name)))),
    [products],
  );
  const shown = category ? products.filter((product) => product.category_name === category) : products;

  if (storeQuery.isPending) {
    return (
      <View style={[styles.center, { paddingTop: insets.top + spacing.xl }]}>
        <ListSkeleton count={3} />
      </View>
    );
  }
  if (storeQuery.isError || !store) {
    return (
      <View style={styles.center}>
        <ErrorState error={storeQuery.error ?? new Error('Store not found.')} onRetry={() => void storeQuery.refetch()} />
        <Button label="Back to Smart Market" variant="ghost" onPress={() => goBack()} />
      </View>
    );
  }

  const isOwner = store.owner_id === userId;
  const type = businessTypeMeta(store.business_type);
  const terms = storeTerms(store);
  const straightLine = storePoint && !location.isFallback ? distanceKm(location.coords, storePoint) : null;

  const header = (
    <View style={styles.header}>
      <View style={styles.cover}>
        {store.cover_url ? <Image source={{ uri: store.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} /> : (
          <View style={[StyleSheet.absoluteFill, styles.coverFallback]}>
            <Icon name={type.icon} size={64} color="rgba(255,255,255,0.14)" />
          </View>
        )}
        <View style={styles.coverShade} />
        <Pressable
          onPress={() => goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={[styles.backButton, { top: insets.top + spacing.sm }]}
        >
          <Icon name="chevron-back" size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      <Appear style={styles.identity}>
        <View style={styles.logo}>
          {store.logo_url ? (
            <Image source={{ uri: store.logo_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <Icon name={type.icon} size={36} color={colors.accent} />
          )}
        </View>
        <View style={styles.nameRow}>
          <Text variant="title" accessibilityRole="header" style={styles.shrink}>
            {store.name}
          </Text>
          {store.is_verified ? <Badge label="Verified" tone="success" icon="shield-checkmark" /> : null}
        </View>
        <View style={styles.metaRow}>
          <View style={[styles.openDot, { backgroundColor: store.is_open ? colors.success : colors.textMuted }]} />
          <Text variant="captionStrong" tone={store.is_open ? 'success' : 'muted'}>
            {store.is_open ? 'Open now' : 'Closed now'}
          </Text>
          <Text variant="caption" tone="muted">
            · {type.label}
            {store.hours_summary ? ` · ${store.hours_summary}` : ''}
          </Text>
        </View>
        {store.description ? (
          <Text tone="secondary" numberOfLines={4}>
            {store.description}
          </Text>
        ) : null}
      </Appear>

      <Appear delay={80} style={styles.terms}>
        <TermPill
          icon="bag-handle-outline"
          on={terms.pickup}
          title={terms.pickup ? 'Pickup available' : 'No pickup'}
          detail={terms.pickup ? 'Collect it yourself' : 'Delivery only'}
        />
        <TermPill
          icon="bicycle-outline"
          on={terms.delivery}
          title={terms.delivery ? deliveryFeeLabel(terms) : 'No delivery'}
          detail={terms.delivery ? `Within ${terms.radiusKm} km` : 'Pickup only'}
        />
      </Appear>

      {storePoint ? (
        <Appear delay={140} style={styles.mapCard}>
          <View style={styles.mapBox}>
            <MapCanvas
              center={storePoint}
              zoom={14}
              interactive={false}
              markers={[{ id: store.id, ...storePoint, kind: 'store', badge: store.name.slice(0, 16), selected: true }]}
              userLocation={location.isFallback ? null : location.coords}
              route={travel.data?.geometry ?? null}
              fitToRoute={Boolean(travel.data)}
              routeBottomPadding={30}
              style={styles.map}
            />
          </View>
          <View style={styles.travel}>
            <View style={styles.flex}>
              <Text variant="subheading" style={{ color: mapTheme.route }}>
                {travel.data
                  ? formatDuration(travel.data.durationSeconds)
                  : travel.isFetching
                    ? '…'
                    : straightLine != null
                      ? formatDistance(straightLine)
                      : 'Directions'}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {travel.data
                  ? `${formatDistance(travel.data.distanceMeters / 1000)} · ${store.address_label ?? store.city ?? ''}`
                  : location.isFallback
                    ? 'Turn on location for travel time'
                    : store.address_label ?? store.city ?? 'On the map'}
              </Text>
            </View>
            <View style={styles.modes}>
              {MODES.map((entry) => (
                <Pressable
                  key={entry.value}
                  onPress={() => setMode(entry.value)}
                  style={[styles.mode, mode === entry.value && styles.modeActive]}
                  accessibilityRole="button"
                  accessibilityLabel={entry.label}
                  accessibilityState={{ selected: mode === entry.value }}
                >
                  <Icon name={entry.icon} size={16} color={mode === entry.value ? '#FFFFFF' : colors.textSecondary} />
                </Pressable>
              ))}
            </View>
          </View>
        </Appear>
      ) : null}

      <View style={styles.actions}>
        {storePoint ? (
          <Button
            label="Directions"
            icon="navigate"
            fullWidth={false}
            style={styles.flex}
            onPress={() => openExternalDirections(storePoint, mode)}
          />
        ) : null}
        {!isOwner ? (
          <Button
            label="Message"
            icon="chatbubble-ellipses-outline"
            variant="secondary"
            fullWidth={false}
            style={styles.flex}
            loading={chat.opening}
            onPress={() => void chat.open({ otherUserId: store.owner_id, storeId: store.id })}
          />
        ) : null}
        {store.phone ? (
          <Button
            label="Call"
            icon="call-outline"
            variant="secondary"
            fullWidth={false}
            style={styles.flex}
            onPress={() => void Linking.openURL(`tel:${store.phone}`)}
          />
        ) : null}
        {isOwner ? (
          <Button
            label="Manage"
            icon="settings-outline"
            variant="secondary"
            fullWidth={false}
            style={styles.flex}
            onPress={() => router.push(`/market/business/settings/${store.id}` as never)}
          />
        ) : null}
      </View>

      <View style={styles.sectionTitle}>
        <Text variant="heading">{store.business_type === 'services' ? 'Services' : 'Products'}</Text>
        <Text variant="caption" tone="muted">
          {products.length} listed
        </Text>
      </View>
      {categories.length > 1 ? (
        <ChipGroup>
          <Chip label="All" selected={category === null} onPress={() => setCategory(null)} />
          {categories.map((name) => (
            <Chip key={name} label={name} selected={category === name} onPress={() => setCategory(name)} />
          ))}
        </ChipGroup>
      ) : null}
      {productsQuery.isError ? <ErrorState error={productsQuery.error} onRetry={() => void productsQuery.refetch()} /> : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        data={shown}
        keyExtractor={(item) => item.id}
        numColumns={2}
        renderItem={({ item, index }) => (
          <Appear index={index % 6} style={styles.cell}>
            <ProductCard product={item} onPress={(productId) => router.push(`/market/${productId}`)} />
          </Appear>
        )}
        ListHeaderComponent={header}
        columnWrapperStyle={styles.columns}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + (isOwner ? 110 : spacing.huge) }]}
        refreshControl={
          <RefreshControl
            refreshing={storeQuery.isRefetching || productsQuery.isRefetching}
            onRefresh={() => {
              void storeQuery.refetch();
              void productsQuery.refetch();
            }}
            tintColor={colors.accent}
          />
        }
        ListEmptyComponent={
          productsQuery.isPending ? (
            <ListSkeleton count={2} />
          ) : !productsQuery.isError ? (
            <EmptyState
              icon="cube-outline"
              title="Nothing listed yet"
              message={isOwner ? 'Add your first product so customers can order.' : 'This store is preparing its first listings.'}
              actionLabel={isOwner ? 'Add a product' : undefined}
              onAction={isOwner ? () => router.push({ pathname: '/market/new', params: { storeId: store.id } }) : undefined}
            />
          ) : null
        }
      />

      {isOwner ? (
        <PressableScale
          onPress={() => router.push({ pathname: '/market/new', params: { storeId: store.id } })}
          haptic="light"
          style={[styles.fab, { bottom: insets.bottom + spacing.xl }]}
          accessibilityRole="button"
        >
          <Icon name="add" size={22} color={colors.textInverse} />
          <Text variant="bodyStrong" style={{ color: colors.textInverse }}>
            Add product
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

function TermPill({ icon, on, title, detail }: { icon: IconName; on: boolean; title: string; detail: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.term, !on && styles.termOff]}>
      <Icon name={icon} size={18} color={on ? colors.accent : colors.textMuted} />
      <View style={styles.flex}>
        <Text variant="captionStrong" tone={on ? 'primary' : 'muted'}>
          {title}
        </Text>
        <Text variant="micro" tone="muted">
          {detail}
        </Text>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    center: { flex: 1, padding: layout.screenPadding, justifyContent: 'center', backgroundColor: colors.background },
    content: { width: '100%', maxWidth: 900, alignSelf: 'center', paddingHorizontal: layout.screenPadding },
    flex: { flex: 1, gap: 2 },
    shrink: { flexShrink: 1 },
    header: { gap: spacing.lg, paddingBottom: spacing.lg },
    cover: { height: 210, marginHorizontal: -layout.screenPadding, backgroundColor: '#163D2B' },
    coverFallback: { alignItems: 'center', justifyContent: 'center' },
    coverShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.18)' },
    backButton: {
      position: 'absolute',
      left: layout.screenPadding,
      width: 42,
      height: 42,
      borderRadius: radii.pill,
      backgroundColor: 'rgba(0,0,0,0.45)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    identity: { gap: spacing.sm, marginTop: -56 },
    logo: {
      width: 92,
      height: 92,
      borderRadius: radii.xl,
      borderWidth: 4,
      borderColor: colors.background,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    openDot: { width: 8, height: 8, borderRadius: 4 },
    terms: { flexDirection: 'row', gap: spacing.md },
    term: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    termOff: { opacity: 0.6 },
    mapCard: {
      borderRadius: radii.lg,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    mapBox: { height: 160 },
    map: { flex: 1, borderRadius: 0 },
    travel: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
    modes: { flexDirection: 'row', gap: spacing.xs },
    mode: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceSunken,
    },
    modeActive: { backgroundColor: mapTheme.route },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    sectionTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    columns: { gap: spacing.md, marginBottom: spacing.md },
    cell: { flex: 1 },
    fab: {
      position: 'absolute',
      right: layout.screenPadding,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.xl,
      height: 52,
      borderRadius: radii.pill,
      backgroundColor: colors.lime,
    },
  });

export default function GatedStoreScreen() {
  return (
    <FeatureGate feature="marketplace" title="Smart Market">
      <StoreScreen />
    </FeatureGate>
  );
}
