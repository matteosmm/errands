import { Image } from 'expo-image';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { ProductCard } from '@/components/cards/ProductCard';
import { MarketMapView } from '@/components/market/MarketMapView';
import { MarketModeChooser } from '@/components/market/MarketModeChooser';
import { StoreCard } from '@/components/market/StoreCard';
import { Appear, PressableScale } from '@/components/motion';
import {
  Button,
  Chip,
  ChipGroup,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  SearchBar,
  SegmentedControl,
  Text,
  useDebouncedValue,
} from '@/components/ui';
import { FeatureGate } from '@/components/ui/FeatureGate';
import { assets } from '@/constants/assets';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useNearbyStores, useProductCategories, useProductFeed } from '@/hooks/useMarketplace';
import { BUSINESS_TYPES, type BusinessType } from '@/lib/api/marketplace';
import { useLocationStore } from '@/store/locationStore';
import { useMarketModeStore } from '@/store/marketModeStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

type MarketView = 'list' | 'map';

/**
 * Smart Market's front door. First visit asks how the member is using it;
 * shoppers land here, business owners on their dashboard.
 */
function SmartMarketEntry() {
  const router = useRouter();
  const goBack = useGoBack('/(tabs)');
  const mode = useMarketModeStore((state) => state.mode);
  const hydrated = useMarketModeStore((state) => state.isHydrated);
  const hydrate = useMarketModeStore((state) => state.hydrate);
  const setMode = useMarketModeStore((state) => state.setMode);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  if (!hydrated) return null;

  if (mode === null) {
    return (
      <MarketModeChooser
        onBack={() => goBack()}
        onChoose={(next) => {
          setMode(next);
          if (next === 'business') router.replace('/market/business' as never);
        }}
      />
    );
  }

  if (mode === 'business') return <Redirect href={'/market/business' as never} />;
  return <CustomerHome />;
}

