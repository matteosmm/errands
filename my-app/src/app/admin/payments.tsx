import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { Appear, PressableScale } from '@/components/motion';
import {
  Badge,
  BottomSheet,
  Button,
  Chip,
  ChipGroup,
  EmptyState,
  ErrorState,
  Input,
  ListSkeleton,
  SearchBar,
  Text,
  useDebouncedValue,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useAdminPayments } from '@/hooks/useAdmin';
import { adminApi, type AdminPayment } from '@/lib/api/admin';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { PaymentStatus } from '@/types/database';
import { confirmAction } from '@/utils/confirm';
import { formatDateTime, formatMoney } from '@/utils/format';

const FILTERS: { value: PaymentStatus | null; label: string }[] = [
  { value: null, label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'processing', label: 'Processing' },
  { value: 'successful', label: 'Successful' },
  { value: 'failed', label: 'Failed' },
  { value: 'refunded', label: 'Refunded' },
];

const STATUS_TONE: Record<PaymentStatus, 'warning' | 'info' | 'success' | 'danger' | 'neutral'> = {
  pending: 'warning',
  processing: 'info',
  successful: 'success',
  failed: 'danger',
  refunded: 'neutral',
};

const PURPOSE_LABEL: Record<string, string> = {
  job: 'Errand',
  order: 'Smart Market',
  subscription: 'Subscription',
};

export default function AdminPaymentsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const params = useLocalSearchParams<{ status?: string }>();
  const initial = FILTERS.find((filter) => filter.value === params.status)?.value ?? null;

  const [status, setStatus] = useState<PaymentStatus | null>(initial);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AdminPayment | null>(null);
  const debounced = useDebouncedValue(search, 350);

  const paymentsQuery = useAdminPayments(status, debounced);
  const payments = paymentsQuery.data ?? [];

  return (
    <AdminScaffold title="Payments" subtitle="Every charge, newest first" adminOnly>
      <View style={styles.controls}>
        <SearchBar value={search} onChangeText={setSearch} placeholder="Reference or name" />
        <ChipGroup>
          {FILTERS.map((filter) => (
            <Chip
              key={filter.label}
              label={filter.label}
              selected={status === filter.value}
              onPress={() => setStatus(filter.value)}
            />
          ))}
        </ChipGroup>
      </View>

      {paymentsQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={5} />
        </View>
      ) : paymentsQuery.isError ? (
        <ErrorState error={paymentsQuery.error} onRetry={() => void paymentsQuery.refetch()} />
      ) : (
        <FlatList
          data={payments}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={paymentsQuery.isRefetching}
              onRefresh={() => void paymentsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="receipt-outline"
              title="No payments here"
              message={debounced ? 'Nothing matches that search.' : 'Payments will appear as members pay.'}
            />
          }
          renderItem={({ item, index }) => (
            <Appear index={index}>
              <PressableScale onPress={() => setSelected(item)} style={styles.row} accessibilityRole="button">
                <View style={styles.flex}>
                  <View style={styles.rowTop}>
                    <Text variant="bodyStrong">{formatMoney(Number(item.amount), item.currency)}</Text>
                    <Badge label={item.status} tone={STATUS_TONE[item.status]} />
                  </View>
                  <Text variant="caption" tone="secondary" numberOfLines={1}>
                    {PURPOSE_LABEL[item.purpose] ?? item.purpose} · {item.client_name ?? 'Unknown payer'}
                    {item.worker_name ? ` → ${item.worker_name}` : ''}
                  </Text>
                  <Text variant="micro" tone="muted" numberOfLines={1}>
                    {formatDateTime(item.created_at)} · {item.method.replace('_', ' ')}
                    {item.transaction_reference ? ` · ${item.transaction_reference}` : ''}
                  </Text>
                </View>
              </PressableScale>
            </Appear>
          )}
        />
      )}

      <PaymentSheet payment={selected} onClose={() => setSelected(null)} />
    </AdminScaffold>
  );
}

