import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { Appear } from '@/components/motion';
import { EmptyState, ErrorState, Icon, ListSkeleton, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useAdminActions } from '@/hooks/useAdmin';
import type { AdminAction } from '@/lib/api/admin';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatDateTime } from '@/utils/format';

const KIND_META: Record<string, { label: string; icon: IconName }> = {
  report_resolved: { label: 'Resolved a complaint', icon: 'flag-outline' },
  user_suspended: { label: 'Suspended an account', icon: 'ban-outline' },
  user_reinstated: { label: 'Reinstated an account', icon: 'checkmark-circle-outline' },
  errand_removed: { label: 'Removed an errand', icon: 'trash-outline' },
  verification_reviewed: { label: 'Reviewed a verification', icon: 'shield-checkmark-outline' },
  payment_status_changed: { label: 'Changed a payment', icon: 'receipt-outline' },
  access_granted: { label: 'Granted free access', icon: 'gift-outline' },
  plan_changed: { label: 'Changed pricing', icon: 'pricetag-outline' },
  feature_changed: { label: 'Changed a feature switch', icon: 'toggle-outline' },
  role_changed: { label: 'Changed a staff role', icon: 'key-outline' },
  broadcast_sent: { label: 'Sent a broadcast', icon: 'megaphone-outline' },
  ticket_updated: { label: 'Updated a support request', icon: 'chatbubbles-outline' },
};

/** One readable line from the metadata, where there is something worth saying. */
function describe(action: AdminAction): string | null {
  const meta = action.metadata ?? {};
  switch (action.kind) {
    case 'payment_status_changed':
      return `${String(meta.from)} → ${String(meta.to)} · K${String(meta.amount)}`;
    case 'role_changed':
      return `${String(meta.from)} → ${String(meta.to)}`;
    case 'broadcast_sent':
      return `${String(meta.recipients)} recipients · ${String(meta.audience)}`;
    case 'access_granted':
      return `${String(meta.days)} days`;
    case 'plan_changed':
      return `K${String(meta.amount_from)} → K${String(meta.amount_to)}`;
    case 'report_resolved':
      return meta.action ? `Action: ${String(meta.action).replace('_', ' ')}` : null;
    default:
      return null;
  }
}

export default function AdminAuditScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const actionsQuery = useAdminActions();
  const actions = actionsQuery.data ?? [];

  return (
    <AdminScaffold title="Audit log" subtitle="The last 150 staff actions" adminOnly>
      {actionsQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={6} />
        </View>
      ) : actionsQuery.isError ? (
        <ErrorState error={actionsQuery.error} onRetry={() => void actionsQuery.refetch()} />
      ) : (
        <FlatList
          data={actions}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={actionsQuery.isRefetching}
              onRefresh={() => void actionsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
          ListEmptyComponent={<EmptyState icon="document-text-outline" title="Nothing recorded yet" />}
          renderItem={({ item, index }) => {
            const meta = KIND_META[item.kind] ?? { label: item.kind.replace(/_/g, ' '), icon: 'ellipse-outline' };
            const detail = describe(item);
            return (
              <Appear index={index} style={styles.row}>
                <View style={styles.icon}>
                  <Icon name={meta.icon} size={16} color={colors.accent} />
                </View>
                <View style={styles.flex}>
                  <Text variant="captionStrong">{meta.label}</Text>
                  {item.note ? (
                    <Text variant="caption" tone="secondary" numberOfLines={3}>
                      {item.note}
                    </Text>
                  ) : null}
                  {detail ? (
                    <Text variant="micro" tone="muted">
                      {detail}
                    </Text>
                  ) : null}
                  <Text variant="micro" tone="muted">
                    {item.actor_name ?? 'Unknown'} · {formatDateTime(item.created_at)}
                  </Text>
                </View>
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
    padded: { paddingHorizontal: layout.screenPadding },
    list: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.sm },
    flex: { flex: 1, gap: 2 },
    row: {
      flexDirection: 'row',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    icon: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
  });
