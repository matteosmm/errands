/**
 * Chapa Express - Driver Dashboard
 * 
 * Drivers/workers view available orders and manage their pickups/deliveries.
 */

import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Button, Card, Icon, Screen, SegmentedControl, Text } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { useIsAdmin } from '@/hooks/useAdmin';
import { useRiderAccount } from '@/hooks/useRider';
import { laundryApi } from '@/lib/api/laundry';
import { toAppError } from '@/lib/api/errors';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import {
  LAUNDRY_STATUS_LABELS,
  type LaundryOrder,
  type LaundryOrderStatus,
} from '@/types/laundry';
import { confirmAction } from '@/utils/confirm';
import { formatDistanceToNow } from 'date-fns';

type TabType = 'available' | 'active' | 'completed';

// Every step the rider still owns. "At the laundry" and "cleaned" used to be
// missing, so orders vanished from this tab half-way through.
const ACTIVE_STATUSES: LaundryOrderStatus[] = [
  'assigned',
  'picked_up',
  'in_cleaning',
  'cleaned',
  'out_for_delivery',
];

const COMPLETED_STATUSES: LaundryOrderStatus[] = ['delivered', 'completed'];

export default function LaundryDriverScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);
  const riderQuery = useRiderAccount();
  const isStaff = useIsAdmin();
  // Pending orders carry customers' addresses, so the database shows them only
  // to verified riders (patch 019). Say so instead of an unexplained empty list.
  const canTakeOrders = isStaff || riderQuery.data?.status === 'active';

  const [selectedTab, setSelectedTab] = useState<TabType>('available');
  const [availableOrders, setAvailableOrders] = useState<LaundryOrder[]>([]);
  const [activeOrders, setActiveOrders] = useState<LaundryOrder[]>([]);
  const [completedOrders, setCompletedOrders] = useState<LaundryOrder[]>([]);
  const [stats, setStats] = useState<{
    total_pickups: number;
    total_deliveries: number;
    active_jobs: number;
    total_earned: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accepting, setAccepting] = useState<string | null>(null);

  const loadOrders = async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);

    try {
      const [available, active, completed, statsData] = await Promise.all([
        laundryApi.getAvailableOrders({ limit: 20 }),
        laundryApi.getMyDriverOrders({ status: ACTIVE_STATUSES, limit: 20 }),
        laundryApi.getMyDriverOrders({ status: COMPLETED_STATUSES, limit: 10 }),
        laundryApi.getDriverStats(),
      ]);

      setAvailableOrders(available);
      setActiveOrders(active);
      setCompletedOrders(completed);
      setStats(statsData);
    } catch (error) {
      const appError = toAppError(error, 'Could not load orders.');
      showToast(appError.message, 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const handleAcceptOrder = async (orderId: string) => {
    // confirmAction, not Alert.alert: Alert's buttons do nothing on the web build.
    const ok = await confirmAction({
      title: 'Accept this pickup?',
      message: 'You will collect the clothes, take them for cleaning and bring them back.',
      confirmLabel: 'Accept',
    });
    if (!ok) return;

    setAccepting(orderId);
    try {
      await laundryApi.acceptOrder(orderId);
      showToast('Order accepted!', 'success');
      await loadOrders();
      setSelectedTab('active');
    } catch (error) {
      const appError = toAppError(error, 'Could not accept order.');
      showToast(appError.message, 'error');
    } finally {
      setAccepting(null);
    }
  };

  const handleOrderPress = (orderId: string) => {
    router.push(`/laundry/driver/${orderId}`);
  };

  const renderAvailableOrder = ({ item }: { item: LaundryOrder }) => (
    <Card style={styles.orderCard}>
      <View style={styles.orderHeader}>
        <View style={styles.orderInfo}>
          <Text variant="subheading">K{item.pickup_fee.toFixed(2)} Pickup Fee</Text>
          <Text variant="caption" tone="secondary">
            {item.total_items} items • K{item.total_amount.toFixed(2)} total
          </Text>
        </View>
        <Badge label="Available" tone="success" />
      </View>

      <View style={styles.orderDetails}>
        <View style={styles.detailRow}>
          <Icon name="location-outline" size={18} color={colors.textSecondary} />
          <Text variant="body" numberOfLines={2} style={styles.detailText}>
            {item.pickup_address}
          </Text>
        </View>
        {/* The customer's number is shown once the order is accepted, not before. */}
        {item.preferred_pickup_time && (
          <View style={styles.detailRow}>
            <Icon name="time-outline" size={18} color={colors.textSecondary} />
            <Text variant="body">{item.preferred_pickup_time}</Text>
          </View>
        )}
        <View style={styles.detailRow}>
          <Icon name="calendar-outline" size={18} color={colors.textSecondary} />
          <Text variant="caption" tone="secondary">
            Ordered {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
          </Text>
        </View>
      </View>

      <View style={styles.orderActions}>
        <Button
          label="View Details"
          onPress={() => handleOrderPress(item.id)}
          variant="outline"
          size="sm"
          style={styles.actionButton}
        />
        <Button
          label="Accept"
          onPress={() => handleAcceptOrder(item.id)}
          loading={accepting === item.id}
          size="sm"
          style={styles.actionButton}
        />
      </View>
    </Card>
  );

  const renderActiveOrder = ({ item }: { item: LaundryOrder }) => {
    const isPickup = item.status === 'assigned' || item.status === 'picked_up';
    // No delivery address: the clothes go back to the pickup address.
    const isDelivery = item.status === 'out_for_delivery' && Boolean(item.delivery_address);

    return (
      <TouchableOpacity onPress={() => handleOrderPress(item.id)} activeOpacity={0.7}>
        <Card style={styles.orderCard}>
          <View style={styles.orderHeader}>
            <View style={styles.orderInfo}>
              <Text variant="bodyStrong">Order #{item.id.slice(0, 8)}</Text>
              <Text variant="caption" tone="secondary">
                {item.total_items} items • K
                {isPickup ? item.pickup_fee.toFixed(2) : item.delivery_fee.toFixed(2)} fee
              </Text>
            </View>
            <Badge
              label={LAUNDRY_STATUS_LABELS[item.status]}
              tone={item.status === 'cancelled' ? 'danger' : item.status === 'completed' ? 'success' : 'info'}
            />
          </View>

          <View style={styles.orderDetails}>
            <View style={styles.detailRow}>
              <Icon name="location-outline" size={18} color={colors.textSecondary} />
              <Text variant="body" numberOfLines={2} style={styles.detailText}>
                {isDelivery ? item.delivery_address : item.pickup_address}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Icon name="call-outline" size={18} color={colors.textSecondary} />
              <Text variant="body">
                {isDelivery ? item.delivery_phone : item.pickup_phone}
              </Text>
            </View>
          </View>

          <View style={styles.orderFooter}>
            <Text variant="captionStrong" tone="accent">
              {isPickup
                ? 'Pickup in progress'
                : item.status === 'in_cleaning' || item.status === 'cleaned'
                  ? 'At the laundry'
                  : 'Delivery in progress'}
            </Text>
            <Icon name="chevron-forward" size={20} color={colors.accent} />
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  const renderCompletedOrder = ({ item }: { item: LaundryOrder }) => (
    <TouchableOpacity onPress={() => handleOrderPress(item.id)} activeOpacity={0.7}>
      <Card style={styles.orderCard}>
        <View style={styles.orderHeader}>
          <View style={styles.orderInfo}>
            <Text variant="bodyStrong">Order #{item.id.slice(0, 8)}</Text>
            <Text variant="caption" tone="secondary">
              {/* Delivered orders have no completed_at until the customer
                  confirms; new Date(null) read as "56 years ago". */}
              {item.completed_at ? 'Completed' : 'Delivered'}{' '}
              {formatDistanceToNow(new Date(item.completed_at ?? item.actual_delivery_time ?? item.updated_at), {
                addSuffix: true,
              })}
            </Text>
          </View>
          <Text variant="bodyStrong" tone="success">
            K{(item.pickup_fee + (item.delivery_fee || 0)).toFixed(2)}
          </Text>
        </View>
      </Card>
    </TouchableOpacity>
  );

  const renderEmpty = () => (
    <View style={styles.emptyContainer}>
      <Icon
        name={
          selectedTab === 'available'
            ? 'search-outline'
            : selectedTab === 'active'
            ? 'list-outline'
            : 'checkmark-done-outline'
        }
        size={80}
        color={colors.textMuted}
      />
      <Text variant="subheading" tone="secondary" center>
        {selectedTab === 'available' && (canTakeOrders ? 'No available orders' : 'For verified riders')}
        {selectedTab === 'active' && 'No active orders'}
        {selectedTab === 'completed' && 'No completed orders yet'}
      </Text>
      <Text variant="body" tone="secondary" center style={styles.emptyText}>
        {selectedTab === 'available' &&
          (canTakeOrders
            ? 'Check back soon for new laundry pickup requests'
            : 'Laundry pickups go to verified riders. Activate your rider account to see and accept them.')}
        {selectedTab === 'active' && 'Accept orders to start earning'}
        {selectedTab === 'completed' && 'Your completed orders will appear here'}
      </Text>
      {selectedTab === 'available' && !canTakeOrders && !riderQuery.isPending ? (
        <Button label="Rider account" icon="bicycle-outline" onPress={() => router.push('/rider')} />
      ) : null}
    </View>
  );

  const renderHeader = () => (
    <View style={styles.header}>
      {/* Stats */}
      {stats && (
        <Card style={styles.statsCard}>
          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text variant="heading" tone="accent">
                {stats.active_jobs}
              </Text>
              <Text variant="caption" tone="secondary">
                Active Jobs
              </Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statItem}>
              <Text variant="heading">{stats.total_pickups}</Text>
              <Text variant="caption" tone="secondary">
                Pickups
              </Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statItem}>
              <Text variant="heading">{stats.total_deliveries}</Text>
              <Text variant="caption" tone="secondary">
                Deliveries
              </Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statItem}>
              <Text variant="heading" tone="success">
                K{stats.total_earned.toFixed(0)}
              </Text>
              <Text variant="caption" tone="secondary">
                Earned
              </Text>
            </View>
          </View>
        </Card>
      )}

      {/* Tabs */}
      <SegmentedControl
        segments={[
          { value: 'available', label: 'Available' },
          { value: 'active', label: 'Active' },
          { value: 'completed', label: 'Completed' },
        ]}
        value={selectedTab}
        onChange={setSelectedTab}
      />
    </View>
  );

  const data =
    selectedTab === 'available'
      ? availableOrders
      : selectedTab === 'active'
      ? activeOrders
      : completedOrders;

  const renderItem =
    selectedTab === 'available'
      ? renderAvailableOrder
      : selectedTab === 'active'
      ? renderActiveOrder
      : renderCompletedOrder;

  return (
    <Screen loading={loading} safeTop={false}>
      <FlatList
        data={data}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={!loading ? renderEmpty : null}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadOrders(true)} />
        }
      />
    </Screen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    listContent: { padding: spacing.lg },
    header: { gap: spacing.lg, marginBottom: spacing.md },
    statsCard: { padding: spacing.lg },
    statsRow: { flexDirection: 'row', alignItems: 'center' },
    statItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
    divider: {
      width: 1,
      height: 40,
      backgroundColor: colors.border,
    },
    orderCard: { padding: spacing.lg, marginBottom: spacing.md, gap: spacing.md },
    orderHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    orderInfo: { flex: 1, gap: spacing.xxs },
    orderDetails: { gap: spacing.sm },
    detailRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    detailText: { flex: 1 },
    orderActions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    actionButton: { flex: 1 },
    orderFooter: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    emptyContainer: {
      alignItems: 'center',
      paddingVertical: spacing.xxl * 2,
      gap: spacing.md,
    },
    emptyText: { maxWidth: 280 },
  });
