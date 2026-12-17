import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ApplicationStatusBadge,
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  Rating,
  Text,
  VerificationBadge,
} from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useAcceptApplication, useApplicationsForErrand, useErrand } from '@/hooks/queries';
import { applicationsApi } from '@/lib/api/applications';
import { chatApi } from '@/lib/api/chat';
import { useUIStore } from '@/store/uiStore';
import { confirmAction } from '@/utils/confirm';
import { formatMoney, formatRelativeTime } from '@/utils/format';
import { workerRating } from '@/utils/rating';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * Client-side view of everyone who applied. Accepting is deliberately behind a
 * confirmation: it rejects every other applicant in the same transaction.
 */
export default function ApplicantsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/profile');
  const insets = useSafeAreaInsets();
  const showError = useUIStore((state) => state.showError);

  const errandQuery = useErrand(id);
  const applicationsQuery = useApplicationsForErrand(id);
  const accept = useAcceptApplication();

  const [openingChatFor, setOpeningChatFor] = useState<string | null>(null);
  const [openingCvFor, setOpeningCvFor] = useState<string | null>(null);

  // CVs are private: each opens through a ten-minute signed link.
  const openCv = async (applicationId: string, cvPath: string) => {
    setOpeningCvFor(applicationId);
    try {
      const url = await applicationsApi.cvLink(cvPath);
      if (Platform.OS === 'web') window.open(url, '_blank', 'noopener');
      else await Linking.openURL(url);
    } catch (error) {
      showError(error, 'Could not open that CV.');
    } finally {
      setOpeningCvFor(null);
    }
  };

  const errand = errandQuery.data;
  const applications = applicationsQuery.data ?? [];
  const pending = applications.filter((application) => application.status === 'pending');
  const decided = applications.filter((application) => application.status !== 'pending');
  const alreadyChosen = applications.some((application) => application.status === 'accepted');

  // confirmAction, not Alert.alert: the latter is a silent no-op on the web,
  // so "Choose" did nothing there.
  const confirmAccept = async (applicationId: string, name: string) => {
    const ok = await confirmAction({
      title: `Choose ${name}?`,
      message: 'Every other pending application for this errand will be closed and the job will start.',
      confirmLabel: 'Choose worker',
    });
    if (ok) accept.mutate(applicationId);
  };

  const openChat = async (workerId: string) => {
    if (!id) return;
    setOpeningChatFor(workerId);
    try {
      const conversationId = await chatApi.getOrCreate(id, workerId);
      router.push(`/messages/${conversationId}`);
    } catch (error) {
      showError(error, 'Could not open the conversation.');
    } finally {
      setOpeningChatFor(null);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="heading">Applicants</Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {errand?.title ?? 'Loading…'}
          </Text>
        </View>
      </View>

      {applicationsQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : applicationsQuery.isError ? (
        <ErrorState
          error={applicationsQuery.error}
          onRetry={() => void applicationsQuery.refetch()}
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={applicationsQuery.isRefetching}
              onRefresh={() => void applicationsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
        >
          {applications.length === 0 ? (
            <EmptyState
              icon="people-outline"
              title="No applications yet"
              message="Share your errand or widen the budget to attract more workers."
            />
          ) : null}

          {pending.length > 0 ? (
            <View style={styles.group}>
              <Text variant="subheading">Pending ({pending.length})</Text>
              {pending.map((application) => (
                <Card key={application.id}>
                  <Pressable
                    onPress={() => router.push(`/workers/${application.worker_id}`)}
                    style={styles.workerRow}
                    accessibilityRole="button"
                  >
                    <Avatar
                      uri={application.worker?.avatar_url}
                      name={application.worker?.full_name}
                      size={50}
                      verified={application.worker?.verification_status === 'verified'}
                    />
                    <View style={styles.flex}>
                      <Text variant="bodyStrong">
                        {application.worker?.full_name ?? 'Errands worker'}
                      </Text>
                      {(() => {
                        const rating = workerRating(application.worker, application.worker_profile);
                        return <Rating value={rating.value} count={rating.count} label="as a worker" compact />;
                      })()}
                      <Text variant="micro" tone="muted">
                        {application.worker?.jobs_completed ?? 0} jobs completed ·{' '}
                        {formatRelativeTime(application.created_at)}
                      </Text>
                    </View>
                    <View style={styles.quote}>
                      <Text variant="subheading" tone="accent">
                        {formatMoney(application.proposed_price, application.currency)}
                      </Text>
                      <VerificationBadge
                        status={application.worker?.verification_status ?? 'unverified'}
                      />
                    </View>
                  </Pressable>

                  {application.message ? (
                    <Text variant="body" tone="secondary" style={styles.message}>
                      {application.message}
                    </Text>
                  ) : null}

                  {/* Professional jobs: what they bring (patch 013). */}
                  {application.qualifications || application.years_experience != null || application.cv_path ? (
                    <View style={styles.credentials}>
                      {application.qualifications ? (
                        <View style={styles.credentialRow}>
                          <Icon name="school-outline" size={16} color={colors.accent} />
                          <Text variant="caption" style={styles.flex}>
                            {application.qualifications}
                          </Text>
                        </View>
                      ) : null}
                      {application.years_experience != null ? (
                        <View style={styles.credentialRow}>
                          <Icon name="time-outline" size={16} color={colors.accent} />
                          <Text variant="caption" style={styles.flex}>
                            {application.years_experience} year{application.years_experience === 1 ? '' : 's'} of experience
                          </Text>
                        </View>
                      ) : null}
                      {application.cv_path ? (
                        <Button
                          label={`View CV${application.cv_file_name ? ` · ${application.cv_file_name}` : ''}`}
                          variant="outline"
                          size="sm"
                          icon="document-text-outline"
                          loading={openingCvFor === application.id}
                          onPress={() => void openCv(application.id, application.cv_path as string)}
                        />
                      ) : null}
                    </View>
                  ) : null}

                  <View style={styles.actions}>
                    <Button
                      label="Message"
                      variant="secondary"
                      size="sm"
                      icon="chatbubble-outline"
                      style={styles.flex}
                      loading={openingChatFor === application.worker_id}
                      onPress={() => void openChat(application.worker_id)}
                    />
                    <Button
                      label={alreadyChosen ? 'Worker chosen' : 'Choose'}
                      size="sm"
                      style={styles.flex}
                      disabled={alreadyChosen}
                      loading={accept.isPending && accept.variables === application.id}
                      onPress={() =>
                        void confirmAccept(
                          application.id,
                          application.worker?.full_name ?? 'this worker',
                        )
                      }
                    />
                  </View>
                </Card>
              ))}
            </View>
          ) : null}

          {decided.length > 0 ? (
            <View style={styles.group}>
              <Text variant="subheading">Decided</Text>
              {decided.map((application) => (
                <Card key={application.id}>
                  <View style={styles.workerRow}>
                    <Avatar
                      uri={application.worker?.avatar_url}
                      name={application.worker?.full_name}
                      size={40}
                    />
                    <View style={styles.flex}>
                      <Text variant="body" numberOfLines={1}>
                        {application.worker?.full_name ?? 'Errands worker'}
                      </Text>
                      <Text variant="micro" tone="muted">
                        {formatMoney(application.proposed_price, application.currency)}
                      </Text>
                    </View>
                    <ApplicationStatusBadge status={application.status} />
                  </View>
                </Card>
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}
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
  padded: { paddingHorizontal: layout.screenPadding },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
  group: { gap: spacing.md },
  workerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  quote: { alignItems: 'flex-end', gap: spacing.xs },
  message: { marginTop: spacing.md },
  credentials: { gap: spacing.sm, marginTop: spacing.md },
  credentialRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  flex: { flex: 1 },
});
