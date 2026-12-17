import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale, useCountUp } from '@/components/motion';
import { Badge, ErrorState, Icon, ListSkeleton, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import {
  useAdminReports,
  useAdminStats,
  useAdminTickets,
  useAdminVerifications,
  useIsFullAdmin,
} from '@/hooks/useAdmin';
import { useFeature } from '@/hooks/useFeatures';
import { useAuthStore } from '@/store/authStore';
import { useStaffViewStore } from '@/store/staffViewStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { confirmAction } from '@/utils/confirm';
import { formatMoney } from '@/utils/format';

type Section = {
  icon: IconName;
  label: string;
  hint: string;
  href: string;
  badge?: number;
  /** Money and platform-wide controls: hidden from moderators. */
  adminOnly?: boolean;
};

type Group = { title: string; sections: Section[] };

export default function AdminDashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const role = useAuthStore((state) => state.profile?.role);
  const firstName = useAuthStore((state) => state.profile?.full_name?.split(' ')[0] ?? '');
  const isFullAdmin = useIsFullAdmin();
  const setViewingAs = useStaffViewStore((state) => state.setViewingAs);
  const statsQuery = useAdminStats();
  const reportsQuery = useAdminReports('open');
  const verificationsQuery = useAdminVerifications('pending');
  const ticketsQuery = useAdminTickets('active');
  const maintenance = useFeature('maintenance_mode');

  const stats = statsQuery.data;
  const waitingTickets = ticketsQuery.data?.filter((ticket) => ticket.status === 'open').length;

  const signOut = useAuthStore((state) => state.signOut);
  const showError = useUIStore((state) => state.showError);
  const logOut = async () => {
    const ok = await confirmAction({
      title: 'Log out?',
      message: 'You will need to sign in again to use the console.',
      confirmLabel: 'Log out',
      destructive: true,
    });
    if (!ok) return;
    try {
      await signOut();
      router.replace('/(auth)/login');
    } catch (error) {
      showError(error, 'Could not log you out.');
    }
  };

  const allGroups: Group[] = [
    {
      title: 'People',
      sections: [
        {
          icon: 'chatbubbles-outline',
          label: 'Support',
          hint: 'Answer members who need help',
          href: '/admin/support',
          badge: waitingTickets,
        },
        {
          icon: 'flag-outline',
          label: 'Complaints',
          hint: 'Reported errands, users and messages',
          href: '/admin/reports',
          badge: reportsQuery.data?.length,
        },
        {
          icon: 'people-outline',
          label: 'Users',
          hint: isFullAdmin ? 'Suspend, grant access and manage staff roles' : 'Search, suspend and reinstate',
          href: '/admin/users',
        },
        {
          icon: 'shield-checkmark-outline',
          label: 'Verifications',
          hint: 'Approve or reject ID documents — approving a rider sends their code',
          href: '/admin/verifications',
          badge: verificationsQuery.data?.length,
        },
        {
          icon: 'bicycle-outline',
          label: 'Riders',
          hint: 'Delivery riders, activation codes and switching riders off',
          href: '/admin/riders',
        },
      ],
    },
    {
      title: 'Money',
      sections: [
        {
          icon: 'stats-chart-outline',
          label: 'Finance',
          hint: 'Revenue, subscriptions and pricing',
          href: '/admin/finance',
          adminOnly: true,
        },
        {
          icon: 'receipt-outline',
          label: 'Payments',
          hint: 'Ledger, manual settlement and refunds',
          href: '/admin/payments',
          adminOnly: true,
        },
        {
          icon: 'bicycle-outline',
          label: 'Delivery pricing',
          hint: 'Fuel prices, vehicle rates, towns and rush hours',
          href: '/admin/delivery-pricing',
          adminOnly: true,
        },
      ],
    },
    {
      title: 'Platform',
      sections: [
        {
          icon: 'toggle-outline',
          label: 'Feature controls',
          hint: 'Switch features, maintenance mode, banners',
          href: '/admin/features',
          adminOnly: true,
        },
        {
          icon: 'megaphone-outline',
          label: 'Broadcast',
          hint: 'Notify every member at once',
          href: '/admin/broadcast',
          adminOnly: true,
        },
        {
          icon: 'document-text-outline',
          label: 'Audit log',
          hint: 'Every staff action, who and when',
          href: '/admin/audit',
          adminOnly: true,
        },
        {
          // Staff would otherwise have to detour through the member app to reach
          // appearance, notifications or log out.
          icon: 'settings-outline',
          label: 'Settings',
          hint: 'Appearance, notifications and sign out',
          href: '/settings',
        },
      ],
    },
  ];

  const groups = allGroups
    .map((group) => ({
      ...group,
      sections: group.sections.filter((section) => isFullAdmin || !section.adminOnly),
    }))
    .filter((group) => group.sections.length > 0);

  const refresh = () => {
    void statsQuery.refetch();
    void reportsQuery.refetch();
    void verificationsQuery.refetch();
    void ticketsQuery.refetch();
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        {/*
          No back chevron: this is a root, not a pushed screen. Staff always
          arrive by `replace`, so there is nothing to go back to — the fallback
          would land on the member tabs and be redirected straight back here.
          "Switch to the member app" below is the deliberate way out.
        */}
        <View style={styles.crest}>
          <Icon name="shield-half-outline" size={20} color={colors.accent} />
        </View>
        <View style={styles.flex}>
          <Text variant="heading">Admin console</Text>
          <Text variant="micro" tone="muted">
            {firstName ? `Welcome back, ${firstName}` : `Signed in as ${role}`}
          </Text>
        </View>
        <Badge label={role === 'admin' ? 'Admin' : 'Moderator'} tone="accent" />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={statsQuery.isRefetching} onRefresh={refresh} tintColor={colors.lime} />
        }
      >
        {maintenance.enabled ? (
          <Appear from="fade">
            <Pressable
              onPress={() => router.push('/admin/features')}
              style={[styles.alert, styles.alertDanger]}
              accessibilityRole="button"
            >
              <Icon name="construct-outline" size={20} color={colors.danger} />
              <Text variant="captionStrong" style={[styles.flex, { color: colors.danger }]}>
                Maintenance mode is on — members cannot use the app.
              </Text>
              <Icon name="chevron-forward" size={16} color={colors.danger} />
            </Pressable>
          </Appear>
        ) : null}

        {statsQuery.isPending ? (
          <ListSkeleton count={2} />
        ) : statsQuery.isError ? (
          <ErrorState error={statsQuery.error} onRetry={() => void statsQuery.refetch()} />
        ) : (
          <>
            <View style={styles.statGrid}>
              <Stat index={0} label="Users" value={stats?.users ?? 0} delta={stats?.users_7d} />
              <Stat index={1} label="Workers" value={stats?.workers ?? 0} />
              <Stat index={2} label="Open errands" value={stats?.errands_open ?? 0} />
              <Stat index={3} label="Active jobs" value={stats?.jobs_active ?? 0} />
              <Stat index={4} label="Completed" value={stats?.jobs_completed ?? 0} />
              {isFullAdmin ? (
                <Stat
                  index={5}
                  label={stats?.revenue_30d != null ? 'Revenue · 30d' : 'Volume'}
                  value={Number(stats?.revenue_30d ?? stats?.payment_volume ?? 0)}
                  money
                />
              ) : (
                <Stat index={5} label="Suspended" value={stats?.suspended ?? 0} />
              )}
            </View>

            {(stats?.reports_open ?? 0) > 0 ? (
              <Appear delay={200}>
                <Pressable
                  onPress={() => router.push('/admin/reports')}
                  style={styles.alert}
                  accessibilityRole="button"
                >
                  <Icon name="alert-circle" size={20} color={colors.warning} />
                  <Text variant="captionStrong" style={{ color: colors.warning }}>
                    {stats?.reports_open} complaint{stats?.reports_open === 1 ? '' : 's'} waiting
                  </Text>
                </Pressable>
              </Appear>
            ) : null}
          </>
        )}

        {groups.map((group, groupIndex) => (
          <Appear key={group.title} index={groupIndex} delay={120} style={styles.groupWrap}>
            <Text variant="micro" tone="muted" style={styles.groupTitle}>
              {group.title.toUpperCase()}
            </Text>
            <View style={styles.group}>
              {group.sections.map((section, index) => (
                <Pressable
                  key={section.label}
                  onPress={() => router.push(section.href as never)}
                  style={({ pressed }) => [
                    styles.row,
                    index < group.sections.length - 1 && styles.rowBorder,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                >
                  <View style={styles.rowIcon}>
                    <Icon name={section.icon} size={18} color={colors.accent} />
                  </View>
                  <View style={styles.flex}>
                    <Text variant="body">{section.label}</Text>
                    <Text variant="micro" tone="muted">
                      {section.hint}
                    </Text>
                  </View>
                  {section.badge ? <Badge label={String(section.badge)} tone="warning" /> : null}
                  <Icon name="chevron-forward" size={16} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          </Appear>
        ))}

        {/* Staff land here rather than the member tabs, so give them the way back. */}
        <PressableScale
          onPress={() => {
            // Sticky: without this the routing effect would send them straight
            // back to the console on the next render.
            setViewingAs('member');
            router.replace('/(tabs)');
          }}
          style={styles.memberLink}
          accessibilityRole="button"
        >
          <Icon name="swap-horizontal-outline" size={18} color={colors.accent} />
          <Text variant="body" style={styles.flex}>
            Switch to the member app
          </Text>
          <Icon name="chevron-forward" size={16} color={colors.textMuted} />
        </PressableScale>

        {/* The console had no way to sign out — staff had to cross into the
            member app's settings to find one. */}
        <PressableScale onPress={() => void logOut()} style={styles.memberLink} accessibilityRole="button">
          <Icon name="log-out-outline" size={18} color={colors.danger} />
          <Text variant="body" tone="danger" style={styles.flex}>
            Log out
          </Text>
        </PressableScale>

        <View style={styles.note}>
          <Icon name="lock-closed-outline" size={16} color={colors.textMuted} />
          <Text variant="caption" tone="muted" style={styles.flex}>
            {isFullAdmin
              ? 'You have full administrator access. Every action here is recorded in the audit log against your name.'
              : 'Moderators handle people; finance and platform controls are for administrators. Every action is recorded in the audit log.'}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

function Stat({
  label,
  value,
  index,
  delta,
  money = false,
}: {
  label: string;
  value: number;
  index: number;
  /** New in the last week, shown as "+n". */
  delta?: number;
  money?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const shown = useCountUp(value);

  return (
    <Appear index={index} from="scale" style={styles.stat}>
      <Text variant="subheading" tone="accent">
        {money ? formatMoney(Math.round(shown)) : Math.round(shown).toLocaleString()}
      </Text>
      <Text variant="micro" tone="muted">
        {label}
      </Text>
      {delta ? (
        <Text variant="micro" tone="success">
          +{delta} this week
        </Text>
      ) : null}
    </Appear>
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
    content: {
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.huge,
      gap: spacing.xl,
    },
    flex: { flex: 1, gap: 2 },
    crest: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },

    statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    stat: {
      flexGrow: 1,
      flexBasis: '30%',
      alignItems: 'center',
      gap: 2,
      paddingVertical: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },

    alert: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: 'rgba(245, 165, 36, 0.16)',
    },
    alertDanger: { backgroundColor: 'rgba(255, 92, 92, 0.14)' },

    groupWrap: { gap: spacing.sm },
    groupTitle: { letterSpacing: 0.8, marginLeft: spacing.xs },
    group: {
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
    rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
    pressed: { backgroundColor: colors.surfaceRaised },
    rowIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },

    memberLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  });
