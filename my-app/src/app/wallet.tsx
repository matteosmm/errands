import { useQuery } from '@tanstack/react-query';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Card, EmptyState, ErrorState, Icon, ListSkeleton, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useEarnings } from '@/hooks/queries';
import { getPaymentProvider, paymentsApi } from '@/lib/payments';
import { queryKeys } from '@/lib/query/client';
import { useAuthStore } from '@/store/authStore';
import type { PaymentStatus } from '@/types/database';
import { formatDateTime, formatMoney } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const STATUS_TONE: Record<PaymentStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  successful: 'success',
  processing: 'warning',
  pending: 'warning',
  failed: 'danger',
  refunded: 'neutral',
};

export default function WalletScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const goBack = useGoBack('/(tabs)/profile');
  const insets = useSafeAreaInsets();

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const earnings = useEarnings();
  const provider = getPaymentProvider();

  const transactionsQuery = useQuery({
    queryKey: queryKeys.transactions(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => paymentsApi.listForUser(userId as string),
  });

  const transactions = transactionsQuery.data ?? [];

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Wallet</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={transactionsQuery.isRefetching}
            onRefresh={() => {
              void transactionsQuery.refetch();
              void earnings.refetch();
            }}
            tintColor={colors.lime}
          />
        }
      >
        <View style={styles.balanceCard}>
          <Text variant="caption" tone="secondary">
            Total earned
          </Text>
          <Text variant="display" tone="accent">
            {formatMoney(earnings.data?.total ?? 0, earnings.data?.currency)}
          </Text>
          <View style={styles.pendingRow}>
            <Icon name="hourglass-outline" size={14} color={colors.warning} />
            <Text variant="caption" style={{ color: colors.warning }}>
              {formatMoney(earnings.data?.pending ?? 0, earnings.data?.currency)} pending
            </Text>
          </View>
        </View>

        {provider.id === 'mock' ? (
          <View style={styles.notice}>
            <Icon name="information-circle-outline" size={16} color={colors.info} />
            <Text variant="caption" tone="secondary" style={styles.flex}>
              Payments are running in test mode. Connect a live Zambian provider to move real money.
            </Text>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text variant="subheading">Transactions</Text>

          {transactionsQuery.isPending ? (
            <ListSkeleton count={3} />
          ) : transactionsQuery.isError ? (
            <ErrorState
              error={transactionsQuery.error}
              onRetry={() => void transactionsQuery.refetch()}
            />
          ) : transactions.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title="No transactions yet"
              message="Payments for jobs you complete or post will be listed here."
            />
          ) : (
            transactions.map((payment) => (
              <Card key={payment.id}>
                <View style={styles.txRow}>
                  <View
                    style={[
                      styles.txIcon,
                      payment.worker_id === userId ? styles.txIn : styles.txOut,
                    ]}
                  >
                    <Icon
                      name={payment.worker_id === userId ? 'arrow-down' : 'arrow-up'}
                      size={16}
                      color={payment.worker_id === userId ? colors.success : colors.warning}
                    />
                  </View>

                  <View style={styles.flex}>
                    <Text variant="bodyStrong">
                      {payment.worker_id === userId ? 'Payment received' : 'Payment sent'}
                    </Text>
                    <Text variant="micro" tone="muted">
                      {formatDateTime(payment.created_at)}
                      {payment.transaction_reference ? ` · ${payment.transaction_reference}` : ''}
                    </Text>
                  </View>

                  <View style={styles.txMeta}>
                    <Text variant="bodyStrong" tone={payment.worker_id === userId ? 'success' : 'primary'}>
                      {formatMoney(Number(payment.amount), payment.currency)}
                    </Text>
                    <Badge label={payment.status} tone={STATUS_TONE[payment.status]} />
                  </View>
                </View>
              </Card>
            ))
          )}
        </View>
      </ScrollView>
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
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
  balanceCard: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xxl,
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm },
  notice: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: 'rgba(79, 169, 245, 0.12)',
  },
  section: { gap: spacing.md },
  txRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  txIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txIn: { backgroundColor: 'rgba(52, 211, 153, 0.16)' },
  txOut: { backgroundColor: 'rgba(245, 165, 36, 0.16)' },
  txMeta: { alignItems: 'flex-end', gap: spacing.xs },
  flex: { flex: 1, gap: 2 },
});
