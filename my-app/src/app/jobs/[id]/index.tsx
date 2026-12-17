import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PaymentSheet } from '@/components/forms/PaymentSheet';
import {
  Avatar,
  Button,
  Card,
  Icon,
  JOB_STATUS_META,
  JobStatusBadge,
  Rating,
  Text,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useJob, useJobTimeline, useTransitionJob } from '@/hooks/queries';
import { chatApi } from '@/lib/api/chat';
import { nextActionsFor } from '@/lib/api/jobs';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import type { JobStatus } from '@/types/database';
import { confirmAction } from '@/utils/confirm';
import { formatDateTime, formatMoney } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/** Copy for each action a participant can take, keyed by target status. */
const ACTION_LABELS: Partial<Record<JobStatus, { label: string; confirm?: string }>> = {
  accepted: { label: 'Accept this job' },
  in_progress: { label: 'Start work' },
  completed: { label: 'Mark as completed', confirm: 'Tell the client the work is done?' },
  confirmed: {
    label: 'Confirm completion',
    confirm: 'Confirm the work is done? This closes the job and lets you both rate each other.',
  },
  cancelled: { label: 'Cancel job', confirm: 'Cancel this job? This cannot be undone.' },
};

const LIFECYCLE: JobStatus[] = ['worker_selected', 'accepted', 'in_progress', 'completed', 'confirmed', 'rated'];

