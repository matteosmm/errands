import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Dimensions, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApplySheet } from '@/components/forms/ApplySheet';
import { MapCanvas } from '@/components/maps/MapCanvas';
import { SenderDispatchStatus } from '@/components/dispatch/SenderDispatchStatus';
import { NearbyWorkers } from '@/components/workers/NearbyWorkers';
import {
  ApplicationStatusBadge,
  Avatar,
  Badge,
  Button,
  Card,
  Icon,
  JobStatusBadge,
  Rating,
  Text,
  VerificationBadge,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import {
  useErrand,
  useJobForErrand,
  useMyApplicationFor,
  useSavedIds,
  useToggleSaved,
  useWithdrawApplication,
} from '@/hooks/queries';
import { chatApi } from '@/lib/api/chat';
import { PARCEL_SIZES, SERVICE_META, VEHICLE_LABEL } from '@/lib/api/delivery';
import { errandsApi } from '@/lib/api/errands';
import { distanceKm, formatDistance } from '@/lib/location';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import {
  formatBudgetRange,
  formatDateTime,
  formatDeadline,
  formatRelativeTime,
} from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useRiderAccount } from '@/hooks/useRider';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const { width } = Dimensions.get('window');
const GALLERY_HEIGHT = Math.round(width * 0.66);

