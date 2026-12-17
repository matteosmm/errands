import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Avatar,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  JobStatusBadge,
  ListSkeleton,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useActiveJobs, useCompletedJobs } from '@/hooks/queries';
import { useAuthStore } from '@/store/authStore';
import type { JobWithParties } from '@/types/models';
import { formatMoney, formatRelativeTime } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

type Tab = 'active' | 'completed';

export default function JobsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/profile');
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: Tab }>();

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const [tab, setTab] = useState<Tab>(params.tab === 'completed' ? 'completed' : 'active');

  const activeQuery = useActiveJobs();
  const completedQuery = useCompletedJobs();
  const query = tab === 'active' ? activeQuery : completedQuery;
  const jobs = query.data ?? [];

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text variant="heading">My jobs</Text>
        </View>

        <SegmentedControl<Tab>
          value={tab}
          onChange={setTab}
          segments={[
            { value: 'active', label: 'Active', badge: activeQuery.data?.length },
            { value: 'completed', label: 'Completed', badge: completedQuery.data?.length },
          ]}
        />
      </View>

      {query.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => void query.refetch()}
              tintColor={colors.lime}
            />
          }
        >
          {jobs.length === 0 ? (
            <EmptyState
              icon={tab === 'active' ? 'flash-outline' : 'checkmark-done-outline'}
              title={tab === 'active' ? 'No active jobs' : 'Nothing completed yet'}
              message={
                tab === 'active'
                  ? 'Apply for an errand or choose a worker to get a job started.'
                  : 'Finished jobs will show up here with their ratings.'
              }
              actionLabel="Find errands"
              onAction={() => router.push('/(tabs)/explore')}
            />
          ) : (
            jobs.map((job) => (
              <JobRow
                key={job.id}
                job={job}
                viewerId={userId}
                onPress={() => router.push(`/jobs/${job.id}`)}
              />
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

function JobRow({
  job,
  viewerId,
  onPress,
}: {
  job: JobWithParties;
  viewerId: string | null;
  onPress: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const isClient = job.client_id === viewerId;
  const counterparty = isClient ? job.worker : job.client;

  return (
    <Card onPress={onPress}>
      <View style={styles.jobRow}>
        <Avatar uri={counterparty?.avatar_url} name={counterparty?.full_name} size={44} />

        <View style={styles.jobText}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {job.errand?.title ?? 'Errand'}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {isClient ? 'Worker' : 'Client'}: {counterparty?.full_name ?? 'Errands user'}
          </Text>
          <View style={styles.jobMeta}>
            <JobStatusBadge status={job.status} />
            <Text variant="micro" tone="muted">
              {formatRelativeTime(job.updated_at)}
            </Text>
          </View>
        </View>

        <Text variant="subheading" tone="accent">
          {formatMoney(job.agreed_price, job.currency)}
        </Text>
      </View>
    </Card>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: layout.screenPadding, gap: spacing.lg, paddingBottom: spacing.lg },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  padded: { paddingHorizontal: layout.screenPadding },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.md },
  jobRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  jobText: { flex: 1, gap: 2 },
  jobMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
});
