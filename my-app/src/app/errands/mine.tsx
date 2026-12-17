import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Card,
  EmptyState,
  ErrorState,
  Icon,
  JobStatusBadge,
  ListSkeleton,
  Text,
} from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useMyErrands } from '@/hooks/queries';
import { formatBudgetRange, formatRelativeTime } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export default function MyErrandsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/profile');
  const insets = useSafeAreaInsets();

  const errandsQuery = useMyErrands();
  const errands = errandsQuery.data ?? [];

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading" style={styles.flex}>
          My errands
        </Text>
        <Pressable
          onPress={() => router.push('/(tabs)/create')}
          hitSlop={10}
          accessibilityLabel="Post an errand"
        >
          <Icon name="add-circle" size={26} color={colors.lime} />
        </Pressable>
      </View>

      {errandsQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : errandsQuery.isError ? (
        <ErrorState error={errandsQuery.error} onRetry={() => void errandsQuery.refetch()} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={errandsQuery.isRefetching}
              onRefresh={() => void errandsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
        >
          {errands.length === 0 ? (
            <EmptyState
              icon="megaphone-outline"
              title="You have not posted anything"
              message="Post an errand and workers nearby can apply within minutes."
              actionLabel="Post an errand"
              onAction={() => router.push('/(tabs)/create')}
            />
          ) : (
            errands.map((errand) => (
              <Card key={errand.id} onPress={() => router.push(`/errands/${errand.id}`)}>
                <View style={styles.row}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {errand.title}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {errand.address_label ?? errand.city ?? 'No location set'}
                    </Text>
                    <View style={styles.metaRow}>
                      <JobStatusBadge status={errand.status} />
                      <Text variant="micro" tone="muted">
                        {errand.applications_count} applicant
                        {errand.applications_count === 1 ? '' : 's'} ·{' '}
                        {formatRelativeTime(errand.published_at)}
                      </Text>
                    </View>
                  </View>

                  <Text variant="subheading" tone="accent">
                    {formatBudgetRange(
                      errand.budget_amount,
                      errand.budget_min,
                      errand.budget_max,
                      errand.currency,
                    )}
                  </Text>
                </View>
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
  row: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  flex: { flex: 1, gap: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
});
