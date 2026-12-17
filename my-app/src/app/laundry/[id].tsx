/**
 * Chapa Express - Laundry Order Detail Screen
 * 
 * Detailed view of a single laundry order with tracking and actions.
 */

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Button, Card, Icon, Screen, Text } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { laundryApi } from '@/lib/api/laundry';
import { toAppError } from '@/lib/api/errors';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import {
  LAUNDRY_ITEM_LABELS,
  LAUNDRY_SERVICE_LABELS,
  LAUNDRY_STATUS_COLORS,
  LAUNDRY_STATUS_LABELS,
  type LaundryOrder,
  type LaundryOrderEvent,
  type LaundryOrderItem,
} from '@/types/laundry';
import { confirmAction } from '@/utils/confirm';
import { format } from 'date-fns';

export default function LaundryOrderDetailScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const showToast = useUIStore((state) => state.showToast);

  const [order, setOrder] = useState<LaundryOrder | null>(null);
  const [events, setEvents] = useState<LaundryOrderEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);

  const loadOrder = async () => {
    if (!id) return;

    setLoading(true);
    try {
      const [orderData, eventsData] = await Promise.all([
        laundryApi.getOrder(id),
        laundryApi.getOrderEvents(id),
      ]);

      if (!orderData) {
        showToast('Order not found', 'error');
        router.back();
        return;
      }

      setOrder(orderData);
      setEvents(eventsData);
    } catch (error) {
      const appError = toAppError(error, 'Could not load order.');
      showToast(appError.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrder();
  }, [id]);

  const handleCancelOrder = async () => {
    if (!order) return;
    // confirmAction, not Alert.alert: Alert's buttons do nothing on the web build.
    const ok = await confirmAction({
      title: 'Cancel this order?',
      message: 'Your pickup will be called off. This cannot be undone.',
      confirmLabel: 'Yes, cancel',
      destructive: true,
    });
    if (!ok) return;

    setCancelling(true);
    try {
      await laundryApi.cancelOrder(order.id, 'Cancelled by the customer');
      showToast('Order cancelled', 'success');
      router.back();
    } catch (error) {
      const appError = toAppError(error, 'Could not cancel order.');
      showToast(appError.message, 'error');
    } finally {
      setCancelling(false);
    }
  };

  const handleCompleteOrder = async () => {
    if (!order) return;
    try {
      await laundryApi.updateOrderStatus({
        order_id: order.id,
        status: 'completed',
        note: 'Confirmed by student',
      });
      showToast('Order marked as complete', 'success');
      await loadOrder();
    } catch (error) {
      const appError = toAppError(error, 'Could not complete order.');
      showToast(appError.message, 'error');
    }
  };

  if (!order) {
    return <Screen loading={loading} />;
  }

  const items = order.items as unknown as LaundryOrderItem[];
  const statusColor = LAUNDRY_STATUS_COLORS[order.status];
  const canCancel = ['pending', 'assigned'].includes(order.status);
  const canComplete = order.status === 'delivered';
  const isActive = !['completed', 'cancelled'].includes(order.status);

  return (
    <Screen loading={loading}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxl },
        ]}
      >
        {/* Status Header */}
        <Card style={styles.statusCard}>
          <View style={styles.statusHeader}>
            <View style={[styles.statusIcon, { backgroundColor: statusColor + '20' }]}>
              <Icon
                name={
                  order.status === 'completed'
                    ? 'checkmark-circle'
                    : order.status === 'cancelled'
                    ? 'close-circle'
                    : 'time'
                }
                size={32}
                color={statusColor}
              />
            </View>
            <View style={styles.statusInfo}>
              <Badge
                label={LAUNDRY_STATUS_LABELS[order.status]}
                tone={order.status === 'cancelled' ? 'danger' : order.status === 'completed' ? 'success' : 'info'}
              />
              <Text variant="caption" tone="secondary">
                Order #{order.id.slice(0, 8)}
              </Text>
            </View>
          </View>

          <Text variant="body" tone="secondary" center style={styles.statusDescription}>
            {order.status === 'pending' && 'Waiting for driver to accept pickup'}
            {order.status === 'assigned' && 'Driver is on the way to pick up your laundry'}
            {order.status === 'picked_up' && 'Your clothes have been picked up'}
            {order.status === 'in_cleaning' && 'Your laundry is being cleaned'}
            {order.status === 'cleaned' && 'Cleaning complete! Ready for delivery'}
            {order.status === 'out_for_delivery' && 'Driver is delivering your clean clothes'}
            {order.status === 'delivered' && 'Your order has been delivered'}
            {order.status === 'completed' && 'Order completed successfully'}
            {order.status === 'cancelled' && 'This order was cancelled'}
          </Text>

          {order.actual_pickup_time && (
            <View style={styles.timeInfo}>
              <Icon name="calendar-outline" size={16} color={colors.textSecondary} />
              <Text variant="caption" tone="secondary">
                Picked up: {format(new Date(order.actual_pickup_time), 'MMM d, h:mm a')}
              </Text>
            </View>
          )}
          {order.actual_delivery_time && (
            <View style={styles.timeInfo}>
              <Icon name="calendar-outline" size={16} color={colors.textSecondary} />
              <Text variant="caption" tone="secondary">
                Delivered: {format(new Date(order.actual_delivery_time), 'MMM d, h:mm a')}
              </Text>
            </View>
          )}
        </Card>

        {/* Items */}
        <Card style={styles.section}>
          <Text variant="subheading" style={styles.sectionTitle}>
            Items ({order.total_items})
          </Text>
          {items.map((item, index) => (
            <View key={index} style={styles.itemRow}>
              <View style={styles.itemInfo}>
                <Text variant="bodyStrong">{LAUNDRY_ITEM_LABELS[item.item_type]}</Text>
                <Text variant="caption" tone="secondary">
                  {LAUNDRY_SERVICE_LABELS[item.service_type]}
                </Text>
              </View>
              <View style={styles.itemPricing}>
                <Text variant="body" tone="secondary">
                  {item.quantity} × K{item.price_per_item.toFixed(2)}
                </Text>
                <Text variant="bodyStrong">
                  K{(item.quantity * item.price_per_item).toFixed(2)}
                </Text>
              </View>
            </View>
          ))}
        </Card>

        {/* Pickup Details */}
        <Card style={styles.section}>
          <Text variant="subheading" style={styles.sectionTitle}>
            Pickup Details
          </Text>
          <View style={styles.detailRow}>
            <Icon name="location-outline" size={20} color={colors.textSecondary} />
            <View style={styles.detailText}>
              <Text variant="caption" tone="secondary">
                Address
              </Text>
              <Text variant="body">{order.pickup_address}</Text>
            </View>
          </View>
          <View style={styles.detailRow}>
            <Icon name="call-outline" size={20} color={colors.textSecondary} />
            <View style={styles.detailText}>
              <Text variant="caption" tone="secondary">
                Phone
              </Text>
              <Text variant="body">{order.pickup_phone}</Text>
            </View>
          </View>
          {order.preferred_pickup_time && (
            <View style={styles.detailRow}>
              <Icon name="time-outline" size={20} color={colors.textSecondary} />
              <View style={styles.detailText}>
                <Text variant="caption" tone="secondary">
                  Preferred Time
                </Text>
                <Text variant="body">{order.preferred_pickup_time}</Text>
              </View>
            </View>
          )}
          {order.pickup_notes && (
            <View style={styles.detailRow}>
              <Icon name="information-circle-outline" size={20} color={colors.textSecondary} />
              <View style={styles.detailText}>
                <Text variant="caption" tone="secondary">
                  Notes
                </Text>
                <Text variant="body">{order.pickup_notes}</Text>
              </View>
            </View>
          )}
        </Card>

        {/* Delivery Details */}
        {order.delivery_address && (
          <Card style={styles.section}>
            <Text variant="subheading" style={styles.sectionTitle}>
              Delivery Details
            </Text>
            <View style={styles.detailRow}>
              <Icon name="location-outline" size={20} color={colors.textSecondary} />
              <View style={styles.detailText}>
                <Text variant="caption" tone="secondary">
                  Address
                </Text>
                <Text variant="body">{order.delivery_address}</Text>
              </View>
            </View>
            {order.delivery_phone && (
              <View style={styles.detailRow}>
                <Icon name="call-outline" size={20} color={colors.textSecondary} />
                <View style={styles.detailText}>
                  <Text variant="caption" tone="secondary">
                    Phone
                  </Text>
                  <Text variant="body">{order.delivery_phone}</Text>
                </View>
              </View>
            )}
            {order.preferred_delivery_time && (
              <View style={styles.detailRow}>
                <Icon name="time-outline" size={20} color={colors.textSecondary} />
                <View style={styles.detailText}>
                  <Text variant="caption" tone="secondary">
                    Preferred Time
                  </Text>
                  <Text variant="body">{order.preferred_delivery_time}</Text>
                </View>
              </View>
            )}
          </Card>
        )}

        {/* Special Instructions */}
        {order.special_instructions && (
          <Card style={styles.section}>
            <Text variant="subheading" style={styles.sectionTitle}>
              Special Instructions
            </Text>
            <Text variant="body">{order.special_instructions}</Text>
          </Card>
        )}

        {/* Price Breakdown */}
        <Card style={styles.section}>
          <Text variant="subheading" style={styles.sectionTitle}>
            Price Breakdown
          </Text>
          <View style={styles.priceRow}>
            <Text variant="body" tone="secondary">
              Subtotal
            </Text>
            <Text variant="body">K{order.subtotal.toFixed(2)}</Text>
          </View>
          <View style={styles.priceRow}>
            <Text variant="body" tone="secondary">
              Pickup Fee
            </Text>
            <Text variant="body">K{order.pickup_fee.toFixed(2)}</Text>
          </View>
          {order.delivery_fee > 0 && (
            <View style={styles.priceRow}>
              <Text variant="body" tone="secondary">
                Delivery Fee
              </Text>
              <Text variant="body">K{order.delivery_fee.toFixed(2)}</Text>
            </View>
          )}
          <View style={[styles.priceRow, styles.totalRow]}>
            <Text variant="subheading">Total</Text>
            <Text variant="subheading" tone="accent">
              K{order.total_amount.toFixed(2)}
            </Text>
          </View>
        </Card>

        {/* Order History */}
        {events.length > 0 && (
          <Card style={styles.section}>
            <Text variant="subheading" style={styles.sectionTitle}>
              Order History
            </Text>
            {events.map((event, index) => (
              <View key={event.id} style={styles.eventRow}>
                <View
                  style={[
                    styles.eventDot,
                    { backgroundColor: LAUNDRY_STATUS_COLORS[event.to_status] },
                  ]}
                />
                <View style={styles.eventContent}>
                  <Text variant="bodyStrong">
                    {LAUNDRY_STATUS_LABELS[event.to_status]}
                  </Text>
                  {event.note && (
                    <Text variant="caption" tone="secondary">
                      {event.note}
                    </Text>
                  )}
                  <Text variant="caption" tone="muted">
                    {format(new Date(event.created_at), 'MMM d, h:mm a')}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        )}

        {/* Actions */}
        <View style={styles.actions}>
          {canComplete && (
            <Button
              label="Confirm Receipt"
              onPress={handleCompleteOrder}
              icon="checkmark-circle-outline"
              size="lg"
            />
          )}
          {canCancel && (
            <Button
              label="Cancel Order"
              onPress={handleCancelOrder}
              loading={cancelling}
              variant="outline"
              icon="close-circle-outline"
            />
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    content: { padding: spacing.lg, gap: spacing.lg },
    statusCard: { padding: spacing.xl, gap: spacing.md, alignItems: 'center' },
    statusHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    statusIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    statusInfo: { gap: spacing.xs, alignItems: 'flex-start' },
    statusDescription: { marginTop: spacing.sm },
    timeInfo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      marginTop: spacing.xs,
    },
    section: { padding: spacing.lg, gap: spacing.md },
    sectionTitle: { marginBottom: spacing.xs },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    itemInfo: { flex: 1, gap: spacing.xxs },
    itemPricing: { alignItems: 'flex-end', gap: spacing.xxs },
    detailRow: {
      flexDirection: 'row',
      gap: spacing.md,
      paddingVertical: spacing.xs,
    },
    detailText: { flex: 1, gap: spacing.xxs },
    priceRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: spacing.xs,
    },
    totalRow: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      marginTop: spacing.sm,
      paddingTop: spacing.md,
    },
    eventRow: {
      flexDirection: 'row',
      gap: spacing.md,
      paddingVertical: spacing.sm,
    },
    eventDot: {
      width: 12,
      height: 12,
      borderRadius: 6,
      marginTop: 4,
    },
    eventContent: { flex: 1, gap: spacing.xxs },
    actions: { gap: spacing.md },
  });
