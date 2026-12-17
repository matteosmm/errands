import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrandCard } from '@/components/cards/ErrandCard';
import { EmptyState, ErrorState, Icon, ListSkeleton, Text } from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useSavedErrands, useSavedIds, useToggleSaved } from '@/hooks/queries';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export default function SavedScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/profile');
  const insets = useSafeAreaInsets();

  const savedQuery = useSavedErrands();
  const savedIdsQuery = useSavedIds();
  const toggleSaved = useToggleSaved();

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Saved errands</Text>
      </View>

      {savedQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : savedQuery.isError ? (
        <ErrorState error={savedQuery.error} onRetry={() => void savedQuery.refetch()} />
      ) : (
        <FlashList
          data={savedQuery.data ?? []}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={savedQuery.isRefetching}
              onRefresh={() => void savedQuery.refetch()}
              tintColor={colors.lime}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="bookmark-outline"
              title="Nothing saved yet"
              message="Tap the bookmark on any errand to keep it here for later."
              actionLabel="Browse errands"
              onAction={() => router.push('/(tabs)/explore')}
            />
          }
          renderItem={({ item }) => (
            <ErrandCard
              errand={item}
              onPress={(id) => router.push(`/errands/${id}`)}
              isSaved={savedIdsQuery.data?.has(item.id) ?? true}
              onToggleSave={(id) =>
                toggleSaved.mutate({ errandId: id, saved: savedIdsQuery.data?.has(id) ?? true })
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing.lg,
  },
  padded: { paddingHorizontal: layout.screenPadding },
  listContent: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge },
  separator: { height: spacing.md },
});
