import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, SlideInDown, SlideOutDown, ZoomIn } from 'react-native-reanimated';

import { MapCard } from '@/components/maps/MapCard';
import type { MapCanvasHandle } from '@/components/maps/types';
import { PressableScale, springs } from '@/components/motion';
import { Icon, Text, type IconName } from '@/components/ui';
import { mapTheme, radii, spacing } from '@/constants/theme';
import { useTravelEstimate } from '@/hooks/useTravelEstimate';
import { formatDistance } from '@/lib/location';
import { clusterPoints, isClusterId } from '@/lib/maps/cluster';
import type { MapMarker } from '@/lib/maps/html';
import { formatDuration } from '@/lib/maps/routing';
import { useLocationStore } from '@/store/locationStore';
import type { ErrandSummary, LatLng } from '@/types/models';
import { formatMoney } from '@/utils/format';

const INK = '#1F2126';
const JOURNEY = '#F26B1D';

type PlacedErrand = ErrandSummary & { latitude: number; longitude: number };

/**
 * The jobs a voice search found, on a map that pops up as soon as they arrive.
 *
 * It opens framed around every match with the best one already described in
 * the card below. Tapping a pin — or stepping through with the arrows — draws
 * the way there from the member and how long it takes. The close button in
 * the notch goes back to the list.
 */
