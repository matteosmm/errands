import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, Card, EmptyState, ErrorState, Icon, ListSkeleton, Screen, SegmentedControl, Text } from '@/components/ui';
import { assets } from '@/constants/assets';
import { layout, radii, spacing } from '@/constants/theme';
import { laundryApi } from '@/lib/api/laundry';
import { useAuthStore } from '@/store/authStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { LAUNDRY_SERVICE_LABELS, LAUNDRY_STATUS_LABELS, type LaundryOrder, type LaundryOrderStatus, type LaundryServiceType } from '@/types/laundry';
import { formatMoney, formatRelativeTime } from '@/utils/format';

type Filter = 'all' | 'active' | 'completed' | 'cancelled';
const SERVICES: { value: LaundryServiceType; description: string }[] = [
  { value: 'wash_fold', description: 'Fresh, clean everyday essentials' },
  { value: 'wash_iron', description: 'Cleaned and pressed, ready to wear' },
  { value: 'dry_clean', description: 'Care for your special garments' },
  { value: 'iron_only', description: 'A crisp finish for clean clothes' },
];
const PROGRESS: Record<LaundryOrderStatus, number> = {
  pending: 0, assigned: 0, picked_up: 1, in_cleaning: 1, cleaned: 2,
  out_for_delivery: 2, delivered: 3, completed: 3, cancelled: -1,
};

