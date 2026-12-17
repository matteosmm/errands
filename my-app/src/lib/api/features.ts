import { createChannel, disposeChannel } from '@/lib/supabase/channels';
import { supabase } from '@/lib/supabase/client';
import type { AppFeatureKey, AppFeatureRow } from '@/types/database';

import { isMissingSchema, toAppError } from './errors';

/**
 * Platform switches set from the admin console (supabase/patches/006).
 *
 * The app reads them to hide what is switched off; the database enforces the
 * same switches with triggers, so an old build cannot route around them.
 */
export const featuresApi = {
  async list(): Promise<AppFeatureRow[]> {
    const { data, error } = await supabase
      .from('app_features')
      .select('*')
      .order('category')
      .order('label');

    // Before patch 006 there is no table, which simply means "nothing is
    // switched off" — not an error worth showing anyone.
    if (error && isMissingSchema(error)) return [];
    if (error) throw toAppError(error, 'Could not load platform settings.');
    return (data ?? []) as AppFeatureRow[];
  },

  /** Any change to any switch. Returns an unsubscribe function. */
  subscribe(onChange: () => void): () => void {
    const channel = createChannel('app-features')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_features' }, () => onChange())
      .subscribe();
    return () => disposeChannel(channel);
  },
};

/** Switches that are off unless an admin turns them on. Everything else defaults on. */
export const OFF_BY_DEFAULT: ReadonlySet<AppFeatureKey> = new Set(['maintenance_mode', 'announcement']);
