import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale } from '@/components/motion';
import { Icon, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import type { MarketMode } from '@/store/marketModeStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const OPTIONS: { mode: MarketMode; icon: IconName; title: string; body: string; points: string[] }[] = [
  {
    mode: 'customer',
    icon: 'bag-handle',
    title: "I'm here to shop",
    body: 'Find stores and deals near you.',
    points: ['Browse stores on a map', 'Delivery to your door, or pick it up', 'Track your order live'],
  },
  {
    mode: 'business',
    icon: 'storefront',
    title: 'I run a business',
    body: 'Sell from your shop, stall or service.',
    points: ['Register your store or service', 'Take delivery and pickup orders', 'Share your location while delivering'],
  },
];

/**
 * First visit to Smart Market: which side are you on? Remembered afterwards,
 * and switchable from the header at any time.
 */
export function MarketModeChooser({ onChoose, onBack }: { onChoose: (mode: MarketMode) => void; onBack: () => void }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom + spacing.xl }]}>
      <Pressable onPress={onBack} hitSlop={12} accessibilityLabel="Back" style={styles.back}>
        <Icon name="chevron-back" size={24} color={colors.textPrimary} />
      </Pressable>

      <Appear from="fade" style={styles.intro}>
        <View style={styles.brand}>
          <Icon name="sparkles" size={16} color="#B7EC92" />
          <Text variant="captionStrong" style={{ color: '#C5E8B5', letterSpacing: 1 }}>
            SMART MARKET
          </Text>
        </View>
        <Text variant="title">How are you using Smart Market today?</Text>
        <Text variant="body" tone="secondary">
          You can switch at any time from the top of the screen.
        </Text>
      </Appear>

      <View style={styles.options}>
        {OPTIONS.map((option, index) => (
          <Appear key={option.mode} index={index} delay={120}>
            <PressableScale
              onPress={() => onChoose(option.mode)}
              haptic="light"
              style={[styles.option, option.mode === 'business' && styles.optionDark]}
              accessibilityRole="button"
              accessibilityLabel={option.title}
            >
              <View style={styles.optionHead}>
                <View style={[styles.optionIcon, option.mode === 'business' && styles.optionIconDark]}>
                  <Icon
                    name={option.icon}
                    size={24}
                    color={option.mode === 'business' ? '#10250B' : colors.textInverse}
                  />
                </View>
                <View style={styles.flex}>
                  <Text variant="subheading" style={option.mode === 'business' ? styles.light : undefined}>
                    {option.title}
                  </Text>
                  <Text variant="caption" style={option.mode === 'business' ? styles.lightMuted : undefined} tone="secondary">
                    {option.body}
                  </Text>
                </View>
                <Icon
                  name="arrow-forward"
                  size={20}
                  color={option.mode === 'business' ? '#FFFFFF' : colors.textPrimary}
                />
              </View>
              <View style={styles.points}>
                {option.points.map((point) => (
                  <View key={point} style={styles.point}>
                    <Icon
                      name="checkmark-circle"
                      size={15}
                      color={option.mode === 'business' ? '#B7EC92' : colors.accent}
                    />
                    <Text variant="caption" style={option.mode === 'business' ? styles.lightMuted : undefined}>
                      {point}
                    </Text>
                  </View>
                ))}
              </View>
            </PressableScale>
          </Appear>
        ))}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: layout.screenPadding, gap: spacing.xl },
    back: { alignSelf: 'flex-start' },
    flex: { flex: 1, gap: 2 },
    intro: { gap: spacing.sm },
    brand: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      borderRadius: radii.pill,
      backgroundColor: '#163D2B',
    },
    options: { gap: spacing.lg },
    option: {
      gap: spacing.lg,
      padding: spacing.xl,
      borderRadius: radii.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    optionDark: { backgroundColor: '#163D2B', borderColor: '#163D2B' },
    optionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    optionIcon: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    optionIconDark: { backgroundColor: '#B7EC92' },
    points: { gap: spacing.sm },
    point: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    light: { color: '#FFFFFF' },
    lightMuted: { color: '#D3E5DA' },
  });