export default function MyLaundryOrdersScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wideHero = width >= 680;
  const insets = useSafeAreaInsets();
  const userId = useAuthStore((state) => state.profile?.id);
  const [filter, setFilter] = useState<Filter>('all');
  const query = useQuery({
    queryKey: ['laundry', 'my-orders', userId],
    queryFn: () => laundryApi.getMyOrders(),
    enabled: Boolean(userId),
  });
  const { refetch } = query;
  useFocusEffect(useCallback(() => { if (userId) void refetch(); }, [userId, refetch]));
  const orders = query.data ?? [];
  const activeCount = orders.filter((order) => !['completed', 'cancelled'].includes(order.status)).length;
  const visible = useMemo(() => orders.filter((order) => filter === 'all' ||
    (filter === 'active' ? !['completed', 'cancelled'].includes(order.status) : order.status === filter)), [query.data, filter]);
  const newOrder = () => router.push('/laundry/new');

  const header = (
    <View style={styles.header}>
      <View style={[styles.hero, wideHero && styles.heroWide]}>
        <View style={[styles.heroPhoto, wideHero && styles.heroPhotoWide]}>
          <Image source={assets.chapaLaundry} style={StyleSheet.absoluteFill}
            contentFit="cover" contentPosition="top center"
            accessibilityLabel="Laundry being washed by hand outdoors" />
        </View>
        <View style={styles.heroCopy}>
          <View style={styles.heroTop}>
            <Icon name="shirt-outline" size={20} color="#C4DEED" />
            <Text variant="captionStrong" style={styles.heroEyebrow}>CHAPA EXPRESS</Text>
          </View>
          <Text variant="display" accessibilityRole="header" style={styles.heroHeadline}>Fresh clothes.{'\n'}One less chore.</Text>
          <Text style={styles.heroDescription}>Laundry care that fits your day. Book a pickup and track your order from collection to completion.</Text>
          <Button label="Book a pickup" icon="arrow-forward" iconPosition="right" onPress={newOrder} style={styles.heroButton} />
        </View>
      </View>
      <View style={styles.howItWorks}>
        {['Choose items', 'We collect', 'Track your order'].map((label, index) => (
          <View key={label} style={styles.step}>
            <Text variant="captionStrong" tone="accent">0{index + 1}</Text>
            <Text variant="caption" style={{ flexShrink: 1 }}>{label}</Text>
          </View>
        ))}
      </View>
      <Text variant="heading">Choose your care</Text>
      <View style={styles.services}>
        {SERVICES.map((service) => (
          <View key={service.value} style={styles.serviceCell}><Card style={styles.serviceCard}
            onPress={() => router.push({ pathname: '/laundry/new', params: { service: service.value } })}
            accessibilityLabel={`Book ${LAUNDRY_SERVICE_LABELS[service.value]}`}>
            <View style={styles.serviceHeading}>
              <Icon name={service.value === 'dry_clean' ? 'sparkles-outline' : 'shirt-outline'} size={23} color={colors.accent} />
              <Icon name="arrow-forward" size={18} color={colors.textMuted} />
            </View>
            <Text variant="bodyStrong">{LAUNDRY_SERVICE_LABELS[service.value]}</Text>
            <Text variant="caption" tone="secondary">{service.description}</Text>
          </Card></View>
        ))}
      </View>
      <View style={styles.orderTitle}>
        <Text variant="heading">Your laundry</Text>
        {query.data ? <Badge label={`${activeCount} active`} tone="accent" /> : null}
      </View>
      <SegmentedControl<Filter> value={filter} onChange={setFilter} scrollable segments={[
        { value: 'all', label: 'All orders' }, { value: 'active', label: 'Active' },
        { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' },
      ]} />
      {query.isError ? <ErrorState error={query.error} onRetry={() => void refetch()} /> : null}
    </View>
  );

  const renderOrder = ({ item }: { item: LaundryOrder }) => (
    <Card onPress={() => router.push(`/laundry/${item.id}`)} style={styles.orderCard}
      accessibilityLabel={`Order ${item.id.slice(0, 8)}, ${LAUNDRY_STATUS_LABELS[item.status]}`}>
      <View style={styles.orderTitle}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="bodyStrong">Laundry #{item.id.slice(0, 8)}</Text>
          <Text variant="caption" tone="muted">{formatRelativeTime(item.created_at)}</Text>
        </View>
        <Badge label={LAUNDRY_STATUS_LABELS[item.status]} tone={item.status === 'cancelled' ? 'danger' : item.status === 'completed' ? 'success' : 'info'} />
      </View>
      {item.status !== 'cancelled' ? <View style={styles.progress}>
        {['Pickup', 'Cleaning', 'Ready', 'Delivered'].map((label, index) => (
          <View key={label} style={{ flex: 1, gap: 6 }}>
            <View style={[styles.progressBar, index <= PROGRESS[item.status] && { backgroundColor: colors.accent }]} />
            <Text variant="micro" tone={index <= PROGRESS[item.status] ? 'accent' : 'muted'}>{label}</Text>
          </View>
        ))}
      </View> : null}
      <View style={styles.address}>
        <Icon name="location-outline" size={16} color={colors.textMuted} />
        <Text variant="caption" tone="secondary" numberOfLines={2} style={{ flex: 1 }}>{item.pickup_address}</Text>
      </View>
      <View style={styles.orderTitle}>
        <Text variant="bodyStrong">{formatMoney(item.total_amount, item.currency)} <Text variant="caption" tone="muted">/ {item.total_items} items</Text></Text>
        <Icon name="arrow-forward" size={20} color={colors.accent} />
      </View>
    </Card>
  );

  return (
    <Screen padded={false} safeTop={false}>
      <FlatList data={visible} keyExtractor={(item) => item.id} renderItem={renderOrder}
        ListHeaderComponent={header} showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void refetch()} tintColor={colors.accent} />}
        ListEmptyComponent={query.isPending ? <ListSkeleton count={2} /> : !query.isError ? (
          <EmptyState icon="basket-outline" title={filter === 'all' ? 'A fresh start for your laundry' : `No ${filter} orders`}
            message={filter === 'all' ? 'Choose a service above to build your first laundry order.' : 'Your orders will appear here as their status changes.'}
            actionLabel={filter === 'all' ? 'Book a pickup' : 'View all orders'} onAction={filter === 'all' ? newOrder : () => setFilter('all')} />
        ) : null}
      />
    </Screen>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: layout.screenPadding },
  header: { gap: spacing.lg, marginBottom: spacing.lg },
  hero: { backgroundColor: '#143F59', borderRadius: radii.xl, overflow: 'hidden', borderCurve: 'continuous' },
  heroWide: { flexDirection: 'row-reverse', alignItems: 'stretch' },
  heroPhoto: { width: '100%', aspectRatio: 1.3, backgroundColor: '#285871' },
  heroPhotoWide: { width: '44%', aspectRatio: undefined, minHeight: 360 },
  heroCopy: { flex: 1, padding: spacing.xxl, gap: spacing.lg, justifyContent: 'center' },
  heroEyebrow: { color: '#C4DEED', letterSpacing: 1.2, flexShrink: 1 },
  heroHeadline: { color: '#FFFFFF', fontSize: 30, lineHeight: 37, letterSpacing: -0.7 },
  heroDescription: { color: '#D3E5EF', maxWidth: 420, lineHeight: 24 },
  heroButton: { marginTop: spacing.xs },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  howItWorks: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, paddingVertical: spacing.sm },
  step: { flex: 1, minWidth: 80, gap: spacing.xs },
  services: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  serviceCell: { flexGrow: 1, flexBasis: 260 },
  serviceCard: { gap: spacing.sm, minHeight: 154 },
  serviceHeading: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.xs },
  orderTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  orderCard: { gap: spacing.lg },
  progress: { flexDirection: 'row', gap: spacing.sm },
  progressBar: { height: 4, borderRadius: 2, backgroundColor: colors.borderStrong },
  address: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
});
