import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { Appear } from '@/components/motion';
import {
  Avatar,
  Badge,
  BottomSheet,
  Button,
  Card,
  Chip,
  ChipGroup,
  EmptyState,
  ErrorState,
  Input,
  ListSkeleton,
  Rating,
  SearchBar,
  Text,
  useDebouncedValue,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useAdminUsers, useIsFullAdmin } from '@/hooks/useAdmin';
import { adminApi, type AdminUser } from '@/lib/api/admin';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { PlatformRole } from '@/types/database';
import { confirmAction } from '@/utils/confirm';
import { formatRelativeTime } from '@/utils/format';

export default function AdminUsersScreen() {
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const isFullAdmin = useIsFullAdmin();

  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [managing, setManaging] = useState<AdminUser | null>(null);
  const debounced = useDebouncedValue(search, 350);

  const usersQuery = useAdminUsers(debounced);
  const users = usersQuery.data ?? [];

  const toggleSuspension = async (user: AdminUser) => {
    const suspending = !user.is_suspended;

    if (suspending) {
      const ok = await confirmAction({
        title: `Suspend ${user.full_name || 'this account'}?`,
        message:
          'They will be blocked from posting errands, applying and messaging. They can still contact support. This is recorded in the audit log.',
        confirmLabel: 'Suspend',
        destructive: true,
      });
      if (!ok) return;
    }

    setBusy(user.id);
    try {
      await adminApi.setSuspended(user.id, suspending, suspending ? 'Suspended by an administrator' : undefined);
      showToast(suspending ? 'Account suspended.' : 'Account reinstated.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    } catch (error) {
      showError(error, 'Could not update that account.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminScaffold title="Users" subtitle={isFullAdmin ? 'Accounts, access and staff roles' : 'Search and moderate accounts'}>
      <View style={styles.searchWrap}>
        <SearchBar value={search} onChangeText={setSearch} placeholder="Name, email or phone" />
      </View>

      {usersQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={4} />
        </View>
      ) : usersQuery.isError ? (
        <ErrorState error={usersQuery.error} onRetry={() => void usersQuery.refetch()} />
      ) : (
        <FlatList
          data={users}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={usersQuery.isRefetching}
              onRefresh={() => void usersQuery.refetch()}
              tintColor={colors.lime}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="people-outline"
              title="No accounts match"
              message="Try a different name, email or phone number."
            />
          }
          renderItem={({ item: user, index }) => (
            <Appear index={index}>
              <Card>
                <View style={styles.userRow}>
                  <Avatar name={user.full_name} size={46} verified={user.verification_status === 'verified'} />

                  <View style={styles.flex}>
                    <View style={styles.nameRow}>
                      <Text variant="bodyStrong" numberOfLines={1} style={styles.flexText}>
                        {user.full_name || 'Unnamed account'}
                      </Text>
                      {user.role !== 'user' ? <Badge label={user.role} tone="accent" /> : null}
                    </View>

                    <Text variant="micro" tone="muted" numberOfLines={1}>
                      {/* Contact columns are visible here only because the RPC runs
                          as SECURITY DEFINER after checking is_admin(). */}
                      {user.email ?? 'No email'} · {user.phone ?? 'No phone'}
                    </Text>

                    <Rating value={user.rating_avg} count={user.rating_count} compact size={11} />
                  </View>

                  {user.is_suspended ? <Badge label="Suspended" tone="danger" /> : null}
                </View>

                <View style={styles.metaRow}>
                  <Meta label="Posted" value={user.errands_posted} />
                  <Meta label="Completed" value={user.jobs_completed} />
                  <Meta label="Open reports" value={user.open_reports} />
                  <View style={styles.flex} />
                  <Text variant="micro" tone="muted">
                    Joined {formatRelativeTime(user.created_at)}
                  </Text>
                </View>

                {user.suspended_reason ? (
                  <Text variant="caption" tone="danger" style={styles.reason}>
                    {user.suspended_reason}
                  </Text>
                ) : null}

                <View style={styles.actions}>
                  <Button
                    label={user.is_suspended ? 'Reinstate' : 'Suspend'}
                    variant={user.is_suspended ? 'secondary' : 'danger'}
                    size="sm"
                    loading={busy === user.id}
                    onPress={() => void toggleSuspension(user)}
                    style={styles.flex}
                  />
                  {isFullAdmin ? (
                    <Button
                      label="Manage"
                      variant="secondary"
                      size="sm"
                      icon="options-outline"
                      onPress={() => setManaging(user)}
                      style={styles.flex}
                    />
                  ) : null}
                </View>
              </Card>
            </Appear>
          )}
        />
      )}

      <ManageSheet user={managing} onClose={() => setManaging(null)} />
    </AdminScaffold>
  );
}

const ROLES: { value: PlatformRole; label: string; hint: string }[] = [
  { value: 'user', label: 'Member', hint: 'No console access' },
  { value: 'moderator', label: 'Moderator', hint: 'Complaints, users, verifications, support' },
  { value: 'admin', label: 'Admin', hint: 'Everything, including money and switches' },
];

const ACCESS_DAYS = [1, 7, 30];

/** Full-admin actions: staff role and complimentary access. */
function ManageSheet({ user, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const myId = useAuthStore((state) => state.session?.user.id);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const [days, setDays] = useState(7);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'role' | 'access' | null>(null);

  if (!user) return <BottomSheet visible={false} onClose={onClose}>{null}</BottomSheet>;

  const isSelf = user.id === myId;

  const changeRole = async (role: PlatformRole) => {
    if (role === user.role) return;
    const ok = await confirmAction({
      title: `Make ${user.full_name || 'this account'} ${role === 'user' ? 'a regular member' : `a ${role}`}?`,
      message:
        role === 'user'
          ? 'They lose access to the staff console immediately.'
          : role === 'admin'
            ? 'Admins can see finances, change pricing, flip feature switches and manage other staff.'
            : 'Moderators can suspend accounts, resolve complaints, review IDs and answer support.',
      confirmLabel: 'Change role',
      destructive: role !== 'user',
    });
    if (!ok) return;

    setBusy('role');
    try {
      await adminApi.setRole(user.id, role);
      showToast('Role updated. They are notified.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      onClose();
    } catch (error) {
      showError(error, 'Could not change that role.');
    } finally {
      setBusy(null);
    }
  };

  const grant = async () => {
    setBusy('access');
    try {
      const until = await adminApi.grantAccess(user.id, days, note);
      showToast(`Access granted until ${new Date(until).toLocaleDateString()}.`, 'success', 4000);
      setNote('');
      onClose();
    } catch (error) {
      showError(error, 'Could not grant access.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet visible onClose={onClose} title={user.full_name || 'Account'} height={0.8}>
      <View style={styles.sheet}>
        <View style={styles.sheetSection}>
          <Text variant="micro" tone="muted">
            STAFF ROLE
          </Text>
          {isSelf ? (
            <Text variant="caption" tone="muted">
              You cannot change your own role. Ask another administrator.
            </Text>
          ) : (
            ROLES.map((role) => (
              <Card
                key={role.value}
                onPress={() => void changeRole(role.value)}
                style={[styles.roleCard, user.role === role.value && styles.roleCardActive]}
              >
                <View style={styles.flex}>
                  <Text variant="bodyStrong">{role.label}</Text>
                  <Text variant="micro" tone="muted">
                    {role.hint}
                  </Text>
                </View>
                {user.role === role.value ? <Badge label="Current" tone="accent" /> : null}
              </Card>
            ))
          )}
          {busy === 'role' ? (
            <Text variant="micro" tone="muted">
              Saving…
            </Text>
          ) : null}
        </View>

        <View style={styles.sheetSection}>
          <Text variant="micro" tone="muted">
            COMPLIMENTARY ACCESS
          </Text>
          <Text variant="caption" tone="secondary">
            Adds free subscription time on top of whatever they already have — for goodwill after a problem, or a
            test account.
          </Text>
          <ChipGroup>
            {ACCESS_DAYS.map((option) => (
              <Chip
                key={option}
                label={`${option} day${option === 1 ? '' : 's'}`}
                selected={days === option}
                onPress={() => setDays(option)}
              />
            ))}
          </ChipGroup>
          <Input value={note} onChangeText={setNote} placeholder="Reason (kept in the audit log)" />
          <Button
            label={`Grant ${days} day${days === 1 ? '' : 's'}`}
            icon="gift-outline"
            variant="secondary"
            loading={busy === 'access'}
            onPress={() => void grant()}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

function Meta({ label, value }: { label: string; value: number }) {
  return (
    <View>
      <Text variant="captionStrong">{value}</Text>
      <Text variant="micro" tone="muted">
        {label}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    searchWrap: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.lg },
    padded: { paddingHorizontal: layout.screenPadding },
    content: {
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.huge,
      gap: spacing.md,
    },
    userRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    flex: { flex: 1, gap: 2 },
    flexText: { flexShrink: 1 },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.xxl,
      marginTop: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    reason: { marginTop: spacing.md },
    actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },

    sheet: { gap: spacing.xl, paddingBottom: spacing.xl },
    sheetSection: { gap: spacing.sm },
    roleCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radii.md },
    roleCardActive: { borderColor: colors.accent },
  });
