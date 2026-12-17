import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radii, spacing } from '@/constants/theme';
import { useTheme, type ThemeColors } from '@/theme';
import type { ApplicationStatus, JobStatus, VerificationStatus } from '@/types/database';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

export type BadgeProps = {
  label: string;
  tone?: Tone;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
};

/**
 * Tone backgrounds are translucent tints of their own foreground, so they read
 * correctly against either a near-black or a white surface without needing a
 * second set of values.
 */
const tones = (colors: ThemeColors): Record<Tone, { bg: string; fg: string }> => ({
  neutral: { bg: colors.surfaceRaised, fg: colors.textSecondary },
  accent: { bg: colors.limeSoft, fg: colors.accent },
  success: { bg: 'rgba(52, 211, 153, 0.16)', fg: colors.success },
  warning: { bg: 'rgba(245, 165, 36, 0.18)', fg: colors.warning },
  danger: { bg: 'rgba(255, 92, 92, 0.16)', fg: colors.danger },
  info: { bg: 'rgba(79, 169, 245, 0.16)', fg: colors.info },
});

export function Badge({ label, tone = 'neutral', icon, style }: BadgeProps) {
  const { colors } = useTheme();
  const { bg, fg } = tones(colors)[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }, style]}>
      {icon ? <Icon name={icon} size={12} color={fg} /> : null}
      <Text variant="micro" style={{ color: fg }}>
        {label}
      </Text>
    </View>
  );
}

/** Human-readable label + tone for each point in the job lifecycle. */
export const JOB_STATUS_META: Record<JobStatus, { label: string; tone: Tone }> = {
  posted: { label: 'Open', tone: 'accent' },
  applications: { label: 'Receiving applications', tone: 'accent' },
  worker_selected: { label: 'Worker selected', tone: 'info' },
  accepted: { label: 'Accepted', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'warning' },
  completed: { label: 'Awaiting confirmation', tone: 'warning' },
  confirmed: { label: 'Completed', tone: 'success' },
  rated: { label: 'Closed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  expired: { label: 'Expired', tone: 'neutral' },
};

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const meta = JOB_STATUS_META[status];
  return <Badge label={meta.label} tone={meta.tone} />;
}

const APPLICATION_META: Record<ApplicationStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'warning' },
  accepted: { label: 'Accepted', tone: 'success' },
  rejected: { label: 'Not selected', tone: 'neutral' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};

export function ApplicationStatusBadge({ status }: { status: ApplicationStatus }) {
  const meta = APPLICATION_META[status];
  return <Badge label={meta.label} tone={meta.tone} />;
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  if (status === 'verified') {
    return <Badge label="Verified" tone="success" icon="shield-checkmark" />;
  }
  if (status === 'pending') return <Badge label="Verification pending" tone="warning" />;
  return null;
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
});
