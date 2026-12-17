import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Avatar,
  Badge,
  Button,
  Card,
  Icon,
  Rating,
  Text,
  VerificationBadge,
  type IconName,
} from '@/components/ui';
import { ProfileCompleteness } from '@/components/account/ProfileCompleteness';
import { layout, radii, spacing } from '@/constants/theme';
import {
  useActiveJobs,
  useCompletedJobs,
  useEarnings,
  useMyApplications,
  useMyErrands,
  useSavedErrands,
  useSkills,
} from '@/hooks/queries';
import { useAuthStore } from '@/store/authStore';
import { formatMoney } from '@/utils/format';
import { workerRating } from '@/utils/rating';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { useTabBarAutoHide } from '@/hooks/useTabBarAutoHide';

type ProfileLink = {
  icon: IconName;
  label: string;
  href: string;
  count?: number;
};

export default function ProfileScreen() {
  const autoHide = useTabBarAutoHide();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const profile = useAuthStore((state) => state.profile);
  const workerProfile = useAuthStore((state) => state.workerProfile);
  const isStale = useAuthStore((state) => state.isStaleProfile);
  const refreshProfile = useAuthStore((state) => state.refreshProfile);

  const myErrands = useMyErrands();
  const myApplications = useMyApplications();
  const activeJobs = useActiveJobs();
  const completedJobs = useCompletedJobs();
  const saved = useSavedErrands();
  const skills = useSkills(profile?.id);
  const earnings = useEarnings();

  const links: ProfileLink[] = [
    { icon: 'shirt-outline', label: 'Chapa Express Laundry', href: '/laundry' },
    { icon: 'megaphone-outline', label: 'My Errands', href: '/errands/mine', count: myErrands.data?.length },
    { icon: 'paper-plane-outline', label: 'My Applications', href: '/applications', count: myApplications.data?.length },
    { icon: 'flash-outline', label: 'Active Jobs', href: '/jobs', count: activeJobs.data?.length },
    { icon: 'checkmark-done-outline', label: 'Completed Jobs', href: '/jobs?tab=completed', count: completedJobs.data?.length },
    { icon: 'bookmark-outline', label: 'Saved', href: '/saved', count: saved.data?.length },
    // Only linkable once the profile id is known — `/workers/` is not a route.
    ...(profile?.id
      ? [
          {
            icon: 'star-outline' as const,
            label: 'Reviews',
            href: `/workers/${profile.id}`,
            count: profile.rating_count,
          },
        ]
      : []),
    { icon: 'wallet-outline', label: 'Wallet & transactions', href: '/wallet' },
    { icon: 'settings-outline', label: 'Settings', href: '/settings' },
  ];

  const refreshing =
    myErrands.isRefetching || activeJobs.isRefetching || completedJobs.isRefetching;

  const handleRefresh = () => {
    void refreshProfile();
    void myErrands.refetch();
    void myApplications.refetch();
    void activeJobs.refetch();
    void completedJobs.refetch();
    void saved.refetch();
  };

  return (
    <ScrollView {...autoHide}
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.lg, paddingBottom: layout.tabBarClearance + insets.bottom },
      ]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.lime} />
      }
    >
      <View style={styles.pageHeading}>
        <Text variant="title" accessibilityRole="header">Your profile</Text>
        <Text tone="secondary">Your work, activity and account in one place.</Text>
      </View>
      {isStale ? (
        <View style={styles.staleNotice}>
          <Icon name="cloud-offline-outline" size={14} color={colors.warning} />
          <Text variant="micro" style={{ color: colors.warning }}>
            Showing your saved profile — not synced yet
          </Text>
        </View>
      ) : null}

      <View style={styles.header}>
        <Avatar
          uri={profile?.avatar_url}
          name={profile?.full_name}
          size={84}
          ring
          verified={profile?.verification_status === 'verified'}
        />

        <View style={styles.identity}>
          <Text variant="heading">{profile?.full_name || 'Your profile'}</Text>
          {(() => {
            // Workers see what clients think of their work, not a blend with
            // how they rate when hiring.
            const rating = workerRating(profile, workerProfile);
            return (
              <Rating value={rating.value} count={rating.count} size={14} label={workerProfile ? 'as a worker' : undefined} />
            );
          })()}
          {profile?.city ? (
            <View style={styles.locationRow}>
              <Icon name="location-outline" size={13} color={colors.textMuted} />
              <Text variant="caption" tone="muted">
                {profile.city}
              </Text>
            </View>
          ) : null}
          <VerificationBadge status={profile?.verification_status ?? 'unverified'} />
        </View>
      </View>

      {profile?.bio ? (
        <Text variant="body" tone="secondary">
          {profile.bio}
        </Text>
      ) : null}

      <ProfileCompleteness compact />

      <View style={styles.statsRow}>
        <Stat label="Posted" value={profile?.errands_posted ?? 0} />
        <Stat label="Completed" value={profile?.jobs_completed ?? 0} />
        <Stat
          label="Earned"
          value={formatMoney(earnings.data?.total ?? 0, earnings.data?.currency)}
        />
      </View>

      {/* Worker mode: an account is both client and worker, never locked to one. */}
      <Card>
        <View style={styles.workerRow}>
          <View style={styles.flex}>
            <Text variant="bodyStrong">
              {workerProfile ? 'Worker profile' : 'Start working on Errands'}
            </Text>
            <Text variant="caption" tone="muted">
              {workerProfile
                ? workerProfile.headline ?? 'Keep your skills and availability up to date.'
                : 'Add your skills to start applying for errands near you.'}
            </Text>
          </View>
          <Button
            label={workerProfile ? 'Edit' : 'Set up'}
            variant={workerProfile ? 'secondary' : 'primary'}
            size="sm"
            fullWidth={false}
            onPress={() => router.push('/worker/setup')}
          />
        </View>

        {workerProfile && skills.data && skills.data.length > 0 ? (
          <View style={styles.skills}>
            {skills.data.map((skill) => (
              <Badge key={skill.id} label={skill.name} tone="accent" />
            ))}
          </View>
        ) : null}
      </Card>

      <View style={styles.links}>
        {links.map((link) => (
          <Pressable
            key={link.label}
            onPress={() => router.push(link.href as never)}
            style={({ pressed }) => [styles.link, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <View style={styles.linkIcon}>
              <Icon name={link.icon} size={18} color={colors.accent} />
            </View>
            <Text variant="body" style={styles.flex}>
              {link.label}
            </Text>
            {link.count != null && link.count > 0 ? (
              <Text variant="captionStrong" tone="muted">
                {link.count}
              </Text>
            ) : null}
            <Icon name="chevron-forward" size={16} color={colors.textMuted} />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.stat}>
      <Text variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
      <Text variant="micro" tone="muted">
        {label}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: layout.screenPadding, gap: spacing.xl },
  pageHeading: { gap: spacing.xs },
  staleNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(245, 165, 36, 0.14)',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.xl, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border },
  identity: { flex: 1, gap: spacing.xs, alignItems: 'flex-start' },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },

  statsRow: { flexDirection: 'row', gap: spacing.md },
  stat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },

  workerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  skills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg },
  flex: { flex: 1 },

  links: {
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  linkIcon: {
    width: 34,
    height: 34,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.limeSoft,
  },
  pressed: { backgroundColor: colors.surfaceRaised },
});