export default function ErrandDetailScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/explore');
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const coords = useLocationStore((state) => state.location.coords);

  const errandQuery = useErrand(id);
  const myApplicationQuery = useMyApplicationFor(id);
  const jobQuery = useJobForErrand(id);
  const savedIdsQuery = useSavedIds();
  const toggleSaved = useToggleSaved();
  const withdraw = useWithdrawApplication();
  const riderQuery = useRiderAccount();

  const [applyOpen, setApplyOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [startingChat, setStartingChat] = useState(false);

  const errand = errandQuery.data;
  const isOwner = Boolean(errand && userId && errand.client_id === userId);
  const myApplication = myApplicationQuery.data;
  const isSaved = savedIdsQuery.data?.has(id ?? '') ?? errand?.is_saved ?? false;

  // Fire-and-forget view counter; failure here must never block the screen.
  useEffect(() => {
    if (!id || isOwner) return;
    void errandsApi.trackView(id);
  }, [id, isOwner]);

  const openChat = async () => {
    if (!errand || !userId) return;
    setStartingChat(true);
    try {
      const conversationId = await chatApi.getOrCreate(errand.id, errand.client_id);
      router.push(`/messages/${conversationId}`);
    } catch (error) {
      showError(error, 'Could not open the conversation.');
    } finally {
      setStartingChat(false);
    }
  };

  if (errandQuery.isPending) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text tone="secondary">Loading errand…</Text>
      </View>
    );
  }

  if (errandQuery.isError || !errand) {
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
        <Text variant="heading" center>
          Errand unavailable
        </Text>
        <Text variant="body" tone="secondary" center style={styles.centerCopy}>
          It may have been removed, or you no longer have access to it.
        </Text>
        <Button label="Go back" variant="secondary" fullWidth={false} onPress={() => goBack()} />
      </View>
    );
  }

  const distance =
    errand.latitude != null && errand.longitude != null
      ? formatDistance(
          distanceKm(coords, { latitude: errand.latitude, longitude: errand.longitude }),
        )
      : '';

  const canApply =
    !isOwner &&
    (errand.status === 'posted' || errand.status === 'applications') &&
    (!myApplication || myApplication.status === 'withdrawn' || myApplication.status === 'rejected');

  // Delivery jobs are for activated riders (patch 015). Unknown rider state —
  // the patch not run yet, or offline — does not block: the database decides.
  // Note: We still allow users to apply even if they're not an active rider yet.
  // The admin/staff will handle rider activation separately.
  const isDelivery = errand.category?.slug === 'delivery';

  // Professional jobs hire on CV and qualifications (patch 013).
  const isProfessional = errand.job_type === 'professional';
  const professional = isProfessional
    ? {
        requiresCv: Boolean(errand.requires_cv),
        qualifications: errand.required_qualifications?.trim() || null,
        minExperienceYears: errand.min_experience_years ?? null,
        requiresVerifiedWorker: Boolean(errand.requires_verified_worker),
      }
    : null;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[]}
      >
        {/* -------------------------------------------------------------- */}
        {/* Gallery                                                         */}
        {/* -------------------------------------------------------------- */}
        <View style={styles.gallery}>
          {errand.images.length > 0 ? (
            <>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(event) =>
                  setGalleryIndex(Math.round(event.nativeEvent.contentOffset.x / width))
                }
              >
                {errand.images.map((image) => (
                  <Image
                    key={image.id}
                    source={{ uri: image.public_url }}
                    style={{ width, height: GALLERY_HEIGHT }}
                    contentFit="cover"
                    transition={180}
                  />
                ))}
              </ScrollView>

              {errand.images.length > 1 ? (
                <View style={styles.dots}>
                  {errand.images.map((image, index) => (
                    <View
                      key={image.id}
                      style={[styles.dot, index === galleryIndex && styles.dotActive]}
                    />
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <View style={[styles.galleryEmpty, { height: GALLERY_HEIGHT * 0.55 }]}>
              <Icon name="image-outline" size={30} color={colors.textMuted} />
              <Text variant="caption" tone="muted">
                No photos added
              </Text>
            </View>
          )}

          <View style={[styles.galleryTop, { paddingTop: insets.top + spacing.sm }]}>
            <Pressable onPress={() => goBack()} style={styles.circleButton} accessibilityLabel="Back">
              <Icon name="chevron-back" size={20} color={colors.textPrimary} />
            </Pressable>

            <View style={styles.galleryActions}>
              <Pressable
                onPress={() => toggleSaved.mutate({ errandId: errand.id, saved: isSaved })}
                style={styles.circleButton}
                accessibilityLabel={isSaved ? 'Remove from saved' : 'Save errand'}
              >
                <Icon
                  name={isSaved ? 'bookmark' : 'bookmark-outline'}
                  size={18}
                  color={isSaved ? colors.lime : colors.textPrimary}
                />
              </Pressable>

              <Pressable
                onPress={() => router.push(`/report?type=errand&id=${errand.id}`)}
                style={styles.circleButton}
                accessibilityLabel="Report this errand"
              >
                <Icon name="flag-outline" size={18} color={colors.textPrimary} />
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.body}>
          {/* ------------------------------------------------------------ */}
          {/* Headline                                                      */}
          {/* ------------------------------------------------------------ */}
          <View style={styles.headline}>
            <View style={styles.statusRow}>
              <JobStatusBadge status={errand.status} />
              {isProfessional ? <Badge label="Professional job" tone="info" icon="ribbon-outline" /> : null}
              {errand.is_urgent ? <Badge label="Urgent" tone="danger" icon="flash" /> : null}
              {errand.category ? <Badge label={errand.category.name} tone="neutral" /> : null}
            </View>

            <Text variant="title">{errand.title}</Text>

            <View style={styles.priceRow}>
              <Text variant="display" tone="accent">
                {formatBudgetRange(
                  errand.budget_amount,
                  errand.budget_min,
                  errand.budget_max,
                  errand.currency,
                )}
              </Text>
              {distance ? (
                <Text variant="caption" tone="muted">
                  {distance} away
                </Text>
              ) : null}
            </View>
          </View>

          {/* ------------------------------------------------------------ */}
          {/* Facts                                                         */}
          {/* ------------------------------------------------------------ */}
          <Card>
            <Fact
              icon="location-outline"
              label={errand.dropoff_latitude != null ? 'Pickup' : 'Location'}
              value={errand.address_label ?? errand.city ?? 'Shared after selection'}
            />
            {errand.dropoff_latitude != null ? (
              <>
                <Fact icon="flag-outline" label="Drop-off" value={errand.dropoff_label ?? 'Pin on the map'} />
                <Fact
                  icon="bicycle-outline"
                  label="Delivery"
                  value={[
                    errand.delivery_vehicle ? VEHICLE_LABEL[errand.delivery_vehicle] : null,
                    PARCEL_SIZES.find((size) => size.value === errand.parcel_size)?.label,
                    errand.delivery_service ? SERVICE_META[errand.delivery_service].label : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              </>
            ) : null}
            <Fact icon="calendar-outline" label="Needed" value={errand.preferred_date ? `${errand.preferred_date}${errand.preferred_time ? ` at ${errand.preferred_time}` : ''}` : 'Flexible'} />
            <Fact icon="alarm-outline" label="Deadline" value={formatDeadline(errand.deadline)} />
            <Fact icon="people-outline" label="Applicants" value={`${errand.applications_count}`} />
            <Fact icon="time-outline" label="Posted" value={`${formatRelativeTime(errand.published_at)} · ${formatDateTime(errand.published_at)}`} last />
          </Card>

          {/* ------------------------------------------------------------ */}
          {/* Poster only: who nearby can do it                             */}
          {/* ------------------------------------------------------------ */}
          {isOwner && isDelivery && (errand.status === 'posted' || errand.status === 'applications') && !jobQuery.data ? (
            <SenderDispatchStatus errandId={errand.id} />
          ) : null}
          {isOwner && (errand.status === 'posted' || errand.status === 'applications') ? (
            <NearbyWorkers
              errandId={errand.id}
              clientId={errand.client_id}
              categoryId={errand.category_id}
              categoryName={errand.category?.name ?? null}
              categorySlug={errand.category?.slug ?? null}
              latitude={errand.latitude}
              longitude={errand.longitude}
            />
          ) : null}

          {/* ------------------------------------------------------------ */}
          {/* Requirements (professional jobs)                              */}
          {/* ------------------------------------------------------------ */}
          {professional ? (
            <View style={styles.section}>
              <Text variant="subheading">Requirements</Text>
              <Card>
                {professional.qualifications ? (
                  <View style={[styles.qualifications, styles.factBorder]}>
                    <Icon name="school-outline" size={16} color={colors.accent} />
                    <View style={styles.flex}>
                      <Text variant="micro" tone="muted">
                        QUALIFICATIONS NEEDED
                      </Text>
                      <Text variant="body">{professional.qualifications}</Text>
                    </View>
                  </View>
                ) : null}
                <Fact
                  icon="time-outline"
                  label="Experience"
                  value={
                    professional.minExperienceYears != null
                      ? `${professional.minExperienceYears}+ year${professional.minExperienceYears === 1 ? '' : 's'}`
                      : 'Not specified'
                  }
                />
                <Fact icon="document-text-outline" label="CV" value={professional.requiresCv ? 'Required' : 'Optional'} />
                <Fact
                  icon="shield-checkmark-outline"
                  label="Verified ID"
                  value={professional.requiresVerifiedWorker ? 'Required' : 'Not required'}
                  last
                />
              </Card>
            </View>
          ) : null}

          {/* ------------------------------------------------------------ */}
          {/* Description                                                   */}
          {/* ------------------------------------------------------------ */}
          <View style={styles.section}>
            <Text variant="subheading">Details</Text>
            <Text variant="body" tone="secondary">
              {errand.description}
            </Text>
          </View>

          {/* ------------------------------------------------------------ */}
          {/* Map                                                           */}
          {/* ------------------------------------------------------------ */}
          {errand.latitude != null && errand.longitude != null ? (
            <View style={styles.section}>
              <Text variant="subheading">Where</Text>
              <View style={styles.mapWrap}>
                {errand.dropoff_latitude != null && errand.dropoff_longitude != null ? (
                  <MapCanvas
                    center={{
                      latitude: (errand.latitude + errand.dropoff_latitude) / 2,
                      longitude: (errand.longitude + errand.dropoff_longitude) / 2,
                    }}
                    zoom={13}
                    interactive={false}
                    markers={[
                      { id: `${errand.id}:pickup`, latitude: errand.latitude, longitude: errand.longitude, kind: 'start', label: 'Pickup' },
                      {
                        id: `${errand.id}:dropoff`,
                        latitude: errand.dropoff_latitude,
                        longitude: errand.dropoff_longitude,
                        kind: 'end',
                        label: 'Drop-off',
                      },
                    ]}
                    route={[
                      { latitude: errand.latitude, longitude: errand.longitude },
                      { latitude: errand.dropoff_latitude, longitude: errand.dropoff_longitude },
                    ]}
                    routeStyle="dashed"
                    fitToRoute
                    routeBottomPadding={40}
                  />
                ) : (
                  <MapCanvas
                    center={{ latitude: errand.latitude, longitude: errand.longitude }}
                    zoom={14}
                    interactive={false}
                    markers={[
                      {
                        id: errand.id,
                        latitude: errand.latitude,
                        longitude: errand.longitude,
                        kind: 'errand',
                        badge: formatBudgetRange(errand.budget_amount, errand.budget_min, errand.budget_max, errand.currency),
                      },
                    ]}
                  />
                )}
              </View>
            </View>
          ) : null}

          {/* ------------------------------------------------------------ */}
          {/* Client                                                        */}
          {/* ------------------------------------------------------------ */}
          <View style={styles.section}>
            <Text variant="subheading">Posted by</Text>
            <Card onPress={() => router.push(`/workers/${errand.client_id}`)}>
              <View style={styles.clientRow}>
                <Avatar
                  uri={errand.client?.avatar_url}
                  name={errand.client?.full_name}
                  size={52}
                  verified={errand.client?.verification_status === 'verified'}
                />
                <View style={styles.flex}>
                  <Text variant="bodyStrong">{errand.client?.full_name ?? 'Errands user'}</Text>
                  <Rating
                    value={errand.client?.rating_avg ?? 0}
                    count={errand.client?.rating_count ?? 0}
                    compact
                  />
                  <Text variant="micro" tone="muted">
                    {errand.client?.errands_posted ?? 0} errands posted
                  </Text>
                </View>
                <VerificationBadge status={errand.client?.verification_status ?? 'unverified'} />
              </View>
            </Card>
          </View>

          {/* ------------------------------------------------------------ */}
          {/* My application status                                         */}
          {/* ------------------------------------------------------------ */}
          {myApplication ? (
            <Card>
              <View style={styles.applicationRow}>
                <View style={styles.flex}>
                  <Text variant="bodyStrong">Your application</Text>
                  <Text variant="caption" tone="muted" numberOfLines={2}>
                    {myApplication.message ?? 'No message sent'}
                  </Text>
                </View>
                <ApplicationStatusBadge status={myApplication.status} />
              </View>

              {myApplication.status === 'pending' ? (
                <Button
                  label="Withdraw application"
                  variant="outline"
                  size="sm"
                  style={styles.withdrawButton}
                  loading={withdraw.isPending}
                  onPress={() => withdraw.mutate(myApplication.id)}
                />
              ) : null}
            </Card>
          ) : null}
        </View>
      </ScrollView>

      {/* ---------------------------------------------------------------- */}
      {/* Action bar                                                        */}
      {/* ---------------------------------------------------------------- */}
      <View style={[styles.actionBar, { paddingBottom: insets.bottom + spacing.lg }]}>
        {isOwner ? (
          <>
            <Button
              label={`Applicants (${errand.applications_count})`}
              style={styles.flex}
              onPress={() => router.push(`/errands/${errand.id}/applicants`)}
            />
            {jobQuery.data ? (
              <Button
                label="Open job"
                variant="secondary"
                style={styles.flex}
                onPress={() => router.push(`/jobs/${jobQuery.data?.id}`)}
              />
            ) : (
              <Button
                label="Cancel"
                variant="outline"
                style={styles.flex}
                onPress={async () => {
                  try {
                    await errandsApi.cancel(errand.id);
                    showToast('Errand cancelled.', 'info');
                    void errandQuery.refetch();
                  } catch (error) {
                    showError(error, 'Could not cancel the errand.');
                  }
                }}
              />
            )}
          </>
        ) : (
          <>
            <Button
              label="Message"
              variant="secondary"
              icon="chatbubble-outline"
              style={styles.flex}
              loading={startingChat}
              onPress={() => void openChat()}
            />
            <Button
              label={
                canApply
                  ? professional?.requiresCv
                    ? 'Apply with CV'
                    : 'Apply'
                  : myApplication?.status === 'pending'
                    ? 'Applied'
                    : 'Closed'
              }
              disabled={!canApply}
              style={styles.flex}
              onPress={() => setApplyOpen(true)}
            />
          </>
        )}
      </View>

      <ApplySheet
        visible={applyOpen}
        onClose={() => setApplyOpen(false)}
        errandId={errand.id}
        errandTitle={errand.title}
        suggestedPrice={errand.budget_amount}
        currency={errand.currency}
        professional={professional}
      />
    </View>
  );
}

function Fact({
  icon,
  label,
  value,
  last = false,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  value: string;
  last?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.fact, !last && styles.factBorder]}>
      <Icon name={icon} size={16} color={colors.textMuted} />
      <Text variant="caption" tone="muted" style={styles.factLabel}>
        {label}
      </Text>
      <Text variant="caption" style={styles.factValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  centerCopy: { maxWidth: 280 },
  content: { paddingBottom: 120 },

  gallery: { backgroundColor: colors.surfaceSunken },
  galleryEmpty: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  galleryTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: layout.screenPadding,
  },
  galleryActions: { flexDirection: 'row', gap: spacing.sm },
  circleButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  dots: {
    position: 'absolute',
    bottom: spacing.md,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.borderStrong },
  dotActive: { width: 18, backgroundColor: colors.lime },

  body: {
    padding: layout.screenPadding,
    gap: spacing.xl,
    marginTop: -spacing.xxl,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    backgroundColor: colors.background,
  },
  headline: { gap: spacing.md },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  priceRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },

  fact: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  factBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  factLabel: { width: 78 },
  factValue: { flex: 1, textAlign: 'right' },

  section: { gap: spacing.md },
  qualifications: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingBottom: spacing.md },
  mapWrap: { height: 180, borderRadius: radii.lg, overflow: 'hidden' },

  clientRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },

  applicationRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  withdrawButton: { marginTop: spacing.lg },

  actionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
