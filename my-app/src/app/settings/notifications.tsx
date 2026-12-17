import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, Text } from '@/components/ui';
import { SettingsGroup, SettingsToggle } from '@/components/ui/SettingsRow';
import { layout, radii, spacing } from '@/constants/theme';
import { usePreferences } from '@/hooks/usePreferences';
import { profilesApi } from '@/lib/api/profiles';
import { notificationService } from '@/lib/notifications';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export default function NotificationSettingsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();
  const { preferences, update } = usePreferences();
  const showToast = useUIStore((state) => state.showToast);

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const pushToken = useAuthStore((state) => state.pushToken);
  const profile = useAuthStore((state) => state.profile);
  const setProfile = useAuthStore((state) => state.setProfile);
  const showError = useUIStore((state) => state.showError);

  // Stored on the account, not the device: the server decides who to alert.
  const jobAlerts = profile?.job_alerts !== false;
  const setJobAlerts = async (on: boolean) => {
    if (!userId || !profile) return;
    setProfile({ ...profile, job_alerts: on });
    try {
      setProfile(await profilesApi.updateProfile(userId, { job_alerts: on }));
    } catch (error) {
      setProfile(profile);
      showError(error, 'Could not change job alerts.');
    }
  };

  const enablePush = async () => {
    if (!userId) return;
    const token = await notificationService.register(userId);
    showToast(
      token
        ? 'Push notifications enabled.'
        : 'Push notifications need a development build and notification permission.',
      token ? 'success' : 'info',
      4500,
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Notifications</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {!pushToken ? (
          <Pressable onPress={() => void enablePush()} style={styles.notice} accessibilityRole="button">
            <Icon name="notifications-off-outline" size={18} color={colors.warning} />
            <View style={styles.flex}>
              <Text variant="captionStrong" style={{ color: colors.warning }}>
                Push notifications are off
              </Text>
              <Text variant="micro" tone="muted">
                Tap to turn them on for this device.
              </Text>
            </View>
          </Pressable>
        ) : null}

        <SettingsGroup>
          <SettingsToggle
            icon="briefcase-outline"
            label="Jobs near you"
            hint="New work matching your skills, within your travel distance"
            value={jobAlerts}
            onValueChange={(value) => void setJobAlerts(value)}
          />
          <SettingsToggle
            icon="person-add-outline"
            label="Applications"
            hint="Someone applies to your errand, or you are chosen"
            value={preferences.pushApplications}
            onValueChange={(value) => void update('pushApplications', value)}
          />
          <SettingsToggle
            icon="chatbubble-outline"
            label="Messages"
            hint="New chat messages"
            value={preferences.pushMessages}
            onValueChange={(value) => void update('pushMessages', value)}
          />
          <SettingsToggle
            icon="flash-outline"
            label="Job updates"
            hint="Work started, completed or confirmed"
            value={preferences.pushJobUpdates}
            onValueChange={(value) => void update('pushJobUpdates', value)}
          />
          <SettingsToggle
            icon="megaphone-outline"
            label="Tips and offers"
            hint="Occasional product news"
            value={preferences.pushMarketing}
            onValueChange={(value) => void update('pushMarketing', value)}
          />
        </SettingsGroup>

        <Text variant="caption" tone="muted">
          Turning a category off stops the alert on this device. You will still see it in the app's
          notification list.
        </Text>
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
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.lg },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: 'rgba(245, 165, 36, 0.14)',
  },
  flex: { flex: 1, gap: 2 },
});