export default function JobDetailScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/jobs');
  const insets = useSafeAreaInsets();
  const showError = useUIStore((state) => state.showError);

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const jobQuery = useJob(id);
  const timelineQuery = useJobTimeline(id);
  const transition = useTransitionJob();

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);

  const job = jobQuery.data;

  if (jobQuery.isPending) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text tone="secondary">Loading job…</Text>
      </View>
    );
  }

  if (jobQuery.isError || !job) {
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
        <Text variant="heading" center>
          Job unavailable
        </Text>
        <Button label="Go back" variant="secondary" fullWidth={false} onPress={() => goBack()} />
      </View>
    );
  }

  const isClient = job.client_id === userId;
  const viewerRole = isClient ? 'client' : 'worker';
  const counterparty = isClient ? job.worker : job.client;
  const actions = nextActionsFor(job.status, viewerRole);
  const currentStage = LIFECYCLE.indexOf(job.status);

  // confirmAction, not Alert.alert: Alert is a silent no-op on the web, so
  // "Mark complete", "Confirm" and "Cancel" never happened in the browser.
  const runTransition = async (to: JobStatus) => {
    const meta = ACTION_LABELS[to];
    if (meta?.confirm) {
      const ok = await confirmAction({
        title: meta.label,
        message: meta.confirm,
        confirmLabel: meta.label,
        destructive: to === 'cancelled',
      });
      if (!ok) return;
    }
    transition.mutate({ jobId: job.id, to });
  };

  const openChat = async () => {
    if (!counterparty) return;
    setOpeningChat(true);
    try {
      const conversationId = await chatApi.getOrCreate(job.errand_id, counterparty.id);
      router.push(`/messages/${conversationId}`);
    } catch (error) {
      showError(error, 'Could not open the conversation.');
    } finally {
      setOpeningChat(false);
    }
  };

  const canRate = (job.status === 'confirmed' || job.status === 'rated') && !job.my_rating;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text variant="heading" style={styles.flex} numberOfLines={1}>
            {job.errand?.title ?? 'Job'}
          </Text>
          <JobStatusBadge status={job.status} />
        </View>

        {/* ---------------------------------------------------------------- */}
        {/* Lifecycle tracker                                                 */}
        {/* ---------------------------------------------------------------- */}
        <Card>
          <Text variant="captionStrong" tone="secondary">
            Progress
          </Text>
          <View style={styles.tracker}>
            {LIFECYCLE.map((stage, index) => {
              const done = currentStage >= index && currentStage !== -1;
              return (
                <View key={stage} style={styles.trackerStep}>
                  <View style={[styles.trackerDot, done && styles.trackerDotDone]}>
                    {done ? <Icon name="checkmark" size={11} color={colors.textInverse} /> : null}
                  </View>
                  {index < LIFECYCLE.length - 1 ? (
                    <View style={[styles.trackerLine, currentStage > index && styles.trackerLineDone]} />
                  ) : null}
                </View>
              );
            })}
          </View>
          <Text variant="caption" tone="muted">
            {JOB_STATUS_META[job.status].label}
          </Text>
        </Card>

        {/* ---------------------------------------------------------------- */}
        {/* Counterparty                                                      */}
        {/* ---------------------------------------------------------------- */}
        <Card onPress={() => counterparty && router.push(`/workers/${counterparty.id}`)}>
          <View style={styles.partyRow}>
            <Avatar
              uri={counterparty?.avatar_url}
              name={counterparty?.full_name}
              size={50}
              verified={counterparty?.verification_status === 'verified'}
            />
            <View style={styles.flex}>
              <Text variant="captionStrong" tone="secondary">
                {isClient ? 'Worker' : 'Client'}
              </Text>
              <Text variant="bodyStrong">{counterparty?.full_name ?? 'Errands user'}</Text>
              <Rating
                value={counterparty?.rating_avg ?? 0}
                count={counterparty?.rating_count ?? 0}
                compact
              />
            </View>
            <Text variant="heading" tone="accent">
              {formatMoney(job.agreed_price, job.currency)}
            </Text>
          </View>
        </Card>

        {/* ---------------------------------------------------------------- */}
        {/* Timeline                                                          */}
        {/* ---------------------------------------------------------------- */}
        <View style={styles.section}>
          <Text variant="subheading">Timeline</Text>
          <Card>
            {(timelineQuery.data ?? []).length === 0 ? (
              <Text variant="caption" tone="muted">
                Nothing has happened yet.
              </Text>
            ) : (
              (timelineQuery.data ?? []).map((event, index, all) => (
                <View
                  key={event.id}
                  style={[styles.event, index < all.length - 1 && styles.eventBorder]}
                >
                  <View style={styles.eventDot} />
                  <View style={styles.flex}>
                    <Text variant="caption">
                      {JOB_STATUS_META[event.to_status]?.label ?? event.to_status}
                    </Text>
                    <Text variant="micro" tone="muted">
                      {formatDateTime(event.created_at)}
                      {event.note ? ` · ${event.note}` : ''}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </Card>
        </View>

        {/* ---------------------------------------------------------------- */}
        {/* Payment (client only, once work is done)                          */}
        {/* ---------------------------------------------------------------- */}
        {isClient && (job.status === 'completed' || job.status === 'confirmed' || job.status === 'rated') ? (
          <Button
            label="Pay for this job"
            variant="secondary"
            icon="card-outline"
            onPress={() => setPaymentOpen(true)}
          />
        ) : null}

        {canRate ? (
          <Button
            label={`Rate the ${isClient ? 'worker' : 'client'}`}
            icon="star-outline"
            onPress={() => router.push(`/jobs/${job.id}/rate`)}
          />
        ) : null}

        {job.my_rating ? (
          <Card>
            <Text variant="captionStrong" tone="secondary">
              Your rating
            </Text>
            <Rating value={job.my_rating.stars} showValue={false} size={18} />
            {job.my_rating.review ? (
              <Text variant="caption" tone="secondary" style={styles.reviewText}>
                “{job.my_rating.review}”
              </Text>
            ) : null}
          </Card>
        ) : null}
      </ScrollView>

      {/* ------------------------------------------------------------------ */}
      {/* Actions                                                             */}
      {/* ------------------------------------------------------------------ */}
      <View style={[styles.actionBar, { paddingBottom: insets.bottom + spacing.lg }]}>
        <Button
          label="Message"
          variant="secondary"
          icon="chatbubble-outline"
          style={styles.flex}
          loading={openingChat}
          onPress={() => void openChat()}
        />

        {actions
          .filter((action) => action !== 'cancelled')
          .slice(0, 1)
          .map((action) => (
            <Button
              key={action}
              label={ACTION_LABELS[action]?.label ?? action}
              style={styles.flex}
              loading={transition.isPending}
              onPress={() => void runTransition(action)}
            />
          ))}

        {actions.length === 0 ? (
          <Button
            label="Done"
            variant="outline"
            style={styles.flex}
            disabled
            onPress={() => undefined}
          />
        ) : null}
      </View>

      <PaymentSheet
        visible={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        jobId={job.id}
        amount={Number(job.agreed_price ?? 0)}
        currency={job.currency}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: 120, gap: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingBottom: spacing.md },
  flex: { flex: 1 },
  section: { gap: spacing.md },

  tracker: { flexDirection: 'row', alignItems: 'center', marginVertical: spacing.md },
  trackerStep: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  trackerDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  trackerDotDone: { backgroundColor: colors.lime, borderColor: colors.lime },
  trackerLine: { flex: 1, height: 2, backgroundColor: colors.surfaceRaised },
  trackerLineDone: { backgroundColor: colors.lime },

  partyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },

  event: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  eventBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  eventDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.lime },

  reviewText: { marginTop: spacing.sm },

  actionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
  },
});
