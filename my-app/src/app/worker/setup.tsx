import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, categoryIcon, Chip, ChipGroup, Icon, Input, Text } from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useCategories, useSkills } from '@/hooks/queries';
import { profilesApi } from '@/lib/api/profiles';
import { queryKeys } from '@/lib/query/client';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import type { AvailabilityStatus } from '@/types/database';
import { useQueryClient } from '@tanstack/react-query';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const AVAILABILITY: { value: AvailabilityStatus; label: string }[] = [
  { value: 'available', label: 'Available now' },
  { value: 'busy', label: 'Busy' },
  { value: 'unavailable', label: 'Not taking work' },
];

const RADIUS_OPTIONS = [5, 10, 25, 50];

/**
 * Two decimal places is about 1 km. Profile coordinates are readable by other
 * members, so a worker's home is stored as an area, not a doorstep.
 */
const roundForPrivacy = (value: number) => Math.round(value * 100) / 100;

/**
 * Creating a worker profile is what gives an account the worker capability.
 * Nothing here locks the account — the same user keeps posting errands too.
 */
export default function WorkerSetupScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/profile');
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const profile = useAuthStore((state) => state.profile);
  const workerProfile = useAuthStore((state) => state.workerProfile);
  const setWorkerProfile = useAuthStore((state) => state.setWorkerProfile);

  const categoriesQuery = useCategories();
  const skillsQuery = useSkills(profile?.id);

  const [headline, setHeadline] = useState(workerProfile?.headline ?? '');
  const [description, setDescription] = useState(workerProfile?.description ?? '');
  const [hourlyRate, setHourlyRate] = useState(
    workerProfile?.hourly_rate != null ? String(workerProfile.hourly_rate) : '',
  );
  const [availability, setAvailability] = useState<AvailabilityStatus>(
    workerProfile?.availability ?? 'available',
  );
  const [radius, setRadius] = useState(workerProfile?.service_radius_km ?? 15);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Where they are based — what job alerts measure distance from.
  const setProfile = useAuthStore((state) => state.setProfile);
  const [areaCity, setAreaCity] = useState(profile?.city ?? '');
  const [areaCoords, setAreaCoords] = useState<{ latitude: number; longitude: number } | null>(
    profile?.latitude != null && profile.longitude != null
      ? { latitude: profile.latitude, longitude: profile.longitude }
      : null,
  );
  const [locating, setLocating] = useState(false);

  const fillFromMyLocation = async () => {
    setLocating(true);
    try {
      const location = await useLocationStore.getState().requestPrecise();
      if (location.isFallback) {
        showToast('Allow location access, or type your town below.', 'info', 4000);
        return;
      }
      setAreaCoords({
        latitude: roundForPrivacy(location.coords.latitude),
        longitude: roundForPrivacy(location.coords.longitude),
      });
      if (location.city) setAreaCity(location.city);
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => {
    if (skillsQuery.data) setSelectedSkills(skillsQuery.data.map((skill) => skill.id));
  }, [skillsQuery.data]);

  const toggleSkill = (categoryId: string) => {
    setSelectedSkills((current) =>
      current.includes(categoryId)
        ? current.filter((id) => id !== categoryId)
        : [...current, categoryId],
    );
  };

  const handleSave = async () => {
    if (!profile?.id) return;
    if (selectedSkills.length === 0) {
      showToast('Pick at least one skill so clients can find you.', 'error');
      return;
    }

    setSaving(true);
    try {
      const saved = await profilesApi.upsertWorkerProfile(profile.id, {
        headline: headline.trim() || null,
        description: description.trim() || null,
        hourly_rate: hourlyRate.trim() ? Number(hourlyRate.replace(/[^\d.]/g, '')) : null,
        availability,
        service_radius_km: radius,
        is_active: true,
      });

      await profilesApi.setSkills(profile.id, selectedSkills);

      const city = areaCity.trim() || null;
      const areaChanged =
        city !== (profile.city ?? null) ||
        areaCoords?.latitude !== (profile.latitude ?? undefined) ||
        areaCoords?.longitude !== (profile.longitude ?? undefined);
      if (areaChanged && (city || areaCoords)) {
        const updated = await profilesApi.updateProfile(profile.id, {
          city,
          latitude: areaCoords?.latitude ?? profile.latitude ?? null,
          longitude: areaCoords?.longitude ?? profile.longitude ?? null,
        });
        setProfile(updated);
      }

      setWorkerProfile(saved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.skills(profile.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.workerProfile(profile.id) });

      showToast(
        city || areaCoords
          ? 'Saved. We’ll alert you when matching jobs are posted near you.'
          : 'Saved. Add your area to get alerts for jobs near you.',
        'success',
        4000,
      );
      goBack();
    } catch (error) {
      showError(error, 'Could not save your worker profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text variant="heading">
            {workerProfile ? 'Edit worker profile' : 'Start working'}
          </Text>
        </View>

        <Text variant="body" tone="secondary">
          Tell clients what you do. You can keep posting your own errands at the same time.
        </Text>

        <Input
          label="Headline"
          value={headline}
          onChangeText={setHeadline}
          placeholder="e.g. Plumber with 8 years' experience"
          maxLength={120}
        />

        <Input
          label="About your work"
          value={description}
          onChangeText={setDescription}
          placeholder="What jobs do you take on? What tools do you bring? Where do you work?"
          multiline
          maxLength={600}
          hint={`${description.length}/600`}
        />

        <Input
          label="Hourly rate (optional)"
          value={hourlyRate}
          onChangeText={setHourlyRate}
          placeholder="0"
          keyboardType="numeric"
          prefix="K"
          hint="Leave blank to quote per job."
        />

        <View style={styles.group}>
          <Text variant="captionStrong" tone="secondary">
            Skills — pick everything you can do
          </Text>
          <ChipGroup scroll={false}>
            {(categoriesQuery.data ?? []).map((category) => (
              <Chip
                key={category.id}
                label={category.name}
                icon={categoryIcon(category.icon)}
                selected={selectedSkills.includes(category.id)}
                onPress={() => toggleSkill(category.id)}
              />
            ))}
          </ChipGroup>
        </View>

        <View style={styles.group}>
          <Text variant="captionStrong" tone="secondary">
            Availability
          </Text>
          <ChipGroup scroll={false}>
            {AVAILABILITY.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={availability === option.value}
                onPress={() => setAvailability(option.value)}
              />
            ))}
          </ChipGroup>
        </View>

        <View style={styles.group}>
          <Text variant="captionStrong" tone="secondary">
            How far will you travel?
          </Text>
          <ChipGroup scroll={false}>
            {RADIUS_OPTIONS.map((option) => (
              <Chip
                key={option}
                label={`${option} km`}
                selected={radius === option}
                onPress={() => setRadius(option)}
              />
            ))}
          </ChipGroup>
        </View>

        <View style={styles.group}>
          <Text variant="captionStrong" tone="secondary">
            Where are you based?
          </Text>
          <Card style={styles.areaCard}>
            <View style={styles.verifyRow}>
              <Icon name={areaCoords ? 'location' : 'location-outline'} size={20} color={colors.accent} />
              <View style={styles.flex}>
                <Text variant="bodyStrong">
                  {areaCoords ? 'Location set for job alerts' : 'Set your location for job alerts'}
                </Text>
                <Text variant="caption" tone="muted">
                  We alert you about jobs matching your skills within {radius} km. Saved to about 1 km — never
                  your exact spot.
                </Text>
              </View>
            </View>
            <Button
              label={areaCoords ? 'Update to my current location' : 'Use my current location'}
              icon="navigate-outline"
              variant="secondary"
              size="sm"
              loading={locating}
              onPress={() => void fillFromMyLocation()}
            />
            <Input
              label="Town or area"
              value={areaCity}
              onChangeText={setAreaCity}
              placeholder="e.g. Kabwata, Lusaka"
              icon="business-outline"
              hint="Used on its own if you would rather not share your location."
            />
          </Card>
        </View>

        <Card>
          <View style={styles.verifyRow}>
            <Icon name="shield-checkmark-outline" size={20} color={colors.lime} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">Get verified</Text>
              <Text variant="caption" tone="muted">
                Verified workers get more jobs. Our team reviews documents by hand — you cannot
                verify yourself.
              </Text>
            </View>
          </View>
          <Button
            label="Request verification"
            variant="secondary"
            size="sm"
            style={styles.verifyButton}
            onPress={() => router.push('/settings/verification')}
          />
        </Card>

        <Button label="Save worker profile" loading={saving} onPress={() => void handleSave()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  group: { gap: spacing.md },
  verifyRow: { flexDirection: 'row', gap: spacing.md },
  verifyButton: { marginTop: spacing.lg },
  areaCard: { gap: spacing.md },
  flex: { flex: 1, gap: 2 },
});
