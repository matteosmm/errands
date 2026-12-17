import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrandCard } from '@/components/cards/ErrandCard';
import { WorkerCard } from '@/components/cards/WorkerCard';
import {
  categoryIcon,
  Chip,
  ChipGroup,
  EmptyState,
  ErrorState,
  Icon,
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
import { useFeature } from '@/hooks/useFeatures';
import { useVoiceWakeStore } from '@/store/voiceWakeStore';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

type Mode = 'errands' | 'workers';

/** Suggestions shown before the user types anything. */
const SUGGESTIONS = [
  'Plumber',
  'Delivery',
  'Gardener',
  'Painter',
  'Mechanic',
  'Cleaner',
  'Electrician',
  'Move furniture',
];

export default function SearchScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)');
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<Mode>('errands');
  const [term, setTerm] = useState('');
  const debouncedTerm = useDebouncedValue(term, 400);
  const voiceSearch = useFeature('voice_search');
  const wakeListening = useVoiceWakeStore((state) => state.status === 'listening');

  const categoriesQuery = useCategories();
  const hasQuery = debouncedTerm.trim().length > 0;

  const errandsQuery = useErrandFeed(
    { ...feedDefaults, search: debouncedTerm },
    mode === 'errands' && hasQuery,
  );
  const workersQuery = useWorkerSearch(
    { ...workerDefaults, search: debouncedTerm },
    mode === 'workers' && hasQuery,
  );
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

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <SearchBar
          value={term}
          onChangeText={setTerm}
          placeholder="Need someone to move furniture…"
          leading="back"
          onLeadingPress={() => goBack()}
          autoFocus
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
      </View>

      {!hasQuery ? (
        <View style={styles.suggestions}>
          <Text variant="captionStrong" tone="secondary">
            Try searching for
          </Text>
          <ChipGroup scroll={false}>
            {SUGGESTIONS.map((suggestion) => (
              <Chip key={suggestion} label={suggestion} onPress={() => setTerm(suggestion)} />
            ))}
          </ChipGroup>

          <Text variant="captionStrong" tone="secondary" style={styles.categoriesLabel}>
            Browse categories
          </Text>
          <View style={styles.categoryList}>
            {(categoriesQuery.data ?? []).map((category) => (
              <Pressable
                key={category.id}
                onPress={() => router.push(`/(tabs)/explore?category=${category.slug}`)}
                style={({ pressed }) => [styles.categoryRow, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <View style={[styles.categoryIcon, { backgroundColor: `${category.color}22` }]}>
                  <Icon name={categoryIcon(category.icon)} size={18} color={category.color} />
                </View>
                <View style={styles.flex}>
                  <Text variant="body">{category.name}</Text>
                  {category.description ? (
                    <Text variant="micro" tone="muted" numberOfLines={1}>
                      {category.description}
                    </Text>
                  ) : null}
                </View>
                <Icon name="chevron-forward" size={16} color={colors.textMuted} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : query.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : mode === 'errands' ? (
        <FlashList
          data={errands}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <EmptyState
              icon="search-outline"
              title={`Nothing for “${debouncedTerm}”`}
              message="Try a different word, or search for workers instead."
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
      ) : (
        <FlashList
          data={workers}
          keyExtractor={(item) => item.user_id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <EmptyState
              icon="people-outline"
              title={`No workers for “${debouncedTerm}”`}
              message="Try a skill like plumbing, painting or delivery."
            />
          }
          renderItem={({ item }) => (
            <WorkerCard worker={item} onPress={(id) => router.push(`/workers/${id}`)} />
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
  padded: { paddingHorizontal: layout.screenPadding },
  suggestions: { paddingHorizontal: layout.screenPadding, gap: spacing.md },
  categoriesLabel: { marginTop: spacing.lg },
  categoryList: { gap: spacing.xs },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  categoryIcon: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  flex: { flex: 1 },
  listContent: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge },
  separator: { height: spacing.md },
});
