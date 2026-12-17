import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { mapTheme, radii, spacing } from '@/constants/theme';

import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

import { loadMapbox } from './mapbox';
import type { MapCanvasHandle, MapCanvasProps } from './types';
import { WebMapCanvas } from './WebMapCanvas';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * Pins sit on the basemap, which is light in both schemes by design, so their
 * shadow is fixed rather than taken from the theme — the dark-mode shadow would
 * be a black smear on pale streets.
 */
const PIN_SHADOW = {
  shadowColor: mapTheme.shadow,
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.9,
  shadowRadius: 5,
  elevation: 4,
} as const;

const STYLES = {
  streets: 'mapbox://styles/mapbox/streets-v12',
  satellite: 'mapbox://styles/mapbox/satellite-streets-v12',
} as const;

const JOURNEY_ORANGE = '#F26B1D';

type CameraRefLike = {
  fitBounds: (ne: number[], sw: number[], padding?: number | number[], duration?: number) => void;
  zoomTo: (zoom: number, duration?: number) => void;
  setCamera: (config: { centerCoordinate?: number[]; zoomLevel?: number; animationDuration?: number }) => void;
};

/**
 * Native Mapbox renderer.
 *
 * Requires a development build — `@rnmapbox/maps` ships native code, so this
 * never runs in Expo Go. The module is resolved lazily (see ./mapbox.ts); if it
 * is not there, this hands off to the WebView renderer rather than crashing.
 */
