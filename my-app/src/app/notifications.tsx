import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState, ErrorState, Icon, ListSkeleton, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useNotifications } from '@/hooks/queries';
import { notificationsApi } from '@/lib/api/notifications';
import { routeForNotification } from '@/lib/notifications';
import { queryKeys } from '@/lib/query/client';
import { useAuthStore } from '@/store/authStore';
import type { NotificationType } from '@/types/database';
import { formatRelativeTime } from '@/utils/format';
import { useQueryClient } from '@tanstack/react-query';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const ICONS: Record<NotificationType, IconName> = {
  application_received: 'person-add-outline',
  application_accepted: 'checkmark-circle-outline',
  application_rejected: 'close-circle-outline',
  job_started: 'play-circle-outline',
  job_completed: 'checkmark-done-outline',
  job_confirmed: 'shield-checkmark-outline',
  message_received: 'chatbubble-outline',
  rating_received: 'star-outline',
  payment_update: 'card-outline',
  account_update: 'person-circle-outline',
  system: 'information-circle-outline',
};

/** Some 'system' notifications say what they are in data.kind (patch 012). */
const KIND_ICONS: Record<string, IconName> = {
  job_match: 'briefcase-outline',
  profile_reminder: 'person-circle-outline',
  rider_code: 'key-outline',
  rider_active: 'bicycle-outline',
  rider_status: 'bicycle-outline',
};

function iconFor(type: NotificationType, data: unknown): IconName {
  const kind = (data as Record<string, unknown> | null)?.kind;
  if (typeof kind === 'string' && KIND_ICONS[kind]) return KIND_ICONS[kind];
  return ICONS[type] ?? 'information-circle-outline';
}

export default function NotificationsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)');
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const notificationsQuery = useNotifications();

  const notifications = notificationsQuery.data ?? [];
  const hasUnread = notifications.some((item) => !item.is_read);

  const markAllRead = async () => {
    if (!userId) return;
    await notificationsApi.markAllRead(userId);
    void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(userId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.unreadNotifications(userId) });
  };

  const open = async (id: string, data: unknown) => {
    await notificationsApi.markRead(id).catch(() => undefined);
    if (userId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(userId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.unreadNotifications(userId) });
    }

    const route = routeForNotification(data as Record<string, unknown> | undefined);
    if (route) router.push(route as never);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading" style={styles.flex}>
          Notifications
        </Text>
        {hasUnread ? (
          <Pressable onPress={() => void markAllRead()} hitSlop={10} accessibilityRole="button">
            <Text variant="captionStrong" tone="accent">
              Mark all read
            </Text>
          </Pressable>
        ) : null}
      </View>

      {notificationsQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={4} />
        </View>
      ) : notificationsQuery.isError ? (
        <ErrorState
          error={notificationsQuery.error}
          onRetry={() => void notificationsQuery.refetch()}
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={notificationsQuery.isRefetching}
              onRefresh={() => void notificationsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
        >
          {notifications.length === 0 ? (
            <EmptyState
              icon="notifications-outline"
              title="You are all caught up"
              message="Applications, messages, job updates and new jobs near you will show up here."
            />
          ) : (
            notifications.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => void open(item.id, item.data)}
                style={({ pressed }) => [
                  styles.row,
                  !item.is_read && styles.rowUnread,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
              >
                <View style={[styles.iconCircle, !item.is_read && styles.iconCircleUnread]}>
                  <Icon
                    name={iconFor(item.type, item.data)}
                    size={18}
                    color={item.is_read ? colors.textMuted : colors.lime}
                  />
                </View>

                <View style={styles.flex}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {item.title}
                  </Text>
                  {item.body ? (
                    <Text variant="caption" tone="secondary" numberOfLines={2}>
                      {item.body}
                    </Text>
                  ) : null}
                  <Text variant="micro" tone="muted">
                    {formatRelativeTime(item.created_at)}
                  </Text>
                </View>

                {!item.is_read ? <View style={styles.unreadDot} /> : null}
              </Pressable>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing.lg,
  },
  padded: { paddingHorizontal: layout.screenPadding },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowUnread: { borderColor: colors.borderStrong, backgroundColor: colors.surfaceRaised },
  pressed: { opacity: 0.85 },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  iconCircleUnread: { backgroundColor: colors.limeSoft },
  flex: { flex: 1, gap: 2 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.lime },
});
