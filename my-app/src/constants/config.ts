import Constants from 'expo-constants';

/**
 * Build-time values, each written out as a literal `process.env.EXPO_PUBLIC_…`.
 *
 * That spelling is load-bearing. Expo's Babel plugin only inlines env vars it
 * can see statically; `process.env[key]` is left untouched. In development that
 * still works, because Expo CLI backs `process.env` with the .env file at
 * runtime — but a release build has no such object, so a dynamic read comes
 * back `undefined`. That difference is what froze preview builds on the splash
 * screen: every value fell through to app.json's `extra`, which held the raw
 * text "${EXPO_PUBLIC_SUPABASE_URL}", and `createClient` threw on it while the
 * bundle was still loading.
 */
const env = {
  EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  EXPO_PUBLIC_MAP_PROVIDER: process.env.EXPO_PUBLIC_MAP_PROVIDER,
  EXPO_PUBLIC_MAP_STYLE_URL: process.env.EXPO_PUBLIC_MAP_STYLE_URL,
  EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN: process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN,
  EXPO_PUBLIC_MAP_API_KEY: process.env.EXPO_PUBLIC_MAP_API_KEY,
  EXPO_PUBLIC_PAYMENT_PROVIDER: process.env.EXPO_PUBLIC_PAYMENT_PROVIDER,
} as const;

type EnvKey = keyof typeof env;

/** An app.json value nobody substituted — JSON has no interpolation. */
const isPlaceholder = (value: string) => /^\$\{.*\}$/.test(value.trim());

function readEnv(key: EnvKey, fallback?: string): string {
  const fromExtra = (Constants.expoConfig?.extra as Record<string, unknown> | undefined)?.[key];
  const candidates = [env[key], typeof fromExtra === 'string' ? fromExtra : undefined];
  const value = candidates.find((candidate) => candidate && !isPlaceholder(candidate));

  if (!value && fallback === undefined) {
    // Surfaced loudly at startup rather than as a confusing network error later.
    console.warn(`[errands] Missing environment variable: ${key}`);
  }
  return value ?? fallback ?? '';
}

export const config = {
  supabaseUrl: readEnv('EXPO_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: readEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY'),

  /**
   * Map tiles. Defaults to Carto Dark raster tiles, which need no key.
   *
   * The token must be a *public* Mapbox token (`pk.…`). The `sk.…` download
   * token in app.json is used only when building the native binary and is not
   * valid at runtime.
   */
  map: {
    provider: readEnv('EXPO_PUBLIC_MAP_PROVIDER', 'carto-dark'),
    styleUrl: readEnv('EXPO_PUBLIC_MAP_STYLE_URL', ''),
    apiKey:
      readEnv('EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN', '') || readEnv('EXPO_PUBLIC_MAP_API_KEY', ''),
  },

  /** Payments: 'mock' until live Zambian provider credentials are wired up. */
  payments: {
    provider: readEnv('EXPO_PUBLIC_PAYMENT_PROVIDER', 'mock'),
  },

  currency: 'ZMW',
  countryCode: 'ZM',
  phonePrefix: '+260',

  /** Lusaka city centre — the fallback map centre when location is unavailable. */
  defaultRegion: {
    latitude: -15.4167,
    longitude: 28.2833,
    label: 'Lusaka, Zambia',
  },

  defaultSearchRadiusKm: 25,
  pageSize: 20,
} as const;

/**
 * Shape-checked, not just non-empty: `createClient` throws on anything that is
 * not an http(s) URL, and it runs at module scope, so a malformed value has to
 * be caught here or it takes the whole bundle down before React mounts.
 */
export const isSupabaseConfigured =
  /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(config.supabaseUrl) && config.supabaseAnonKey.length > 0;
