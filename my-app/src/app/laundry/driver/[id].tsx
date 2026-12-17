/**
 * Chapa Express - Driver Order Management Screen
 * 
 * Drivers manage order status and update pickup/delivery progress.
 */

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Platform,
  Linking,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Button, Card, Icon, Screen, Text, type IconName } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { laundryApi } from '@/lib/api/laundry';
import { toAppError } from '@/lib/api/errors';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import {
  LAUNDRY_ITEM_LABELS,
  LAUNDRY_SERVICE_LABELS,
  LAUNDRY_STATUS_LABELS,
  type LaundryOrder,
  type LaundryOrderItem,
  type LaundryOrderStatus,
} from '@/types/laundry';
import { confirmAction } from '@/utils/confirm';
import { format } from 'date-fns';

/**
 * The rider walks each order from pickup to hand-over, one step at a time.
 * Only "pickup" and "delivered" used to exist, so an order stopped at
 * "picked up" for ever; these are the same steps the database allows
 * (patch 019).
 */
const NEXT_STEP: Partial<
  Record<LaundryOrderStatus, { to: LaundryOrderStatus; label: string; question: string; note: string; icon: IconName }>
> = {
  assigned: {
    to: 'picked_up',
    label: 'Confirm pickup',
    question: 'Have you collected the laundry from the customer?',
    note: 'Items picked up by rider',
    icon: 'bag-check-outline',
  },
  picked_up: {
    to: 'in_cleaning',
    label: 'Dropped at the laundry',
    question: 'Have you handed the clothes in for cleaning?',
    note: 'Handed in for cleaning',
    icon: 'water-outline',
  },
  in_cleaning: {
    to: 'cleaned',
    label: 'Cleaning finished',
    question: 'Is the cleaning done and the order ready to go back?',
    note: 'Cleaning finished',
    icon: 'sparkles-outline',
  },
  cleaned: {
    to: 'out_for_delivery',
    label: 'Head out for delivery',
    question: 'Are you taking the clean clothes back to the customer now?',
    note: 'Out for delivery',
    icon: 'bicycle-outline',
  },
  out_for_delivery: {
    to: 'delivered',
    label: 'Confirm delivery',
    question: 'Have you handed the clean laundry to the customer?',
    note: 'Items delivered to customer',
    icon: 'checkmark-done-outline',
  },
};

