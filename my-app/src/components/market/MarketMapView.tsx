import { Image } from 'expo-image';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';

import { MapCard } from '@/components/maps/MapCard';
import type { MapCanvasHandle } from '@/components/maps/types';
import { PressableScale, springs } from '@/components/motion';
import { Icon, Text, type IconName } from '@/components/ui';
import { mapTheme, radii, spacing } from '@/constants/theme';
import { useTravelEstimate } from '@/hooks/useTravelEstimate';
import { businessTypeMeta, deliveryFeeLabel, storeTerms, type NearbyStore, type ProductSummary } from '@/lib/api/marketplace';
import { formatDistance } from '@/lib/location';
import { clusterPoints, isClusterId } from '@/lib/maps/cluster';
import type { MapMarker } from '@/lib/maps/html';
import { externalMapsName, openExternalDirections } from '@/lib/maps/navigation';
import { formatDuration } from '@/lib/maps/routing';
import { useLocationStore } from '@/store/locationStore';
import type { LatLng } from '@/types/models';
import { formatMoney } from '@/utils/format';

import { timeLeft } from '../cards/ProductCard';

import { ParcelArt } from './ParcelArt';

type Layer = 'stores' | 'quick';

const INK = '#1F2126';
const JOURNEY = '#F26B1D';

/**
 * Smart Market as a map card: every store as a pin (dimmed when closed),
 * quick sales as amber price tags. Choosing one draws a dashed journey from
 * the user to it and raises an info card — what it is, you → there with the
 * travel time, and the two things they came to do: open it, or go.
 *
 * The close button in the card's notch is the way back to the list.
 */
