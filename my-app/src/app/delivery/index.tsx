import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DeliveryOptions } from '@/components/delivery/DeliveryOptions';
import { LocationPicker } from '@/components/maps/LocationPicker';
import { Appear, PressableScale } from '@/components/motion';
import { Button, Chip, ChipGroup, Icon, Input, Text } from '@/components/ui';
import { FeatureGate } from '@/components/ui/FeatureGate';
import { layout, radii, spacing } from '@/constants/theme';
import { useCreateParcelErrand, useDeliveryQuote, useDeliverySettings, useTripRoute } from '@/hooks/useDelivery';
import { useGoBack } from '@/hooks/useGoBack';
import { PARCEL_SIZES, type DeliveryQuoteRequest } from '@/lib/api/delivery';
import { distanceKm, formatDistance } from '@/lib/location';
import { formatDuration } from '@/lib/maps/routing';
import { useLocationStore } from '@/store/locationStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { DeliveryService, DeliveryVehicle, ParcelSize } from '@/types/database';
import type { PlaceSelection } from '@/types/models';
import { formatMoney } from '@/utils/format';

type Point = 'pickup' | 'dropoff';

export default function SendParcelRoute() {
  return (
    <FeatureGate feature="delivery" title="Sending parcels">
      <SendParcelScreen />
    </FeatureGate>
  );
}

function SendParcelScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)');
  const insets = useSafeAreaInsets();
  const location = useLocationStore((state) => state.location);
  const [pickup, setPickup] = useState<PlaceSelection | null>(
    location.isFallback ? null : { ...location.coords, label: location.label, city: location.city },
  );
  const [dropoff, setDropoff] = useState<PlaceSelection | null>(null);
  const [editing, setEditing] = useState<Point>(location.isFallback ? 'pickup' : 'dropoff');
  const [parcelSize, setParcelSize] = useState<ParcelSize>('small');
  const [service, setService] = useState<DeliveryService>('standard');
  const [returnTrip, setReturnTrip] = useState(false);
  const [details, setDetails] = useState('');
  const [vehicle, setVehicle] = useState<DeliveryVehicle | null>(null);
  const sending = useRef(false);

  const route = useTripRoute(pickup, dropoff);
  const settingsQuery = useDeliverySettings();
  const createErrand = useCreateParcelErrand();

  const samePlace = pickup && dropoff ? distanceKm(pickup, dropoff) < 0.05 : false;
  const request: DeliveryQuoteRequest | null =
    pickup && dropoff && !samePlace && route.settled
      ? {
          pickup,
          dropoff,
          distanceKm: route.distanceKm,
          durationMin: route.durationMin,
          parcelSize,
          service,
          returnTrip,
        }
      : null;
  const quote = useDeliveryQuote(request);
  const options = request ? quote.data : undefined;

  // Keep a sensible choice: the motorbike if it can go, else the first that can.
  useEffect(() => {
    if (!options) return;
    const current = options.find((option) => option.vehicle === vehicle && option.available);
    if (current) return;
    const preferred = options.find((option) => option.vehicle === 'motorbike' && option.available);
    setVehicle((preferred ?? options.find((option) => option.available))?.vehicle ?? null);
  }, [options, vehicle]);

  const chosen = useMemo(
    () => options?.find((option) => option.vehicle === vehicle && option.available) ?? null,
    [options, vehicle],
  );

  const setPoint = (place: PlaceSelection) => {
    if (editing === 'pickup') {
      setPickup(place);
      if (!dropoff) setEditing('dropoff');
    } else {
      setDropoff(place);
    }
  };

  const swap = () => {
    setPickup(dropoff);
    setDropoff(pickup);
  };

  const send = async () => {
    // Sending parcels is free.
    if (!chosen?.quote_id || sending.current) return;
    sending.current = true;
    try {
      const errand = await createErrand.mutateAsync({ quoteId: chosen.quote_id, details });
      router.replace(`/errands/${errand.id}`);
    } catch {
      // Shown by the mutation; prices refresh if the quote expired.
    } finally {
      sending.current = false;
    }
  };

  const size = PARCEL_SIZES.find((entry) => entry.value === parcelSize);

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Go back" style={styles.roundButton}>
            <Icon name="chevron-back" size={20} />
          </Pressable>
          <View style={styles.flex}>
            <Text variant="title">Send a parcel</Text>
            <Text variant="caption" tone="secondary">Fair prices by bicycle, motorbike, car or van</Text>
          </View>
        </View>

        {/* Route ----------------------------------------------------------- */}
        <Appear>
          <View style={styles.card}>
            <View style={styles.routeRows}>
              <RoutePoint
                kind="pickup"
                place={pickup}
                placeholder="Where should the rider collect it?"
                active={editing === 'pickup'}
                onPress={() => setEditing('pickup')}
              />
              <View style={styles.routeDivider}>
                <View style={styles.routeLine} />
                <PressableScale
                  onPress={swap}
                  disabled={!pickup && !dropoff}
                  haptic="selection"
                  style={styles.swap}
                  accessibilityRole="button"
                  accessibilityLabel="Swap pickup and drop-off"
                >
                  <Icon name="swap-vertical" size={16} />
                </PressableScale>
              </View>
              <RoutePoint
                kind="dropoff"
                place={dropoff}
                placeholder="Where is it going?"
                active={editing === 'dropoff'}
                onPress={() => setEditing('dropoff')}
              />
            </View>

            <Text variant="micro" tone="muted">
              {editing === 'pickup'
                ? 'Setting the pickup — tap the map or search. Tap Expand for a bigger map.'
                : 'Setting the drop-off — tap the map or search. Tap Expand for a bigger map.'}
            </Text>
            <LocationPicker
              key={editing}
              value={editing === 'pickup' ? pickup : dropoff}
              onChange={setPoint}
              height={260}
              title={editing === 'pickup' ? 'Set the pickup point' : 'Set the drop-off point'}
              markerKind={editing === 'pickup' ? 'start' : 'end'}
              // The other end of the trip, so both are in view while pinning.
              otherMarkers={
                editing === 'pickup'
                  ? dropoff
                    ? [{ id: 'dropoff', latitude: dropoff.latitude, longitude: dropoff.longitude, kind: 'end', label: 'Drop-off' }]
                    : []
                  : pickup
                    ? [{ id: 'pickup', latitude: pickup.latitude, longitude: pickup.longitude, kind: 'start', label: 'Pickup' }]
                    : []
              }
            />

            {samePlace ? (
              <Text variant="caption" style={{ color: colors.warning }}>The pickup and drop-off are the same place.</Text>
            ) : pickup && dropoff ? (
              <View style={styles.tripSummary}>
                <Icon name="navigate-outline" size={15} color={colors.accent} />
                <Text variant="captionStrong">
                  {route.distanceKm != null
                    ? `${formatDistance(route.distanceKm)} by road${route.durationMin != null ? ` · about ${formatDuration(route.durationMin * 60)}` : ''}`
                    : route.settled
                      ? `${formatDistance(distanceKm(pickup, dropoff))} straight-line`
                      : 'Finding the road route…'}
                </Text>
              </View>
            ) : null}
          </View>
        </Appear>

        {/* Parcel ---------------------------------------------------------- */}
        <Appear index={1}>
          <View style={styles.section}>
            <Text variant="subheading">What are you sending?</Text>
            <ChipGroup scroll={false}>
              {PARCEL_SIZES.map((entry) => (
                <Chip
                  key={entry.value}
                  label={entry.label}
                  icon="cube-outline"
                  selected={parcelSize === entry.value}
                  onPress={() => setParcelSize(entry.value)}
                />
              ))}
            </ChipGroup>
            {size ? <Text variant="caption" tone="secondary">{size.hint}</Text> : null}
            <Input
              label="Details for the rider"
              value={details}
              onChangeText={setDetails}
              placeholder="e.g. A bag of groceries. Fragile? Gate colour?"
              multiline
              maxLength={500}
            />
            <View style={styles.toggleRow}>
              <View style={styles.flex}>
                <Text variant="bodyStrong">Bring something back</Text>
                <Text variant="caption" tone="secondary">A return trip — half the distance fare again</Text>
              </View>
              <Switch
                value={returnTrip}
                onValueChange={setReturnTrip}
                trackColor={{ true: colors.lime, false: colors.borderStrong }}
                thumbColor={colors.textPrimary}
                accessibilityLabel="Bring something back"
              />
            </View>
          </View>
        </Appear>

        {/* Prices ---------------------------------------------------------- */}
        <Appear index={2}>
          <View style={styles.section}>
            <Text variant="subheading">Choose a ride</Text>
            <DeliveryOptions
              options={options}
              loading={Boolean(request) && (quote.isFetching || !route.settled)}
              error={request ? quote.error : null}
              onRetry={() => void quote.refetch()}
              selected={vehicle}
              onSelect={setVehicle}
              service={service}
              onServiceChange={setService}
              discounts={
                settingsQuery.data
                  ? { pamodzi: settingsQuery.data.pamodzi_discount, scheduled: settingsQuery.data.scheduled_discount }
                  : undefined
              }
              emptyHint={
                !pickup || !dropoff
                  ? 'Set the pickup and drop-off to see prices.'
                  : samePlace
                    ? 'Move the drop-off to see prices.'
                    : 'Working out the route…'
              }
            />
            <Text variant="micro" tone="muted">
              We post this as a delivery errand at this price. Riders nearby accept it, and you can chat before they set off.
            </Text>
          </View>
        </Appear>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          label={chosen ? `Request ${chosen.label.toLowerCase()} · ${formatMoney(chosen.total)}` : 'Choose a ride'}
          icon="paper-plane-outline"
          loading={createErrand.isPending}
          disabled={!chosen?.quote_id}
          onPress={() => void send()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function RoutePoint({
  kind,
  place,
  placeholder,
  active,
  onPress,
}: {
  kind: Point;
  place: PlaceSelection | null;
  placeholder: string;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Pressable
      onPress={onPress}
      style={[styles.point, active && styles.pointActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${kind === 'pickup' ? 'Pickup' : 'Drop-off'}: ${place?.label ?? 'not set'}`}
    >
      <View style={[styles.pointDot, kind === 'dropoff' && styles.pointSquare, { backgroundColor: kind === 'pickup' ? colors.lime : colors.textPrimary }]} />
      <View style={styles.flex}>
        <Text variant="micro" tone="muted">{kind === 'pickup' ? 'PICKUP' : 'DROP-OFF'}</Text>
        <Text variant="bodyStrong" numberOfLines={1} tone={place ? 'primary' : 'muted'}>
          {place?.label ?? placeholder}
        </Text>
      </View>
      {active ? <Icon name="create-outline" size={16} color={colors.accent} /> : null}
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: {
      width: '100%',
      maxWidth: 640,
      alignSelf: 'center',
      paddingHorizontal: layout.screenPadding,
      paddingBottom: 140,
      gap: spacing.xl,
    },
    flex: { flex: 1, minWidth: 0 },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    roundButton: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    card: {
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    routeRows: { gap: 0 },
    point: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1.5,
      borderColor: 'transparent',
    },
    pointActive: { borderColor: colors.lime, backgroundColor: colors.limeSoft },
    pointDot: { width: 12, height: 12, borderRadius: 6 },
    pointSquare: { borderRadius: 2 },
    routeDivider: { height: 18, justifyContent: 'center', paddingLeft: spacing.md + 5 },
    routeLine: { position: 'absolute', left: spacing.md + 5, width: 2, top: 0, bottom: 0, backgroundColor: colors.border },
    swap: {
      position: 'absolute',
      right: spacing.md,
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    tripSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    section: { gap: spacing.md },
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    footer: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.md,
      backgroundColor: colors.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
  });
