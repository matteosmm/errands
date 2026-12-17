import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, Text } from '@/components/ui';
import { SettingsGroup, SettingsLink, SettingsToggle } from '@/components/ui/SettingsRow';
import { layout, spacing } from '@/constants/theme';
import { usePreferences } from '@/hooks/usePreferences';
import { useLocationStore } from '@/store/locationStore';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const PERMISSION_LABEL = {
  granted: 'Allowed',
  denied: 'Blocked',
  undetermined: 'Not asked',
} as const;

export default function PrivacySettingsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();
  const { preferences, update } = usePreferences();

  const permission = useLocationStore((state) => state.permission);
  const location = useLocationStore((state) => state.location);
  const isManual = useLocationStore((state) => state.isManual);
  const requestPrecise = useLocationStore((state) => state.requestPrecise);
  const clearManual = useLocationStore((state) => state.clearManualLocation);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Privacy & location</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <SettingsGroup>
          <SettingsLink
            icon="navigate-outline"
            label="Location permission"
            hint={location.label}
            value={PERMISSION_LABEL[permission]}
            onPress={() => {
              if (permission === 'denied') void Linking.openSettings();
              else void requestPrecise();
            }}
          />
          {isManual ? (
            <SettingsLink
              icon="refresh-outline"
              label="Using a manual location"
              hint="Switch back to GPS"
              onPress={() => void clearManual()}
            />
          ) : null}
        </SettingsGroup>

        <Text variant="caption" tone="muted">
          Errands works without location access — you can pick your area by hand when posting an
          errand or searching.
        </Text>

        <SettingsGroup>
          <SettingsToggle
            icon="eye-outline"
            label="Show my profile in search"
            hint="Turn off to hide from worker discovery"
            value={preferences.showProfileInSearch}
            onValueChange={(value) => void update('showProfileInSearch', value)}
          />
          <SettingsToggle
            icon="location-outline"
            label="Share approximate location"
            hint="Lets nearby jobs and workers be matched to you"
            value={preferences.shareLocation}
            onValueChange={(value) => void update('shareLocation', value)}
          />
          <SettingsToggle
            icon="cellular-outline"
            label="Data saver"
            hint="Load fewer images on mobile data"
            value={preferences.dataSaver}
            onValueChange={(value) => void update('dataSaver', value)}
          />
        </SettingsGroup>

        <Text variant="caption" tone="muted">
          Your exact address is never shown publicly. Only the general area appears on an errand
          until you choose a worker.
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
});
