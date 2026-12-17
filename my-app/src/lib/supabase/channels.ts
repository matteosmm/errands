import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase } from './client';

/**
 * Creates a realtime channel with a guaranteed-unique topic.
 *
 * `supabase.channel(topic)` hands back an *existing* channel when one with the
 * same topic is already registered. Binding to it afterwards throws:
 *
 *   cannot add `postgres_changes` callbacks for realtime:inbox:<id> after `subscribe()`
 *
 * which is easy to hit in React: an effect re-runs (fast refresh, StrictMode's
 * double invoke, a dependency change) before the previous channel's async
 * removal has completed, so the "new" channel is the old, already-subscribed
 * one. Giving every subscriber its own topic removes the collision entirely.
 *
 * The topic is only a client-side channel name — filtering is per-binding, so a
 * unique suffix costs nothing.
 */
let sequence = 0;

export function createChannel(prefix: string): RealtimeChannel {
  sequence += 1;
  const nonce = `${sequence}-${Math.random().toString(36).slice(2, 8)}`;
  return supabase.channel(`${prefix}:${nonce}`);
}

/** Removes a channel, swallowing the "already gone" case. */
export function disposeChannel(channel: RealtimeChannel): void {
  void supabase.removeChannel(channel).catch(() => undefined);
}