export function MarketMapView({
  stores,
  quickSales,
  loading,
  backdrop,
  onClose,
  onOpenStore,
  onOpenProduct,
}: {
  stores: NearbyStore[];
  quickSales: ProductSummary[];
  loading: boolean;
  /** Colour behind the card, for the notch. */
  backdrop: string;
  onClose: () => void;
  onOpenStore: (id: string) => void;
  onOpenProduct: (id: string) => void;
}) {
  const mapRef = useRef<MapCanvasHandle>(null);
  const location = useLocationStore((state) => state.location);
  const [layers, setLayers] = useState<Set<Layer>>(new Set(['stores', 'quick']));
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(13);

  const me: LatLng | null = location.isFallback ? null : location.coords;

  const placedStores = useMemo(
    () => stores.filter((store) => store.latitude != null && store.longitude != null),
    [stores],
  );
  const placedSales = useMemo(
    () => quickSales.filter((item) => item.latitude != null && item.longitude != null),
    [quickSales],
  );

  type Point = { id: string; latitude: number; longitude: number; kind: 'store' | 'quick' };
  const points: Point[] = useMemo(
    () => [
      ...(layers.has('stores')
        ? placedStores.map((store) => ({
            id: `store:${store.id}`,
            latitude: store.latitude as number,
            longitude: store.longitude as number,
            kind: 'store' as const,
          }))
        : []),
      ...(layers.has('quick')
        ? placedSales.map((item) => ({
            id: `item:${item.id}`,
            latitude: item.latitude as number,
            longitude: item.longitude as number,
            kind: 'quick' as const,
          }))
        : []),
    ],
    [layers, placedSales, placedStores],
  );

  const clusters = useMemo(
    () => clusterPoints(points, zoom, { keepIds: selected ? new Set([selected]) : undefined }),
    [points, zoom, selected],
  );

  const selectedStore = selected?.startsWith('store:')
    ? placedStores.find((store) => `store:${store.id}` === selected) ?? null
    : null;
  const selectedItem = selected?.startsWith('item:')
    ? placedSales.find((item) => `item:${item.id}` === selected) ?? null
    : null;
  const target: LatLng | null =
    selectedStore || selectedItem
      ? {
          latitude: (selectedStore?.latitude ?? selectedItem?.latitude) as number,
          longitude: (selectedStore?.longitude ?? selectedItem?.longitude) as number,
        }
      : null;

  const travel = useTravelEstimate(me, target, 'driving', Boolean(target && me));
  const journey: LatLng[] | null = target && me ? travel.data?.geometry ?? [me, target] : null;

  const markers: MapMarker[] = useMemo(() => {
    const list: MapMarker[] = clusters.map((cluster) => {
      if (cluster.members.length > 1) {
        return {
          id: cluster.id,
          latitude: cluster.latitude,
          longitude: cluster.longitude,
          kind: 'cluster' as const,
          count: cluster.members.length,
        };
      }
      const [point] = cluster.members;
      const isSelected = selected === point.id;
      if (point.kind === 'store') {
        const store = placedStores.find((entry) => `store:${entry.id}` === point.id);
        const name = store ? (store.name.length > 16 ? `${store.name.slice(0, 15)}…` : store.name) : 'Store';
        return {
          id: point.id,
          latitude: point.latitude,
          longitude: point.longitude,
          // The chosen store becomes the journey's end pin.
          kind: isSelected && me ? ('end' as const) : ('store' as const),
          badge: name,
          label: store?.name,
          selected: isSelected,
          muted: store ? !store.is_open : false,
        };
      }
      const item = placedSales.find((entry) => `item:${entry.id}` === point.id);
      return {
        id: point.id,
        latitude: point.latitude,
        longitude: point.longitude,
        kind: isSelected && me ? ('end' as const) : ('pin' as const),
        badge: item ? formatMoney(item.price, item.currency) : '',
        label: item?.title,
        selected: isSelected,
      };
    });
    if (target && me) list.push({ id: 'me-start', ...me, kind: 'start', label: 'You' });
    return list;
  }, [clusters, me, placedSales, placedStores, selected, target]);

  const toggleLayer = (layer: Layer) =>
    setLayers((current) => {
      const next = new Set(current);
      if (next.has(layer) && next.size > 1) next.delete(layer);
      else next.add(layer);
      return next;
    });

  const terms = selectedStore ? storeTerms(selectedStore) : null;

  return (
    <MapCard
      ref={mapRef}
      backdrop={backdrop}
      onClose={onClose}
      closeLabel="Back to the list"
      center={location.coords}
      zoom={13}
      mapType="streets"
      markers={markers}
      userLocation={target ? null : me}
      fitToMarkers={markers.length > 1}
      route={journey}
      routeStyle="dashed"
      routeColor={JOURNEY}
      fitToRoute={Boolean(journey)}
      routeBottomPadding={250}
      onMarkerPress={(id) => {
        if (id === 'me-start') return;
        if (isClusterId(id)) {
          const cluster = clusters.find((entry) => entry.id === id);
          if (cluster) mapRef.current?.fitTo(cluster.members, 17);
          return;
        }
        setSelected(id);
      }}
      onMapPress={() => setSelected(null)}
      onRegionChange={(_center, nextZoom) =>
        setZoom((current) => (Math.floor(current) === Math.floor(nextZoom) ? current : nextZoom))
      }
      topOverlay={
        <View style={styles.layerRow} pointerEvents="box-none">
          <LayerChip icon="storefront" label={`Stores ${placedStores.length}`} active={layers.has('stores')} onPress={() => toggleLayer('stores')} />
          <LayerChip icon="flash" label={`Quick sales ${placedSales.length}`} active={layers.has('quick')} onPress={() => toggleLayer('quick')} />
          {loading ? (
            <Animated.View entering={FadeIn} exiting={FadeOut} style={styles.loading}>
              <ActivityIndicator size="small" color={JOURNEY} />
            </Animated.View>
          ) : null}
        </View>
      }
      overlay={
        selectedStore || selectedItem ? (
          <Animated.View
            key={selected ?? 'none'}
            entering={SlideInDown.springify().damping(springs.enter.damping).stiffness(springs.enter.stiffness)}
            exiting={SlideOutDown.duration(160)}
            style={styles.card}
          >
            <View style={styles.cardTop}>
              <View style={styles.thumb}>
                {selectedStore?.logo_url || selectedItem?.cover_image ? (
                  <Image
                    source={{ uri: (selectedStore?.logo_url ?? selectedItem?.cover_image) as string }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                  />
                ) : (
                  <Icon
                    name={selectedStore ? businessTypeMeta(selectedStore.business_type).icon : 'flash'}
                    size={20}
                    color={mapTheme.textSecondary}
                  />
                )}
              </View>
              <View style={styles.flex}>
                <View style={styles.nameRow}>
                  <Text variant="bodyStrong" numberOfLines={1} style={[styles.shrink, { color: INK }]}>
                    {selectedStore?.name ?? selectedItem?.title}
                  </Text>
                  <View style={[styles.chip, (selectedStore ? selectedStore.is_open : true) && styles.chipOpen]}>
                    <Text
                      variant="micro"
                      style={{ color: (selectedStore ? selectedStore.is_open : true) ? '#FFFFFF' : mapTheme.textSecondary }}
                    >
                      {selectedStore ? (selectedStore.is_open ? 'Open' : 'Closed') : timeLeft(selectedItem?.expires_at) ?? 'Quick sale'}
                    </Text>
                  </View>
                </View>
                <Text variant="caption" numberOfLines={1} style={{ color: mapTheme.textSecondary }}>
                  {selectedStore
                    ? [businessTypeMeta(selectedStore.business_type).label, selectedStore.hours_summary].filter(Boolean).join(' · ')
                    : formatMoney(selectedItem?.price ?? 0, selectedItem?.currency)}
                </Text>
              </View>
              <ParcelArt size={58} />
            </View>

            <View style={styles.legs}>
              <Leg icon="navigate" title="You" place={location.isFallback ? 'Location off' : location.label || 'Your location'} />
              <View style={styles.legMid}>
                <View style={styles.dots}>
                  {[0, 1, 2].map((index) => (
                    <View key={index} style={styles.dot} />
                  ))}
                </View>
                <Text variant="micro" style={{ color: JOURNEY }}>
                  {travel.data
                    ? formatDuration(travel.data.durationSeconds)
                    : travel.isFetching
                      ? '…'
                      : selectedStore?.distance_km != null
                        ? formatDistance(selectedStore.distance_km)
                        : ''}
                </Text>
              </View>
              <Leg
                icon="arrow-down"
                title={selectedStore ? 'Store' : 'Seller'}
                place={selectedStore?.address_label ?? selectedStore?.city ?? selectedItem?.city ?? 'On the map'}
                alignEnd
              />
            </View>

            {terms ? (
              <View style={styles.terms}>
                {terms.delivery ? (
                  <Term icon="bicycle-outline" text={deliveryFeeLabel(terms)} />
                ) : null}
                {terms.pickup ? <Term icon="bag-handle-outline" text="Pickup" /> : null}
                {travel.data ? <Term icon="car-outline" text={formatDistance(travel.data.distanceMeters / 1000)} /> : null}
              </View>
            ) : null}

            <View style={styles.actions}>
              <PressableScale
                onPress={() => (selectedStore ? onOpenStore(selectedStore.id) : selectedItem && onOpenProduct(selectedItem.id))}
                style={styles.primary}
                accessibilityRole="button"
              >
                <Text variant="bodyStrong" style={{ color: '#FFFFFF' }}>
                  {selectedStore ? 'Visit store' : 'View item'}
                </Text>
              </PressableScale>
              <PressableScale
                onPress={() => target && openExternalDirections(target)}
                style={styles.secondary}
                accessibilityRole="button"
                accessibilityLabel={`Directions in ${externalMapsName()}`}
              >
                <Icon name="navigate" size={16} color={INK} />
                <Text variant="bodyStrong" style={{ color: INK }}>
                  Go
                </Text>
              </PressableScale>
            </View>
          </Animated.View>
        ) : (
          <Animated.View entering={FadeInDown.delay(200)} exiting={FadeOut} style={styles.hint}>
            <Icon name="hand-left-outline" size={15} color={INK} />
            <Text variant="caption" style={{ color: INK }}>
              {placedStores.length + placedSales.length > 0
                ? 'Tap a pin to see the route and travel time'
                : loading
                  ? 'Finding stores near you…'
                  : 'No stores on the map here yet'}
            </Text>
          </Animated.View>
        )
      }
    />
  );
}

function Leg({ icon, title, place, alignEnd = false }: { icon: IconName; title: string; place: string; alignEnd?: boolean }) {
  const disc = (
    <View style={styles.legDisc}>
      <Icon name={icon} size={14} color="#FFFFFF" />
    </View>
  );
  return (
    <View style={[styles.leg, alignEnd && styles.legEnd]}>
      {!alignEnd ? disc : null}
      <View style={[styles.legText, alignEnd && { alignItems: 'flex-end' }]}>
        <Text variant="captionStrong" style={{ color: INK }}>
          {title}
        </Text>
        <Text variant="micro" style={{ color: mapTheme.textSecondary }} numberOfLines={1}>
          {place}
        </Text>
      </View>
      {alignEnd ? disc : null}
    </View>
  );
}

function Term({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.term}>
      <Icon name={icon} size={12} color={mapTheme.textSecondary} />
      <Text variant="micro" style={{ color: mapTheme.textSecondary }}>
        {text}
      </Text>
    </View>
  );
}

