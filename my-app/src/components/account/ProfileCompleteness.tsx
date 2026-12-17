import { useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Appear, PressableScale } from '@/components/motion';
import { Icon, Text, type IconName } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { useAuthStore } from '@/store/authStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

type Step = {
  key: string;
  label: string;
  /** Why it matters, in the member's terms. */
  why: string;
  icon: IconName;
  done: boolean;
  href: string;
};

/**
 * How complete the member's profile is, and the one thing to do next.
 *
 * Every step is something that measurably changes whether people trust the
 * account — a photo and a verified ID are what clients look at before hiring.
 * It disappears once everything is done, so it never nags a finished profile.
 */
export function ProfileCompleteness({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const profile = useAuthStore((state) => state.profile);
  const progress = useSharedValue(0);

  const steps: Step[] = useMemo(
    () => [
      {
        key: 'photo',
        label: 'Add a profile photo',
        why: 'People hire faces they can recognise.',
        icon: 'camera-outline',
        done: Boolean(profile?.avatar_url),
        href: '/settings/account',
      },
      {
        key: 'phone',
        label: 'Add your phone number',
        why: 'Only shared with people you work with.',
        icon: 'call-outline',
        done: Boolean(profile?.phone),
        href: '/settings/account',
      },
      {
        key: 'bio',
        label: 'Write a short bio',
        why: 'A line about you gets more replies.',
        icon: 'create-outline',
        done: Boolean(profile?.bio && profile.bio.trim().length >= 20),
        href: '/settings/account',
      },
      {
        key: 'location',
        label: 'Set your area',
        why: 'So we can show you errands nearby.',
        icon: 'location-outline',
        done: Boolean(profile?.city || profile?.latitude != null),
        href: '/settings/account',
      },
      {
        key: 'verified',
        label: profile?.verification_status === 'pending' ? 'ID check in review' : 'Verify your ID',
        why: 'Verified accounts win more work.',
        icon: 'shield-checkmark-outline',
        // Pending counts: the member has done their part.
        done: profile?.verification_status === 'verified' || profile?.verification_status === 'pending',
        href: '/settings/verification',
      },
    ],
    [profile],
  );

  const completed = steps.filter((step) => step.done).length;
  const ratio = completed / steps.length;
  const next = steps.find((step) => !step.done);

  useEffect(() => {
    progress.value = withTiming(ratio, { duration: 800, easing: Easing.out(Easing.cubic) });
  }, [ratio, progress]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  if (!profile || !next) return null;

  return (
    <Appear style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <Text variant="bodyStrong">Your profile is {Math.round(ratio * 100)}% complete</Text>
          <Text variant="micro" tone="muted">
            {steps.length - completed} step{steps.length - completed === 1 ? '' : 's'} to go
          </Text>
        </View>
        <Text variant="heading" tone="accent">
          {completed}/{steps.length}
        </Text>
      </View>

      <View style={styles.track}>
        <Animated.View style={[styles.fill, fillStyle]} />
      </View>

      {compact ? (
        <PressableScale onPress={() => router.push(next.href as never)} style={styles.next} accessibilityRole="button">
          <View style={styles.stepIcon}>
            <Icon name={next.icon} size={16} color={colors.accent} />
          </View>
          <View style={styles.flex}>
            <Text variant="captionStrong">{next.label}</Text>
            <Text variant="micro" tone="muted">
              {next.why}
            </Text>
          </View>
          <Icon name="chevron-forward" size={16} color={colors.textMuted} />
        </PressableScale>
      ) : (
        <View style={styles.steps}>
          {steps.map((step) => (
            <PressableScale
              key={step.key}
              onPress={() => router.push(step.href as never)}
              disabled={step.done}
              style={styles.step}
              accessibilityRole="button"
              accessibilityState={{ checked: step.done }}
            >
              <Icon
                name={step.done ? 'checkmark-circle' : 'ellipse-outline'}
                size={18}
                color={step.done ? colors.success : colors.textMuted}
              />
              <Text variant="caption" tone={step.done ? 'muted' : 'primary'} style={[styles.flex, step.done && styles.doneText]}>
                {step.label}
              </Text>
              {!step.done ? <Icon name="chevron-forward" size={14} color={colors.textMuted} /> : null}
            </PressableScale>
          ))}
        </View>
      )}
    </Appear>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    flex: { flex: 1, gap: 2 },
    track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceSunken, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 4, backgroundColor: colors.lime },
    next: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.surfaceRaised,
    },
    stepIcon: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
    steps: { gap: spacing.xs },
    step: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
    doneText: { textDecorationLine: 'line-through' },
  });
