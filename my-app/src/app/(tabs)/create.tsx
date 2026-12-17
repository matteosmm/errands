import { FeatureGate } from '@/components/ui/FeatureGate';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LocationPicker } from '@/components/maps/LocationPicker';
import {
  Button,
  Card,
  categoryIcon,
  Chip,
  ChipGroup,
  Icon,
  Input,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useCategories, usePublishErrand } from '@/hooks/queries';
import { useImagePicker } from '@/hooks/useImagePicker';
import { CREATE_STEPS, useCreateErrandStore, type CreateStep } from '@/store/createErrandStore';
import { useUIStore } from '@/store/uiStore';
import { formatBudgetRange } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const STEP_TITLES: Record<CreateStep, { title: string; subtitle: string }> = {
  what: { title: 'What do you need?', subtitle: 'Describe the errand clearly so the right people apply.' },
  where: { title: 'Where?', subtitle: 'Pin the location so nearby workers can find it.' },
  budget: { title: 'Budget & timing', subtitle: 'Set what you are willing to pay, and when you need it.' },
  photos: { title: 'Photos', subtitle: 'Optional, but photos get far more applications.' },
  review: { title: 'Review', subtitle: 'Check everything before it goes live.' },
};

function CreateErrandScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack();
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);

  const draft = useCreateErrandStore();
  const categoriesQuery = useCategories();
  const publish = usePublishErrand();
  const { pickFromLibrary, takePhoto, isPicking } = useImagePicker();
  const params = useLocalSearchParams<{ type?: string }>();

  const [showErrors, setShowErrors] = useState(false);

  // "Post a professional job" from the professional jobs list opens here.
  useEffect(() => {
    if (params.type === 'professional') useCreateErrandStore.getState().setField('jobType', 'professional');
  }, [params.type]);

  const isProfessional = draft.jobType === 'professional';
  const stepIndex = CREATE_STEPS.indexOf(draft.step);
  const meta =
    draft.step === 'what' && isProfessional
      ? { title: 'What is the job?', subtitle: 'Describe the role and what a candidate needs. Applicants send a CV and their qualifications.' }
      : STEP_TITLES[draft.step];
  const errors = draft.errorsFor(draft.step);
  const canContinue = errors.length === 0;
  const isLastStep = draft.step === 'review';

  const selectedCategory = categoriesQuery.data?.find((category) => category.id === draft.categoryId);

  const handleNext = () => {
    if (!canContinue) {
      setShowErrors(true);
      return;
    }
    setShowErrors(false);
    draft.next();
  };

  const handleBack = () => {
    if (stepIndex === 0) {
      goBack();
      return;
    }
    setShowErrors(false);
    draft.back();
  };

  const handlePublish = async () => {
    // Posting errands is FREE - no subscription check needed

    // Re-check every step, not just this one — the user can jump backwards.
    const blocking = CREATE_STEPS.flatMap((step) => draft.errorsFor(step));
    if (blocking.length > 0) {
      showToast(blocking[0] as string, 'error');
      return;
    }

    const result = await publish.mutateAsync({
      title: draft.title,
      description: draft.description,
      categoryId: draft.categoryId,
      budgetAmount: draft.budgetAmount,
      budgetMin: draft.budgetMin,
      budgetMax: draft.budgetMax,
      place: draft.place,
      preferredDate: draft.preferredDate,
      preferredTime: draft.preferredTime,
      isUrgent: draft.isUrgent,
      imageUris: draft.imageUris,
      jobType: draft.jobType,
      requiredQualifications: draft.requiredQualifications,
      minExperienceYears: draft.minExperienceYears,
      requiresCv: draft.requiresCv,
      requiresVerifiedWorker: draft.requiresVerifiedWorker,
    });

    draft.reset();
    router.replace(`/errands/${result.errand.id}`);
  };

  const handleAddPhotos = async (source: 'library' | 'camera') => {
    const uris =
      source === 'camera'
        ? await takePhoto()
        : await pickFromLibrary({ allowsMultipleSelection: true, selectionLimit: 6 });
    if (uris.length > 0) draft.addImages(uris);
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <View style={styles.headerRow}>
          <Pressable onPress={handleBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text variant="captionStrong" tone="secondary">
            Step {stepIndex + 1} of {CREATE_STEPS.length}
          </Text>
          <Pressable
            onPress={() => {
              draft.reset();
              goBack();
            }}
            hitSlop={12}
            accessibilityRole="button"
          >
            <Text variant="captionStrong" tone="muted">
              Cancel
            </Text>
          </Pressable>
        </View>

        <View style={styles.progressTrack}>
          {CREATE_STEPS.map((step, index) => (
            <View
              key={step}
              style={[styles.progressSegment, index <= stepIndex && styles.progressSegmentActive]}
            />
          ))}
        </View>

        <View style={styles.titleBlock}>
          <Text variant="title">{meta.title}</Text>
          <Text variant="body" tone="secondary">
            {meta.subtitle}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ---------------------------------------------------------------- */}
        {draft.step === 'what' ? (
          <View style={styles.section}>
            <View style={styles.group}>
              <SegmentedControl<'errand' | 'professional'>
                value={draft.jobType}
                onChange={(value) => draft.setField('jobType', value)}
                segments={[
                  { value: 'errand', label: 'Quick errand' },
                  { value: 'professional', label: 'Professional job' },
                ]}
              />
              <Text variant="caption" tone="muted">
                {isProfessional
                  ? 'For skilled work that needs proper qualifications. Applicants attach a CV.'
                  : 'For everyday tasks anyone handy can do — no CV needed.'}
              </Text>
            </View>

            <Input
              label={isProfessional ? 'Job title' : 'Title'}
              value={draft.title}
              onChangeText={(value) => draft.setField('title', value)}
              placeholder={
                isProfessional
                  ? 'e.g. Qualified electrician to rewire a 3-bedroom house'
                  : 'e.g. Help me move a fridge to Chelston'
              }
              maxLength={120}
            />
            <Input
              label={isProfessional ? 'Job description' : 'Description'}
              value={draft.description}
              onChangeText={(value) => draft.setField('description', value)}
              placeholder={
                isProfessional
                  ? 'The work, its scope and duration, the site, and what you will provide.'
                  : 'What exactly needs doing? Any tools, timing or access details?'
              }
              multiline
              maxLength={4000}
              hint={`${draft.description.length}/4000`}
            />

            {isProfessional ? (
              <Card style={styles.requirements}>
                <View style={styles.requirementsHeader}>
                  <Icon name="ribbon-outline" size={18} color={colors.accent} />
                  <Text variant="bodyStrong">What candidates need</Text>
                </View>
                <Input
                  label="Qualifications required"
                  value={draft.requiredQualifications}
                  onChangeText={(value) => draft.setField('requiredQualifications', value)}
                  placeholder="e.g. Trade certificate or diploma in electrical installation; ERB licence"
                  multiline
                  maxLength={1000}
                />
                <Input
                  label="Minimum experience (years)"
                  value={draft.minExperienceYears?.toString() ?? ''}
                  onChangeText={(value) =>
                    draft.setField(
                      'minExperienceYears',
                      value.trim() ? Number.parseInt(value.replace(/[^\d]/g, ''), 10) || 0 : null,
                    )
                  }
                  placeholder="Leave blank for any"
                  keyboardType="number-pad"
                  icon="time-outline"
                />
                <View style={styles.switchRow}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">Applicants must attach a CV</Text>
                    <Text variant="caption" tone="muted">
                      Only you can open the CVs sent to this job.
                    </Text>
                  </View>
                  <Switch
                    value={draft.requiresCv}
                    onValueChange={(value) => draft.setField('requiresCv', value)}
                    trackColor={{ true: colors.lime, false: colors.borderStrong }}
                    thumbColor={colors.textPrimary}
                  />
                </View>
                <View style={styles.switchRow}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">Verified workers only</Text>
                    <Text variant="caption" tone="muted">
                      Only people whose ID we have checked can apply.
                    </Text>
                  </View>
                  <Switch
                    value={draft.requiresVerifiedWorker}
                    onValueChange={(value) => draft.setField('requiresVerifiedWorker', value)}
                    trackColor={{ true: colors.lime, false: colors.borderStrong }}
                    thumbColor={colors.textPrimary}
                  />
                </View>
              </Card>
            ) : null}

            <View style={styles.group}>
              <Text variant="captionStrong" tone="secondary">
                Category
              </Text>
              <ChipGroup scroll={false}>
                {(categoriesQuery.data ?? []).map((category) => (
                  <Chip
                    key={category.id}
                    label={category.name}
                    icon={categoryIcon(category.icon)}
                    selected={draft.categoryId === category.id}
                    onPress={() => draft.setField('categoryId', category.id)}
                  />
                ))}
              </ChipGroup>
            </View>
          </View>
        ) : null}

        {/* ---------------------------------------------------------------- */}
        {draft.step === 'where' ? (
          <LocationPicker
            value={draft.place}
            onChange={draft.setPlace}
            height={300}
            title={isProfessional ? 'Where is the job?' : 'Where does the errand happen?'}
          />
        ) : null}

        {/* ---------------------------------------------------------------- */}
        {draft.step === 'budget' ? (
          <View style={styles.section}>
            <Input
              label="Budget"
              value={draft.budgetAmount?.toString() ?? ''}
              onChangeText={(value) =>
                draft.setField('budgetAmount', value.trim() ? Number(value.replace(/[^\d.]/g, '')) : null)
              }
              placeholder="0"
              keyboardType="numeric"
              prefix="K"
              hint="Leave blank if you would rather set a range."
            />

            <View style={styles.row}>
              <Input
                containerStyle={styles.flex}
                label="Minimum"
                value={draft.budgetMin?.toString() ?? ''}
                onChangeText={(value) =>
                  draft.setField('budgetMin', value.trim() ? Number(value.replace(/[^\d.]/g, '')) : null)
                }
                placeholder="0"
                keyboardType="numeric"
                prefix="K"
              />
              <Input
                containerStyle={styles.flex}
                label="Maximum"
                value={draft.budgetMax?.toString() ?? ''}
                onChangeText={(value) =>
                  draft.setField('budgetMax', value.trim() ? Number(value.replace(/[^\d.]/g, '')) : null)
                }
                placeholder="0"
                keyboardType="numeric"
                prefix="K"
              />
            </View>

            <View style={styles.row}>
              <Input
                containerStyle={styles.flex}
                label="Preferred date"
                value={draft.preferredDate ?? ''}
                onChangeText={(value) => draft.setField('preferredDate', value || null)}
                placeholder="YYYY-MM-DD"
                icon="calendar-outline"
              />
              <Input
                containerStyle={styles.flex}
                label="Preferred time"
                value={draft.preferredTime ?? ''}
                onChangeText={(value) => draft.setField('preferredTime', value || null)}
                placeholder="HH:MM"
                icon="time-outline"
              />
            </View>

            <Card>
              <View style={styles.switchRow}>
                <View style={styles.flex}>
                  <Text variant="bodyStrong">Mark as urgent</Text>
                  <Text variant="caption" tone="muted">
                    Shows a badge and pushes your errand higher in the feed.
                  </Text>
                </View>
                <Switch
                  value={draft.isUrgent}
                  onValueChange={(value) => draft.setField('isUrgent', value)}
                  trackColor={{ true: colors.lime, false: colors.borderStrong }}
                  thumbColor={colors.textPrimary}
                />
              </View>
            </Card>
          </View>
        ) : null}

        {/* ---------------------------------------------------------------- */}
        {draft.step === 'photos' ? (
          <View style={styles.section}>
            <View style={styles.photoGrid}>
              {draft.imageUris.map((uri) => (
                <View key={uri} style={styles.photo}>
                  <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  <Pressable
                    onPress={() => draft.removeImage(uri)}
                    style={styles.photoRemove}
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                  >
                    <Icon name="close" size={14} color={colors.textInverse} />
                  </Pressable>
                </View>
              ))}

              {draft.imageUris.length < 6 ? (
                <Pressable
                  onPress={() => void handleAddPhotos('library')}
                  style={[styles.photo, styles.photoAdd]}
                  accessibilityRole="button"
                  accessibilityLabel="Add photos"
                >
                  <Icon name="images-outline" size={22} color={colors.lime} />
                  <Text variant="micro" tone="muted">
                    Add
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Button
              label="Take a photo"
              variant="secondary"
              icon="camera-outline"
              loading={isPicking}
              onPress={() => void handleAddPhotos('camera')}
            />

            <Text variant="caption" tone="muted" center>
              Up to 6 photos. They are compressed before upload to save data.
            </Text>
          </View>
        ) : null}

        {/* ---------------------------------------------------------------- */}
        {draft.step === 'review' ? (
          <View style={styles.section}>
            <Card>
              <View style={styles.reviewHeader}>
                <Text variant="heading" numberOfLines={2}>
                  {draft.title || 'Untitled errand'}
                </Text>
                <Text variant="heading" tone="accent">
                  {formatBudgetRange(draft.budgetAmount, draft.budgetMin, draft.budgetMax)}
                </Text>
              </View>

              <Text variant="body" tone="secondary" style={styles.reviewDescription}>
                {draft.description}
              </Text>

              <View style={styles.reviewMeta}>
                <ReviewRow icon="pricetag-outline" label={selectedCategory?.name ?? 'No category'} />
                <ReviewRow icon="location-outline" label={draft.place?.label ?? 'No location'} />
                <ReviewRow
                  icon="calendar-outline"
                  label={
                    draft.preferredDate
                      ? `${draft.preferredDate}${draft.preferredTime ? ` at ${draft.preferredTime}` : ''}`
                      : 'Flexible timing'
                  }
                />
                <ReviewRow
                  icon="images-outline"
                  label={`${draft.imageUris.length} photo${draft.imageUris.length === 1 ? '' : 's'}`}
                />
                {draft.isUrgent ? <ReviewRow icon="flash-outline" label="Marked urgent" /> : null}
                {isProfessional ? (
                  <>
                    <ReviewRow icon="ribbon-outline" label="Professional job" />
                    <ReviewRow icon="school-outline" label={draft.requiredQualifications.trim() || 'No qualifications listed'} />
                    {draft.minExperienceYears != null ? (
                      <ReviewRow icon="time-outline" label={`${draft.minExperienceYears}+ years of experience`} />
                    ) : null}
                    <ReviewRow icon="document-text-outline" label={draft.requiresCv ? 'CV required' : 'CV optional'} />
                    {draft.requiresVerifiedWorker ? (
                      <ReviewRow icon="shield-checkmark-outline" label="Verified workers only" />
                    ) : null}
                  </>
                ) : null}
              </View>
            </Card>

            <ChipGroup scroll={false}>
              {CREATE_STEPS.slice(0, 4).map((step) => (
                <Chip
                  key={step}
                  label={`Edit ${STEP_TITLES[step].title.replace('?', '').toLowerCase()}`}
                  onPress={() => draft.goToStep(step)}
                />
              ))}
            </ChipGroup>
          </View>
        ) : null}

        {showErrors && errors.length > 0 ? (
          <View style={styles.errors}>
            {errors.map((error) => (
              <Text key={error} variant="caption" tone="danger">
                • {error}
              </Text>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + layout.tabBarClearance }]}>
        <Button
          label={isLastStep ? (isProfessional ? 'Publish job' : 'Publish errand') : 'Continue'}
          icon={isLastStep ? 'checkmark' : 'arrow-forward'}
          iconPosition="right"
          loading={publish.isPending}
          onPress={isLastStep ? () => void handlePublish() : handleNext}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function ReviewRow({ icon, label }: { icon: Parameters<typeof Icon>[0]['name']; label: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.reviewRow}>
      <Icon name={icon} size={15} color={colors.textMuted} />
      <Text variant="caption" tone="secondary" numberOfLines={1} style={styles.flex}>
        {label}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: layout.screenPadding, gap: spacing.lg, paddingBottom: spacing.lg },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressTrack: { flexDirection: 'row', gap: spacing.xs },
  progressSegment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.surfaceRaised,
  },
  progressSegmentActive: { backgroundColor: colors.lime },
  titleBlock: { gap: spacing.xs },

  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
  section: { gap: spacing.lg },
  group: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  requirements: { gap: spacing.lg },
  requirementsHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },

  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  photo: {
    width: '31%',
    aspectRatio: 1,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  photoAdd: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  photoRemove: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.scrimStrong,
  },

  reviewHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  reviewDescription: { marginTop: spacing.md },
  reviewMeta: {
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  reviewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },

  errors: { gap: spacing.xs },
  footer: {
    width: '100%', maxWidth: 760, alignSelf: 'center',
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.md,
    backgroundColor: colors.background,
  },
});

/** Paused from the admin console → explain instead of failing every action. */
export default function GatedCreateErrandScreen() {
  return (
    <FeatureGate feature="post_errands" title="Posting errands">
      <CreateErrandScreen />
    </FeatureGate>
  );
}