function PaymentSheet({ payment, onClose }: { payment: AdminPayment | null; onClose: () => void }) {
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<PaymentStatus | null>(null);

  const settle = async (next: PaymentStatus) => {
    if (!payment) return;

    const copy: Record<string, { title: string; message: string; label: string }> = {
      successful: {
        title: 'Mark this payment successful?',
        message: 'Only do this once you have confirmed the money arrived with the provider.',
        label: 'Mark successful',
      },
      failed: {
        title: 'Mark this payment failed?',
        message: 'The payer is notified. They can try paying again.',
        label: 'Mark failed',
      },
      refunded: {
        title: `Record a refund of ${formatMoney(Number(payment.amount), payment.currency)}?`,
        message:
          'This records the refund and tells the payer. It does not move money — send the refund through the payment provider as well.',
        label: 'Record refund',
      },
    };

    const ok = await confirmAction({
      title: copy[next].title,
      message: copy[next].message,
      confirmLabel: copy[next].label,
      destructive: next !== 'successful',
    });
    if (!ok) return;

    setBusy(next);
    try {
      await adminApi.updatePayment(payment.id, next, note);
      showToast('Payment updated.', 'success');
      setNote('');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      onClose();
    } catch (error) {
      showError(error, 'Could not update that payment.');
    } finally {
      setBusy(null);
    }
  };

  const canSettle = payment?.status === 'pending' || payment?.status === 'processing';
  const canRefund = payment?.status === 'successful';

  return (
    <BottomSheet visible={Boolean(payment)} onClose={onClose} title="Payment" height={0.7}>
      {payment ? (
        <View style={styles.sheet}>
          <Text variant="title">{formatMoney(Number(payment.amount), payment.currency)}</Text>
          <View style={styles.facts}>
            <Fact label="Status" value={payment.status} />
            <Fact label="For" value={PURPOSE_LABEL[payment.purpose] ?? payment.purpose} />
            <Fact label="Payer" value={payment.client_name ?? '—'} />
            {payment.worker_name ? <Fact label="Payee" value={payment.worker_name} /> : null}
            <Fact label="Method" value={`${payment.method.replace('_', ' ')} · ${payment.provider}`} />
            <Fact label="Reference" value={payment.transaction_reference ?? '—'} />
            <Fact label="Created" value={formatDateTime(payment.created_at)} />
            {payment.failure_reason ? <Fact label="Failure" value={payment.failure_reason} /> : null}
          </View>

          {canSettle || canRefund ? (
            <>
              <Input
                label="Note (optional)"
                value={note}
                onChangeText={setNote}
                placeholder={canRefund ? 'Why it was refunded' : 'What you confirmed'}
                hint="Shown to the payer and kept in the audit log."
              />
              {canSettle ? (
                <View style={styles.actions}>
                  <Button
                    label="Mark successful"
                    icon="checkmark-circle-outline"
                    loading={busy === 'successful'}
                    onPress={() => void settle('successful')}
                    style={styles.flex}
                  />
                  <Button
                    label="Mark failed"
                    variant="danger"
                    loading={busy === 'failed'}
                    onPress={() => void settle('failed')}
                    style={styles.flex}
                  />
                </View>
              ) : null}
              {canRefund ? (
                <Button
                  label="Record refund"
                  variant="outline"
                  icon="arrow-undo-outline"
                  loading={busy === 'refunded'}
                  onPress={() => void settle('refunded')}
                />
              ) : null}
            </>
          ) : (
            <Text variant="caption" tone="muted">
              {payment.status === 'refunded'
                ? 'This payment has been refunded. Nothing further can be done with it.'
                : 'A failed payment cannot be changed. The payer can simply pay again.'}
            </Text>
          )}
        </View>
      ) : null}
    </BottomSheet>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.fact}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="captionStrong" style={styles.factValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    controls: { paddingHorizontal: layout.screenPadding, gap: spacing.md, paddingBottom: spacing.md },
    padded: { paddingHorizontal: layout.screenPadding },
    list: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.sm },
    flex: { flex: 1, gap: 2 },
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
    rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },

    sheet: { gap: spacing.lg, paddingBottom: spacing.xl },
    facts: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: colors.surfaceSunken,
    },
    fact: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg },
    factValue: { flexShrink: 1, textAlign: 'right', textTransform: 'capitalize' },
    actions: { flexDirection: 'row', gap: spacing.md },
  });