function CustomerHome() {
  const router = useRouter();
  const goBack = useGoBack('/(tabs)');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const setMode = useMarketModeStore((state) => state.setMode);
  const locationLabel = useLocationStore((state) => state.location.label);

  const [view, setView] = useState<MarketView>('list');
  const [search, setSearch] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType | null>(null);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const debounced = useDebouncedValue(search, 400);

  const storesQuery = useNearbyStores({ search: debounced, businessType });
  const categoriesQuery = useProductCategories();
  const feed = useProductFeed({ search: debounced, categoryIds });
  const quickFeed = useProductFeed({ search: debounced, listingType: 'quick_sale' });

  const products = useMemo(() => feed.data?.pages.flatMap((page) => page.items) ?? [], [feed.data]);
  const quickSales = useMemo(() => quickFeed.data?.pages.flatMap((page) => page.items) ?? [], [quickFeed.data]);
  const stores = storesQuery.data ?? [];
  const filtered = Boolean(debounced.trim() || businessType || categoryIds.length);

  const openStore = (id: string) => router.push(`/market/stores/${id}`);
  const openProduct = (id: string) => router.push(`/market/${id}`);

  const refresh = () => {
    void storesQuery.refetch();
    void feed.refetch();
    void quickFeed.refetch();
  };

  const header = (
    <View style={[styles.top, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.titleRow}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="heading">Smart Market</Text>
          <View style={styles.locationRow}>
            <Icon name="location" size={12} color={colors.accent} />
            <Text variant="micro" tone="muted" numberOfLines={1}>
              {locationLabel || 'Near you'}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => router.push('/market/orders' as never)}
          style={styles.iconButton}
          accessibilityLabel="My orders"
        >
          <Icon name="receipt-outline" size={20} color={colors.textPrimary} />
        </Pressable>
        <Pressable
          onPress={() => {
            setMode('business');
            router.replace('/market/business' as never);
          }}
          style={styles.iconButton}
          accessibilityLabel="Switch to my business"
        >
          <Icon name="briefcase-outline" size={20} color={colors.textPrimary} />
        </Pressable>
      </View>

      <SearchBar value={search} onChangeText={setSearch} placeholder="Search stores, items and services" />

      <SegmentedControl<MarketView>
        segments={[
          { value: 'list', label: 'List' },
          { value: 'map', label: 'Map' },
        ]}
        value={view}
        onChange={setView}
      />

      <ChipGroup>
        <Chip label="All" selected={businessType === null} onPress={() => setBusinessType(null)} />
        {BUSINESS_TYPES.map((type) => (
          <Chip
            key={type.value}
            label={type.label}
            icon={type.icon}
            selected={businessType === type.value}
            onPress={() => setBusinessType(businessType === type.value ? null : type.value)}
          />
        ))}
      </ChipGroup>
    </View>
  );

  if (view === 'map') {
    // Map mode keeps only the title row and the type filter, so the map card
    // gets the rest of the screen. Its notch button switches back to the list.
    return (
      <View style={styles.screen}>
        <View style={[styles.top, styles.topCompact, { paddingTop: insets.top + spacing.sm }]}>
          <View style={styles.titleRow}>
            <Pressable onPress={() => setView('list')} hitSlop={12} accessibilityLabel="Back to the list">
              <Icon name="chevron-back" size={24} color={colors.textPrimary} />
            </Pressable>
            <View style={styles.flex}>
              <Text variant="heading">Smart Market</Text>
              <Text variant="micro" tone="muted" numberOfLines={1}>
                {debounced.trim() ? `Results for “${debounced.trim()}”` : 'Stores and quick sales around you'}
              </Text>
            </View>
            <Pressable onPress={() => router.push('/market/orders' as never)} style={styles.iconButton} accessibilityLabel="My orders">
              <Icon name="receipt-outline" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>
          <ChipGroup>
            <Chip label="All" selected={businessType === null} onPress={() => setBusinessType(null)} />
            {BUSINESS_TYPES.map((type) => (
              <Chip
                key={type.value}
                label={type.label}
                icon={type.icon}
                selected={businessType === type.value}
                onPress={() => setBusinessType(businessType === type.value ? null : type.value)}
              />
            ))}
          </ChipGroup>
        </View>
        <View style={[styles.mapWrap, { paddingBottom: insets.bottom + spacing.sm }]}>
          <MarketMapView
            stores={stores}
            quickSales={quickSales}
            loading={storesQuery.isFetching || quickFeed.isFetching}
            backdrop={colors.background}
            onClose={() => setView('list')}
            onOpenStore={openStore}
            onOpenProduct={openProduct}
          />
        </View>
      </View>
    );
  }

  const listHeader = (
    <View style={styles.sections}>
      {!filtered ? (
        <Appear from="fade" style={styles.hero}>
          <HeroBackdrop />
          <View style={styles.heroBadge}>
            <Icon name="sparkles" size={14} color="#B7EC92" />
            <Text variant="micro" style={{ color: '#C5E8B5', letterSpacing: 1 }}>
              SHOP SMART · SHOP LOCAL
            </Text>
          </View>
          <Text variant="title" style={styles.heroTitle}>
            Everything nearby, delivered or ready to collect.
          </Text>
          <View style={styles.heroActions}>
            <PressableScale
              onPress={() => router.push('/market/new?quick=1' as never)}
              style={styles.heroPrimary}
              accessibilityRole="button"
            >
              <Icon name="flash" size={16} color="#10250B" />
              <Text variant="bodyStrong" style={{ color: '#10250B' }}>
                Quick sell
              </Text>
            </PressableScale>
            <PressableScale onPress={() => setView('map')} style={styles.heroSecondary} accessibilityRole="button">
              <Icon name="map-outline" size={16} color="#FFFFFF" />
              <Text variant="bodyStrong" style={{ color: '#FFFFFF' }}>
                Stores on map
              </Text>
            </PressableScale>
          </View>
        </Appear>
      ) : null}

      <Section
        title={businessType ? `${BUSINESS_TYPES.find((t) => t.value === businessType)?.label} near you` : 'Stores near you'}
        action={stores.length > 0 ? { label: 'Map', onPress: () => setView('map') } : undefined}
      >
        {storesQuery.isPending ? (
          <ListSkeleton count={1} />
        ) : storesQuery.isError ? (
          <ErrorState error={storesQuery.error} onRetry={() => void storesQuery.refetch()} />
        ) : stores.length === 0 ? (
          <PressableScale
            onPress={() => {
              setMode('business');
              router.push('/market/store-signup' as never);
            }}
            style={styles.emptyStores}
            accessibilityRole="button"
          >
            <Icon name="storefront-outline" size={22} color={colors.accent} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">{filtered ? 'No stores match' : 'No stores here yet'}</Text>
              <Text variant="caption" tone="muted">
                Run a business? Register it in a couple of minutes.
              </Text>
            </View>
            <Icon name="chevron-forward" size={16} color={colors.textMuted} />
          </PressableScale>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
            {stores.slice(0, 12).map((store, index) => (
              <Appear key={store.id} index={index}>
                <StoreCard store={store} onPress={openStore} />
              </Appear>
            ))}
          </ScrollView>
        )}
      </Section>

      {quickSales.length > 0 ? (
        <Section title="Quick sales" subtitle="Items from people nearby — gone soon">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
            {quickSales.slice(0, 12).map((item, index) => (
              <Appear key={item.id} index={index}>
                <ProductCard product={item} onPress={openProduct} width={160} />
              </Appear>
            ))}
          </ScrollView>
        </Section>
      ) : null}

      <Section title={filtered ? 'Matching items' : 'Popular near you'}>
        <ChipGroup>
          <Chip label="All items" selected={categoryIds.length === 0} onPress={() => setCategoryIds([])} />
          {(categoriesQuery.data ?? []).map((category) => (
            <Chip
              key={category.id}
              label={category.name}
              selected={categoryIds.includes(category.id)}
              onPress={() =>
                setCategoryIds((current) =>
                  current.includes(category.id) ? current.filter((id) => id !== category.id) : [...current, category.id],
                )
              }
            />
          ))}
        </ChipGroup>
      </Section>
    </View>
  );

  return (
    <View style={styles.screen}>
      {header}
      <FlatList
        data={feed.isError && !feed.data ? [] : products}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.column}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 110 }]}
        ListHeaderComponent={listHeader}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
        }}
        refreshControl={
          <RefreshControl
            refreshing={feed.isRefetching || storesQuery.isRefetching}
            onRefresh={refresh}
            tintColor={colors.lime}
          />
        }
        ListFooterComponent={feed.isFetchingNextPage ? <ListSkeleton count={1} /> : null}
        ListEmptyComponent={
          feed.isPending ? (
            <ListSkeleton count={2} />
          ) : feed.isError ? (
            <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
          ) : (
            <EmptyState
              icon="pricetags-outline"
              title={filtered ? 'Nothing matches that' : 'Nothing listed yet'}
              message={filtered ? 'Try another word or category.' : 'Be the first to sell something nearby.'}
              actionLabel={filtered ? 'Clear filters' : 'Quick sell'}
              onAction={
                filtered
                  ? () => {
                      setSearch('');
                      setBusinessType(null);
                      setCategoryIds([]);
                    }
                  : () => router.push('/market/new?quick=1' as never)
              }
            />
          )
        }
        renderItem={({ item, index }) => (
          <Appear index={index % 6} style={styles.gridCell}>
            <ProductCard product={item} onPress={openProduct} />
          </Appear>
        )}
      />

      <PressableScale
        onPress={() => router.push('/market/new?quick=1' as never)}
        haptic="light"
        style={[styles.fab, { bottom: insets.bottom + spacing.xl }]}
        accessibilityRole="button"
        accessibilityLabel="Quick sell an item"
      >
        <Icon name="add" size={22} color={colors.textInverse} />
        <Text variant="bodyStrong" style={{ color: colors.textInverse }}>
          Sell
        </Text>
      </PressableScale>
    </View>
  );
}

