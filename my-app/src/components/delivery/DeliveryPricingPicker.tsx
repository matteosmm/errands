import { StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/motion';
import { Icon, Input, Text, type IconName } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { useDeliverySettings, useDeliveryVehicles } from '@/hooks/useDelivery';
import { priceDelivery } from '@/lib/delivery/formula';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { DeliveryPricingMode } from '@/types/database';
import { formatMoney } from '@/utils/format';

/** A typical short trip, to show a store what "by distance" means in kwacha. */
const EXAMPLE_KM = 4;
const EXAMPLE_MIN = 12;

/**
 * How a Smart Market store charges for delivery: Errands' distance formula
 * (recommended — fair to the customer and the rider), one flat fee, or free.
 */
export function DeliveryPricingPicker({
  value,
  onChange,
  fee,
  onFeeChange,
}: {
  value: DeliveryPricingMode;
  onChange: (mode: DeliveryPricingMode) => void;
  fee: string;
  onFeeChange: (fee: string) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const settings = useDeliverySettings().data;
  const motorbike = useDeliveryVehicles().data?.find((vehicle) => vehicle.vehicle === 'motorbike');

  const example =
    settings && motorbike
      ? priceDelivery(motorbike, settings, { distanceKm: EXAMPLE_KM, minutes: EXAMPLE_MIN }).total
      : null;

  const choices: { mode: DeliveryPricingMode; icon: IconName; title: string; detail: string }[] = [
    {
      mode: 'calculated',
      icon: 'speedometer-outline',
      title: 'By distance (recommended)',
      detail:
        `Customers choose bicycle, motorbike, car or van and see a fair price` +
        (example != null ? ` — about ${formatMoney(example)} for ${EXAMPLE_KM} km by motorbike.` : '.'),
    },
    { mode: 'flat', icon: 'pricetag-outline', title: 'Flat fee', detail: 'One fee for every delivery in your area.' },
    { mode: 'free', icon: 'gift-outline', title: 'Free delivery', detail: 'You cover the cost of delivery yourself.' },
  ];

  return (
    <View style={styles.wrap} accessibilityRole="radiogroup">
      {choices.map((choice) => (
        <Choice key={choice.mode} {...choice} active={value === choice.mode} onPress={() => onChange(choice.mode)} />
      ))}
      {value === 'flat' ? (
        <Input label="Delivery fee (ZMW)" value={fee} onChangeText={onFeeChange} keyboardType="decimal-pad" icon="cash-outline" />
      ) : null}
    </View>
  );
}

function Choice({
  icon,
  title,
  detail,
  active,
  onPress,
}: {
  icon: IconName;
  title: string;
  detail: string;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      style={[styles.choice, active && styles.choiceActive]}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
    >
      <Icon name={icon} size={20} color={active ? colors.accent : colors.textSecondary} />
      <View style={styles.text}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="caption" tone="secondary">{detail}</Text>
      </View>
      <Icon name={active ? 'radio-button-on' : 'radio-button-off'} size={20} color={active ? colors.accent : colors.textMuted} />
    </PressableScale>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: { gap: spacing.sm },
    choice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
    },
    choiceActive: { borderColor: colors.lime, backgroundColor: colors.limeSoft },
    text: { flex: 1, minWidth: 0, gap: 2 },
  });
