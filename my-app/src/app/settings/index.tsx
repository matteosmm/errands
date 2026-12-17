import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandFooter } from '@/components/brand/BrandFooter';
import { Icon, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { authApi } from '@/lib/api/auth';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useGoBack } from '@/hooks/useGoBack';
import { useIsAdmin } from '@/hooks/useAdmin';
import { useStaffViewStore } from '@/store/staffViewStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { confirmAction } from '@/utils/confirm';

type Row = {
  icon: IconName;
  label: string;
  hint?: string;
  href?: string;
  action?: 'logout' | 'delete' | 'staff';
  danger?: boolean;
};

type Group = { title: string; rows: Row[] };

const GROUPS: Group[] = [
  {
    title: 'Account',
    rows: [
      { icon: 'person-outline', label: 'Account settings', hint: 'Name, photo, contact', href: '/settings/account' },
      { icon: 'shield-checkmark-outline', label: 'Verification', hint: 'Get the verified badge', href: '/settings/verification' },
      { icon: 'card-outline', label: 'Payment settings', href: '/settings/payments' },
      {
        icon: 'ticket-outline',
        label: 'Job Seeker Pass',
        hint: 'Only for applying to work — posting & selling are free',
        href: '/subscription',
      },
      {
        icon: 'bicycle-outline',
        label: 'Rider account',
        hint: 'Deliver parcels — activated with a code once your ID is verified',
        href: '/rider',
      },
    ],
  },
  {
    title: 'Preferences',
    rows: [
      { icon: 'contrast-outline', label: 'Appearance', hint: 'Light, dark or match your phone', href: '/settings/appearance' },
      { icon: 'notifications-outline', label: 'Notifications', href: '/settings/notifications' },
      { icon: 'lock-closed-outline', label: 'Privacy & location', href: '/settings/privacy' },
    ],
  },
  {
    title: 'Support',
    rows: [
      { icon: 'help-circle-outline', label: 'Help', href: '/settings/help' },
      { icon: 'chatbubbles-outline', label: 'Contact support', hint: 'Talk to our team', href: '/settings/support' },
      { icon: 'bug-outline', label: 'Report a problem', href: '/settings/support?new=1&category=bug' },
      { icon: 'document-text-outline', label: 'Terms & privacy policy', href: '/settings/legal' },
      { icon: 'key-outline', label: 'Staff access', hint: 'Have a staff code? Activate it here', href: '/settings/staff-access' },
    ],
  },
  {
    title: '',
    rows: [
      { icon: 'log-out-outline', label: 'Log out', action: 'logout' },
      { icon: 'trash-outline', label: 'Delete account', action: 'delete', danger: true },
    ],
  },
];

export default function SettingsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/profile');
  const insets = useSafeAreaInsets();
  const showError = useUIStore((state) => state.showError);
  const showToast = useUIStore((state) => state.showToast);

  const profile = useAuthStore((state) => state.profile);
  const signOut = useAuthStore((state) => state.signOut);
  const isAdmin = useIsAdmin();
  const setViewingAs = useStaffViewStore((state) => state.setViewingAs);

  // Only rendered for staff. The console re-checks on entry and every RPC
  // behind it verifies is_admin() in the database, so this is presentation.
  const groups: Group[] = isAdmin
    ? [
        {
          title: 'Staff',
          rows: [
            {
              icon: 'shield-half-outline',
              label: 'Switch to the staff console',
              hint: 'Complaints, users, verifications and statistics',
              action: 'staff',
            },
          ],
        },
        ...GROUPS,
      ]
    : GROUPS;

  // confirmAction, not Alert.alert: Alert's buttons are a silent no-op on the
  // web, so "Log out" and "Delete account" simply never happened there.
  const handleLogout = async () => {
    const ok = await confirmAction({
      title: 'Log out?',
      message: 'You will need to sign in again to use Errands.',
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

  const handleDelete = async () => {
    const ok = await confirmAction({
      title: 'Delete your account?',
      message: 'This permanently removes your profile, errands and messages. It cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      await authApi.deleteAccount();
      router.replace('/(auth)/login');
    } catch (error) {
      // The Edge Function may not be deployed yet — say so plainly
      // rather than pretending the account is gone.
      showError(
        error,
        'Account deletion is not available yet. Contact support and we will remove it for you.',
      );
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Settings</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.accountCard}>
          <Text variant="bodyStrong">{profile?.full_name || 'Your account'}</Text>
          <Text variant="caption" tone="muted">
            {profile?.email ?? profile?.phone ?? 'No contact details set'}
          </Text>
          {/* Shown so it is obvious whether a promotion actually took effect. */}
          <Text variant="micro" tone={isAdmin ? 'accent' : 'muted'}>
            Role: {profile?.role ?? 'unknown'}
          </Text>
        </View>

        {groups.map((group, groupIndex) => (
          <View key={group.title || `group-${groupIndex}`} style={styles.group}>
            {group.title ? (
              <Text variant="captionStrong" tone="secondary" style={styles.groupTitle}>
                {group.title}
              </Text>
            ) : null}

            <View style={styles.rows}>
              {group.rows.map((row, rowIndex) => (
                <Pressable
                  key={row.label}
                  onPress={() => {
                    if (row.action === 'logout') return void handleLogout();
                    if (row.action === 'delete') return void handleDelete();
                    if (row.action === 'staff') {
                      setViewingAs('staff');
                      return router.replace('/admin');
                    }
                    if (row.href) return router.push(row.href as never);
                    showToast('Coming soon.', 'info');
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    rowIndex < group.rows.length - 1 && styles.rowBorder,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                >
                  <View style={[styles.rowIcon, row.danger && styles.rowIconDanger]}>
                    <Icon
                      name={row.icon}
                      size={18}
                      color={row.danger ? colors.danger : colors.lime}
                    />
                  </View>

                  <View style={styles.flex}>
                    <Text variant="body" tone={row.danger ? 'danger' : 'primary'}>
                      {row.label}
                    </Text>
                    {row.hint ? (
                      <Text variant="micro" tone="muted">
                        {row.hint}
                      </Text>
                    ) : null}
                  </View>

                  {!row.action ? (
                    <Icon name="chevron-forward" size={16} color={colors.textMuted} />
                  ) : null}
                </Pressable>
              ))}
            </View>
          </View>
        ))}

        <View style={styles.footer}>
          <Text variant="micro" tone="muted" center>
            Errands · v1.0.0
          </Text>
          <BrandFooter />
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
  accountCard: {
    gap: 2,
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  group: { gap: spacing.sm },
  groupTitle: { marginLeft: spacing.xs },
  rows: {
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeSoft,
  },
  rowIconDanger: { backgroundColor: 'rgba(255, 92, 92, 0.14)' },
  pressed: { backgroundColor: colors.surfaceRaised },
  flex: { flex: 1, gap: 2 },
  footer: { alignItems: 'center', gap: spacing.xs },
});
