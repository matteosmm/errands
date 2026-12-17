import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Appear, PressableScale, PulseDot } from '@/components/motion';
import { Avatar, Button, Icon, Rating, Skeleton, Text } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { chatApi } from '@/lib/api/chat';
import { workersApi } from '@/lib/api/workers';
import { formatDistance } from '@/lib/location';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { WorkerSummary } from '@/types/models';

const NEAR_KM = 25;
const WIDE_KM = 100;

export type NearbyWorkersProps = {
  errandId: string;
  clientId: string;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  latitude: number | null;
  longitude: number | null;
};

/**
 * "Who nearby can do this?" — shown to the person who posted an errand.
 *
 * Workers who list the errand's category as a skill, nearest first, measured
 * from the errand itself rather than from wherever the poster happens to be.
 * Messaging one opens a chat about this errand, which is how a poster invites
 * someone to apply.
 */
export function NearbyWorkers({
  errandId,
  clientId,
  categoryId,
  categoryName,
  categorySlug,
  latitude,
  longitude,
}: NearbyWorkersProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showError = useUIStore((state) => state.showError);
  const [radiusKm, setRadiusKm] = useState(NEAR_KM);
  const [openingChatFor, setOpeningChatFor] = useState<string | null>(null);

  const located = latitude != null && longitude != null;

  const query = useQuery({
    queryKey: ['workers', 'near-errand', errandId, categoryId, radiusKm],
    enabled: Boolean(categoryId),
    queryFn: () =>
      workersApi.search({
        location: located ? { latitude: latitude as number, longitude: longitude as number } : null,
        filters: { categoryIds: categoryId ? [categoryId] : [], radiusKm },
        limit: 12,
      }),
  });

  const workers = (query.data?.items ?? []).filter((worker) => worker.user_id !== clientId);
  const skill = categoryName?.toLowerCase() ?? 'this work';

  const message = async (worker: WorkerSummary) => {
    setOpeningChatFor(worker.user_id);
    try {
      const conversationId = await chatApi.getOrCreate(errandId, worker.user_id);
      router.push(`/messages/${conversationId}`);
    } catch (error) {
      showError(error, 'Could not open the conversation.');
    } finally {
      setOpeningChatFor(null);
    }
  };

  if (!categoryId) return null;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <PulseDot color={colors.lime} size={7} />
            <Text variant="subheading">Workers nearby who can do this</Text>
          </View>
          <Text variant="caption" tone="secondary">
            {query.isPending
              ? `Looking for ${skill} workers…`
              : workers.length > 0
                ? `${workers.length}${query.data?.nextOffset != null ? '+' : ''} ${skill} worker${workers.length === 1 ? '' : 's'} within ${radiusKm} km${located ? ' of the errand' : ''}. Message one to invite them to apply.`
                : `No ${skill} workers within ${radiusKm} km yet.`}
          </Text>
        </View>
        {workers.length > 0 ? (
          <Pressable
            onPress={() => router.push(`/(tabs)/explore?mode=workers${categorySlug ? `&category=${categorySlug}` : ''}`)}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Text variant="captionStrong" tone="accent">
              See all
            </Text>
          </Pressable>
        ) : null}
      </View>

      {query.isPending ? (
        <View style={styles.row}>
          {[0, 1].map((index) => (
            <View key={index} style={styles.card}>
              <Skeleton width={52} height={52} radius={26} />
              <Skeleton width="70%" height={14} />
              <Skeleton width="45%" height={12} />
            </View>
          ))}
        </View>
      ) : query.isError ? (
        <Button label="Try again" variant="secondary" size="sm" fullWidth={false} onPress={() => void query.refetch()} />
      ) : workers.length === 0 ? (
        <View style={styles.empty}>
          <Icon name="people-outline" size={20} color={colors.textMuted} />
          <Text variant="caption" tone="secondary" style={styles.flex}>
            Nearby workers are alerted the moment you post, so applications may still come in.
          </Text>
          {radiusKm < WIDE_KM ? (
            <Button label={`Search ${WIDE_KM} km`} size="sm" variant="secondary" fullWidth={false} onPress={() => setRadiusKm(WIDE_KM)} />
          ) : null}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {workers.map((worker, index) => (
            <Appear key={worker.user_id} index={index} from="scale" style={styles.card}>
              {/* Profile and Message are siblings: on the web each is a
                  <button>, and buttons cannot nest. */}
              <PressableScale
                onPress={() => router.push(`/workers/${worker.user_id}`)}
                style={styles.cardBody}
                accessibilityRole="button"
                accessibilityLabel={`${worker.full_name}, ${worker.headline ?? `${skill} worker`}`}
              >
                <View>
                  <Avatar
                    uri={worker.avatar_url}
                    name={worker.full_name}
                    size={52}
                    verified={worker.verification_status === 'verified'}
                  />
                  <View
                    style={[
                      styles.availability,
                      {
                        backgroundColor:
                          worker.availability === 'available'
                            ? colors.success
                            : worker.availability === 'busy'
                              ? colors.warning
                              : colors.textMuted,
                      },
                    ]}
                  />
                </View>
                <Text variant="bodyStrong" numberOfLines={1} center>
                  {worker.full_name}
                </Text>
                <Text variant="micro" tone="muted" numberOfLines={1} center>
                  {worker.headline ?? worker.skills[0] ?? 'Worker'}
                </Text>
                <Rating value={worker.rating_avg} count={worker.rating_count} compact size={12} />
                <Text variant="micro" tone="secondary">
                  {[
                    worker.distance_km != null ? `${formatDistance(worker.distance_km)} away` : null,
                    `${worker.completed_jobs} job${worker.completed_jobs === 1 ? '' : 's'} done`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </PressableScale>
              <Button
                label="Message"
                icon="chatbubble-outline"
                size="sm"
                variant="secondary"
                loading={openingChatFor === worker.user_id}
                onPress={() => void message(worker)}
              />
            </Appear>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: { gap: spacing.md },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    flex: { flex: 1, minWidth: 0, gap: 2 },
    row: { flexDirection: 'row', gap: spacing.md, paddingRight: spacing.md },
    card: {
      width: 172,
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardBody: { alignItems: 'center', gap: spacing.xs },
    availability: {
      position: 'absolute',
      right: 1,
      bottom: 1,
      width: 13,
      height: 13,
      borderRadius: 7,
      borderWidth: 2,
      borderColor: colors.surface,
    },
    empty: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      flexWrap: 'wrap',
    },
  });
