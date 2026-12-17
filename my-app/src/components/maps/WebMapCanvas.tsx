import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { mapTheme, radii } from '@/constants/theme';
import { buildMapHtml, type MapBridgeMessage } from '@/lib/maps/html';
import type { LatLng } from '@/types/models';

import type { MapCanvasHandle, MapCanvasProps } from './types';

/**
 * Leaflet-in-a-WebView renderer.
 *
 * The fallback that works everywhere, including Expo Go, with no native module
 * and no per-map-load billing. Marker, camera, route and basemap updates are
 * injected as JavaScript so the tiles are never re-fetched.
 */
export const WebMapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function WebMapCanvas(
  {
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
  },
  ref,
) {
  const webViewRef = useRef<WebView>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Built once. Rebuilding would drop the tile cache and cost the user data.
  const html = useMemo(
    () => buildMapHtml({ center, zoom, interactive }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [interactive],
  );

  const inject = useCallback((script: string) => {
    webViewRef.current?.injectJavaScript(`${script}; true;`);
  }, []);

  useImperativeHandle(ref, () => ({
    zoomBy: (delta: number) => inject(`window.__zoomBy(${delta})`),
    fitTo: (points: LatLng[], maxZoom = 17) => {
      if (points.length === 0) return;
      inject(`window.__fitBounds(${JSON.stringify(points)}, ${Math.round(maxZoom)})`);
    },
  }));

  // Centre first, framing second. Both run when the map becomes ready, in the
  // order they are declared; the other way round, the centre (which keeps the
  // zoom) silently undid the first framing of `fitToMarkers`.
  useEffect(() => {
    if (!ready) return;
    inject(`window.__setCenter(${center.latitude}, ${center.longitude})`);
  }, [ready, center.latitude, center.longitude, inject]);

  // Framing happens once, when markers first arrive. Re-framing on every marker
  // change would undo the user's own zooming each time a pin is selected or a
  // cluster splits.
  const fittedRef = useRef(false);

  useEffect(() => {
    if (!ready) return;
    inject(`window.__setMarkers(${JSON.stringify(markers)})`);
    if (fitToMarkers && !fittedRef.current && markers.length > 1) {
      fittedRef.current = true;
      const points: LatLng[] = markers.map((marker) => ({
        latitude: marker.latitude,
        longitude: marker.longitude,
      }));
      inject(`window.__fitBounds(${JSON.stringify(points)})`);
    }
  }, [ready, markers, fitToMarkers, inject]);

  useEffect(() => {
    if (!ready) return;
    inject(
      userLocation
        ? `window.__setUserLocation(${userLocation.latitude}, ${userLocation.longitude})`
        : 'window.__setUserLocation(null, null)',
    );
  }, [ready, userLocation, inject]);

  useEffect(() => {
    if (!ready) return;
    inject(`window.__setBasemap(${JSON.stringify(mapType)})`);
  }, [ready, mapType, inject]);

  useEffect(() => {
    if (!ready) return;
    inject(
      `window.__setRoute(${JSON.stringify(route ?? [])}, ${JSON.stringify({ dashed: routeStyle === 'dashed', color: routeColor ?? null })})`,
    );
    if (fitToRoute && route && route.length > 1) {
      inject(`window.__fitRoute(${JSON.stringify(route)}, ${Math.round(routeBottomPadding)})`);
    }
  }, [ready, route, routeStyle, routeColor, fitToRoute, routeBottomPadding, inject]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as MapBridgeMessage;
      switch (message.type) {
        case 'ready':
          setReady(true);
          // The container has almost certainly been laid out by now, and the
          // onLayout that fired before `ready` was ignored.
          inject('window.__invalidate()');
          break;
        case 'markerPress':
          onMarkerPress?.(message.id);
          break;
        case 'mapPress':
          onMapPress?.({ latitude: message.latitude, longitude: message.longitude });
          break;
        case 'regionChange':
          onRegionChange?.(
            { latitude: message.latitude, longitude: message.longitude },
            message.zoom,
          );
          break;
        case 'error':
          console.warn('[errands] map error', message.message);
          setFailed(true);
          break;
      }
    } catch (error) {
      console.warn('[errands] bad map message', error);
    }
  };

  return (
    <View
      style={[styles.container, style]}
      // Every time the map's box changes — first layout, rotation, the bottom
      // sheet opening — tell Leaflet to re-measure, or it keeps painting tiles
      // for the size it saw at init.
      onLayout={() => {
        if (ready) inject('window.__invalidate()');
      }}
    >
      <WebView
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html }}
        onMessage={handleMessage}
        onError={() => setFailed(true)}
        javaScriptEnabled
        domStorageEnabled
        style={styles.webview}
        containerStyle={styles.webview}
        androidLayerType="hardware"
        scrollEnabled={false}
        overScrollMode="never"
        setSupportMultipleWindows={false}
        allowsInlineMediaPlayback
      />

      {!ready && !failed ? (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color={mapTheme.route} />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: radii.lg,
    backgroundColor: mapTheme.surfaceSunken,
  },
  webview: { flex: 1, backgroundColor: mapTheme.surfaceSunken },
  loading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: mapTheme.surfaceMuted,
  },
});
