import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale, useCountUp } from '@/components/motion';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  SegmentedControl,
  Text,
  type IconName,
} from '@/components/ui';
import { FeatureGate } from '@/components/ui/FeatureGate';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useBusinessOrders, useMyStores, useUpdateOrderStatus, useUpdateStore } from '@/hooks/useMarketplace';
import {
  businessTypeMeta,
  deliveryFeeLabel,
  ORDER_STATUS_LABEL,
  ORDER_STATUS_TONE,
  storeTerms,
  type MarketStore,
  type Order,
  type OrderStatus,
} from '@/lib/api/marketplace';
import { useMarketModeStore } from '@/store/marketModeStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatMoney, formatRelativeTime } from '@/utils/format';

type Queue = 'new' | 'active' | 'done';

const QUEUE: Record<Queue, OrderStatus[]> = {
  new: ['pending'],
  active: ['confirmed', 'ready', 'shipped'],
  done: ['delivered', 'cancelled', 'refunded'],
};


/**
 * The business side of Smart Market: the store at a glance, an open/closed
 * switch, today's numbers and the order queue — new orders first, because
 * those are the ones a customer is waiting on.
 */
function BusinessDashboard() {
  const router = useRouter();
  const goBack = useGoBack('/(tabs)');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const setMode = useMarketModeStore((state) => state.setMode);

  const storesQuery = useMyStores();
  const stores = storesQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const store = stores.find((entry) => entry.id === selectedId) ?? stores[0] ?? null;
  const storeIds = useMemo(() => stores.map((entry) => entry.id), [stores]);

  const ordersQuery = useBusinessOrders(storeIds);
  const allOrders = ordersQuery.data ?? [];
  const orders = store ? allOrders.filter((order) => !order.store_id || order.store_id === store.id) : allOrders;
  const [queue, setQueue] = useState<Queue>('new');
  const queued = orders.filter((order) => QUEUE[queue].includes(order.status));

  const updateStore = useUpdateStore();
  const updateStatus = useUpdateOrderStatus();

  const today = new Date().toDateString();
  const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const stats = {
    fresh: orders.filter((order) => order.status === 'pending').length,
    active: orders.filter((order) => QUEUE.active.includes(order.status)).length,
    doneToday: orders.filter(
      (order) => order.status === 'delivered' && new Date(order.updated_at ?? order.created_at).toDateString() === today,
    ).length,
    revenue: orders
      .filter((order) => order.status === 'delivered' && new Date(order.created_at).getTime() > monthAgo)
      .reduce((sum, order) => sum + Number(order.total), 0),
  };

  const switchToShopping = () => {
    setMode('customer');
    router.replace('/market' as never);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="heading">My business</Text>
          <Text variant="micro" tone="muted">
            Smart Market · business mode
          </Text>
        </View>
        <PressableScale onPress={switchToShopping} style={styles.switch} accessibilityRole="button">
          <Icon name="bag-handle-outline" size={16} color={colors.textPrimary} />
          <Text variant="captionStrong">Shop</Text>
        </PressableScale>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.huge }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={storesQuery.isRefetching || ordersQuery.isRefetching}
            onRefresh={() => {
              void storesQuery.refetch();
              void ordersQuery.refetch();
            }}
            tintColor={colors.lime}
          />
        }
      >
        {storesQuery.isPending ? (
          <ListSkeleton count={3} />
        ) : storesQuery.isError ? (
          <ErrorState error={storesQuery.error} onRetry={() => void storesQuery.refetch()} />
        ) : !store ? (
          <Onboarding />
        ) : (
          <>
            {stores.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storeTabs}>
                {stores.map((entry) => (
                  <PressableScale
                    key={entry.id}
                    onPress={() => setSelectedId(entry.id)}
                    style={[styles.storeTab, entry.id === store.id && styles.storeTabActive]}
                  >
                    <Text variant="captionStrong" style={entry.id === store.id ? { color: '#FFFFFF' } : undefined}>
                      {entry.name}
                    </Text>
                  </PressableScale>
                ))}
                <PressableScale onPress={() => router.push('/market/store-signup' as never)} style={styles.storeTab}>
                  <Icon name="add" size={16} color={colors.textPrimary} />
                </PressableScale>
              </ScrollView>
            ) : null}

            <StoreHeader
              store={store}
              saving={updateStore.isPending}
              onToggleOpen={(open) => updateStore.mutate({ storeId: store.id, patch: { is_open: open } })}
            />

            <View style={styles.actionsRow}>
              <QuickAction icon="add-circle-outline" label="Add product" onPress={() => router.push({ pathname: '/market/new', params: { storeId: store.id } })} />
              <QuickAction icon="storefront-outline" label="Storefront" onPress={() => router.push(`/market/stores/${store.id}`)} />
              <QuickAction icon="settings-outline" label="Settings" onPress={() => router.push(`/market/business/settings/${store.id}` as never)} />
            </View>

            <View style={styles.tiles}>
              <Tile index={0} label="New orders" value={stats.fresh} tone={stats.fresh > 0 ? 'warning' : undefined} />
              <Tile index={1} label="In progress" value={stats.active} />
              <Tile index={2} label="Done today" value={stats.doneToday} />
              <Tile index={3} label="Sales · 30 days" value={stats.revenue} money />
            </View>

            <View style={styles.section}>
              <Text variant="subheading">Orders</Text>
              <SegmentedControl<Queue>
                segments={[
                  { value: 'new', label: 'New', badge: stats.fresh || undefined },
                  { value: 'active', label: 'Active', badge: stats.active || undefined },
                  { value: 'done', label: 'Done' },
                ]}
                value={queue}
                onChange={setQueue}
              />

              {ordersQuery.isPending ? (
                <ListSkeleton count={2} />
              ) : ordersQuery.isError ? (
                <ErrorState error={ordersQuery.error} onRetry={() => void ordersQuery.refetch()} />
              ) : queued.length === 0 ? (
                <EmptyState
                  icon={queue === 'new' ? 'notifications-outline' : 'checkmark-done-outline'}
                  title={queue === 'new' ? 'No new orders' : queue === 'active' ? 'Nothing in progress' : 'No finished orders yet'}
                  message={queue === 'new' ? 'You will get a notification the moment one comes in.' : undefined}
                />
              ) : (
                queued.map((order, index) => (
                  <Appear key={order.id} index={index}>
                    <OrderRow
                      order={order}
                      accepting={updateStatus.isPending && updateStatus.variables?.orderId === order.id}
                      onOpen={() => router.push(`/market/orders/${order.id}` as never)}
                      onAccept={() => updateStatus.mutate({ orderId: order.id, status: 'confirmed' })}
                    />
                  </Appear>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Onboarding() {
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  const steps: { icon: IconName; text: string }[] = [
    { icon: 'storefront-outline', text: 'Tell customers what you sell and where you are' },
    { icon: 'bicycle-outline', text: 'Choose delivery, pickup, or both — and your fee' },
    { icon: 'notifications-outline', text: 'Get orders straight to your phone' },
  ];
  return (
    <Appear style={styles.onboarding}>
      <Icon name="storefront" size={34} color="#B7EC92" />
      <Text variant="title" style={{ color: '#FFFFFF' }}>
        Put your business on Smart Market
      </Text>
      <View style={styles.onboardingSteps}>
        {steps.map((step) => (
          <View key={step.text} style={styles.onboardingStep}>
            <Icon name={step.icon} size={18} color="#B7EC92" />
            <Text variant="caption" style={{ color: '#D3E5DA', flex: 1 }}>
              {step.text}
            </Text>
          </View>
        ))}
      </View>
      <Button label="Register my business" icon="arrow-forward" iconPosition="right" onPress={() => router.push('/market/store-signup' as never)} />
      <Button
        label="Just selling one item? Quick sell"
        variant="ghost"
        onPress={() => router.push('/market/new?quick=1' as never)}
        style={{ backgroundColor: 'rgba(255,255,255,0.1)' }}
      />
    </Appear>
  );
}

function StoreHeader({
  store,
  saving,
  onToggleOpen,
}: {
  store: MarketStore;
  saving: boolean;
  onToggleOpen: (open: boolean) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const type = businessTypeMeta(store.business_type);
  const terms = storeTerms(store);

  return (
    <Appear style={styles.storeCard}>
      <View style={styles.storeCover}>
        {store.cover_url ? <Image source={{ uri: store.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        <View style={styles.coverShade} />
      </View>
      <View style={styles.storeBody}>
        <View style={styles.storeLogo}>
          {store.logo_url ? (
            <Image source={{ uri: store.logo_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <Icon name={type.icon} size={26} color={colors.accent} />
          )}
        </View>
        <View style={styles.flex}>
          <Text variant="subheading" numberOfLines={1}>
            {store.name}
          </Text>
          <Text variant="micro" tone="muted" numberOfLines={1}>
            {[type.label, store.hours_summary, store.status !== 'active' ? store.status : null].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View style={styles.openToggle}>
          <Text variant="micro" tone={store.is_open ? 'success' : 'muted'}>
            {store.is_open ? 'Open' : 'Closed'}
          </Text>
          <Switch
            value={store.is_open}
            disabled={saving}
            onValueChange={onToggleOpen}
            trackColor={{ true: colors.success, false: colors.borderStrong }}
            thumbColor="#FFFFFF"
            accessibilityLabel="Store open for orders"
          />
        </View>
      </View>
      <View style={styles.termsRow}>
        <Badge label={terms.pickup ? 'Pickup on' : 'No pickup'} tone={terms.pickup ? 'success' : 'neutral'} icon="bag-handle-outline" />
        <Badge
          label={terms.delivery ? `${deliveryFeeLabel(terms)} · ${terms.radiusKm} km` : 'No delivery'}
          tone={terms.delivery ? 'success' : 'neutral'}
          icon="bicycle-outline"
        />
      </View>
    </Appear>
  );
}

function OrderRow({
  order,
  accepting,
  onOpen,
  onAccept,
}: {
  order: Order;
  accepting: boolean;
  onOpen: () => void;
  onAccept: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const pickup = order.fulfilment === 'pickup';

  return (
    <PressableScale onPress={onOpen} style={styles.order} accessibilityRole="button">
      <View style={styles.orderThumb}>
        {order.product?.cover ? (
          <Image source={{ uri: order.product.cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <Icon name="cube-outline" size={20} color={colors.textMuted} />
        )}
      </View>
      <View style={styles.flex}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {order.product?.title ?? 'Order'}
        </Text>
        <View style={styles.orderMeta}>
          <Icon name={pickup ? 'bag-handle-outline' : 'bicycle-outline'} size={12} color={colors.textMuted} />
          <Text variant="micro" tone="muted">
            {pickup ? 'Pickup' : 'Delivery'} · ×{order.quantity} · {formatRelativeTime(order.created_at)}
          </Text>
        </View>
        <Badge label={ORDER_STATUS_LABEL[order.status]} tone={ORDER_STATUS_TONE[order.status]} />
      </View>
      <View style={styles.orderRight}>
        <Text variant="bodyStrong" tone="accent">
          {formatMoney(Number(order.total), order.currency)}
        </Text>
        {order.status === 'pending' ? (
          <Button label="Accept" size="sm" fullWidth={false} loading={accepting} onPress={onAccept} />
        ) : (
          <Icon name="chevron-forward" size={16} color={colors.textMuted} />
        )}
      </View>
    </PressableScale>
  );
}

function QuickAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <PressableScale onPress={onPress} style={styles.quick} accessibilityRole="button">
      <View style={styles.quickIcon}>
        <Icon name={icon} size={20} color={colors.accent} />
      </View>
      <Text variant="micro">{label}</Text>
    </PressableScale>
  );
}

function Tile({
  label,
  value,
  index,
  money = false,
  tone,
}: {
  label: string;
  value: number;
  index: number;
  money?: boolean;
  tone?: 'warning';
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const shown = useCountUp(value);
  return (
    <Appear index={index} from="scale" style={styles.tile}>
      <Text variant="subheading" style={tone === 'warning' ? { color: colors.warning } : undefined} tone="accent">
        {money ? formatMoney(Math.round(shown)) : Math.round(shown)}
      </Text>
      <Text variant="micro" tone="muted">
        {label}
      </Text>
    </Appear>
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
      paddingBottom: spacing.md,
    },
    flex: { flex: 1, gap: 3 },
    switch: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      height: 36,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    content: { paddingHorizontal: layout.screenPadding, gap: spacing.xl, width: '100%', maxWidth: 760, alignSelf: 'center' },

    storeTabs: { gap: spacing.sm },
    storeTab: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 36,
      paddingHorizontal: spacing.lg,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    storeTabActive: { backgroundColor: '#163D2B', borderColor: '#163D2B' },

    storeCard: {
      borderRadius: radii.xl,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    storeCover: { height: 96, backgroundColor: '#163D2B' },
    coverShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.15)' },
    storeBody: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, paddingTop: spacing.md },
    storeLogo: {
      width: 60,
      height: 60,
      marginTop: -38,
      borderRadius: radii.md,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
      borderWidth: 3,
      borderColor: colors.surface,
    },
    openToggle: { alignItems: 'center', gap: 2 },
    termsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },

    actionsRow: { flexDirection: 'row', gap: spacing.md },
    quick: {
      flex: 1,
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    quickIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },

    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    tile: {
      flexGrow: 1,
      flexBasis: '45%',
      gap: 2,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },

    section: { gap: spacing.md },
    order: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    orderThumb: {
      width: 56,
      height: 56,
      borderRadius: radii.md,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
    },
    orderMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    orderRight: { alignItems: 'flex-end', gap: spacing.sm },

    onboarding: {
      gap: spacing.lg,
      padding: spacing.xxl,
      borderRadius: radii.xl,
      backgroundColor: '#163D2B',
    },
    onboardingSteps: { gap: spacing.md },
    onboardingStep: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  });

export default function GatedBusinessDashboard() {
  return (
    <FeatureGate feature="marketplace" title="Smart Market">
      <BusinessDashboard />
    </FeatureGate>
  );
}
