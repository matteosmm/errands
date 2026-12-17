/**
 * Chapa Express - New Laundry Order Screen
 * 
 * Students create laundry orders by selecting items, quantities, and services.
 */

import { FeatureGate } from '@/components/ui/FeatureGate';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Icon, Input, Text } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { laundryApi } from '@/lib/api/laundry';
import { toAppError } from '@/lib/api/errors';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import {
  DEFAULT_LAUNDRY_PRICING,
  LAUNDRY_ITEM_LABELS,
  LAUNDRY_SERVICE_LABELS,
  type LaundryItemType,
  type LaundryOrderItem,
  type LaundryServiceType,
} from '@/types/laundry';

type OrderItem = {
  item_type: LaundryItemType;
  service_type: LaundryServiceType;
  quantity: number;
};

const ITEM_TYPES: LaundryItemType[] = [
  'shirt',
  'pants',
  'dress',
  'jacket',
  'underwear',
  'socks',
  'bedsheet',
  'towel',
  'blanket',
  'other',
];

const SERVICE_TYPES: LaundryServiceType[] = ['wash_fold', 'wash_iron', 'dry_clean', 'iron_only'];

function NewLaundryOrderScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const { service } = useLocalSearchParams<{ service?: string }>();
  const submitLock = useRef(false);
  const insets = useSafeAreaInsets();
  const showToast = useUIStore((state) => state.showToast);
  const profile = useAuthStore((state) => state.profile);

  const [items, setItems] = useState<OrderItem[]>([]);
  const [selectedItemType, setSelectedItemType] = useState<LaundryItemType>('shirt');
  const [selectedService, setSelectedService] = useState<LaundryServiceType>(SERVICE_TYPES.includes(service as LaundryServiceType) ? service as LaundryServiceType : 'wash_fold');
  const [quantity, setQuantity] = useState('1');

  const [pickupAddress, setPickupAddress] = useState(profile?.area || '');
  const [pickupPhone, setPickupPhone] = useState(profile?.phone || '');
  const [pickupNotes, setPickupNotes] = useState('');
  const [preferredPickupTime, setPreferredPickupTime] = useState('');

  const [useDelivery, setUseDelivery] = useState(true);
  const [deliveryAddress, setDeliveryAddress] = useState(profile?.area || '');
  const [deliveryPhone, setDeliveryPhone] = useState(profile?.phone || '');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [preferredDeliveryTime, setPreferredDeliveryTime] = useState('');

  const [specialInstructions, setSpecialInstructions] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const addItem = () => {
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      showToast('Enter a whole quantity from 1 to 99.', 'error');
      return;
    }
    const existing = items.find((item) => item.item_type === selectedItemType && item.service_type === selectedService);
    if ((existing?.quantity ?? 0) + qty > 99) {
      showToast('You can add up to 99 of each item and service.', 'error');
      return;
    }
    setItems((current) => existing
      ? current.map((item) => item.item_type === selectedItemType && item.service_type === selectedService ? { ...item, quantity: item.quantity + qty } : item)
      : [...current, { item_type: selectedItemType, service_type: selectedService, quantity: qty }]);
    setQuantity('1');
    showToast('Added to your laundry bag', 'success');
  };

  const removeItem = (index: number) => setItems((current) => current.filter((_, i) => i !== index));
  const incrementItem = (index: number) => setItems((current) => current.map((item, i) => i === index ? { ...item, quantity: Math.min(99, item.quantity + 1) } : item));
  const decrementItem = (index: number) => setItems((current) => current.flatMap((item, i) => i !== index ? [item] : item.quantity > 1 ? [{ ...item, quantity: item.quantity - 1 }] : []));

  const calculateSubtotal = () => {
    return items.reduce((sum, item) => {
      const price = DEFAULT_LAUNDRY_PRICING[item.service_type][item.item_type];
      return sum + price * item.quantity;
    }, 0);
  };

  const calculateTotal = () => {
    const subtotal = calculateSubtotal();
    const pickupFee = 20;
    const deliveryFee = useDelivery ? 20 : 0;
    return subtotal + pickupFee + deliveryFee;
  };

  const handleSubmit = async () => {
    if (submitLock.current) return;
    if (items.length === 0) {
      showToast('Please add at least one item', 'error');
      return;
    }

    if (!pickupAddress.trim() || !pickupPhone.trim()) {
      showToast('Please provide pickup address and phone', 'error');
      return;
    }

    if (useDelivery && (!deliveryAddress.trim() || !deliveryPhone.trim())) {
      showToast('Please provide delivery address and phone', 'error');
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    try {
      const orderItems: LaundryOrderItem[] = items.map((item) => ({
        item_type: item.item_type,
        quantity: item.quantity,
        service_type: item.service_type,
        price_per_item: DEFAULT_LAUNDRY_PRICING[item.service_type][item.item_type],
      }));

      await laundryApi.createOrder({
        items: orderItems,
        pickup_address: pickupAddress.trim(),
        pickup_latitude: profile?.latitude || -15.4167,
        pickup_longitude: profile?.longitude || 28.2833,
        pickup_phone: pickupPhone.trim(),
        pickup_notes: pickupNotes.trim() || undefined,
        preferred_pickup_time: preferredPickupTime.trim() || undefined,
        delivery_address: useDelivery ? deliveryAddress.trim() : undefined,
        delivery_latitude: useDelivery ? profile?.latitude || -15.4167 : undefined,
        delivery_longitude: useDelivery ? profile?.longitude || 28.2833 : undefined,
        delivery_phone: useDelivery ? deliveryPhone.trim() : undefined,
        delivery_notes: useDelivery ? deliveryNotes.trim() || undefined : undefined,
        preferred_delivery_time: useDelivery ? preferredDeliveryTime.trim() || undefined : undefined,
        special_instructions: specialInstructions.trim() || undefined,
      });

      showToast('Order created successfully!', 'success');
      router.back();
    } catch (error) {
      const appError = toAppError(error, 'Could not create order.');
      showToast(appError.message, 'error');
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  const subtotal = calculateSubtotal();
  const total = calculateTotal();

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.header}>
          <Icon name="shirt-outline" size={40} color={colors.accent} />
          <Text variant="heading">Chapa Express Laundry</Text>
          <Text variant="body" tone="secondary">
            Select your items and we'll take care of the rest
          </Text>
        </View>

        {/* Item Selection */}
        <Card style={styles.section}>
          <Text variant="subheading" style={styles.sectionTitle}>
            1. Build your laundry bag
          </Text>

          <View style={styles.pickerRow}>
            <View style={styles.pickerContainer}>
              <Text variant="caption" tone="secondary" style={styles.pickerLabel}>
                Item Type
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.picker}>
                {ITEM_TYPES.map((type) => (
                  <TouchableOpacity
                    key={type}
                    style={[
                      styles.pickerOption,
                      selectedItemType === type && styles.pickerOptionSelected,
                    ]}
                    onPress={() => setSelectedItemType(type)}
                  >
                    <Text
                      variant="captionStrong"
                      tone={selectedItemType === type ? 'accent' : 'secondary'}
                    >
                      {LAUNDRY_ITEM_LABELS[type]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>

          <View style={styles.pickerRow}>
            <View style={styles.pickerContainer}>
              <Text variant="caption" tone="secondary" style={styles.pickerLabel}>
                Service Type
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.picker}>
                {SERVICE_TYPES.map((service) => (
                  <TouchableOpacity
                    key={service}
                    style={[
                      styles.pickerOption,
                      selectedService === service && styles.pickerOptionSelected,
                    ]}
                    onPress={() => setSelectedService(service)}
                  >
                    <Text
                      variant="captionStrong"
                      tone={selectedService === service ? 'accent' : 'secondary'}
                    >
                      {LAUNDRY_SERVICE_LABELS[service]}
                    </Text>
                    <Text variant="caption" tone="muted">
                      K{DEFAULT_LAUNDRY_PRICING[service][selectedItemType]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>

          <View style={styles.quotePreview}>
            <Text variant="caption" tone="secondary">{LAUNDRY_ITEM_LABELS[selectedItemType]} / {LAUNDRY_SERVICE_LABELS[selectedService]}</Text>
            <Text variant="subheading" tone="accent">K{DEFAULT_LAUNDRY_PRICING[selectedService][selectedItemType].toFixed(2)} per item</Text>
          </View>
          <View style={styles.addItemRow}>
            <Input
              label="Quantity"
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="number-pad"
              containerStyle={styles.quantityInput}
            />
            <Button
              label="Add Item"
              onPress={addItem}
              variant="primary"
              style={styles.addButton}
            />
          </View>
        </Card>

        {/* Items List */}
        {items.length > 0 && (
          <Card style={styles.section}>
            <Text variant="subheading" style={styles.sectionTitle}>
              Your Items ({items.reduce((sum, item) => sum + item.quantity, 0)})
            </Text>
            {items.map((item, index) => {
              const price = DEFAULT_LAUNDRY_PRICING[item.service_type][item.item_type];
              return (
                <View key={index} style={styles.itemRow}>
                  <View style={styles.itemInfo}>
                    <Text variant="bodyStrong">{LAUNDRY_ITEM_LABELS[item.item_type]}</Text>
                    <Text variant="caption" tone="secondary">
                      {LAUNDRY_SERVICE_LABELS[item.service_type]} • K{price} each
                    </Text>
                  </View>
                  <View style={styles.itemActions}>
                    <TouchableOpacity accessibilityLabel={`Remove one ${LAUNDRY_ITEM_LABELS[item.item_type]}`} onPress={() => decrementItem(index)} style={styles.itemButton} accessibilityRole="button">
                      <Icon name="remove-circle-outline" size={24} color={colors.textSecondary} />
                    </TouchableOpacity>
                    <Text variant="bodyStrong" style={styles.itemQuantity}>
                      {item.quantity}
                    </Text>
                    <TouchableOpacity accessibilityLabel={`Add one ${LAUNDRY_ITEM_LABELS[item.item_type]}`} disabled={item.quantity >= 99} onPress={() => incrementItem(index)} style={styles.itemButton} accessibilityRole="button">
                      <Icon name="add-circle-outline" size={24} color={colors.accent} />
                    </TouchableOpacity>
                    <Text variant="bodyStrong" style={styles.itemPrice}>
                      K{(price * item.quantity).toFixed(2)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </Card>
        )}

        {/* Pickup Details */}
        <Card style={styles.section}>
          <Text variant="subheading" style={styles.sectionTitle}>
            Pickup Details
          </Text>
          <Input
            label="Pickup Address *"
            value={pickupAddress}
            onChangeText={setPickupAddress}
            placeholder="Dorm/Residence name and room number"
            icon="location-outline"
          />
          <Input
            label="Phone Number *"
            value={pickupPhone}
            onChangeText={setPickupPhone}
            placeholder="+260..."
            keyboardType="phone-pad"
            icon="call-outline"
          />
          <Input
            label="Preferred Pickup Time"
            value={preferredPickupTime}
            onChangeText={setPreferredPickupTime}
            placeholder="e.g., After 3 PM"
            icon="time-outline"
          />
          <Input
            label="Pickup Notes"
            value={pickupNotes}
            onChangeText={setPickupNotes}
            placeholder="Building entrance, gate code, etc."
            multiline
            numberOfLines={2}
          />
        </Card>

        {/* Delivery Toggle */}
        <Card style={styles.section}>
          <TouchableOpacity
            style={styles.toggleRow}
            onPress={() => setUseDelivery(!useDelivery)}
            activeOpacity={0.7}
          >
            <View>
              <Text variant="bodyStrong">Delivery Service</Text>
              <Text variant="caption" tone="secondary">
                We'll deliver your clean clothes (K20 fee)
              </Text>
            </View>
            <Icon
              name={useDelivery ? 'checkbox' : 'square-outline'}
              size={24}
              color={useDelivery ? colors.accent : colors.textSecondary}
            />
          </TouchableOpacity>

          {useDelivery && (
            <View style={styles.deliveryFields}>
              <Input
                label="Delivery Address *"
                value={deliveryAddress}
                onChangeText={setDeliveryAddress}
                placeholder="Dorm/Residence name and room number"
                icon="location-outline"
              />
              <Input
                label="Delivery Phone *"
                value={deliveryPhone}
                onChangeText={setDeliveryPhone}
                placeholder="+260..."
                keyboardType="phone-pad"
                icon="call-outline"
              />
              <Input
                label="Preferred Delivery Time"
                value={preferredDeliveryTime}
                onChangeText={setPreferredDeliveryTime}
                placeholder="e.g., Evening after 5 PM"
                icon="time-outline"
              />
              <Input
                label="Delivery Notes"
                value={deliveryNotes}
                onChangeText={setDeliveryNotes}
                placeholder="Any special delivery instructions"
                multiline
                numberOfLines={2}
              />
            </View>
          )}
        </Card>

        {/* Special Instructions */}
        <Card style={styles.section}>
          <Input
            label="Special Instructions (Optional)"
            value={specialInstructions}
            onChangeText={setSpecialInstructions}
            placeholder="Fabric care instructions, stain details, etc."
            multiline
            numberOfLines={3}
          />
        </Card>

        {/* Price Summary */}
        {items.length > 0 && (
          <Card style={styles.section}>
            <Text variant="subheading" style={styles.sectionTitle}>
              Price Summary
            </Text>
            <View style={styles.summaryRow}>
              <Text variant="body" tone="secondary">
                Subtotal
              </Text>
              <Text variant="body">K{subtotal.toFixed(2)}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text variant="body" tone="secondary">
                Pickup Fee
              </Text>
              <Text variant="body">K20.00</Text>
            </View>
            {useDelivery && (
              <View style={styles.summaryRow}>
                <Text variant="body" tone="secondary">
                  Delivery Fee
                </Text>
                <Text variant="body">K20.00</Text>
              </View>
            )}
            <View style={[styles.summaryRow, styles.totalRow]}>
              <Text variant="subheading">Total</Text>
              <Text variant="subheading" tone="accent">
                K{total.toFixed(2)}
              </Text>
            </View>
          </Card>
        )}

        {/* Submit Button */}
        <Button
          label={`Place Order • K${total.toFixed(2)}`}
          onPress={handleSubmit}
          loading={submitting}
          disabled={items.length === 0}
          size="lg"
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: spacing.lg, gap: spacing.xl },
    header: { alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
    section: { padding: spacing.lg, gap: spacing.md },
    sectionTitle: { marginBottom: spacing.sm },
    pickerRow: { gap: spacing.xs },
    pickerContainer: { gap: spacing.xs },
    pickerLabel: { marginLeft: spacing.xs },
    picker: { flexDirection: 'row', gap: spacing.xs },
    pickerOption: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      marginRight: spacing.xs,
      alignItems: 'center',
    },
    pickerOptionSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accent + '15',
    },
    addItemRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end' },
    quantityInput: { flex: 1 },
    addButton: { flex: 1 },
    itemRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    itemInfo: { flex: 1, gap: spacing.xxs },
    itemActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    itemButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    quotePreview: { backgroundColor: colors.limeSoft, padding: spacing.md, borderRadius: 12, gap: spacing.xs },
    itemQuantity: { minWidth: 30, textAlign: 'center' },
    itemPrice: { minWidth: 70, textAlign: 'right' },
    toggleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
    deliveryFields: { gap: spacing.md, marginTop: spacing.md },
    summaryRow: {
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
  });

/** Paused from the admin console → explain instead of failing every action. */
export default function GatedNewLaundryOrderScreen() {
  return (
    <FeatureGate feature="laundry" title="Chapa Express laundry">
      <NewLaundryOrderScreen />
    </FeatureGate>
  );
}
