import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Appear, PressableScale } from '@/components/motion';
import { Button, Icon, Text, type IconName } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { useSkills } from '@/hooks/queries';
import { useAuthStore } from '@/store/authStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * "Get alerts for jobs near you" — shown until the member has what job alerts
 * need: at least one skill and an area. The server only alerts people who
 * have the posted job's category as a skill and live within their travel
 * radius of it (patch 012), so without these two nothing can reach them.
 *
 * Disappears once both are set, so it never nags a finished profile.
 */
export function JobAlertsCard() {
  const router = useRouter();
  const { colors, elevation } = useTheme();
  const styles = useThemedStyles(createStyles);
  const profile = useAuthStore((state) => state.profile);
  const skillsQuery = useSkills(profile?.id);

  if (!profile || skillsQuery.isPending || skillsQuery.isError) return null;

  const hasSkills = (skillsQuery.data?.length ?? 0) > 0;
  const hasArea = profile.latitude != null || Boolean(profile.city?.trim());
  const alertsOff = profile.job_alerts === false;

  if (hasSkills && hasArea && !alertsOff) return null;

  const steps: { label: string; done: boolean; icon: IconName }[] = [
    { label: 'Choose your skills', done: hasSkills, icon: 'construct-outline' },
    { label: 'Set your area', done: hasArea, icon: 'location-outline' },
  ];

  return (
    <Appear from="scale">
      <View style={[styles.card, elevation.card]}>
        <View style={styles.header}>
          <RingingBell color={colors.accent} background={colors.limeSoft} />
          <View style={styles.flex}>
            <Text variant="bodyStrong">{alertsOff ? 'Job alerts are off' : 'Get alerts for jobs near you'}</Text>
            <Text variant="caption" tone="secondary">
              {alertsOff
                ? 'Turn them back on to hear about matching work nearby.'
                : 'We’ll notify you the moment work matching your skills is posted nearby.'}
            </Text>
          </View>
        </View>

        {!alertsOff ? (
          <View style={styles.steps}>
            {steps.map((step) => (
              <PressableScale
                key={step.label}
                onPress={() => router.push('/worker/setup')}
                disabled={step.done}
                style={[styles.step, step.done && styles.stepDone]}
                accessibilityRole="button"
                accessibilityState={{ checked: step.done }}
              >
                <Icon
                  name={step.done ? 'checkmark-circle' : step.icon}
                  size={16}
                  color={step.done ? colors.success : colors.textSecondary}
                />
                <Text variant="captionStrong" tone={step.done ? 'muted' : 'primary'}>
                  {step.label}
                </Text>
              </PressableScale>
            ))}
          </View>
        ) : null}

        <Button
          label={alertsOff ? 'Turn job alerts on' : 'Set up job alerts'}
          icon="notifications-outline"
          size="sm"
          onPress={() => router.push(alertsOff ? '/settings/notifications' : '/worker/setup')}
        />
      </View>
    </Appear>
  );
}

/** A bell that rings now and then — enough to catch the eye, then still. */
function RingingBell({ color, background }: { color: string; background: string }) {
  const reduceMotion = useReducedMotion();
  const tilt = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    const swing = (to: number) => withTiming(to, { duration: 90 });
    tilt.value = withRepeat(
      withDelay(2600, withSequence(swing(14), swing(-12), swing(9), swing(-6), swing(3), swing(0))),
      -1,
      false,
    );
    return () => cancelAnimation(tilt);
  }, [reduceMotion, tilt]);

  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${tilt.value}deg` }] }));

  return (
    <View style={[bellStyles.circle, { backgroundColor: background }]}>
      <Animated.View style={style}>
        <Icon name="notifications" size={20} color={color} />
      </Animated.View>
    </View>
  );
}

const bellStyles = StyleSheet.create({
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      gap: spacing.lg,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    flex: { flex: 1, gap: 2 },
    steps: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    step: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    stepDone: { opacity: 0.75 },
  });
