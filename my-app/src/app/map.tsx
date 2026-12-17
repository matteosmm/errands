import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, FadeOutUp, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MapCanvas } from '@/components/maps/MapCanvas';
import type { MapCanvasHandle } from '@/components/maps/types';
import { PressableScale, springs } from '@/components/motion';
import { categoryIcon, Icon, Text, useDebouncedValue, type IconName } from '@/components/ui';
import { colors, mapTheme, radii, spacing, typography } from '@/constants/theme';
import { feedDefaults, useCategories, useErrandFeed } from '@/hooks/queries';
import { useGoBack } from '@/hooks/useGoBack';
import { distanceKm, formatDistance } from '@/lib/location';
import { clusterPoints, isClusterId } from '@/lib/maps/cluster';
import type { MapMarker } from '@/lib/maps/html';
import { externalMapsName, openExternalDirections } from '@/lib/maps/navigation';
import type { MapType } from '@/lib/maps/provider';
import {
  fetchRoute,
  formatDuration,
  formatRouteDistance,
  type Route,
  type TravelMode,
} from '@/lib/maps/routing';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import type { ErrandSummary, LatLng } from '@/types/models';
import { formatMoney, formatRelativeTime, truncate } from '@/utils/format';

const SHEET_HEIGHT = 268;
const INITIAL_ZOOM = 13;

const TRAVEL_MODES: { value: TravelMode; label: string; icon: IconName }[] = [
  { value: 'driving', label: 'Drive', icon: 'car-outline' },
  { value: 'walking', label: 'Walk', icon: 'walk-outline' },
  { value: 'cycling', label: 'Cycle', icon: 'bicycle-outline' },
];

/** No distance limit — results still come nearest first. */
const ANYWHERE_KM = 20_000;
const RADII_KM = [2, 5, 10, 25, 50, ANYWHERE_KM];

/**
 * Full-screen map of nearby errands.
 *
 * Laid out the way people already know a map app: a floating search field and
 * filters on top, controls down the right edge, and a card that rises from the
 * bottom for whatever is selected. Dense areas collapse into numbered clusters
 * that open up on tap; panning away offers to search the new area; directions
 * draw a real route, and hand off to the phone's own navigation app for the
 * drive itself.
 */
