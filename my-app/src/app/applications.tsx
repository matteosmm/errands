import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ApplicationStatusBadge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  Text,
} from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useMyApplications, useWithdrawApplication } from '@/hooks/queries';
import { formatMoney, formatRelativeTime } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export default function MyApplicationsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/profile');
  const insets = useSafeAreaInsets();

  const applicationsQuery = useMyApplications();
  const withdraw = useWithdrawApplication();

  const applications = applicationsQuery.data ?? [];

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">My applications</Text>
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
              icon="paper-plane-outline"
              title="No applications yet"
              message="Find an errand you can do and send your first application."
              actionLabel="Find errands"
              onAction={() => router.push('/(tabs)/explore')}
            />
          ) : (
            applications.map((application) => (
              <Card
                key={application.id}
                onPress={() =>
                  application.errand ? router.push(`/errands/${application.errand.id}`) : undefined
                }
              >
                <View style={styles.row}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {application.errand?.title ?? 'Errand removed'}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={2}>
                      {application.message ?? 'No message sent'}
                    </Text>
                    <Text variant="micro" tone="muted">
                      Applied {formatRelativeTime(application.created_at)}
                    </Text>
                  </View>

                  <View style={styles.meta}>
                    <Text variant="subheading" tone="accent">
                      {formatMoney(application.proposed_price, application.currency)}
                    </Text>
                    <ApplicationStatusBadge status={application.status} />
                  </View>
                </View>

                {application.status === 'pending' ? (
                  <Button
                    label="Withdraw"
                    variant="outline"
                    size="sm"
                    style={styles.withdraw}
                    loading={withdraw.isPending && withdraw.variables === application.id}
                    onPress={() => withdraw.mutate(application.id)}
                  />
                ) : null}
              </Card>
            ))
          )}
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
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1, gap: 2 },
  meta: { alignItems: 'flex-end', gap: spacing.sm },
  withdraw: { marginTop: spacing.lg },
});
