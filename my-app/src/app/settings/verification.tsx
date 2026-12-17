import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Button, Card, Chip, ChipGroup, Icon, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useImagePicker } from '@/hooks/useImagePicker';
import { profilesApi } from '@/lib/api/profiles';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const DOCUMENT_TYPES = [
  { value: 'nrc', label: 'NRC' },
  { value: 'passport', label: 'Passport' },
  { value: 'drivers_licence', label: "Driver's licence" },
];

/**
 * Users submit documents; only an administrator can grant the badge. The
 * database enforces that — `verification_status` is not writable by the user.
 */
export default function VerificationScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();
  const { pickFromLibrary, takePhoto, isPicking } = useImagePicker();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const profile = useAuthStore((state) => state.profile);
  const refreshProfile = useAuthStore((state) => state.refreshProfile);

  const [documentType, setDocumentType] = useState('nrc');
  const [documentUri, setDocumentUri] = useState<string | null>(null);
  const [selfieUri, setSelfieUri] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const status = profile?.verification_status ?? 'unverified';

  const handleSubmit = async () => {
    if (!profile?.id || !documentUri) return;

    setSubmitting(true);
    try {
      await profilesApi.requestVerification(
        profile.id,
        documentType,
        documentUri,
        selfieUri ?? undefined,
      );
      await refreshProfile();
      showToast('Verification submitted. We will review it within a few days.', 'success', 5000);
      goBack();
    } catch (error) {
      showError(error, 'Could not submit your verification.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Verification</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card>
          <View style={styles.statusRow}>
            <Icon
              name={status === 'verified' ? 'shield-checkmark' : 'shield-outline'}
              size={26}
              color={status === 'verified' ? colors.success : colors.textMuted}
            />
            <View style={styles.flex}>
              <Text variant="bodyStrong">Current status</Text>
              <Text variant="caption" tone="muted">
                {status === 'verified'
                  ? 'Your account is verified.'
                  : status === 'pending'
                    ? 'We are reviewing your documents.'
                    : status === 'rejected'
                      ? 'Your last request was not approved. You can submit again.'
                      : 'Not verified yet.'}
              </Text>
            </View>
            <Badge
              label={status}
              tone={
                status === 'verified'
                  ? 'success'
                  : status === 'pending'
                    ? 'warning'
                    : status === 'rejected'
                      ? 'danger'
                      : 'neutral'
              }
            />
          </View>
        </Card>

        {status === 'verified' ? null : (
          <>
            <Text variant="body" tone="secondary">
              Verified accounts get noticeably more work. Upload a government ID and a selfie — our
              team checks them by hand.
            </Text>

            <View style={styles.group}>
              <Text variant="captionStrong" tone="secondary">
                Document type
              </Text>
              <ChipGroup scroll={false}>
                {DOCUMENT_TYPES.map((option) => (
                  <Chip
                    key={option.value}
                    label={option.label}
                    selected={documentType === option.value}
                    onPress={() => setDocumentType(option.value)}
                  />
                ))}
              </ChipGroup>
            </View>

            <View style={styles.uploads}>
              <UploadTile
                label="ID document"
                uri={documentUri}
                onPress={async () => {
                  const [uri] = await pickFromLibrary();
                  if (uri) setDocumentUri(uri);
                }}
              />
              <UploadTile
                label="Selfie"
                uri={selfieUri}
                onPress={async () => {
                  const [uri] = await takePhoto();
                  if (uri) setSelfieUri(uri);
                }}
              />
            </View>

            <View style={styles.privacyNote}>
              <Icon name="lock-closed-outline" size={16} color={colors.textMuted} />
              <Text variant="caption" tone="muted" style={styles.flex}>
                Documents are stored in a private bucket that only reviewers can open. They are never
                shown on your profile.
              </Text>
            </View>

            <Button
              label="Submit for review"
              disabled={!documentUri || isPicking}
              loading={submitting}
              onPress={() => void handleSubmit()}
            />
          </>
        )}
      </ScrollView>
    </View>
  );
}

function UploadTile({
  label,
  uri,
  onPress,
}: {
  label: string;
  uri: string | null;
  onPress: () => void | Promise<void>;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Pressable onPress={() => void onPress()} style={styles.tile} accessibilityRole="button">
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <>
          <Icon name="cloud-upload-outline" size={24} color={colors.lime} />
          <Text variant="micro" tone="muted">
            {label}
          </Text>
        </>
      )}
    </Pressable>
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
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.lg },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  group: { gap: spacing.md },
  uploads: { flexDirection: 'row', gap: spacing.md },
  tile: {
    flex: 1,
    aspectRatio: 1.3,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    overflow: 'hidden',
  },
  privacyNote: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  flex: { flex: 1, gap: 2 },
});
