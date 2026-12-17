import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Button, Card, Icon, Input, Text } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { useImagePicker } from '@/hooks/useImagePicker';
import { toAppError } from '@/lib/api/errors';
import { profilesApi } from '@/lib/api/profiles';
import { uploadsApi } from '@/lib/api/uploads';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import { isValidZambianPhone, normalizePhone } from '@/utils/format';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * Runs once, right after registration. Everything except the name is optional —
 * a half-filled profile is better than a user who bounced off a long form.
 */
export default function ProfileSetupScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { pickFromLibrary, isPicking } = useImagePicker();
  const showToast = useUIStore((state) => state.showToast);

  const profile = useAuthStore((state) => state.profile);
  const setProfile = useAuthStore((state) => state.setProfile);
  // The profile row may not exist yet, so the session is the source of truth
  // for who is being set up. updateProfile() upserts, creating it if needed.
  const sessionUserId = useAuthStore((state) => state.session?.user.id ?? null);
  const locationLabel = useLocationStore((state) => state.location.label);
  const requestPrecise = useLocationStore((state) => state.requestPrecise);

  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [avatarUri, setAvatarUri] = useState<string | null>(profile?.avatar_url ?? null);
  const [place, setPlace] = useState<{ label: string; city: string | null; latitude: number; longitude: number } | null>(
    profile?.latitude != null && profile?.longitude != null
      ? {
          label: profile.city ?? 'Saved location',
          city: profile.city,
          latitude: profile.latitude,
          longitude: profile.longitude,
        }
      : null,
  );

  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handlePickAvatar = async () => {
    const [uri] = await pickFromLibrary({ aspect: [1, 1] });
    if (uri) setAvatarUri(uri);
  };

  const handleUseCurrentLocation = async () => {
    setLocating(true);
    try {
      const resolved = await requestPrecise();
      if (resolved.isFallback) {
        showToast('Location is off — using Lusaka. You can change it any time.', 'info');
      }
      setPlace({
        label: resolved.label,
        city: resolved.city,
        latitude: resolved.coords.latitude,
        longitude: resolved.coords.longitude,
      });
    } finally {
      setLocating(false);
    }
  };

  const handleSubmit = async () => {
    const nextErrors: Record<string, string> = {};
    if (fullName.trim().length < 2) nextErrors.fullName = 'Tell us your name.';
    if (phone.trim().length > 0 && !isValidZambianPhone(phone)) {
      nextErrors.phone = 'Use a Zambian number, e.g. 0977 123 456.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const userId = profile?.id ?? sessionUserId;
    if (!userId) {
      showToast('Your session expired. Please sign in again.', 'error');
      return;
    }

    setSaving(true);
    try {
      // Upload first: if the image fails, the rest of the profile still saves.
      let avatarUrl = profile?.avatar_url ?? null;
      if (avatarUri && avatarUri !== profile?.avatar_url) {
        try {
          const { publicUrl } = await uploadsApi.uploadAvatar(userId, avatarUri);
          avatarUrl = publicUrl;
        } catch (uploadError) {
          console.warn('[errands] avatar upload failed', uploadError);
          showToast('Your photo did not upload — you can add it later.', 'info');
        }
      }

      const updated = await profilesApi.updateProfile(userId, {
        full_name: fullName.trim(),
        phone: phone.trim() ? normalizePhone(phone) : null,
        bio: bio.trim() || null,
        avatar_url: avatarUrl,
        city: place?.city ?? null,
        area: place?.label ?? null,
        latitude: place?.latitude ?? null,
        longitude: place?.longitude ?? null,
        onboarding_completed: true,
      });

      setProfile(updated);
      router.replace('/(tabs)');
    } catch (error) {
      const appError = toAppError(error, 'Could not save your profile.');
      showToast(appError.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.xxl, paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text variant="title">Set up your profile</Text>
          <Text variant="body" tone="secondary">
            People are far more likely to work with a complete profile.
          </Text>
        </View>

        <Pressable onPress={handlePickAvatar} style={styles.avatarPicker} accessibilityRole="button">
          <Avatar uri={avatarUri} name={fullName} size={96} ring />
          <View style={styles.avatarBadge}>
            {isPicking ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <Icon name="camera" size={16} color={colors.textInverse} />
            )}
          </View>
        </Pressable>

        <View style={styles.form}>
          <Input
            label="Full name"
            value={fullName}
            onChangeText={setFullName}
            placeholder="Your name"
            autoCapitalize="words"
            icon="person-outline"
            error={errors.fullName}
          />

          <Input
            label="Phone number"
            value={phone}
            onChangeText={setPhone}
            placeholder="0977 123 456"
            keyboardType="phone-pad"
            icon="call-outline"
            error={errors.phone}
          />

          <Card>
            <View style={styles.locationRow}>
              <View style={styles.locationText}>
                <Text variant="captionStrong" tone="secondary">
                  Location
                </Text>
                <Text variant="body" numberOfLines={1}>
                  {place?.label ?? locationLabel}
                </Text>
              </View>
              <Button
                label={locating ? 'Locating…' : 'Use current'}
                variant="secondary"
                size="sm"
                fullWidth={false}
                loading={locating}
                onPress={handleUseCurrentLocation}
              />
            </View>
            <Text variant="micro" tone="muted" style={styles.locationHint}>
              You can pick a location by hand later if you would rather not share GPS.
            </Text>
          </Card>

          <Input
            label="About you"
            value={bio}
            onChangeText={setBio}
            placeholder="What are you good at? What do you usually need help with?"
            multiline
            maxLength={600}
            hint={`${bio.length}/600`}
          />

          <Button label="Continue" onPress={handleSubmit} loading={saving} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: spacing.xl, gap: spacing.xxl },
  header: { gap: spacing.sm },
  avatarPicker: { alignSelf: 'center' },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lime,
    borderWidth: 3,
    borderColor: colors.background,
  },
  form: { gap: spacing.lg },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  locationText: { flex: 1, gap: 2 },
  locationHint: { marginTop: spacing.sm },
});
