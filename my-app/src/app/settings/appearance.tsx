import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors, type ThemeMode } from '@/theme';

const OPTIONS: { value: ThemeMode; label: string; hint: string; icon: IconName }[] = [
  { value: 'light', label: 'Light', hint: 'The default look', icon: 'sunny-outline' },
  { value: 'dark', label: 'Dark', hint: 'Bright accents on near-black', icon: 'moon-outline' },
  {
    value: 'system',
    label: 'Match my phone',
    hint: 'Follows your Android or iOS display setting',
    icon: 'phone-portrait-outline',
  },
];

export default function AppearanceScreen() {
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();
  const { colors, mode, scheme, setMode } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Appearance</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text variant="body" tone="secondary">
          Choose how Errands looks. The map stays light in both, because road
          names are easier to read on a pale basemap outdoors.
        </Text>

        <View style={styles.group}>
          {OPTIONS.map((option, index) => {
            const selected = mode === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setMode(option.value)}
                style={({ pressed }) => [
                  styles.row,
                  index < OPTIONS.length - 1 && styles.rowBorder,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
              >
                <View style={styles.rowIcon}>
                  <Icon name={option.icon} size={18} color={colors.accent} />
                </View>

                <View style={styles.rowText}>
                  <Text variant="body">{option.label}</Text>
                  <Text variant="micro" tone="muted">
                    {option.value === 'system'
                      ? `${option.hint} — currently ${scheme}`
                      : option.hint}
                  </Text>
                </View>

                <View style={[styles.radio, selected && styles.radioSelected]}>
                  {selected ? <View style={styles.radioDot} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        {/* A live sample, so the choice is visible without leaving the screen. */}
        <View style={styles.preview}>
          <Text variant="captionStrong" tone="secondary">
            Preview
          </Text>
          <View style={styles.previewCard}>
            <View style={styles.previewRow}>
              <View style={styles.previewAvatar} />
              <View style={styles.flex}>
                <Text variant="bodyStrong">Deliver a parcel to Kabulonga</Text>
                <Text variant="caption" tone="muted">
                  Olympia Park · 1.2 km away
                </Text>
              </View>
              <Text variant="subheading" tone="accent">
                K120
              </Text>
            </View>
          </View>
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
    content: {
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.huge,
      gap: spacing.xl,
    },
    group: {
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
    rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
    pressed: { backgroundColor: colors.surfaceRaised },
    rowIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
    rowText: { flex: 1, gap: 2 },
    radio: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 2,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioSelected: { borderColor: colors.lime },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.lime },

    preview: { gap: spacing.md },
    previewCard: {
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    previewAvatar: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    flex: { flex: 1, gap: 2 },
  });
