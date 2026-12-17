import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  Input,
  ListSkeleton,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useAdminReports } from '@/hooks/useAdmin';
import { useGoBack } from '@/hooks/useGoBack';
import { adminApi, type AdminReport, type ResolveAction } from '@/lib/api/admin';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { ReportStatus } from '@/types/database';
import { confirmAction } from '@/utils/confirm';
import { formatRelativeTime } from '@/utils/format';

const REASON_LABEL: Record<string, string> = {
  scam: 'Scam',
  fraud: 'Fraud',
  harassment: 'Harassment',
  inappropriate_content: 'Inappropriate content',
  spam: 'Spam',
  fake_account: 'Fake account',
  other: 'Other',
};

/** The complaints queue. */
export default function AdminReportsScreen() {
  const router = useRouter();
  const goBack = useGoBack('/admin');
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const [status, setStatus] = useState<ReportStatus>('open');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const reportsQuery = useAdminReports(status);
  const reports = reportsQuery.data ?? [];

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin'] });
  };

  const resolve = async (report: AdminReport, action: ResolveAction) => {
    setBusy(report.id);
    try {
      await adminApi.resolveReport(report.id, action, note);
      showToast(
        action === 'dismiss' ? 'Complaint dismissed.' : 'Complaint resolved.',
        'success',
      );
      setExpanded(null);
      setNote('');
      refreshAll();
    } catch (error) {
      showError(error, 'Could not resolve that complaint.');
    } finally {
      setBusy(null);
    }
  };

  // confirmAction, not Alert.alert: Alert's buttons do nothing on the web, so
  // suspending a user or removing an errand from a complaint never happened there.
  const confirmDestructive = async (report: AdminReport, action: ResolveAction, title: string) => {
    const ok = await confirmAction({
      title,
      message: 'This takes effect immediately and is recorded in the audit log.',
      confirmLabel: title,
      destructive: true,
    });
    if (ok) void resolve(report, action);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Complaints</Text>
      </View>

      <View style={styles.filter}>
        <SegmentedControl<ReportStatus>
          value={status}
          onChange={(next) => {
            setStatus(next);
            setExpanded(null);
          }}
          segments={[
            { value: 'open', label: 'Open' },
            { value: 'resolved', label: 'Resolved' },
            { value: 'dismissed', label: 'Dismissed' },
          ]}
        />
      </View>

      {reportsQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : reportsQuery.isError ? (
        <ErrorState error={reportsQuery.error} onRetry={() => void reportsQuery.refetch()} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={reportsQuery.isRefetching}
              onRefresh={() => void reportsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
        >
          {reports.length === 0 ? (
            <EmptyState
              icon="checkmark-done-outline"
              title={status === 'open' ? 'Nothing waiting' : 'Nothing here'}
              message={
                status === 'open'
                  ? 'Every complaint has been dealt with.'
                  : 'No complaints with that status.'
              }
            />
          ) : (
            reports.map((report) => {
              const isOpen = expanded === report.id;
              return (
                <Card key={report.id}>
                  <Pressable
                    onPress={() => {
                      setExpanded(isOpen ? null : report.id);
                      setNote('');
                    }}
                    accessibilityRole="button"
                  >
                    <View style={styles.reportHead}>
                      <View style={styles.flex}>
                        <View style={styles.badgeRow}>
                          <Badge
                            label={REASON_LABEL[report.reason] ?? report.reason}
                            tone={
                              report.reason === 'scam' || report.reason === 'fraud'
                                ? 'danger'
                                : 'warning'
                            }
                          />
                          <Badge label={report.target_type} tone="neutral" />
                        </View>

                        <Text variant="bodyStrong" numberOfLines={1}>
                          {report.target_label ?? 'Content removed'}
                        </Text>
                        <Text variant="micro" tone="muted">
                          Reported by {report.reporter_name ?? 'someone'} ·{' '}
                          {formatRelativeTime(report.created_at)}
                        </Text>
                      </View>

                      <Icon
                        name={isOpen ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={colors.textMuted}
                      />
                    </View>
                  </Pressable>

                  {report.details ? (
                    <Text variant="caption" tone="secondary" style={styles.details}>
                      “{report.details}”
                    </Text>
                  ) : null}

                  {isOpen && status === 'open' ? (
                    <View style={styles.actions}>
                      <Input
                        value={note}
                        onChangeText={setNote}
                        placeholder="Note for the audit log (optional)"
                        multiline
                        maxLength={500}
                      />

                      {report.target_type === 'errand' ? (
                        <Button
                          label="View the errand"
                          variant="secondary"
                          size="sm"
                          icon="open-outline"
                          onPress={() => router.push(`/errands/${report.target_id}`)}
                        />
                      ) : null}

                      <View style={styles.actionRow}>
                        <Button
                          label="Dismiss"
                          variant="outline"
                          size="sm"
                          style={styles.flexBtn}
                          loading={busy === report.id}
                          onPress={() => void resolve(report, 'dismiss')}
                        />
                        <Button
                          label="Warn"
                          variant="secondary"
                          size="sm"
                          style={styles.flexBtn}
                          loading={busy === report.id}
                          onPress={() => void resolve(report, 'warn')}
                        />
                      </View>

                      <View style={styles.actionRow}>
                        {report.target_type === 'errand' ? (
                          <Button
                            label="Remove errand"
                            variant="danger"
                            size="sm"
                            style={styles.flexBtn}
                            onPress={() =>
                              confirmDestructive(report, 'remove_errand', 'Remove errand')
                            }
                          />
                        ) : null}
                        <Button
                          label="Suspend user"
                          variant="danger"
                          size="sm"
                          style={styles.flexBtn}
                          onPress={() =>
                            confirmDestructive(report, 'suspend_user', 'Suspend user')
                          }
                        />
                      </View>
                    </View>
                  ) : null}

                  {isOpen && status !== 'open' ? (
                    <Text variant="caption" tone="muted" style={styles.details}>
                      Already handled. Reopen it in the database if that was a mistake.
                    </Text>
                  ) : null}
                </Card>
              );
            })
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
    filter: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.lg },
    padded: { paddingHorizontal: layout.screenPadding },
    content: {
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.huge,
      gap: spacing.md,
    },
    reportHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    badgeRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xs },
    flex: { flex: 1, gap: 2 },
    details: { marginTop: spacing.md },
    actions: {
      gap: spacing.md,
      marginTop: spacing.lg,
      paddingTop: spacing.lg,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    actionRow: { flexDirection: 'row', gap: spacing.md },
    flexBtn: { flex: 1 },
  });
