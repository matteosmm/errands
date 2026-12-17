import Constants, { ExecutionEnvironment } from 'expo-constants';
import { forwardRef } from 'react';

import { config } from '@/constants/config';

import { isMapboxAvailable } from './mapbox';
import { NativeMapCanvas } from './NativeMapCanvas';
import type { MapCanvasHandle, MapCanvasProps } from './types';
import { WebMapCanvas } from './WebMapCanvas';

/**
 * Provider-agnostic map surface. Screens import only this.
 *
 * Which renderer runs is decided in three steps, each of which can veto:
 *
 *   1. Is `mapbox` the configured provider, with a public `pk.…` token?
 *   2. Are we outside Expo Go? (Expo Go cannot load native modules at all.)
 *   3. Does `@rnmapbox/maps` actually resolve? (needs a development build)
 *
 * Any "no" falls through to Leaflet over raster tiles in a WebView, which needs
 * no native module, no billing account and works everywhere.
 */
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const wantsMapbox = config.map.provider === 'mapbox';
const hasPublicToken = config.map.apiKey.startsWith('pk.');

function resolveRenderer(): 'native' | 'web' {
  if (!wantsMapbox) return 'web';

  if (!hasPublicToken) {
    console.warn(
      config.map.apiKey
        ? '[errands] EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN must be a public token (pk.…). The sk.… token is build-time only.'
        : '[errands] EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN is empty — using the WebView map.',
    );
    return 'web';
  }

  if (isExpoGo) {
    console.warn('[errands] Mapbox needs a development build — using the WebView map in Expo Go.');
    return 'web';
  }

  // Touches the native module; safe because loadMapbox() catches its throw.
  return isMapboxAvailable() ? 'native' : 'web';
}

let renderer: 'native' | 'web' | undefined;

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(props, ref) {
  // Resolved once, on first render, so the warnings are not repeated per map.
  renderer ??= resolveRenderer();

  if (renderer === 'native') return <NativeMapCanvas {...props} ref={ref} />;
  return <WebMapCanvas {...props} ref={ref} />;
});

export type { MapCanvasHandle, MapCanvasProps, MapMarker, MapType } from './types';