export const NativeMapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(
  function NativeMapCanvas(props, ref) {
  const styles = useThemedStyles(createStyles);
    const {
      center,
      zoom = 13,
      markers = [],
      userLocation,
      interactive = true,
      mapType = 'streets',
      route,
      routeStyle = 'solid',
      routeColor,
      onMarkerPress,
      onMapPress,
      onRegionChange,
      fitToMarkers = false,
      fitToRoute = false,
      routeBottomPadding = 220,
      style,
    } = props;

    const Mapbox = loadMapbox();
    const cameraRef = useRef<CameraRefLike | null>(null);
    const zoomRef = useRef(zoom);

    useImperativeHandle(ref, () => ({
      zoomBy: (delta: number) => {
        const next = Math.min(20, Math.max(2, zoomRef.current + delta));
        zoomRef.current = next;
        cameraRef.current?.zoomTo(next, 220);
      },
      fitTo: (points, maxZoom = 17) => {
        if (points.length === 0) return;
        const lats = points.map((p) => p.latitude);
        const lngs = points.map((p) => p.longitude);
        // One point (or several on the same spot) is a zero-size box, which
        // fitBounds answers by zooming in as far as it can. Centre on it instead.
        if (Math.max(...lats) === Math.min(...lats) && Math.max(...lngs) === Math.min(...lngs)) {
          zoomRef.current = maxZoom;
          cameraRef.current?.setCamera({ centerCoordinate: [lngs[0], lats[0]], zoomLevel: maxZoom, animationDuration: 500 });
          return;
        }
        cameraRef.current?.fitBounds(
          [Math.max(...lngs), Math.max(...lats)],
          [Math.min(...lngs), Math.min(...lats)],
          [72, 56, 72, 56],
          500,
        );
      },
    }));

    const routeGeoJson = useMemo(
      () => ({
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: (route ?? []).map((p) => [p.longitude, p.latitude]),
        },
      }),
      [route],
    );

    const routeEndsGeoJson = useMemo(() => {
      const points = route && route.length > 1 ? [route[0], route[route.length - 1]] : [];
      return {
        type: 'FeatureCollection' as const,
        features: points.map((p, index) => ({
          type: 'Feature' as const,
          id: index,
          properties: {},
          geometry: { type: 'Point' as const, coordinates: [p.longitude, p.latitude] },
        })),
      };
    }, [route]);

    // Markers are framed once, when they first arrive — see WebMapCanvas.
    const fittedMarkersRef = useRef(false);

    // Hooks must run unconditionally, so the fallback branch happens after them.
    useEffect(() => {
      if (!Mapbox) return;

      const routeFrame = fitToRoute && route && route.length > 1 ? route : null;
      const markerFrame =
        !routeFrame && fitToMarkers && !fittedMarkersRef.current && markers.length > 1 ? markers : null;
      const frame = routeFrame ?? markerFrame;
      if (!frame) return;
      if (markerFrame) fittedMarkersRef.current = true;

      const lats = frame.map((p) => p.latitude);
      const lngs = frame.map((p) => p.longitude);

      // fitBounds takes north-east first, then south-west.
      cameraRef.current?.fitBounds(
        [Math.max(...lngs), Math.max(...lats)],
        [Math.min(...lngs), Math.min(...lats)],
        fitToRoute ? [120, 40, Math.round(routeBottomPadding), 40] : [48, 48, 48, 48],
        600,
      );
    }, [Mapbox, fitToMarkers, fitToRoute, markers, route, routeBottomPadding]);

    if (!Mapbox) return <WebMapCanvas {...props} ref={ref} />;

    const { Camera, MapView, MarkerView, UserLocation, ShapeSource, LineLayer, CircleLayer } = Mapbox;
    const journeyColor = routeColor ?? JOURNEY_ORANGE;

    return (
      <View style={[styles.container, style]}>
        <MapView
          style={styles.map}
          styleURL={STYLES[mapType]}
          scaleBarEnabled={false}
          logoEnabled
          attributionEnabled
          scrollEnabled={interactive}
          zoomEnabled={interactive}
          rotateEnabled={false}
          pitchEnabled={false}
          onPress={(feature) => {
            const coordinates = feature.geometry?.coordinates;
            if (!Array.isArray(coordinates) || coordinates.length < 2) return;
            const [longitude, latitude] = coordinates;
            if (typeof latitude !== 'number' || typeof longitude !== 'number') return;
            onMapPress?.({ latitude, longitude });
          }}
          onCameraChanged={(state) => {
            zoomRef.current = state.properties.zoom;
            const [longitude, latitude] = state.properties.center;
            if (typeof latitude !== 'number' || typeof longitude !== 'number') return;
            onRegionChange?.({ latitude, longitude }, state.properties.zoom);
          }}
        >
          <Camera
            ref={cameraRef as never}
            zoomLevel={zoom}
            centerCoordinate={[center.longitude, center.latitude]}
            animationDuration={500}
          />

          {userLocation ? <UserLocation visible androidRenderMode="normal" /> : null}

          {route && route.length > 1 && routeStyle === 'dashed' ? (
            <>
              <ShapeSource id="errands-journey" shape={routeGeoJson}>
                <LineLayer
                  id="errands-journey-line"
                  style={{
                    lineColor: journeyColor,
                    lineWidth: 3.5,
                    lineCap: 'round',
                    lineJoin: 'round',
                    lineDasharray: [0.6, 2.4],
                  }}
                />
              </ShapeSource>
              <ShapeSource id="errands-journey-ends" shape={routeEndsGeoJson}>
                <CircleLayer
                  id="errands-journey-dots"
                  style={{
                    circleRadius: 4.5,
                    circleColor: journeyColor,
                    circleStrokeColor: '#FFFFFF',
                    circleStrokeWidth: 2,
                  }}
                />
              </ShapeSource>
            </>
          ) : route && route.length > 1 ? (
            <ShapeSource id="errands-route" shape={routeGeoJson}>
              {/* Casing first so the bright line sits on top of it. */}
              <LineLayer
                id="errands-route-casing"
                style={{
                  lineColor: mapTheme.routeCasing,
                  lineWidth: 10,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
              <LineLayer
                id="errands-route-line"
                style={{
                  lineColor: mapTheme.route,
                  lineWidth: 5.5,
                  lineCap: 'round',
                  lineJoin: 'round',
                }}
              />
            </ShapeSource>
          ) : null}

          {markers.map((marker) =>
            marker.kind === 'start' || marker.kind === 'end' ? (
              <MarkerView
                key={marker.id}
                coordinate={[marker.longitude, marker.latitude]}
                anchor={marker.kind === 'start' ? { x: 0.5, y: 0.5 } : { x: 0.5, y: 1 }}
                allowOverlap
              >
                <View style={styles.journeyPin} accessibilityLabel={marker.label ?? marker.badge ?? undefined}>
                  {marker.badge ? (
                    <View style={styles.pinLabel}>
                      <Text variant="micro" style={{ color: '#1F2126' }} numberOfLines={1}>
                        {marker.badge}
                      </Text>
                    </View>
                  ) : null}
                  {marker.kind === 'start' ? (
                    <View style={[styles.startPin, PIN_SHADOW]}>
                      <Icon name="chevron-down" size={14} color="#FFFFFF" />
                    </View>
                  ) : (
                    <Icon name="location-sharp" size={36} color="#1F2126" />
                  )}
                </View>
              </MarkerView>
            ) : marker.kind === 'courier' ? (
              <MarkerView
                key={marker.id}
                coordinate={[marker.longitude, marker.latitude]}
                anchor={{ x: 0.5, y: 0.5 }}
                allowOverlap
              >
                <View style={[styles.courier, PIN_SHADOW]} accessibilityLabel={marker.label ?? 'Courier'}>
                  <Text variant="bodyStrong" style={{ color: '#FFFFFF' }}>
                    {marker.badge ?? '\u{1F6F5}'}
                  </Text>
                </View>
              </MarkerView>
            ) : marker.kind === 'cluster' ? (
              <MarkerView
                key={marker.id}
                coordinate={[marker.longitude, marker.latitude]}
                anchor={{ x: 0.5, y: 0.5 }}
                allowOverlap
              >
                <Pressable
                  onPress={() => onMarkerPress?.(marker.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${marker.count ?? 2} errands here. Tap to zoom in.`}
                  style={[
                    styles.clusterHalo,
                    {
                      width: Math.min(64, 34 + Math.round(Math.log(marker.count ?? 2) * 8)),
                      height: Math.min(64, 34 + Math.round(Math.log(marker.count ?? 2) * 8)),
                    },
                  ]}
                >
                  <View style={[styles.clusterCore, PIN_SHADOW]}>
                    <Text variant="micro" style={{ color: '#10250B', fontWeight: '800' }}>
                      {(marker.count ?? 0) > 99 ? '99+' : String(marker.count ?? '')}
                    </Text>
                  </View>
                </Pressable>
              </MarkerView>
            ) : (
            <MarkerView
              key={marker.id}
              coordinate={[marker.longitude, marker.latitude]}
              anchor={{ x: 0.5, y: 1 }}
              allowOverlap
            >
              <Pressable
                onPress={() => onMarkerPress?.(marker.id)}
                accessibilityRole="button"
                accessibilityLabel={marker.label ?? 'Map marker'}
                style={styles.pinWrap}
              >
                <View
                  style={[
                    styles.pin,
                    marker.kind === 'worker' && styles.pinWorker,
                    marker.kind === 'pin' && styles.pinSelection,
                    marker.kind === 'store' && styles.pinStore,
                    marker.selected && (marker.kind === 'store' ? styles.pinStoreSelected : styles.pinSelected),
                    marker.muted && styles.pinMuted,
                    PIN_SHADOW,
                  ]}
                >
                  {marker.kind === 'store' ? (
                    <View style={[styles.storeDot, marker.muted && styles.storeDotClosed]} />
                  ) : null}
                  <Text
                    variant="micro"
                    numberOfLines={1}
                    style={{
                      color:
                        marker.selected || marker.kind === 'worker'
                          ? '#FFFFFF'
                          : mapTheme.textPrimary,
                    }}
                  >
                    {marker.badge ?? ''}
                  </Text>
                </View>
                <View style={styles.pinTail} />
              </Pressable>
            </MarkerView>
            ),
          )}
        </MapView>
      </View>
    );
  },
);

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: radii.lg,
    backgroundColor: mapTheme.surfaceSunken,
  },
  map: { flex: 1 },
  pinWrap: { alignItems: 'center' },
  pin: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.lime,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  pinWorker: { backgroundColor: mapTheme.route },
  pinSelection: { backgroundColor: colors.warning },
  pinSelected: { backgroundColor: mapTheme.textPrimary },
  pinTail: { width: 2, height: 8, backgroundColor: '#FFFFFF' },
  pinStore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderColor: '#163D2B',
  },
  pinStoreSelected: { backgroundColor: '#163D2B' },
  pinMuted: { opacity: 0.62 },
  storeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#34D399' },
  storeDotClosed: { backgroundColor: '#9AA0A6' },
  journeyPin: { alignItems: 'center' },
  pinLabel: {
    marginBottom: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  startPin: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1F2126',
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  courier: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: mapTheme.route,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  clusterHalo: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 32,
    backgroundColor: 'rgba(139, 224, 78, 0.28)',
  },
  clusterCore: {
    width: '70%',
    height: '70%',
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lime,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
});
