import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Appear, PressableScale } from '@/components/motion';
import { Icon, Skeleton, Text } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { SERVICE_META, type DeliveryOption } from '@/lib/api/delivery';
import { distanceBands } from '@/lib/delivery/formula';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { DeliveryService, DeliveryVehicle } from '@/types/database';
import { formatMoney } from '@/utils/format';

const VEHICLE_GLYPH: Record<DeliveryVehicle, keyof typeof MaterialCommunityIcons.glyphMap> = {
  bicycle: 'bicycle',
  motorbike: 'motorbike',
  car: 'car-side',
  van: 'van-utility',
};

export function VehicleIcon({ vehicle, size = 22, color }: { vehicle: DeliveryVehicle; size?: number; color?: string }) {
  const { colors } = useTheme();
  return <MaterialCommunityIcons name={VEHICLE_GLYPH[vehicle]} size={size} color={color ?? colors.textPrimary} />;
}

const km = (value: number) => `${value.toFixed(1)} km`;
const minutes = (value: number) => `${Math.round(value)} min`;

/**
 * Delivery prices for one trip, Yango-style: one row per vehicle with its
 * arrival time and price, the speed options above, and the working shown for
 * the chosen one — people trust a price they can check.
 */
export function DeliveryOptions({
  options,
  loading,
  error,
  onRetry,
  selected,
  onSelect,
  service,
  onServiceChange,
  discounts,
  emptyHint = 'Choose the pickup and drop-off to see prices.',
}: {
  options: DeliveryOption[] | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  selected: DeliveryVehicle | null;
  onSelect: (vehicle: DeliveryVehicle) => void;
  service: DeliveryService;
  onServiceChange: (service: DeliveryService) => void;
  /** Shown on the Pamodzi / scheduled pills, from the live rate card. */
  discounts?: { pamodzi: number; scheduled: number };
  emptyHint?: string;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [showWorking, setShowWorking] = useState(false);

  const selectedOption = options?.find((option) => option.vehicle === selected && option.available) ?? null;
  const busy = options?.find((option) => option.available && option.busy_factor > 1)?.busy_factor ?? null;
  const pamodziOff = Math.round((discounts?.pamodzi ?? 0.25) * 100);
  const scheduledOff = Math.round((discounts?.scheduled ?? 0.15) * 100);

  const services: { value: DeliveryService; label: string; detail: string }[] = [
    { value: 'standard', label: SERVICE_META.standard.label, detail: SERVICE_META.standard.hint },
    { value: 'pamodzi', label: SERVICE_META.pamodzi.label, detail: `Shared · −${pamodziOff}%` },
    { value: 'scheduled', label: SERVICE_META.scheduled.label, detail: `No rush · −${scheduledOff}%` },
  ];

  return (
    <View style={styles.wrap}>
      <View style={styles.services} accessibilityRole="radiogroup">
        {services.map((entry) => {
          const active = entry.value === service;
          return (
            <PressableScale
              key={entry.value}
              onPress={() => onServiceChange(entry.value)}
              haptic="selection"
              style={[styles.service, active && styles.serviceActive]}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${entry.label}, ${entry.detail}`}
            >
              <Text variant="captionStrong" style={active ? { color: colors.onPrimary } : undefined}>
                {entry.label}
              </Text>
              <Text variant="micro" style={{ color: active ? colors.onPrimary : colors.textMuted }}>
                {entry.detail}
              </Text>
            </PressableScale>
          );
        })}
      </View>

      {error ? (
        <View style={styles.problem}>
          <Icon name="alert-circle-outline" size={18} color={colors.warning} />
          <Text variant="caption" style={styles.flex}>
            {error instanceof Error ? error.message : 'Could not work out the delivery price.'}
          </Text>
          <Pressable onPress={onRetry} hitSlop={8} accessibilityRole="button">
            <Text variant="captionStrong" tone="accent">Retry</Text>
          </Pressable>
        </View>
      ) : !options ? (
        loading ? (
          <View style={styles.list}>
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} height={64} radius={radii.md} />
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <Icon name="navigate-circle-outline" size={18} color={colors.textMuted} />
            <Text variant="caption" tone="secondary" style={styles.flex}>{emptyHint}</Text>
          </View>
        )
      ) : (
        <View style={styles.list}>
          {options.map((option, index) => {
            const active = option.vehicle === selected && option.available;
            return (
              <Appear key={option.vehicle} index={index}>
                <PressableScale
                  onPress={() => onSelect(option.vehicle)}
                  disabled={!option.available}
                  haptic="selection"
                  style={[styles.row, active && styles.rowActive, !option.available && styles.rowDisabled]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active, disabled: !option.available }}
                  accessibilityLabel={
                    option.available
                      ? `${option.label}, about ${option.eta_min} minutes, ${formatMoney(option.total)}`
                      : `${option.label}, ${option.reason ?? 'not available'}`
                  }
                >
                  <View style={[styles.vehicle, active && styles.vehicleActive]}>
                    <VehicleIcon vehicle={option.vehicle} color={active ? colors.onPrimary : colors.textPrimary} />
                  </View>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{option.label}</Text>
                    <Text variant="caption" tone={option.available ? 'secondary' : 'muted'} numberOfLines={1}>
                      {option.available
                        ? `${service === 'scheduled' ? 'Within 3 h' : `~${option.eta_min} min`} · ${km(option.distance_km)}`
                        : option.reason}
                    </Text>
                  </View>
                  {option.available ? (
                    <View style={styles.price}>
                      <Text variant="subheading">{formatMoney(option.total)}</Text>
                      {option.discount_rate > 0 ? (
                        <Text variant="micro" tone="success">−{Math.round(option.discount_rate * 100)}%</Text>
                      ) : option.busy_factor > 1 ? (
                        <Text variant="micro" style={{ color: colors.warning }}>Busy ×{option.busy_factor}</Text>
                      ) : null}
                    </View>
                  ) : null}
                </PressableScale>
              </Appear>
            );
          })}
          {loading ? (
            <View style={styles.refreshing}>
              <ActivityIndicator size="small" color={colors.textMuted} />
              <Text variant="micro" tone="muted">Updating prices…</Text>
            </View>
          ) : null}
        </View>
      )}

      {busy && service === 'standard' ? (
        <Text variant="micro" tone="muted">
          Busy right now (×{busy}, never more than ×1.3). Pamodzi and “Within 3 h” are never busy-priced.
        </Text>
      ) : null}

      {selectedOption ? (
        <View style={styles.working}>
          <Pressable
            onPress={() => setShowWorking((value) => !value)}
            style={styles.workingToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: showWorking }}
          >
            <Icon name="calculator-outline" size={16} color={colors.accent} />
            <Text variant="captionStrong" tone="accent" style={styles.flex}>
              How is {formatMoney(selectedOption.total)} worked out?
            </Text>
            <Icon name={showWorking ? 'chevron-up' : 'chevron-down'} size={16} color={colors.accent} />
          </Pressable>
          {showWorking ? (
            <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
              <PriceBreakdown option={selectedOption} service={service} />
            </Animated.View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function PriceBreakdown({ option, service }: { option: DeliveryOption; service: DeliveryService }) {
  const styles = useThemedStyles(createStyles);
  const bands = distanceBands(option.distance_km);
  const distanceWorking = [
    bands.short > 0 ? `${bands.short.toFixed(1)} × ${formatMoney(option.rate_short)}` : null,
    bands.mid > 0 ? `${bands.mid.toFixed(1)} × ${formatMoney(option.rate_mid)}` : null,
    bands.long > 0 ? `${bands.long.toFixed(1)} × ${formatMoney(option.rate_long)}` : null,
  ]
    .filter(Boolean)
    .join(' + ');

  return (
    <View style={styles.breakdown}>
      <Line label="Base fare" value={formatMoney(option.base_fare)} />
      <Line label={`Distance · ${km(option.distance_km)}`} detail={`${distanceWorking} per km`} value={formatMoney(option.distance_fare)} />
      <Line
        label={`Time · ${minutes(option.duration_min)}`}
        detail={`${formatMoney(option.per_minute)} a minute — traffic is paid here, not in the km rate`}
        value={formatMoney(option.time_fare)}
      />
      {option.return_fare > 0 ? <Line label="Return trip" detail="Half the distance fare" value={formatMoney(option.return_fare)} /> : null}
      {option.town_factor !== 1 ? <Line label="Town price level" value={`×${option.town_factor}`} /> : null}
      {option.busy_factor > 1 ? <Line label="Busy right now" value={`×${option.busy_factor}`} /> : null}
      {option.discount_rate > 0 ? (
        <Line
          label={service === 'pamodzi' ? 'Pamodzi saving' : 'No-rush saving'}
          value={`−${Math.round(option.discount_rate * 100)}%`}
        />
      ) : null}
      {option.minimum_applied ? (
        <Line label="Minimum fare" detail="Short trips still pay the rider fairly" value={formatMoney(option.minimum_fare)} />
      ) : null}
      <View style={styles.rule} />
      <Line label="Trip fare" detail="Rounded to the nearest kwacha" value={formatMoney(option.trip_fare)} />
      {option.extras > 0 ? <Line label="Extra stops" value={formatMoney(option.extras)} /> : null}
      <Line label="Booking fee" value={formatMoney(option.booking_fee)} />
      <View style={styles.rule} />
      <Line label="Total" value={formatMoney(option.total)} strong />
      <Text variant="micro" tone="muted">
        The rider earns {formatMoney(option.rider_earnings)}. The first {option.free_wait_minutes} minutes of waiting are
        free, then {formatMoney(option.wait_per_minute)} a minute. Prices follow the monthly ERB fuel price.
      </Text>
    </View>
  );
}

function Line({ label, detail, value, strong = false }: { label: string; detail?: string; value: string; strong?: boolean }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.line}>
      <View style={styles.flex}>
        <Text variant={strong ? 'bodyStrong' : 'caption'}>{label}</Text>
        {detail ? <Text variant="micro" tone="muted">{detail}</Text> : null}
      </View>
      <Text variant={strong ? 'subheading' : 'captionStrong'}>{value}</Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: { gap: spacing.md },
    flex: { flex: 1, minWidth: 0 },
    services: { flexDirection: 'row', gap: spacing.sm },
    service: {
      flex: 1,
      alignItems: 'center',
      gap: 2,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xs,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    serviceActive: { backgroundColor: colors.lime, borderColor: colors.lime },
    list: { gap: spacing.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 64,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
    },
    rowActive: { borderColor: colors.lime, backgroundColor: colors.limeSoft },
    rowDisabled: { opacity: 0.5 },
    vehicle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
    },
    vehicleActive: { backgroundColor: colors.lime },
    price: { alignItems: 'flex-end', gap: 1 },
    refreshing: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'center' },
    problem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    empty: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.borderStrong,
    },
    working: {
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    workingToggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
    breakdown: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
    line: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  });
