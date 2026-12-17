import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  Rating,
  Text,
  VerificationBadge,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { usePublicProfile, useReviews, useSkills, useWorkerProfile } from '@/hooks/queries';
import { profilesApi } from '@/lib/api/profiles';
import { distanceKm, formatDistance } from '@/lib/location';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import { formatMoney, formatRelativeTime } from '@/utils/format';
import { hiringRating, workerRating } from '@/utils/rating';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const AVAILABILITY = {
  available: { label: 'Available now', tone: 'success' as const },
  busy: { label: 'Busy', tone: 'warning' as const },
  unavailable: { label: 'Unavailable', tone: 'neutral' as const },
};

/**
 * Public profile for any user. Contact details are fetched separately and the
 * database only releases them to counterparties, so the button is optimistic
 * but the data is not.
 */
export default function WorkerProfileScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/explore');
  const insets = useSafeAreaInsets();
  const showError = useUIStore((state) => state.showError);

  const viewerId = useAuthStore((state) => state.session?.user.id ?? null);
  const coords = useLocationStore((state) => state.location.coords);

  const profileQuery = usePublicProfile(id);
  const workerQuery = useWorkerProfile(id);
  const skillsQuery = useSkills(id);
  const reviewsQuery = useReviews(id);

  const [contact, setContact] = useState<{ phone: string | null; email: string | null } | null>(null);
  const [loadingContact, setLoadingContact] = useState(false);

  const profile = profileQuery.data;
  const worker = workerQuery.data;
  const isSelf = viewerId === id;

  const distance =
    profile?.latitude != null && profile?.longitude != null
      ? formatDistance(distanceKm(coords, { latitude: profile.latitude, longitude: profile.longitude }))
      : '';

  const revealContact = async () => {
    if (!id) return;
    setLoadingContact(true);
    try {
      setContact(await profilesApi.getContactInfo(id));
    } catch (error) {
      showError(error, 'Contact details are only shared once you have a job together.');
    } finally {
      setLoadingContact(false);
    }
  };

  if (profileQuery.isPending) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text tone="secondary">Loading profile…</Text>
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
        <Text variant="heading" center>
          Profile not found
        </Text>
        <Button label="Go back" variant="secondary" fullWidth={false} onPress={() => goBack()} />
      </View>
    );
  }

  const availability = worker ? AVAILABILITY[worker.availability] : null;

  // A worker is judged on their work: their headline rating comes from the
  // people they worked for, and how they rate when hiring is shown apart.
  const asWorker = worker ? workerRating(profile, worker) : null;
  const asHirer = worker ? hiringRating(profile, worker) : null;
  const mainRating = asWorker ?? workerRating(profile);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex} />
        {!isSelf ? (
          <Pressable
            onPress={() => router.push(`/report?type=user&id=${profile.id}`)}
            hitSlop={12}
            accessibilityLabel="Report this user"
          >
            <Icon name="flag-outline" size={20} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.identity}>
        <Avatar
          uri={profile.avatar_url}
          name={profile.full_name}
          size={96}
          ring
          verified={profile.verification_status === 'verified'}
        />
        <Text variant="title" center>
          {profile.full_name}
        </Text>
        {worker?.headline ? (
          <Text variant="body" tone="secondary" center>
            {worker.headline}
          </Text>
        ) : null}

        <Rating value={mainRating.value} count={mainRating.count} size={16} label={asWorker ? 'as a worker' : undefined} />
        {asHirer ? <Rating value={asHirer.value} count={asHirer.count} size={12} compact label="when hiring" /> : null}

        <View style={styles.badgeRow}>
          <VerificationBadge status={profile.verification_status} />
          {availability ? <Badge label={availability.label} tone={availability.tone} /> : null}
          {profile.city ? <Badge label={profile.city} tone="neutral" icon="location-outline" /> : null}
          {distance ? <Badge label={`${distance} away`} tone="neutral" /> : null}
        </View>
      </View>

      <View style={styles.statsRow}>
        <Stat label="Jobs done" value={profile.jobs_completed} />
        <Stat label="Posted" value={profile.errands_posted} />
        <Stat label={asWorker ? 'Worker rating' : 'Rating'} value={mainRating.value > 0 ? `★ ${mainRating.value.toFixed(1)}` : 'New'} />
        {worker?.hourly_rate != null ? (
          <Stat label="Rate" value={`${formatMoney(worker.hourly_rate)}/hr`} />
        ) : null}
      </View>

      {profile.bio || worker?.description ? (
        <View style={styles.section}>
          <Text variant="subheading">About</Text>
          <Text variant="body" tone="secondary">
            {worker?.description || profile.bio}
          </Text>
        </View>
      ) : null}

      {(skillsQuery.data ?? []).length > 0 ? (
        <View style={styles.section}>
          <Text variant="subheading">Skills</Text>
          <View style={styles.skills}>
            {(skillsQuery.data ?? []).map((skill) => (
              <Badge key={skill.id} label={skill.name} tone="accent" />
            ))}
          </View>
        </View>
      ) : null}

      {!isSelf ? (
        <Card>
          <View style={styles.contactRow}>
            <View style={styles.flex}>
              <Text variant="bodyStrong">Contact details</Text>
              <Text variant="caption" tone="muted">
                {contact
                  ? `${contact.phone ?? 'No phone'} · ${contact.email ?? 'No email'}`
                  : 'Shared once you are working together.'}
              </Text>
            </View>
            {!contact ? (
              <Button
                label="Reveal"
                variant="secondary"
                size="sm"
                fullWidth={false}
                loading={loadingContact}
                onPress={() => void revealContact()}
              />
            ) : null}
          </View>
        </Card>
      ) : null}

      <View style={styles.section}>
        <Text variant="subheading">Reviews{(reviewsQuery.data ?? []).length ? ` (${(reviewsQuery.data ?? []).length})` : ''}</Text>
        {(reviewsQuery.data ?? []).length === 0 ? (
          <EmptyState
            icon="star-outline"
            title="No reviews yet"
            message="Reviews appear after a completed job is confirmed."
          />
        ) : (
          (reviewsQuery.data ?? []).map((review) => (
            <Card key={review.id}>
              <View style={styles.reviewHeader}>
                <Avatar uri={review.rater?.avatar_url} name={review.rater?.full_name} size={36} />
                <View style={styles.flex}>
                  <Text variant="captionStrong">{review.rater?.full_name ?? 'Errands user'}</Text>
                  <Text variant="micro" tone="muted">
                    {review.rated_as === 'worker' ? 'Hired them' : 'Worked for them'} ·{' '}
                    {formatRelativeTime(review.created_at)}
                  </Text>
                </View>
                <Rating value={review.stars} showValue={false} size={13} />
              </View>
              {review.review ? (
                <Text variant="body" tone="secondary" style={styles.reviewBody}>
                  {review.review}
                </Text>
              ) : null}
            </Card>
          ))
        )}
      </View>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.stat}>
      <Text variant="subheading" tone="accent">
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
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  identity: { alignItems: 'center', gap: spacing.sm },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
  statsRow: { flexDirection: 'row', gap: spacing.sm },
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
  section: { gap: spacing.md },
  skills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  reviewBody: { marginTop: spacing.md },
});
