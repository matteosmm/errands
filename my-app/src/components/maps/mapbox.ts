import { config } from '@/constants/config';

/**
 * Lazy loader for `@rnmapbox/maps`.
 *
 * The library throws from its own module scope when the native side is missing:
 *
 *     if (NativeModules.RNMBXModule == null) throw new Error(...)
 *
 * A top-level `import` would therefore crash the whole bundle in Expo Go and in
 * any build that has not run prebuild — long before any runtime check could
 * decide not to use it. Requiring it from inside a function keeps the failure
 * contained and recoverable, so the app quietly falls back to the WebView map.
 */

export type MapboxModule = typeof import('@rnmapbox/maps');

// `undefined` = not tried yet, `null` = tried and unavailable.
let cached: MapboxModule | null | undefined;

export function loadMapbox(): MapboxModule | null {
  if (cached !== undefined) return cached;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@rnmapbox/maps') as MapboxModule;

    // The runtime SDK needs a public token (pk.…). The sk.… download token in
    // app.json is build-time only and is rejected here.
    const token = config.map.apiKey;
    if (token && token.startsWith('pk.')) {
      mod.default?.setAccessToken?.(token);
    } else if (token) {
      console.warn(
        '[errands] EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN is not a public token (pk.…). Mapbox tiles will not load.',
      );
    }

    cached = mod;
  } catch (error) {
    console.warn(
      '[errands] @rnmapbox/maps is unavailable (needs a development build) — using the WebView map.',
      error instanceof Error ? error.message : error,
    );
    cached = null;
  }

  return cached;
}

/** True when the native renderer can actually be used right now. */
export function isMapboxAvailable(): boolean {
  return loadMapbox() !== null;
}
