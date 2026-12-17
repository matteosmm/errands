import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Avatar,
  EmptyState,
  ErrorState,
  ListSkeleton,
  SearchBar,
  Text,
  useDebouncedValue,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useConversations } from '@/hooks/queries';
import { formatRelativeTime } from '@/utils/format';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { useTabBarAutoHide } from '@/hooks/useTabBarAutoHide';

export default function MessagesScreen() {
  const autoHide = useTabBarAutoHide();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);

  const conversationsQuery = useConversations();

  // Filtering happens on the client: the inbox is small and already loaded, so
  // a round trip per keystroke would be wasted data.
  const conversations = useMemo(() => {
    const all = conversationsQuery.data ?? [];
    const term = debouncedSearch.trim().toLowerCase();
    if (!term) return all;

    return all.filter((conversation) => {
      const name = conversation.other_user?.full_name?.toLowerCase() ?? '';
      const errand = conversation.errand_title?.toLowerCase() ?? '';
      const preview = conversation.last_message_preview?.toLowerCase() ?? '';
      return name.includes(term) || errand.includes(term) || preview.includes(term);
    });
  }, [conversationsQuery.data, debouncedSearch]);

  const totalUnread = useMemo(
    () => (conversationsQuery.data ?? []).reduce((sum, item) => sum + item.unread_count, 0),
    [conversationsQuery.data],
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text variant="title">Messages</Text>
          {totalUnread > 0 ? (
            <View style={styles.unreadPill}>
              <Text variant="micro" tone="inverse">
                {totalUnread} unread
              </Text>
            </View>
          ) : null}
        </View>

        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder="Search conversations"
        />
      </View>

      {conversationsQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={4} />
        </View>
      ) : conversationsQuery.isError ? (
        <ErrorState
          error={conversationsQuery.error}
          onRetry={() => void conversationsQuery.refetch()}
        />
      ) : (
        <FlashList {...autoHide}
          data={conversations}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={conversationsQuery.isRefetching}
              onRefresh={() => void conversationsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="chatbubbles-outline"
              title={search ? 'No conversations match' : 'No messages yet'}
              message={
                search
                  ? 'Try a different name or errand.'
                  : 'Apply for an errand or accept a worker, and the conversation starts here.'
              }
              actionLabel={search ? undefined : 'Find errands'}
              onAction={search ? undefined : () => router.push('/(tabs)/explore')}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push(`/messages/${item.id}`)}
              style={({ pressed }) => [styles.row, item.unread_count > 0 && styles.unreadRow, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Conversation with ${item.other_user?.full_name ?? 'user'}`}
            >
              <Avatar
                uri={item.other_user?.avatar_url}
                name={item.other_user?.full_name}
                size={48}
                verified={item.other_user?.verification_status === 'verified'}
              />

              <View style={styles.rowText}>
                <View style={styles.rowTop}>
                  <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
                    {item.other_user?.full_name ?? 'Errands user'}
                  </Text>
                  <Text variant="micro" tone="muted">
                    {formatRelativeTime(item.last_message_at)}
                  </Text>
                </View>

                {item.errand_title ? (
                  <Text variant="micro" tone="accent" numberOfLines={1}>
                    {item.errand_title}
                  </Text>
                ) : null}

                <Text
                  variant="caption"
                  tone={item.unread_count > 0 ? 'primary' : 'muted'}
                  numberOfLines={1}
                >
                  {item.last_message_preview ?? 'Start the conversation'}
                </Text>
              </View>

              {item.unread_count > 0 ? (
                <View style={styles.badge}>
                  <Text variant="micro" tone="inverse">
                    {item.unread_count > 9 ? '9+' : item.unread_count}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: layout.screenPadding, gap: spacing.lg, paddingBottom: spacing.lg },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  unreadPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.lime,
  },
  padded: { paddingHorizontal: layout.screenPadding },
  listContent: {
    width: '100%', maxWidth: 760, alignSelf: 'center',
    paddingHorizontal: layout.screenPadding,
    paddingBottom: layout.tabBarClearance,
  },
  separator: { height: spacing.sm },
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
  unreadRow: { borderLeftWidth: 3, borderLeftColor: colors.accent },
  pressed: { opacity: 0.88 },
  rowText: { flex: 1, gap: 2 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  badge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lime,
  },
});
