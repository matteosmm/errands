import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { Appear } from '@/components/motion';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useIsAdmin } from '@/hooks/useAdmin';
import { riderKeys } from '@/hooks/useRider';
import { VEHICLE_LABEL } from '@/lib/api/delivery';
import { ridersApi, type AdminRider, type RiderStatus } from '@/lib/api/riders';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { confirmAction } from '@/utils/confirm';
import { formatDateTime, formatRelativeTime } from '@/utils/format';

type Filter = 'waiting' | 'active' | 'all';

const STATUS_META: Record<Exclude<RiderStatus, 'none'>, { label: string; tone: 'warning' | 'info' | 'success' | 'danger' }> = {
  pending: { label: 'Waiting for ID', tone: 'warning' },
  code_sent: { label: 'Code sent', tone: 'info' },
  active: { label: 'Active rider', tone: 'success' },
  revoked: { label: 'Switched off', tone: 'danger' },
};

/**
 * Delivery riders (patch 015).
 *
 * Codes are sent automatically when a rider's ID is approved in
 * Verifications. This is for everything around that: seeing who is waiting,
 * sending a new code when one is lost, expired or locked after wrong tries —
 * shown here once, to read out over the phone — and switching riders off.
 */
export default function AdminRidersScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const isAdmin = useIsAdmin();

  const [filter, setFilter] = useState<Filter>('waiting');
  const [busy, setBusy] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<{ userId: string; code: string } | null>(null);

  const status = filter === 'active' ? 'active' : null;
  const query = useQuery({
    queryKey: riderKeys.admin(status),
    enabled: isAdmin,
    queryFn: () => ridersApi.adminList(status),
  });

  const riders = (query.data ?? []).filter((rider) =>
    filter === 'waiting' ? rider.status === 'pending' || rider.status === 'code_sent' : true,
  );

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin', 'riders'] });

  const sendCode = async (rider: AdminRider) => {
    const ok = await confirmAction({
      title: rider.status === 'code_sent' ? 'Send a new code?' : 'Send an activation code?',
      message: `${rider.full_name} gets a new six-digit code as a notification. Any earlier code stops working.`,
      confirmLabel: 'Send code',
    });
    if (!ok) return;
    setBusy(rider.user_id);
    try {
      const code = await ridersApi.adminSendCode(rider.user_id);
      setRevealed({ userId: rider.user_id, code });
      showToast(`Code sent to ${rider.full_name}.`, 'success');
      refresh();
    } catch (error) {
      showError(error, 'Could not send a code.');
    } finally {
      setBusy(null);
    }
  };

  const setActive = async (rider: AdminRider, active: boolean) => {
    const ok = await confirmAction({
      title: active ? `Activate ${rider.full_name} now?` : `Switch off ${rider.full_name}?`,
      message: active
        ? 'Skips the code. Only do this when you have checked them yourself.'
        : 'They stop receiving delivery jobs and cannot apply for them. They are told.',
      confirmLabel: active ? 'Activate' : 'Switch off',
      destructive: !active,
    });
    if (!ok) return;
    setBusy(rider.user_id);
    try {
      await ridersApi.adminSetActive(rider.user_id, active);
      showToast(active ? 'Rider activated.' : 'Rider switched off.', 'success');
      refresh();
    } catch (error) {
      showError(error, 'Could not update that rider.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminScaffold title="Riders" subtitle="Delivery riders and their activation codes">
      <View style={styles.filter}>
        <SegmentedControl<Filter>
          value={filter}
          onChange={setFilter}
          segments={[
            { value: 'waiting', label: 'Waiting' },
            { value: 'active', label: 'Active' },
            { value: 'all', label: 'All' },
          ]}
        />
      </View>

      {query.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.lime} />}
        >
          <View style={styles.howItWorks}>
            <Icon name="information-circle-outline" size={16} color={colors.textMuted} />
            <Text variant="caption" tone="muted" style={styles.flex}>
              Approving a rider's ID in Verifications sends their code automatically. Use this screen when a code is lost,
              expired or locked.
            </Text>
          </View>

          {riders.length === 0 ? (
            <EmptyState
              icon="bicycle-outline"
              title={filter === 'waiting' ? 'Nobody is waiting' : 'No riders yet'}
              message="Members ask to become riders from Settings → Rider account."
            />
          ) : (
            riders.map((rider, index) => {
              const meta = STATUS_META[rider.status];
              const showCode = revealed?.userId === rider.user_id;
              return (
                <Appear key={rider.user_id} index={index}>
                  <Card style={styles.card}>
                    <View style={styles.row}>
                      <Avatar uri={rider.avatar_url} name={rider.full_name} size={46} verified={rider.verification_status === 'verified'} />
                      <View style={styles.flex}>
                        <Text variant="bodyStrong" numberOfLines={1}>
                          {rider.full_name}
                        </Text>
                        <Text variant="micro" tone="muted">
                          {rider.vehicle ? VEHICLE_LABEL[rider.vehicle] : 'Vehicle not set'} · asked{' '}
                          {formatRelativeTime(rider.requested_at)}
                          {rider.phone ? ` · ${rider.phone}` : ''}
                        </Text>
                      </View>
                      <Badge label={meta.label} tone={meta.tone} />
                    </View>

                    {rider.status === 'pending' ? (
                      <Text variant="caption" tone="secondary">
                        {rider.verification_status === 'verified'
                          ? 'ID verified, but no code went out. Send one below.'
                          : rider.verification_status === 'pending'
                            ? 'ID submitted — approve it in Verifications and the code goes out.'
                            : 'Has not submitted an ID yet.'}
                      </Text>
                    ) : null}
                    {rider.status === 'code_sent' ? (
                      <Text variant="caption" tone="secondary">
                        Code sent {formatRelativeTime(rider.code_sent_at)}
                        {rider.code_expires_at ? ` · expires ${formatDateTime(rider.code_expires_at)}` : ''}
                        {rider.code_attempts > 0 ? ` · ${rider.code_attempts} wrong tr${rider.code_attempts === 1 ? 'y' : 'ies'}` : ''}
                      </Text>
                    ) : null}

                    {showCode ? (
                      <Appear from="scale" style={styles.codeBox}>
                        <Text variant="micro" tone="muted">
                          NEW CODE — READ IT OUT, IT WILL NOT BE SHOWN AGAIN
                        </Text>
                        <Text style={[styles.code, { color: colors.accent }]} selectable>
                          {revealed.code.replace(/(\d{3})(\d{3})/, '$1 $2')}
                        </Text>
                      </Appear>
                    ) : null}

                    <View style={styles.actions}>
                      {rider.status === 'pending' && rider.verification_status !== 'verified' ? (
                        <Button
                          label="Open Verifications"
                          variant="secondary"
                          size="sm"
                          icon="shield-checkmark-outline"
                          style={styles.flexBtn}
                          onPress={() => router.push('/admin/verifications')}
                        />
                      ) : null}
                      {rider.status !== 'active' && rider.verification_status === 'verified' ? (
                        <Button
                          label={rider.status === 'code_sent' ? 'Send new code' : 'Send code'}
                          variant="secondary"
                          size="sm"
                          icon="key-outline"
                          style={styles.flexBtn}
                          loading={busy === rider.user_id}
                          onPress={() => void sendCode(rider)}
                        />
                      ) : null}
                      {rider.status === 'active' ? (
                        <Button
                          label="Switch off"
                          variant="outline"
                          size="sm"
                          icon="close-circle-outline"
                          style={styles.flexBtn}
                          loading={busy === rider.user_id}
                          onPress={() => void setActive(rider, false)}
                        />
                      ) : rider.verification_status === 'verified' ? (
                        <Button
                          label="Activate now"
                          variant="ghost"
                          size="sm"
                          style={styles.flexBtn}
                          loading={busy === rider.user_id}
                          onPress={() => void setActive(rider, true)}
                        />
                      ) : null}
                    </View>
                  </Card>
                </Appear>
              );
            })
          )}
        </ScrollView>
      )}
    </AdminScaffold>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    filter: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.md },
    padded: { paddingHorizontal: layout.screenPadding },
    content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.md },
    howItWorks: {
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    card: { gap: spacing.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    flex: { flex: 1, minWidth: 0, gap: 2 },
    codeBox: {
      alignItems: 'center',
      gap: spacing.xs,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: colors.limeSoft,
    },
    code: { fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: 6, fontVariant: ['tabular-nums'] },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    flexBtn: { flexGrow: 1, flexBasis: 120 },
  });