/** The artwork's proportions (1080 × 1350) and where its subject sits. */
const HERO_ART_ASPECT = 1080 / 1350;
/** Fraction of the artwork's height to keep in view: above its headline, below its logo. */
const HERO_ART_TOP = 0.4;
const HERO_ART_BOTTOM = 0.84;

/**
 * The hero card's background: the Smart Market artwork, cropped to its cart,
 * bag and phone, with a scrim so the card's own text stays readable.
 *
 * The crop is computed from the card's measured size rather than fixed
 * percentages. The artwork carries its own headline (top-left) and logo
 * (bottom-right); scaling it so the visible band always falls between the two
 * keeps both out of frame on any phone width or text size.
 */
function HeroBackdrop() {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);

  let frame: { width: number; height: number; left: number; top: number } | null = null;
  if (box) {
    const height = Math.max((box.width * 1.5) / HERO_ART_ASPECT, box.height / (HERO_ART_BOTTOM - HERO_ART_TOP));
    const width = height * HERO_ART_ASPECT;
    frame = {
      width,
      height,
      // Right-aligned with a little overflow: the subject sits right of centre.
      left: box.width - width * 0.97,
      top: box.height - HERO_ART_BOTTOM * height,
    };
  }

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (!box || Math.abs(box.width - width) > 1 || Math.abs(box.height - height) > 1) setBox({ width, height });
      }}
    >
      {frame ? (
        <Image
          source={assets.smartMarket}
          style={{ position: 'absolute', width: frame.width, height: frame.height, left: frame.left, top: frame.top }}
          contentFit="cover"
          transition={250}
          accessible={false}
        />
      ) : null}
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="marketHeroSide" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#0E1330" stopOpacity="0.92" />
            <Stop offset="0.55" stopColor="#0E1330" stopOpacity="0.6" />
            <Stop offset="1" stopColor="#0E1330" stopOpacity="0.08" />
          </LinearGradient>
          <LinearGradient id="marketHeroFoot" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.55" stopColor="#0E1330" stopOpacity="0" />
            <Stop offset="1" stopColor="#0E1330" stopOpacity="0.55" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#marketHeroSide)" />
        <Rect width="100%" height="100%" fill="url(#marketHeroFoot)" />
      </Svg>
    </View>
  );
}

