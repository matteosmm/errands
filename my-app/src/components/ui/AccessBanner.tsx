import { useRouter } from 'expo-router';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Appear, PressableScale } from '@/components/motion';
import { radii, spacing } from '@/constants/theme';
import { useAccessStatus, useTrialDaysLeft } from '@/hooks/useSubscription';
import { useIsWorker } from '@/store/authStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatPlanPrice } from '@/utils/format';

import { Icon } from './Icon';
import { Text } from './Text';

/**
 * Job Seeker Pass countdown and lapsed-pass prompt.
 *
 * Only people looking for work pay, so only they are ever nudged: with
 * `audience="workers"` (the home screen) it stays hidden for anyone without a
 * worker profile — someone who only posts errands or sells never sees a
 * payment prompt. On screens that are about finding work it shows to all.
 *
 * Silent while there is plenty of trial left — a banner shown every day for two
 * weeks is just furniture. It appears in the last few days, and stays until
 * resolved once the pass has actually lapsed.
 */
export function AccessBanner({
  audience = 'everyone',
  style,
}: {
  audience?: 'everyone' | 'workers';
  style?: StyleProp<ViewStyle>;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const isWorker = useIsWorker();

  const { data } = useAccessStatus();
  const daysLeft = useTrialDaysLeft();

  if (!data) return null;
  if (audience === 'workers' && !isWorker) return null;

  const lapsed = !data.has_access;
  const endingSoon = daysLeft != null && daysLeft <= 3;

  if (!lapsed && !endingSoon) return null;

  const price = formatPlanPrice(data.plan);
  const tint = lapsed ? colors.danger : colors.warning;

  return (
    <Appear from="scale" style={style}>
      <PressableScale
        onPress={() => router.push('/subscription')}
        style={[styles.banner, lapsed && styles.lapsed]}
        accessibilityRole="button"
        accessibilityLabel="Open the Job Seeker Pass"
      >
        <View style={[styles.icon, { backgroundColor: lapsed ? 'rgba(255, 92, 92, 0.16)' : 'rgba(245, 165, 36, 0.18)' }]}>
          <Icon name={lapsed ? 'briefcase-outline' : 'time-outline'} size={18} color={tint} />
        </View>

        <View style={styles.text}>
          <Text variant="captionStrong" style={{ color: tint }}>
            {lapsed
              ? 'Your free trial for applying is over'
              : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left of free applying`}
          </Text>
          <Text variant="micro" tone="muted">
            {lapsed
              ? `Get the Job Seeker Pass — ${price} — to keep applying for work.`
              : `Then ${price} to apply for work. Posting and selling are always free.`}
          </Text>
        </View>

        <Icon name="chevron-forward" size={16} color={colors.textMuted} />
      </PressableScale>
    </Appear>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      paddingRight: spacing.lg,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: 'rgba(245, 165, 36, 0.35)',
      backgroundColor: colors.surface,
    },
    lapsed: { borderColor: 'rgba(255, 92, 92, 0.35)' },
    icon: {
      width: 38,
      height: 38,
      borderRadius: radii.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    text: { flex: 1, gap: 2 },
  });