export default function DriverOrderManagementScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const showToast = useUIStore((state) => state.showToast);

  const [order, setOrder] = useState<LaundryOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  const loadOrder = async () => {
    if (!id) return;

    setLoading(true);
    try {
      const orderData = await laundryApi.getOrder(id);
      if (!orderData) {
        showToast('Order not found', 'error');
        router.back();
        return;
      }
      setOrder(orderData);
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

  const handleUpdateStatus = async (newStatus: LaundryOrderStatus, note?: string) => {
    if (!order) return;

    setUpdating(true);
    try {
      await laundryApi.updateOrderStatus({
        order_id: order.id,
        status: newStatus,
        note,
      });
      showToast('Status updated', 'success');
      await loadOrder();
    } catch (error) {
      const appError = toAppError(error, 'Could not update status.');
      showToast(appError.message, 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleNextStep = async () => {
    const step = order ? NEXT_STEP[order.status] : undefined;
    if (!step) return;
    // confirmAction, not Alert.alert: Alert's buttons do nothing on the web build.
    const ok = await confirmAction({ title: step.label, message: step.question, confirmLabel: 'Yes' });
    if (ok) await handleUpdateStatus(step.to, step.note);
  };

  const handleCall = (phone: string) => {
    Linking.openURL(`tel:${phone}`);
  };

  const handleNavigate = (latitude: number, longitude: number, address: string) => {
    const url = Platform.select({
      ios: `maps:?q=${latitude},${longitude}`,
      android: `geo:${latitude},${longitude}?q=${latitude},${longitude}(${encodeURIComponent(
        address
      )})`,
      default: `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
    });
    Linking.openURL(url);
  };

  if (!order) {
    return <Screen loading={loading} />;
  }

  const items = order.items as unknown as LaundryOrderItem[];
  const isPickupPhase = ['assigned', 'picked_up'].includes(order.status);
  // From "cleaned" on, the rider is heading back to the customer.
  const isDeliveryPhase = ['cleaned', 'out_for_delivery', 'delivered'].includes(order.status);
  const nextStep = NEXT_STEP[order.status];

  // No delivery address means the clothes go back where they came from. This
  // used to show a blank address with dead Call and Navigate buttons.
  const returnsToPickup = !order.delivery_address;
  const useReturn = isDeliveryPhase && !returnsToPickup;
  const currentAddress = useReturn ? order.delivery_address : order.pickup_address;
  const currentPhone = (useReturn ? order.delivery_phone : null) ?? order.pickup_phone;
  const currentLatitude = useReturn ? order.delivery_latitude : order.pickup_latitude;
  const currentLongitude = useReturn ? order.delivery_longitude : order.pickup_longitude;

  return (
    <Screen loading={loading}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxl },
        ]}
      >
        {/* Status Card */}
        <Card style={styles.statusCard}>
          <View style={styles.statusRow}>
            <Badge
              label={LAUNDRY_STATUS_LABELS[order.status]}
              tone={order.status === 'cancelled' ? 'danger' : order.status === 'completed' ? 'success' : 'info'}
            />
            <Text variant="caption" tone="secondary">
              Order #{order.id.slice(0, 8)}
            </Text>
          </View>

          <View style={styles.earnings}>
            <Icon name="cash-outline" size={24} color={colors.success} />
            <View>
              <Text variant="caption" tone="secondary">
                Your Earnings
              </Text>
              <Text variant="heading" tone="success">
                K
                {isPickupPhase
                  ? order.pickup_fee.toFixed(2)
                  : (order.pickup_fee + order.delivery_fee).toFixed(2)}
              </Text>
            </View>
          </View>

          {isPickupPhase && (
            <Text variant="body" tone="secondary" center>
              Pickup fee: K{order.pickup_fee.toFixed(2)}
            </Text>
          )}
          {isDeliveryPhase && order.delivery_fee > 0 && (
            <Text variant="body" tone="secondary" center>
              Delivery fee: K{order.delivery_fee.toFixed(2)}
            </Text>
          )}
        </Card>

        {/* Current Task */}
        <Card style={styles.section}>
          <View style={styles.taskHeader}>
            <Icon
              name={isDeliveryPhase ? 'car-outline' : 'bag-handle-outline'}
              size={32}
              color={colors.accent}
            />
            <View style={styles.taskInfo}>
              <Text variant="subheading">
                {isDeliveryPhase ? (returnsToPickup ? 'Return to the customer' : 'Delivery location') : 'Pickup location'}
              </Text>
              <Text variant="caption" tone="secondary">
                {isPickupPhase
                  ? 'Collect the laundry items'
                  : isDeliveryPhase
                    ? 'Deliver the clean clothes'
                    : 'At the laundry — the customer is here when it is ready'}
              </Text>
            </View>
          </View>

          <View style={styles.locationCard}>
            <View style={styles.detailRow}>
              <Icon name="location" size={20} color={colors.accent} />
              <Text variant="bodyStrong" style={styles.detailText}>
                {currentAddress}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.detailRow}
              onPress={() => handleCall(currentPhone!)}
            >
              <Icon name="call" size={20} color={colors.accent} />
              <Text variant="bodyStrong" tone="accent">
                {currentPhone}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.actionButtons}>
            <Button
              label="Call Customer"
              onPress={() => handleCall(currentPhone!)}
              icon="call-outline"
              variant="outline"
              style={styles.actionButton}
            />
            <Button
              label="Navigate"
              onPress={() =>
                handleNavigate(currentLatitude!, currentLongitude!, currentAddress!)
              }
              icon="navigate-outline"
              variant="outline"
              style={styles.actionButton}
            />
          </View>
        </Card>

        {/* Items List */}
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
              <Text variant="body" tone="secondary">
                × {item.quantity}
              </Text>
            </View>
          ))}
        </Card>

        {/* Special Instructions */}
        {(order.special_instructions || order.pickup_notes || order.delivery_notes) && (
          <Card style={styles.section}>
            <Text variant="subheading" style={styles.sectionTitle}>
              Important Notes
            </Text>
            {order.special_instructions && (
              <View style={styles.noteCard}>
                <Icon name="alert-circle-outline" size={20} color={colors.warning} />
                <View style={styles.noteText}>
                  <Text variant="captionStrong">Special Instructions</Text>
                  <Text variant="body">{order.special_instructions}</Text>
                </View>
              </View>
            )}
            {isPickupPhase && order.pickup_notes && (
              <View style={styles.noteCard}>
                <Icon name="information-circle-outline" size={20} color={colors.info} />
                <View style={styles.noteText}>
                  <Text variant="captionStrong">Pickup Notes</Text>
                  <Text variant="body">{order.pickup_notes}</Text>
                </View>
              </View>
            )}
            {isDeliveryPhase && order.delivery_notes && (
              <View style={styles.noteCard}>
                <Icon name="information-circle-outline" size={20} color={colors.info} />
                <View style={styles.noteText}>
                  <Text variant="captionStrong">Delivery Notes</Text>
                  <Text variant="body">{order.delivery_notes}</Text>
                </View>
              </View>
            )}
          </Card>
        )}

        {/* Preferred Times */}
        {((isPickupPhase && order.preferred_pickup_time) ||
          (isDeliveryPhase && order.preferred_delivery_time)) && (
          <Card style={styles.section}>
            <View style={styles.detailRow}>
              <Icon name="time-outline" size={20} color={colors.textSecondary} />
              <View style={styles.detailText}>
                <Text variant="caption" tone="secondary">
                  Preferred Time
                </Text>
                <Text variant="body">
                  {isPickupPhase ? order.preferred_pickup_time : order.preferred_delivery_time}
                </Text>
              </View>
            </View>
          </Card>
        )}

        {/* Order Info */}
        <Card style={styles.section}>
          <Text variant="subheading" style={styles.sectionTitle}>
            Order Information
          </Text>
          <View style={styles.infoRow}>
            <Text variant="body" tone="secondary">
              Order Total
            </Text>
            <Text variant="bodyStrong">K{order.total_amount.toFixed(2)}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text variant="body" tone="secondary">
              Created
            </Text>
            <Text variant="body">{format(new Date(order.created_at), 'MMM d, h:mm a')}</Text>
          </View>
          {order.actual_pickup_time && (
            <View style={styles.infoRow}>
              <Text variant="body" tone="secondary">
                Picked Up
              </Text>
              <Text variant="body">
                {format(new Date(order.actual_pickup_time), 'MMM d, h:mm a')}
              </Text>
            </View>
          )}
        </Card>

        {/* Next step */}
        <View style={styles.mainActions}>
          {nextStep ? (
            <Button
              label={nextStep.label}
              onPress={() => void handleNextStep()}
              loading={updating}
              icon={nextStep.icon}
              size="lg"
            />
          ) : order.status === 'delivered' ? (
            <Text variant="caption" tone="secondary" center>
              Delivered. The customer confirms receipt in their app.
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </Screen>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    content: { padding: spacing.lg, gap: spacing.lg },
    statusCard: { padding: spacing.xl, gap: spacing.md, alignItems: 'center' },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    earnings: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginTop: spacing.md,
    },
    section: { padding: spacing.lg, gap: spacing.md },
    sectionTitle: { marginBottom: spacing.xs },
    taskHeader: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    taskInfo: { flex: 1, gap: spacing.xxs },
    locationCard: {
      backgroundColor: colors.surface,
      padding: spacing.md,
      borderRadius: 12,
      gap: spacing.sm,
    },
    detailRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
    detailText: { flex: 1 },
    actionButtons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
    actionButton: { flex: 1 },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    itemInfo: { flex: 1, gap: spacing.xxs },
    noteCard: {
      flexDirection: 'row',
      gap: spacing.md,
      padding: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: 12,
    },
    noteText: { flex: 1, gap: spacing.xxs },
    infoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: spacing.xs,
    },
    mainActions: { gap: spacing.md },
  });
