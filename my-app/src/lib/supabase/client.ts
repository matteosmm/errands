import 'react-native-url-polyfill/auto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { config, isSupabaseConfigured } from '@/constants/config';
import type { Database } from '@/types/database';

import { secureStorage } from './secureStorage';

/**
 * The single Supabase client for the app. Nothing outside `src/lib/api` should
 * import this directly — screens talk to the API modules, which talk to here.
 *
 * Only the anon key ever reaches the device. Anything needing the service role
 * belongs in an Edge Function.
 */
/**
 * `createClient` throws on an empty URL or key, and it runs at module scope —
 * so a build that shipped without `EXPO_PUBLIC_SUPABASE_*` would fail while the
 * bundle was still evaluating, before React mounted. On a release build that
 * looks exactly like the app freezing on its splash screen, with no error
 * anywhere, because there is no console to print to.
 *
 * Substituting a syntactically valid placeholder keeps the bundle alive so the
 * app can render `StartupFallback` and actually say what is wrong. Every request
 * through this client will fail, which is correct — the app is unusable without
 * a backend — but it fails visibly instead of silently.
 */
const SAFE_URL = 'https://missing-configuration.invalid';

const clientOptions = {
  auth: {
    storage: secureStorage,
    autoRefreshToken: true,
    persistSession: true,
    // React Native has no URL bar to parse a magic-link fragment from.
    detectSessionInUrl: false,
  },
  global: {
    headers: { 'x-client-info': 'errands-mobile' },
  },
  realtime: {
    params: { eventsPerSecond: 4 },
  },
};

function buildClient(): SupabaseClient<Database> {
  if (isSupabaseConfigured) {
    try {
      return createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, clientOptions);
    } catch (error) {
      // Belt and braces: `isSupabaseConfigured` already shape-checks the URL,
      // but a throw here would be a frozen splash screen, not an error.
      console.warn('[errands] Supabase client rejected its configuration', error);
    }
  }
  return createClient<Database>(SAFE_URL, 'missing-anon-key', clientOptions);
}

export const supabase: SupabaseClient<Database> = buildClient();

/**
 * Supabase refreshes tokens on a timer, which the OS suspends in the
 * background. Restarting on foreground keeps sessions alive on Android where
 * the process may sit idle for hours.
 */
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (!isSupabaseConfigured) return;
    if (state === 'active') {
      void supabase.auth.startAutoRefresh();
    } else {
      void supabase.auth.stopAutoRefresh();
    }
  });
}

export { isSupabaseConfigured };