export default function MapScreen() {
  const router = useRouter();
  const goBack = useGoBack('/(tabs)');
  const insets = useSafeAreaInsets();
  const showError = useUIStore((state) => state.showError);
  const showToast = useUIStore((state) => state.showToast);

  const location = useLocationStore((state) => state.location);
  const permission = useLocationStore((state) => state.permission);
  const requestPrecise = useLocationStore((state) => state.requestPrecise);
  const mapRef = useRef<MapCanvasHandle>(null);

  // A map of what is near you needs to know where you are. Without a fix the
  // search used to run around the Lusaka fallback and came back empty for
  // everyone else, so ask once on arrival. A refusal is respected: the feed
  // then shows every open errand instead.
  const askedRef = useRef(false);
  useEffect(() => {
    if (askedRef.current || !location.isFallback || permission === 'denied') return;
    askedRef.current = true;
    void requestPrecise();
  }, [location.isFallback, permission, requestPrecise]);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [radiusKm, setRadiusKm] = useState(10);
  const [origin, setOrigin] = useState<LatLng | null>(null);
  const [viewCenter, setViewCenter] = useState<LatLng | null>(null);
  const [zoom, setZoom] = useState(INITIAL_ZOOM);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapType, setMapType] = useState<MapType>('streets');
  const [route, setRoute] = useState<Route | null>(null);
  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [routing, setRouting] = useState(false);

  const debouncedSearch = useDebouncedValue(search, 400);
  const categoriesQuery = useCategories();
  const searchOrigin = origin ?? location.coords;

  const feedQuery = useErrandFeed(
    {
      ...feedDefaults,
      search: debouncedSearch,
      radiusKm,
      categoryIds: categoryId ? [categoryId] : [],
    },
    true,
    origin,
  );

  const errands = useMemo(
    () => feedQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [feedQuery.data],
  );

  const pinned = useMemo(
    () =>
      errands
        .filter((errand) => errand.latitude != null && errand.longitude != null)
        .map((errand) => ({
          ...errand,
          id: errand.id,
          latitude: errand.latitude as number,
          longitude: errand.longitude as number,
        })),
    [errands],
  );

  const selected = errands.find((errand) => errand.id === selectedId) ?? null;

  const clusters = useMemo(
    () => clusterPoints(pinned, zoom, { keepIds: selectedId ? new Set([selectedId]) : undefined }),
    [pinned, zoom, selectedId],
  );

  const markers: MapMarker[] = useMemo(
    () =>
      clusters.map((cluster) =>
        cluster.members.length > 1
          ? {
              id: cluster.id,
              latitude: cluster.latitude,
              longitude: cluster.longitude,
              kind: 'cluster' as const,
              count: cluster.members.length,
              label: `${cluster.members.length} errands`,
            }
          : {
              id: cluster.id,
              latitude: cluster.latitude,
              longitude: cluster.longitude,
              kind: 'errand' as const,
              badge: formatMoney(cluster.members[0].budget_amount, cluster.members[0].currency),
              label: cluster.members[0].title,
              selected: cluster.id === selectedId,
              urgent: cluster.members[0].is_urgent,
            },
      ),
    [clusters, selectedId],
  );

  /*
   * "Search this area" should answer the user moving the map, not the app
   * moving it. So drift is measured from where the camera settled after the
   * app's own last move (framing results, opening a cluster, locate-me) — the
   * first region report after one of those becomes the new baseline.
   */
  const baselineRef = useRef<LatLng | null>(null);
  const expectMoveRef = useRef(true);
  const expectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markProgrammaticMove = useCallback(() => {
    expectMoveRef.current = true;
    // A camera call that changes nothing reports no region; do not let the
    // flag swallow the user's next real pan.
    if (expectTimerRef.current) clearTimeout(expectTimerRef.current);
    expectTimerRef.current = setTimeout(() => {
      expectMoveRef.current = false;
    }, 1000);
  }, []);
  useEffect(() => () => {
    if (expectTimerRef.current) clearTimeout(expectTimerRef.current);
  }, []);

  const fitTo = useCallback(
    (points: LatLng[], maxZoom?: number) => {
      markProgrammaticMove();
      mapRef.current?.fitTo(points, maxZoom);
    },
    [markProgrammaticMove],
  );

  // A new result set (search, filter or area) is framed once it arrives —
  // after that the camera belongs to the user.
  const resultKey = `${debouncedSearch}|${categoryId}|${radiusKm}|${searchOrigin.latitude.toFixed(4)},${searchOrigin.longitude.toFixed(4)}`;
  const framedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (feedQuery.isPending || route || pinned.length === 0) return;
    if (framedKeyRef.current === resultKey) return;
    framedKeyRef.current = resultKey;
    // A lone result is framed together with the user, so an errand far away
    // still shows up — and shows where it is relative to them.
    const withUser = pinned.length === 1 && !origin && !location.isFallback;
    fitTo(withUser ? [...pinned, location.coords] : pinned, 15);
  }, [feedQuery.isPending, pinned, resultKey, route, fitTo, origin, location.isFallback, location.coords]);

  const drifted =
    viewCenter != null &&
    baselineRef.current != null &&
    distanceKm(viewCenter, baselineRef.current) > Math.max(1.5, radiusKm * 0.35);

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setRoute(null);
  }, []);

  const loadRoute = useCallback(
    async (target: ErrandSummary, mode: TravelMode) => {
      // Returning silently here made the Directions button look broken.
      if (target.latitude == null || target.longitude == null) {
        showToast('This errand has no pinned location to navigate to.', 'error');
        return;
      }
      if (location.isFallback) {
        showToast('Turn on location to get directions from where you are.', 'info', 4000);
      }

      setRouting(true);
      try {
        const result = await fetchRoute(
          location.coords,
          { latitude: target.latitude, longitude: target.longitude },
          mode,
        );
        setRoute(result);
      } catch (error) {
        setRoute(null);
        showError(error, 'Could not work out directions.');
      } finally {
        setRouting(false);
      }
    },
    [location.coords, location.isFallback, showError, showToast],
  );

  const handleModeChange = (mode: TravelMode) => {
    setTravelMode(mode);
    if (selected) void loadRoute(selected, mode);
  };

  const handleMarkerPress = (id: string) => {
    if (isClusterId(id)) {
      const cluster = clusters.find((entry) => entry.id === id);
      if (cluster) fitTo(cluster.members, 17);
      return;
    }
    setSelectedId(id);
    setRoute(null);
  };

  const searchThisArea = () => {
    if (!viewCenter) return;
    clearSelection();
    baselineRef.current = viewCenter;
    setOrigin(viewCenter);
  };

  const sheetOffset = selected ? SHEET_HEIGHT + insets.bottom : 0;
  const arrival = route ? new Date(Date.now() + route.durationSeconds * 1000) : null;
  const selectedDistance =
    selected?.latitude != null && selected.longitude != null && !location.isFallback
      ? distanceKm(location.coords, { latitude: selected.latitude, longitude: selected.longitude })
      : selected?.distance_km ?? null;

  return (
    <View style={styles.screen}>
      <MapCanvas
        ref={mapRef}
        center={location.coords}
        zoom={INITIAL_ZOOM}
        markers={markers}
        userLocation={location.isFallback ? null : location.coords}
        mapType={mapType}
        route={route?.geometry ?? null}
        fitToRoute={Boolean(route)}
        routeBottomPadding={sheetOffset + 40}
        onMarkerPress={handleMarkerPress}
        onMapPress={clearSelection}
        onRegionChange={(center, nextZoom) => {
          if (expectMoveRef.current || !baselineRef.current) {
            baselineRef.current = center;
            expectMoveRef.current = false;
          }
          setViewCenter(center);
          // Clusters only need to change when the zoom *level* does.
          setZoom((current) => (Math.floor(current) === Math.floor(nextZoom) ? current : nextZoom));
        }}
        style={styles.map}
      />

      {/* ---------------------------------------------------------------- */}
      {/* Search + filters                                                  */}
      {/* ---------------------------------------------------------------- */}
      <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]} pointerEvents="box-none">
        <View style={styles.searchCard}>
          <Pressable onPress={() => goBack()} hitSlop={10} accessibilityLabel="Go back">
            <Icon name="arrow-back" size={22} color={mapTheme.textSecondary} />
          </Pressable>

          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search errands on the map"
            placeholderTextColor={mapTheme.textMuted}
            selectionColor={mapTheme.route}
            style={styles.searchInput}
            returnKeyType="search"
          />

          {search.length > 0 ? (
            <Pressable onPress={() => setSearch('')} hitSlop={10} accessibilityLabel="Clear search">
              <Icon name="close-circle" size={18} color={mapTheme.textMuted} />
            </Pressable>
          ) : (
            <Icon name="search" size={20} color={mapTheme.textSecondary} />
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
          keyboardShouldPersistTaps="handled"
        >
          <FilterChip
            icon="radio-button-on-outline"
            label={radiusKm === ANYWHERE_KM ? 'Anywhere' : `${radiusKm} km`}
            active
            onPress={() => {
              const next = RADII_KM[(RADII_KM.indexOf(radiusKm) + 1) % RADII_KM.length];
              setRadiusKm(next);
              clearSelection();
            }}
            accessibilityLabel={
              radiusKm === ANYWHERE_KM
                ? 'Searching any distance. Tap to change.'
                : `Search radius ${radiusKm} kilometres. Tap to change.`
            }
          />
          <FilterChip label="All" active={categoryId === null} onPress={() => setCategoryId(null)} />
          {(categoriesQuery.data ?? []).map((category) => (
            <FilterChip
              key={category.id}
              icon={categoryIcon(category.icon)}
              label={category.name}
              active={categoryId === category.id}
              onPress={() => {
                setCategoryId(categoryId === category.id ? null : category.id);
                clearSelection();
              }}
            />
          ))}
        </ScrollView>

        {route ? (
          <Animated.View entering={FadeInDown.springify().damping(springs.enter.damping)} exiting={FadeOutUp.duration(160)} style={styles.routeBanner}>
            <View style={styles.routeSummary}>
              <Text variant="subheading" style={{ color: mapTheme.route }}>
                {formatDuration(route.durationSeconds)}
              </Text>
              <Text variant="caption" style={{ color: mapTheme.textSecondary }}>
                {formatRouteDistance(route.distanceMeters)}
                {arrival
                  ? ` · arrive ${arrival.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
              </Text>
            </View>

            <View style={styles.modeRow}>
              {TRAVEL_MODES.map((mode) => {
                const active = travelMode === mode.value;
                return (
                  <Pressable
                    key={mode.value}
                    onPress={() => handleModeChange(mode.value)}
                    style={[styles.modeChip, active && styles.modeChipActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={mode.label}
                  >
                    <Icon name={mode.icon} size={16} color={active ? '#FFFFFF' : mapTheme.textSecondary} />
                  </Pressable>
                );
              })}
            </View>

            <Pressable onPress={() => setRoute(null)} hitSlop={10} accessibilityLabel="Clear route">
              <Icon name="close" size={20} color={mapTheme.textSecondary} />
            </Pressable>
          </Animated.View>
        ) : drifted ? (
          <Animated.View entering={FadeInDown.springify().damping(springs.enter.damping)} exiting={FadeOut.duration(140)} style={styles.centerRow}>
            <PressableScale onPress={searchThisArea} style={styles.areaButton} accessibilityRole="button">
              <Icon name="refresh" size={15} color={mapTheme.route} />
              <Text variant="captionStrong" style={{ color: mapTheme.route }}>
                Search this area
              </Text>
            </PressableScale>
          </Animated.View>
        ) : feedQuery.isPending || feedQuery.isFetching ? (
          <Animated.View entering={FadeIn} exiting={FadeOut} style={styles.countPill}>
            <ActivityIndicator size="small" color={mapTheme.route} />
            <Text variant="micro" style={{ color: mapTheme.textSecondary }}>
              Finding errands…
            </Text>
          </Animated.View>
        ) : pinned.length > 0 ? (
          <Animated.View entering={FadeIn} exiting={FadeOut} style={styles.countPill}>
            <Icon name="location" size={13} color={mapTheme.route} />
            <Text variant="micro" style={{ color: mapTheme.textSecondary }}>
              {pinned.length} errand{pinned.length === 1 ? '' : 's'}
              {location.isFallback && !origin
                ? ' · turn on location for nearby ones'
                : radiusKm === ANYWHERE_KM
                  ? ', nearest first'
                  : ` within ${radiusKm} km${origin ? ' of here' : ''}`}
            </Text>
          </Animated.View>
        ) : (
          // A blank map with no pins reads as broken. Say why it is empty and
          // give the one action that changes that.
          <Animated.View entering={FadeInDown} exiting={FadeOut}>
            <PressableScale
              onPress={() => {
                // Straight to "Anywhere": stepping up to 50 km first still
                // came back empty for anyone outside the busy towns.
                if (radiusKm < ANYWHERE_KM) {
                  setRadiusKm(ANYWHERE_KM);
                  clearSelection();
                } else router.push('/(tabs)/create');
              }}
              style={styles.emptyCard}
              accessibilityRole="button"
            >
              <Icon name="map-outline" size={18} color={mapTheme.textSecondary} />
              <View style={styles.flex}>
                <Text variant="captionStrong" style={{ color: mapTheme.textPrimary }}>
                  {debouncedSearch || categoryId
                    ? 'No errands match here'
                    : radiusKm < ANYWHERE_KM
                      ? `No errands within ${radiusKm} km`
                      : 'No open errands yet'}
                </Text>
                <Text variant="micro" style={{ color: mapTheme.textSecondary }}>
                  {radiusKm < ANYWHERE_KM ? 'Tap to show the nearest ones, however far.' : 'Tap to post the first one.'}
                </Text>
              </View>
              <Icon name="chevron-forward" size={16} color={mapTheme.textMuted} />
            </PressableScale>
          </Animated.View>
        )}
      </View>

      {/* ---------------------------------------------------------------- */}
      {/* Controls                                                          */}
      {/* ---------------------------------------------------------------- */}
      <View style={[styles.controls, { bottom: sheetOffset + insets.bottom + spacing.xxl }]}>
        <ControlButton
          icon={mapType === 'streets' ? 'layers-outline' : 'map-outline'}
          label="Toggle satellite"
          onPress={() => setMapType((current) => (current === 'streets' ? 'satellite' : 'streets'))}
          active={mapType === 'satellite'}
        />

        <View style={styles.zoomGroup}>
          <Pressable onPress={() => mapRef.current?.zoomBy(1)} style={styles.zoomButton} accessibilityLabel="Zoom in">
            <Icon name="add" size={22} color={mapTheme.textPrimary} />
          </Pressable>
          <View style={styles.zoomDivider} />
          <Pressable onPress={() => mapRef.current?.zoomBy(-1)} style={styles.zoomButton} accessibilityLabel="Zoom out">
            <Icon name="remove" size={22} color={mapTheme.textPrimary} />
          </Pressable>
        </View>

        {pinned.length > 0 ? (
          <ControlButton icon="scan-outline" label="Show all results" onPress={() => fitTo(pinned, 15)} />
        ) : null}

        <ControlButton
          icon="locate"
          label="Centre on my location"
          onPress={() => {
            markProgrammaticMove();
            setOrigin(null);
            // A cold GPS fix can outlast the move window; re-mark when it lands,
            // just before the camera follows it.
            void requestPrecise().then(() => markProgrammaticMove());
          }}
        />
      </View>

      {/* ---------------------------------------------------------------- */}
      {/* Selected errand                                                   */}
      {/* ---------------------------------------------------------------- */}
      {selected ? (
        <Animated.View
          key={selected.id}
          entering={SlideInDown.springify().damping(springs.enter.damping).stiffness(springs.enter.stiffness)}
          exiting={SlideOutDown.duration(180)}
          style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}
        >
          <View style={styles.sheetHandle} />

          <View style={styles.sheetHeader}>
            <View style={styles.flex}>
              <View style={styles.titleRow}>
                {selected.is_urgent ? (
                  <View style={styles.urgentTag}>
                    <Icon name="flash" size={11} color="#2A1B00" />
                    <Text variant="micro" style={{ color: '#2A1B00' }}>
                      Urgent
                    </Text>
                  </View>
                ) : null}
                <Text variant="subheading" numberOfLines={1} style={[styles.flex, { color: mapTheme.textPrimary }]}>
                  {selected.title}
                </Text>
              </View>
              <Text variant="caption" numberOfLines={1} style={{ color: mapTheme.textSecondary }}>
                {[
                  selectedDistance != null ? `${formatDistance(selectedDistance)} away` : null,
                  selected.address_label ?? selected.city ?? 'Location shared after selection',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>

            <Pressable onPress={clearSelection} hitSlop={10} accessibilityLabel="Close">
              <Icon name="close" size={20} color={mapTheme.textMuted} />
            </Pressable>
          </View>

          <Text variant="caption" numberOfLines={2} style={styles.sheetBody}>
            {truncate(selected.description, 110)}
          </Text>

          <View style={styles.sheetMeta}>
            <Text variant="heading" style={{ color: colors.limeDeep }}>
              {formatMoney(selected.budget_amount, selected.currency)}
            </Text>
            {selected.category_name ? (
              <View style={styles.tag}>
                <Text variant="micro" style={{ color: mapTheme.textSecondary }}>
                  {selected.category_name}
                </Text>
              </View>
            ) : null}
            <View style={styles.flex} />
            <Text variant="micro" style={{ color: mapTheme.textMuted }}>
              {selected.applications_count} applied · {formatRelativeTime(selected.published_at)}
            </Text>
          </View>

          <View style={styles.sheetActions}>
            <PressableScale
              onPress={() => void loadRoute(selected, travelMode)}
              disabled={routing}
              style={[styles.directionsButton, routing && styles.buttonBusy]}
              accessibilityRole="button"
            >
              {routing ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Icon name="navigate" size={17} color="#FFFFFF" />
                  <Text variant="bodyStrong" style={{ color: '#FFFFFF' }}>
                    {route ? 'Refresh route' : 'Directions'}
                  </Text>
                </>
              )}
            </PressableScale>

            <PressableScale
              onPress={() => router.push(`/errands/${selected.id}`)}
              style={styles.detailsButton}
              accessibilityRole="button"
            >
              <Text variant="bodyStrong" style={{ color: mapTheme.textPrimary }}>
                View errand
              </Text>
            </PressableScale>
          </View>

          <Pressable
            onPress={() => selected.latitude != null && selected.longitude != null && openExternalDirections({ latitude: selected.latitude, longitude: selected.longitude }, travelMode)}
            style={styles.externalLink}
            accessibilityRole="link"
          >
            <Icon name="open-outline" size={14} color={mapTheme.route} />
            <Text variant="captionStrong" style={{ color: mapTheme.route }}>
              Navigate with {externalMapsName()}
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

function FilterChip({
  label,
  icon,
  active,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  icon?: IconName;
  active: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      style={[styles.filterChip, active && styles.filterChipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={accessibilityLabel ?? label}
    >
      {icon ? <Icon name={icon} size={14} color={active ? '#FFFFFF' : mapTheme.textSecondary} /> : null}
      <Text variant="micro" style={{ color: active ? '#FFFFFF' : mapTheme.textPrimary }}>
        {label}
      </Text>
    </PressableScale>
  );
}

function ControlButton({
  icon,
  label,
  onPress,
  active = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.9}
      style={[styles.controlButton, active && styles.controlButtonActive]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon name={icon} size={20} color={active ? '#FFFFFF' : mapTheme.textPrimary} />
    </PressableScale>
  );
}

const cardShadow = {
  shadowColor: mapTheme.shadow,
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.9,
  shadowRadius: 6,
  elevation: 4,
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: mapTheme.surfaceMuted },
  map: { ...StyleSheet.absoluteFillObject, borderRadius: 0 },
  flex: { flex: 1 },

  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  searchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    height: 50,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surface,
    ...cardShadow,
  },
  searchInput: {
    flex: 1,
    color: mapTheme.textPrimary,
    fontSize: typography.body.fontSize,
    padding: 0,
  },
  filterRow: { gap: spacing.sm, paddingVertical: 2, paddingRight: spacing.lg },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 34,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surface,
    ...cardShadow,
  },
  filterChipActive: { backgroundColor: mapTheme.textPrimary },

  centerRow: { alignItems: 'center' },
  areaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surface,
    ...cardShadow,
  },
  countPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surface,
    ...cardShadow,
  },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radii.lg,
    backgroundColor: mapTheme.surface,
    ...cardShadow,
  },

  routeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: mapTheme.surface,
    ...cardShadow,
  },
  routeSummary: { flex: 1 },
  modeRow: { flexDirection: 'row', gap: spacing.xs },
  modeChip: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: mapTheme.surfaceMuted,
  },
  modeChipActive: { backgroundColor: mapTheme.route },

  controls: {
    position: 'absolute',
    right: spacing.lg,
    gap: spacing.md,
    alignItems: 'center',
  },
  controlButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: mapTheme.surface,
    ...cardShadow,
  },
  controlButtonActive: { backgroundColor: mapTheme.textPrimary },
  zoomGroup: {
    borderRadius: radii.sm,
    overflow: 'hidden',
    backgroundColor: mapTheme.surface,
    ...cardShadow,
  },
  zoomButton: { width: 44, height: 42, alignItems: 'center', justifyContent: 'center' },
  zoomDivider: { height: 1, backgroundColor: mapTheme.border, marginHorizontal: spacing.sm },

  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    backgroundColor: mapTheme.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    shadowColor: mapTheme.shadow,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.9,
    shadowRadius: 10,
    elevation: 12,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: mapTheme.border,
    marginBottom: spacing.md,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  urgentTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: '#F5A524',
  },
  sheetBody: { color: mapTheme.textSecondary, marginTop: spacing.sm },
  sheetMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  tag: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surfaceMuted,
  },
  sheetActions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  directionsButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 46,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.route,
  },
  buttonBusy: { opacity: 0.7 },
  detailsButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 46,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surfaceMuted,
  },
  externalLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.md,
  },
});