export function VoiceResultsMap({
  errands,
  summary,
  backdrop,
  onClose,
  onOpen,
}: {
  /** Best match first, as the search returns them. */
  errands: ErrandSummary[];
  /** What the member asked for, e.g. "Laundry work in Kabwata". */
  summary: string;
  /** Colour behind the card, for the notch. */
  backdrop: string;
  onClose: () => void;
  onOpen: (errandId: string) => void;
}) {
  const mapRef = useRef<MapCanvasHandle>(null);
  const location = useLocationStore((state) => state.location);
  const me: LatLng | null = location.isFallback ? null : location.coords;

  const placed = useMemo(
    () => errands.filter((errand): errand is PlacedErrand => errand.latitude != null && errand.longitude != null),
    [errands],
  );

  const [selectedId, setSelectedId] = useState<string | null>(placed[0]?.id ?? null);
  // Until the member picks a job, keep every match in view; after, follow the route.
  const [focused, setFocused] = useState(false);
  const [zoom, setZoom] = useState(13);

  // Filters can change underneath (a chip removed): keep the selection valid.
  useEffect(() => {
    if (selectedId && placed.some((errand) => errand.id === selectedId)) return;
    setSelectedId(placed[0]?.id ?? null);
    setFocused(false);
  }, [placed, selectedId]);

  const clusters = useMemo(
    () => clusterPoints(placed, zoom, { keepIds: selectedId ? new Set([selectedId]) : undefined }),
    [placed, zoom, selectedId],
  );

  const selectedIndex = placed.findIndex((errand) => errand.id === selectedId);
  const selected = selectedIndex >= 0 ? placed[selectedIndex] : null;
  const target: LatLng | null = selected ? { latitude: selected.latitude, longitude: selected.longitude } : null;

  // A fixed centre in the middle of all the matches. Following the selected
  // job instead would recentre the map and push the other pins off screen.
  const center = useMemo<LatLng>(() => {
    if (placed.length === 0) return location.coords;
    const lats = placed.map((errand) => errand.latitude);
    const lngs = placed.map((errand) => errand.longitude);
    return {
      latitude: (Math.min(...lats) + Math.max(...lats)) / 2,
      longitude: (Math.min(...lngs) + Math.max(...lngs)) / 2,
    };
  }, [placed, location.coords]);

  /*
   * Frame every match once the map has loaded — the Mapbox renderer ignores a
   * framing request made before then, and these markers exist from the first
   * render. The bounds are stretched downwards (and a little up) so no pin
   * hides under the job card or the "found" pill.
   */
  const fitAll = useCallback(() => {
    if (placed.length < 2) return;
    const lats = placed.map((errand) => errand.latitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const span = Math.max(maxLat - minLat, 0.01);
    mapRef.current?.fitTo([
      ...placed,
      { latitude: minLat - span * 0.75, longitude: placed[0].longitude },
      { latitude: maxLat + span * 0.2, longitude: placed[0].longitude },
    ]);
  }, [placed]);

  // Once per set of results: a first camera report proves the map has loaded.
  const framed = useRef(false);
  const placedKey = placed.map((errand) => errand.id).join(',');
  useEffect(() => {
    framed.current = false;
  }, [placedKey]);
  const frameAll = useCallback(() => {
    if (framed.current) return;
    framed.current = true;
    fitAll();
  }, [fitAll]);

  // Fallback for a renderer that reports no camera movement on load.
  useEffect(() => {
    const timer = setTimeout(fitAll, 1200);
    return () => clearTimeout(timer);
  }, [fitAll]);

  const travel = useTravelEstimate(me, target, 'driving', Boolean(me && target));
  const journey: LatLng[] | null = focused && target && me ? travel.data?.geometry ?? [me, target] : null;

  const markers: MapMarker[] = useMemo(() => {
    const list: MapMarker[] = clusters.map((cluster) => {
      if (cluster.members.length > 1) {
        return {
          id: cluster.id,
          latitude: cluster.latitude,
          longitude: cluster.longitude,
          kind: 'cluster' as const,
          count: cluster.members.length,
          label: `${cluster.members.length} jobs`,
        };
      }
      const [errand] = cluster.members;
      const isSelected = errand.id === selectedId;
      return {
        id: errand.id,
        latitude: errand.latitude,
        longitude: errand.longitude,
        // With a route drawn, the chosen job is the journey's end pin.
        kind: isSelected && journey ? ('end' as const) : ('errand' as const),
        badge: formatMoney(errand.budget_amount, errand.currency),
        label: errand.title,
        selected: isSelected,
        urgent: errand.is_urgent,
      };
    });
    if (journey && me) list.push({ id: 'me-start', ...me, kind: 'start', label: 'You' });
    return list;
  }, [clusters, journey, me, selectedId]);

  const step = (direction: 1 | -1) => {
    if (placed.length === 0) return;
    const next = (Math.max(selectedIndex, 0) + direction + placed.length) % placed.length;
    setSelectedId(placed[next].id);
    setFocused(true);
  };

  const distanceKm = travel.data ? travel.data.distanceMeters / 1000 : selected?.distance_km ?? null;

  return (
    // The pop: the map springs up out of the results the moment they land.
    <Animated.View
      entering={ZoomIn.springify().damping(springs.enter.damping).stiffness(springs.enter.stiffness).mass(0.9)}
      style={styles.frame}
    >
      <MapCard
        ref={mapRef}
        backdrop={backdrop}
        onClose={onClose}
        closeIcon="list"
        closeLabel="Show the list"
        center={center}
        zoom={13}
        mapType="streets"
        markers={markers}
        userLocation={journey ? null : me}
        fitToMarkers={markers.length > 1}
        route={journey}
        routeStyle="dashed"
        routeColor={JOURNEY}
        fitToRoute={Boolean(journey)}
        routeBottomPadding={260}
        onMarkerPress={(id) => {
          if (id === 'me-start') return;
          if (isClusterId(id)) {
            const cluster = clusters.find((entry) => entry.id === id);
            if (cluster) mapRef.current?.fitTo(cluster.members, 17);
            return;
          }
          setSelectedId(id);
          setFocused(true);
        }}
        onMapPress={() => setFocused(false)}
        onRegionChange={(_center, nextZoom) => {
          // The first camera report means the map has loaded.
          frameAll();
          setZoom((current) => (Math.floor(current) === Math.floor(nextZoom) ? current : nextZoom));
        }}
        topOverlay={
          <Animated.View entering={FadeInDown.delay(260)} style={styles.foundPill}>
            <Icon name="sparkles" size={14} color={JOURNEY} />
            <Text variant="captionStrong" style={{ color: INK }}>
              {placed.length} {placed.length === 1 ? 'job' : 'jobs'} found
            </Text>
            <Text variant="caption" numberOfLines={1} style={[styles.shrink, { color: mapTheme.textSecondary }]}>
              · {summary}
            </Text>
          </Animated.View>
        }
        overlay={
          selected ? (
            <Animated.View
              key={selected.id}
              entering={SlideInDown.springify().damping(springs.enter.damping).stiffness(springs.enter.stiffness)}
              exiting={SlideOutDown.duration(160)}
              style={styles.card}
            >
              <View style={styles.cardTop}>
                <View style={styles.thumb}>
                  {selected.cover_image ? (
                    <Image source={{ uri: selected.cover_image }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Icon name="briefcase-outline" size={20} color={mapTheme.textSecondary} />
                  )}
                </View>
                <View style={styles.flex}>
                  <View style={styles.nameRow}>
                    <Text variant="bodyStrong" numberOfLines={1} style={[styles.shrink, { color: INK }]}>
                      {selected.title}
                    </Text>
                    {selected.is_urgent ? (
                      <View style={[styles.chip, styles.chipUrgent]}>
                        <Text variant="micro" style={{ color: '#FFFFFF' }}>Urgent</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text variant="caption" numberOfLines={1} style={{ color: mapTheme.textSecondary }}>
                    {[selected.category_name, formatMoney(selected.budget_amount, selected.currency)].filter(Boolean).join(' · ')}
                  </Text>
                </View>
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
                        : distanceKm != null
                          ? formatDistance(distanceKm)
                          : ''}
                  </Text>
                </View>
                <Leg icon="briefcase" title="Job" place={selected.address_label ?? selected.city ?? 'On the map'} alignEnd />
              </View>

              <View style={styles.actions}>
                <PressableScale onPress={() => onOpen(selected.id)} style={styles.primary} accessibilityRole="button">
                  <Text variant="bodyStrong" style={{ color: '#FFFFFF' }}>View job</Text>
                </PressableScale>
                {placed.length > 1 ? (
                  <View style={styles.pager}>
                    <PressableScale
                      onPress={() => step(-1)}
                      haptic="selection"
                      style={styles.pageButton}
                      accessibilityRole="button"
                      accessibilityLabel="Previous job"
                    >
                      <Icon name="chevron-back" size={18} color={INK} />
                    </PressableScale>
                    <Text variant="captionStrong" style={{ color: INK }}>
                      {selectedIndex + 1} of {placed.length}
                    </Text>
                    <PressableScale
                      onPress={() => step(1)}
                      haptic="selection"
                      style={styles.pageButton}
                      accessibilityRole="button"
                      accessibilityLabel="Next job"
                    >
                      <Icon name="chevron-forward" size={18} color={INK} />
                    </PressableScale>
                  </View>
                ) : null}
              </View>
            </Animated.View>
          ) : (
            <Animated.View entering={FadeInDown.delay(200)} exiting={FadeOut} style={styles.hint}>
              <Icon name="hand-left-outline" size={15} color={INK} />
              <Text variant="caption" style={{ color: INK }}>Tap a pin to see the job</Text>
            </Animated.View>
          )
        }
      />
    </Animated.View>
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
        <Text variant="captionStrong" style={{ color: INK }}>{title}</Text>
        <Text variant="micro" style={{ color: mapTheme.textSecondary }} numberOfLines={1}>{place}</Text>
      </View>
      {alignEnd ? disc : null}
    </View>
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
  frame: { flex: 1 },
  flex: { flex: 1, gap: 2 },
  shrink: { flexShrink: 1 },
  foundPill: {
    alignSelf: 'center',
    maxWidth: '92%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 34,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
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
  chip: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radii.pill },
  chipUrgent: { backgroundColor: '#E5484D' },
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
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  primary: {
    flex: 1,
    height: 46,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: INK,
  },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 46,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: mapTheme.surfaceMuted,
  },
  pageButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
