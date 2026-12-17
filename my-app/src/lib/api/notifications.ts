import { createChannel, disposeChannel } from '@/lib/supabase/channels';
import { supabase } from '@/lib/supabase/client';
import type { NotificationRow } from '@/types/database';

import { toAppError } from './errors';

export const notificationsApi = {
  async list(userId: string, limit = 40): Promise<NotificationRow[]> {
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw toAppError(error, 'Could not load notifications.');
    return data ?? [];
  },

  async unreadCount(userId: string): Promise<number> {
    const { count, error } = await supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);
    if (error) throw toAppError(error, 'Could not load notifications.');
    return count ?? 0;
  },

  async markRead(notificationId: string): Promise<void> {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId);
    if (error) throw toAppError(error, 'Could not update that notification.');
  },

  async markAllRead(userId: string): Promise<void> {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);
    if (error) throw toAppError(error, 'Could not update your notifications.');
  },

  async remove(notificationId: string): Promise<void> {
    const { error } = await supabase.from('notifications').delete().eq('id', notificationId);
    if (error) throw toAppError(error, 'Could not delete that notification.');
  },

  /** Live in-app notifications. Returns an unsubscribe function. */
  subscribe(userId: string, onNotification: (row: NotificationRow) => void): () => void {
    const channel = createChannel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => onNotification(payload.new as NotificationRow),
      )
      .subscribe();

    return () => disposeChannel(channel);
  },

  /* ---------------------------------------------------------------------- */
  /* Push tokens                                                             */
  /* ---------------------------------------------------------------------- */

  async registerPushToken(
    userId: string,
    token: string,
    platform: string,
    deviceId?: string | null,
  ): Promise<void> {
    const { error } = await supabase
      .from('push_tokens')
      .upsert(
        { user_id: userId, token, platform, device_id: deviceId ?? null },
        { onConflict: 'token' },
      );
    if (error) throw toAppError(error, 'Could not register for notifications.');
  },

  async removePushToken(token: string): Promise<void> {
    const { error } = await supabase.from('push_tokens').delete().eq('token', token);
    if (error) console.warn('[errands] failed to remove push token', error.message);
  },
};
