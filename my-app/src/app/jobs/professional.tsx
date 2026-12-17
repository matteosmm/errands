import { FeatureGate } from '@/components/ui/FeatureGate';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrandCard } from '@/components/cards/ErrandCard';
import {
  Chip,
  ChipGroup,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  SearchBar,
  Text,
  useDebouncedValue,
} from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { feedDefaults, useCategories, useSavedIds, useToggleSaved } from '@/hooks/queries';
import { useErrandFeedByType } from '@/hooks/useMarketplace';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * Professional contracts — the higher-value end of the platform, kept apart
 * from quick errands so tradespeople are not scrolling past furniture moves to
 * find a wiring job.
 */
function ProfessionalJobsScreen() {
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/explore');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const [search, setSearch] = useState('');
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const debounced = useDebouncedValue(search, 400);

  const categoriesQuery = useCategories();
  const feed = useErrandFeedByType('professional', {
    ...feedDefaults,
    search: debounced,
    categoryIds,
    radiusKm: 100,
  });

  const savedIdsQuery = useSavedIds();
  const toggleSaved = useToggleSaved();

  const jobs = useMemo(() => feed.data?.pages.flatMap((page) => page.items) ?? [], [feed.data]);

  const toggleCategory = (id: string) =>
    setCategoryIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <View style={styles.flex}>
            <Text variant="heading">Professional jobs</Text>
            <Text variant="micro" tone="muted">
              Qualified roles · apply with your CV
            </Text>
          </View>
        </View>

        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder="Electrical, plumbing, construction…"
        />

        <ChipGroup>
          {(categoriesQuery.data ?? []).map((category) => (
            <Chip
              key={category.id}
              label={category.name}
              selected={categoryIds.includes(category.id)}
              onPress={() => toggleCategory(category.id)}
            />
          ))}
        </ChipGroup>
      </View>

      {feed.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : feed.isError ? (
        <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
      ) : (
        <FlashList
          data={jobs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          showsVerticalScrollIndicator={false}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
          }}
          refreshControl={
            <RefreshControl
              refreshing={feed.isRefetching}
              onRefresh={() => void feed.refetch()}
              tintColor={colors.lime}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="ribbon-outline"
              title="No professional jobs yet"
              message="Jobs that hire on a CV and proper qualifications will appear here."
              actionLabel="Post a professional job"
              onAction={() => router.push('/(tabs)/create?type=professional')}
            />
          }
          renderItem={({ item }) => (
            <ErrandCard
              errand={item}
              onPress={(id) => router.push(`/errands/${id}`)}
              isSaved={savedIdsQuery.data?.has(item.id) ?? false}
              onToggleSave={(id) =>
                toggleSaved.mutate({ errandId: id, saved: savedIdsQuery.data?.has(id) ?? false })
              }
            />
          )}
        />
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    header: { paddingHorizontal: layout.screenPadding, gap: spacing.lg, paddingBottom: spacing.lg },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    flex: { flex: 1 },
    padded: { paddingHorizontal: layout.screenPadding },
    listContent: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge },
    separator: { height: spacing.md },
  });

/** Paused from the admin console → explain instead of failing every action. */
export default function GatedProfessionalJobsScreen() {
  return (
    <FeatureGate feature="professional_jobs" title="Professional jobs">
      <ProfessionalJobsScreen />
    </FeatureGate>
  );
}