function LayerChip({
  icon,
  label,
  active,
  onPress,
}: {
  icon: IconName;
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      style={[styles.chipButton, active && styles.chipButtonActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Icon name={icon} size={13} color={active ? '#FFFFFF' : mapTheme.textSecondary} />
      <Text variant="micro" style={{ color: active ? '#FFFFFF' : INK }}>
        {label}
      </Text>
    </PressableScale>
  );
}

const shadow = {
  shadowColor: mapTheme.shadow,
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.9,
  shadowRadius: 6,
  elevation: 4,
};

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  shrink: { flexShrink: 1 },
  layerRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, alignItems: 'center' },
  chipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: '#FFFFFF',
    ...shadow,
  },
  chipButtonActive: { backgroundColor: INK },
  loading: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    ...shadow,
  },
  hint: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.95)',
    ...shadow,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: 26,
    borderCurve: 'continuous',
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 10,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: mapTheme.surfaceMuted,
    borderWidth: 2,
    borderColor: mapTheme.border,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radii.pill, backgroundColor: mapTheme.surfaceMuted },
  chipOpen: { backgroundColor: '#22A06B' },
  legs: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  leg: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  legEnd: { justifyContent: 'flex-end' },
  legText: { flexShrink: 1, gap: 1 },
  legDisc: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: INK,
  },
  legMid: { alignItems: 'center', gap: 3 },
  dots: { flexDirection: 'row', gap: 3 },
  dot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: JOURNEY },
  terms: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  term: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surfaceMuted,
  },
  actions: { flexDirection: 'row', gap: spacing.sm },
  primary: {
    flex: 1,
    height: 46,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: INK,
  },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    height: 46,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surfaceMuted,
  },
});
