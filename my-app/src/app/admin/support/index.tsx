import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { Appear, PressableScale } from '@/components/motion';
import {
  Badge,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useAdminTickets } from '@/hooks/useAdmin';
import { SUPPORT_CATEGORIES, SUPPORT_STATUS_META } from '@/lib/api/support';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { SupportPriority, SupportStatus } from '@/types/database';
import { formatRelativeTime } from '@/utils/format';

type Filter = 'active' | Extract<SupportStatus, 'resolved' | 'closed'>;

const PRIORITY_TONE: Record<SupportPriority, 'danger' | 'warning' | 'neutral' | 'info'> = {
  urgent: 'danger',
  high: 'warning',
  normal: 'info',
  low: 'neutral',
};

export default function AdminSupportQueue() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [filter, setFilter] = useState<Filter>('active');
  const ticketsQuery = useAdminTickets(filter);
  const tickets = ticketsQuery.data ?? [];
  const waiting = tickets.filter((ticket) => ticket.status === 'open').length;

  return (
    <AdminScaffold
      title="Support"
      subtitle={filter === 'active' ? `${waiting} waiting for a reply` : 'Finished requests'}
    >
      <View style={styles.controls}>
        <SegmentedControl<Filter>
          segments={[
            { value: 'active', label: 'Active' },
            { value: 'resolved', label: 'Resolved' },
            { value: 'closed', label: 'Closed' },
          ]}
          value={filter}
          onChange={setFilter}
        />
      </View>

      {ticketsQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={4} />
        </View>
      ) : ticketsQuery.isError ? (
        <ErrorState error={ticketsQuery.error} onRetry={() => void ticketsQuery.refetch()} />
      ) : (
        <FlatList
          data={tickets}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={ticketsQuery.isRefetching}
              onRefresh={() => void ticketsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="checkmark-done-outline"
              title={filter === 'active' ? 'Inbox zero' : 'Nothing here yet'}
              message={filter === 'active' ? 'Every member who asked for help has an answer.' : undefined}
            />
          }
          renderItem={({ item, index }) => {
            const status = SUPPORT_STATUS_META[item.status];
            const category = SUPPORT_CATEGORIES.find((entry) => entry.value === item.category)?.label;
            return (
              <Appear index={index}>
                <PressableScale
                  onPress={() => router.push(`/admin/support/${item.id}` as never)}
                  style={styles.row}
                  accessibilityRole="button"
                >
                  <View style={styles.rowTop}>
                    {item.unread_by_staff ? <View style={styles.dot} /> : null}
                    <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
                      {item.subject}
                    </Text>
                    <Text variant="micro" tone="muted">
                      {formatRelativeTime(item.last_message_at)}
                    </Text>
                  </View>
                  <Text variant="caption" tone="secondary" numberOfLines={2}>
                    {item.last_message_preview}
                  </Text>
                  <View style={styles.meta}>
                    <Badge label={status.label} tone={status.tone} />
                    {item.priority !== 'normal' ? (
                      <Badge label={item.priority} tone={PRIORITY_TONE[item.priority]} />
                    ) : null}
                    {category ? <Badge label={category} /> : null}
                    <View style={styles.flex} />
                    <Icon name="person-circle-outline" size={14} color={colors.textMuted} />
                    <Text variant="micro" tone="muted" numberOfLines={1}>
                      {item.user_name || 'Member'}
                    </Text>
                  </View>
                  {item.assignee_name ? (
                    <Text variant="micro" tone="muted">
                      Handled by {item.assignee_name}
                    </Text>
                  ) : null}
                </PressableScale>
              </Appear>
            );
          }}
        />
      )}
    </AdminScaffold>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    controls: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.md },
    padded: { paddingHorizontal: layout.screenPadding },
    list: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.sm },
    flex: { flex: 1 },
    row: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.lime },
    meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
  });