function Section({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: { label: string; onPress: () => void };
  children: ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <View style={styles.flex}>
          <Text variant="subheading">{title}</Text>
          {subtitle ? (
            <Text variant="caption" tone="muted">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {action ? <Button label={action.label} variant="ghost" size="sm" fullWidth={false} onPress={action.onPress} /> : null}
      </View>
      {children}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1, gap: 2 },
    top: { paddingHorizontal: layout.screenPadding, gap: spacing.md, paddingBottom: spacing.md },
    topCompact: { gap: spacing.sm, paddingBottom: spacing.sm },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    locationRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    // Narrower side margin than the list: the card is the screen in map mode.
    mapWrap: { flex: 1, paddingHorizontal: spacing.md },

    listContent: { paddingHorizontal: layout.screenPadding, width: '100%', maxWidth: 900, alignSelf: 'center' },
    sections: { gap: spacing.xl, paddingBottom: spacing.lg },
    column: { gap: spacing.md, marginBottom: spacing.md },
    gridCell: { flex: 1 },

    hero: {
      gap: spacing.md,
      padding: spacing.xl,
      minHeight: 220,
      justifyContent: 'flex-end',
      borderRadius: radii.xl,
      overflow: 'hidden',
      // The artwork's own blue, shown for the instant before it loads.
      backgroundColor: '#2B3576',
    },
    heroTitle: { color: '#FFFFFF', maxWidth: 300 },
    heroBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    heroActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    heroPrimary: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      height: 44,
      paddingHorizontal: spacing.lg,
      borderRadius: radii.pill,
      backgroundColor: '#B7EC92',
    },
    heroSecondary: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      height: 44,
      paddingHorizontal: spacing.lg,
      borderRadius: radii.pill,
      backgroundColor: 'rgba(255,255,255,0.14)',
    },

    section: { gap: spacing.md },
    sectionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    rail: { gap: spacing.md, paddingRight: spacing.lg },
    emptyStores: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },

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

/** Paused from the admin console → explain instead of failing every action. */
export default function GatedSmartMarket() {
  return (
    <FeatureGate feature="marketplace" title="Smart Market">
      <SmartMarketEntry />
    </FeatureGate>
  );
}
