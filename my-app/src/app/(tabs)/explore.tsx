import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrandCard } from '@/components/cards/ErrandCard';
import { WorkerCard } from '@/components/cards/WorkerCard';
import { FiltersSheet } from '@/components/forms/FiltersSheet';
import { Appear } from '@/components/motion';
import {
  AccessBanner,
  Chip,
  ChipGroup,
  EmptyState,
  ErrorState,
  ListSkeleton,
  SearchBar,
  SegmentedControl,
  Text,
  useDebouncedValue,
} from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import {
  feedDefaults,
  useCategories,
  useErrandFeed,
  useSavedIds,
  useToggleSaved,
  useWorkerSearch,
  workerDefaults,
} from '@/hooks/queries';
import type { ErrandFilters, WorkerFilters } from '@/types/models';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { useTabBarAutoHide } from '@/hooks/useTabBarAutoHide';
import { useFeature } from '@/hooks/useFeatures';
import { useVoiceWakeStore } from '@/store/voiceWakeStore';

type Mode = 'errands' | 'workers';

export default function ExploreScreen() {
  const autoHide = useTabBarAutoHide();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string; mode?: Mode }>();

  const [mode, setMode] = useState<Mode>(params.mode === 'workers' ? 'workers' : 'errands');
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [errandFilters, setErrandFilters] = useState<ErrandFilters>(feedDefaults);
  const [workerFilters, setWorkerFilters] = useState<WorkerFilters>(workerDefaults);

  const debouncedSearch = useDebouncedValue(search, 400);
  const voiceSearch = useFeature('voice_search');
  const wakeListening = useVoiceWakeStore((state) => state.status === 'listening');
  const categoriesQuery = useCategories();
  const categories = categoriesQuery.data ?? [];

  // A category slug can arrive from the home screen shortcuts.
  useEffect(() => {
    if (!params.category || categories.length === 0) return;
    const match = categories.find((category) => category.slug === params.category);
    if (!match) return;
    setErrandFilters((current) =>
      current.categoryIds.includes(match.id) ? current : { ...current, categoryIds: [match.id] },
    );
    // "See all workers" from a posted errand lands on the Workers tab, filtered.
    setWorkerFilters((current) =>
      current.categoryIds.includes(match.id) ? current : { ...current, categoryIds: [match.id] },
    );
  }, [params.category, categories]);

  useEffect(() => {
    if (params.mode === 'workers' || params.mode === 'errands') setMode(params.mode);
  }, [params.mode]);

  const activeErrandFilters = useMemo(
    () => ({ ...errandFilters, search: debouncedSearch }),
    [errandFilters, debouncedSearch],
  );
  const activeWorkerFilters = useMemo(
    () => ({ ...workerFilters, search: debouncedSearch }),
    [workerFilters, debouncedSearch],
  );

  const errandsQuery = useErrandFeed(activeErrandFilters, mode === 'errands');
  const workersQuery = useWorkerSearch(activeWorkerFilters, mode === 'workers');
  const savedIdsQuery = useSavedIds();
  const toggleSaved = useToggleSaved();

  const errands = useMemo(
    () => errandsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [errandsQuery.data],
  );
  const workers = useMemo(
    () => workersQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [workersQuery.data],
  );

  const query = mode === 'errands' ? errandsQuery : workersQuery;
  const selectedCategories = mode === 'errands' ? errandFilters.categoryIds : workerFilters.categoryIds;

  const toggleCategory = (categoryId: string) => {
    const update = (ids: string[]) =>
      ids.includes(categoryId) ? ids.filter((id) => id !== categoryId) : [...ids, categoryId];

    if (mode === 'errands') {
      setErrandFilters((current) => ({ ...current, categoryIds: update(current.categoryIds) }));
    } else {
      setWorkerFilters((current) => ({ ...current, categoryIds: update(current.categoryIds) }));
    }
  };

  const filtersActive =
    mode === 'errands'
      ? errandFilters.categoryIds.length > 0 ||
        errandFilters.minBudget != null ||
        errandFilters.maxBudget != null ||
        errandFilters.radiusKm !== feedDefaults.radiusKm
      : workerFilters.categoryIds.length > 0 ||
        workerFilters.verifiedOnly ||
        workerFilters.minRating != null ||
        workerFilters.availability != null ||
        workerFilters.radiusKm !== workerDefaults.radiusKm;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <View style={{ gap: spacing.xs }}>
          <Text variant="title">Find your next opportunity</Text>
          <Text variant="caption" tone="secondary">Browse local errands or find the right person to help.</Text>
        </View>

        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder={mode === 'errands' ? 'Plumber, delivery, moving…' : 'Search workers by name or skill'}
          onFilterPress={() => setFiltersOpen(true)}
          filtersActive={filtersActive}
          onVoicePress={mode === 'errands' && voiceSearch.enabled ? () => router.push('/voice') : undefined}
          voiceListening={wakeListening}
        />

        <SegmentedControl<Mode>
          value={mode}
          onChange={setMode}
          segments={[
            { value: 'errands', label: 'Errands' },
            { value: 'workers', label: 'Workers' },
          ]}
        />

        <ChipGroup>
          {categories.map((category) => (
            <Chip
              key={category.id}
              label={category.name}
              selected={selectedCategories.includes(category.id)}
              onPress={() => toggleCategory(category.id)}
            />
          ))}
        </ChipGroup>
      </View>

      {query.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : mode === 'errands' ? (
        <FlashList {...autoHide}
          data={errands}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          showsVerticalScrollIndicator={false}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (errandsQuery.hasNextPage && !errandsQuery.isFetchingNextPage) {
              void errandsQuery.fetchNextPage();
            }
          }}
          refreshControl={
            <RefreshControl
              refreshing={errandsQuery.isRefetching}
              onRefresh={() => void errandsQuery.refetch()}
              tintColor={colors.lime}
            />
          }
          // Browsing work is where the Job Seeker Pass matters, so its reminder lives here.
          ListHeaderComponent={<AccessBanner style={styles.passBanner} />}
          ListEmptyComponent={
            <EmptyState
              icon="search-outline"
              title="No errands match that"
              message="Try widening the distance or clearing a filter."
              actionLabel="Reset filters"
              onAction={() => setErrandFilters(feedDefaults)}
            />
          }
          renderItem={({ item, index }) => (
            <Appear index={index}>
              <ErrandCard
                errand={item}
                onPress={(id) => router.push(`/errands/${id}`)}
                isSaved={savedIdsQuery.data?.has(item.id) ?? false}
                onToggleSave={(id) =>
                  toggleSaved.mutate({ errandId: id, saved: savedIdsQuery.data?.has(id) ?? false })
                }
              />
            </Appear>
          )}
        />
      ) : (
        <FlashList {...autoHide}
          data={workers}
          keyExtractor={(item) => item.user_id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          showsVerticalScrollIndicator={false}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (workersQuery.hasNextPage && !workersQuery.isFetchingNextPage) {
              void workersQuery.fetchNextPage();
            }
          }}
          refreshControl={
            <RefreshControl
              refreshing={workersQuery.isRefetching}
              onRefresh={() => void workersQuery.refetch()}
              tintColor={colors.lime}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="people-outline"
              title="No workers found"
              message="Nobody matches those filters near you yet."
              actionLabel="Reset filters"
              onAction={() => setWorkerFilters(workerDefaults)}
            />
          }
          renderItem={({ item }) => (
            <WorkerCard worker={item} onPress={(id) => router.push(`/workers/${id}`)} />
          )}
        />
      )}

      <FiltersSheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        mode={mode}
        errandFilters={errandFilters}
        workerFilters={workerFilters}
        onApplyErrands={setErrandFilters}
        onApplyWorkers={setWorkerFilters}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: layout.screenPadding, gap: spacing.lg, paddingBottom: spacing.lg },
  padded: { paddingHorizontal: layout.screenPadding },
  listContent: {
    width: '100%', maxWidth: 760, alignSelf: 'center',
    paddingHorizontal: layout.screenPadding,
    paddingBottom: layout.tabBarClearance,
  },
  separator: { height: spacing.md },
  passBanner: { marginBottom: spacing.md },
});
