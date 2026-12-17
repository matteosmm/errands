import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  SlideInDown,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { PulseDot } from '@/components/motion';
import { Badge, Button, Icon, Text } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { dispatchKeys, useRiderPresence } from '@/hooks/useRiderDispatch';
import { VEHICLE_LABEL } from '@/lib/api/delivery';
import { dispatchApi, type DeliveryOffer } from '@/lib/api/dispatch';
import { notificationsApi } from '@/lib/api/notifications';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatMoney } from '@/utils/format';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING = 92;
const STROKE = 7;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Delivery requests for riders who are online (patch 016).
 *
 * Mounted once at the root. Keeps the rider's position flowing while they
 * are online, listens for the request notification, and shows the request
 * full screen with a countdown ring — Accept takes them to the job, Decline
 * (or the clock running out) passes it to the next rider.
 */
export function RiderDispatchHost() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const queryClient = useQueryClient();
  const [offer, setOffer] = useState<DeliveryOffer | null>(null);

  const receive = useCallback((next: DeliveryOffer | null) => {
    setOffer((current) => {
      // The same request again (every check-in returns it): keep the card as is.
      if (next && current && next.id === current.id) return current;
      if (next && process.env.EXPO_OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      }
      return next;
    });
  }, []);

  const done = useCallback(() => {
    setOffer(null);
    if (userId) void queryClient.invalidateQueries({ queryKey: dispatchKeys.state(userId) });
  }, [queryClient, userId]);

  const { online } = useRiderPresence(receive);

  // The request arrives as a notification the moment it is made — no need to
  // wait for the next check-in.
  useEffect(() => {
    if (!userId) return;
    return notificationsApi.subscribe(userId, (row) => {
      const kind = (row.data as Record<string, unknown> | null)?.kind;
      if (kind !== 'delivery_offer') return;
      void dispatchApi
        .offer()
        .then(receive)
        .catch(() => undefined);
    });
  }, [userId, receive]);

  // Gone offline: any card on screen is stale.
  useEffect(() => {
    if (!online) setOffer(null);
  }, [online]);

  if (!offer || !userId) return null;

  return <OfferCard key={offer.id} offer={offer} onDone={done} />;
}

function OfferCard({ offer, onDone }: { offer: DeliveryOffer; onDone: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);

  const total = Math.max(1, new Date(offer.expires_at).getTime() - new Date(offer.offered_at).getTime());
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.ceil((new Date(offer.expires_at).getTime() - Date.now()) / 1000)),
  );
  const progress = useSharedValue(Math.min(1, (secondsLeft * 1000) / total));

  // The ring drains smoothly on the UI thread; the number ticks in JS.
  useEffect(() => {
    const remainingMs = Math.max(0, new Date(offer.expires_at).getTime() - Date.now());
    progress.value = withTiming(0, { duration: remainingMs, easing: Easing.linear });
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((new Date(offer.expires_at).getTime() - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        clearInterval(timer);
        showToast('The request went to another rider.', 'info');
        onDone();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [offer.expires_at, progress, onDone, showToast]);

  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: CIRCUMFERENCE * (1 - progress.value) }));

  const respond = async (accept: boolean) => {
    setBusy(accept ? 'accept' : 'decline');
    try {
      const result = await dispatchApi.respond(offer.id, accept);
      if (accept && result.ok && result.job_id) {
        showToast('Delivery accepted. Head to the pickup.', 'success', 4000);
        onDone();
        router.push(`/jobs/${result.job_id}`);
        return;
      }
      if (!result.ok) showToast(result.message, 'info', 4000);
      onDone();
    } catch (error) {
      showError(error, 'Could not answer the request.');
      onDone();
    } finally {
      setBusy(null);
    }
  };

  const urgent = secondsLeft <= 10;
  const ringColor = urgent ? colors.danger : colors.lime;

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => void respond(false)}>
      <Animated.View entering={FadeIn.duration(180)} style={styles.scrim}>
        <Animated.View
          entering={SlideInDown.springify().damping(18).stiffness(170)}
          style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}
          accessibilityViewIsModal
        >
          <View style={styles.top}>
            <View style={styles.flex}>
              <View style={styles.liveRow}>
                <PulseDot color={colors.lime} />
                <Text variant="micro" tone="accent" style={styles.eyebrow}>
                  NEW DELIVERY REQUEST
                </Text>
              </View>
              <Text variant="heading" numberOfLines={2}>
                {offer.earnings != null ? `Earn ${formatMoney(offer.earnings)}` : offer.title}
              </Text>
              <Text variant="caption" tone="secondary">
                {offer.distance_km != null
                  ? offer.distance_km < 1
                    ? 'Pickup under 1 km from you'
                    : `Pickup ${offer.distance_km.toFixed(1)} km from you`
                  : 'Pickup near you'}
              </Text>
            </View>

            <View style={styles.ring} accessible accessibilityLabel={`${secondsLeft} seconds to answer`}>
              <Svg width={RING} height={RING}>
                <Circle cx={RING / 2} cy={RING / 2} r={RADIUS} stroke={colors.surfaceRaised} strokeWidth={STROKE} fill="none" />
                <AnimatedCircle
                  cx={RING / 2}
                  cy={RING / 2}
                  r={RADIUS}
                  stroke={ringColor}
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
                  animatedProps={ringProps}
                  transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
                />
              </Svg>
              <View style={styles.ringLabel}>
                <Text variant="heading" style={{ color: urgent ? colors.danger : colors.textPrimary }}>
                  {secondsLeft}
                </Text>
                <Text variant="micro" tone="muted">
                  sec
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.route}>
            <RouteStop kind="pickup" label={offer.pickup_label ?? 'Pickup on the map'} />
            <View style={styles.routeLine} />
            <RouteStop kind="dropoff" label={offer.dropoff_label ?? 'Drop-off on the map'} />
          </View>

          <View style={styles.badges}>
            {offer.trip_km != null ? <Badge label={`${Number(offer.trip_km).toFixed(1)} km trip`} tone="neutral" icon="navigate-outline" /> : null}
            {offer.trip_min != null ? <Badge label={`~${Math.round(Number(offer.trip_min))} min`} tone="neutral" icon="time-outline" /> : null}
            {offer.vehicle ? <Badge label={VEHICLE_LABEL[offer.vehicle]} tone="neutral" icon="bicycle-outline" /> : null}
            {offer.parcel_size ? <Badge label={`${offer.parcel_size} parcel`} tone="neutral" icon="cube-outline" /> : null}
            {offer.service === 'scheduled' ? <Badge label="Within 3 hours" tone="info" /> : null}
          </View>

          <View style={styles.actions}>
            <Button
              label="Decline"
              variant="secondary"
              style={styles.decline}
              loading={busy === 'decline'}
              disabled={busy !== null}
              onPress={() => void respond(false)}
            />
            <Button
              label="Accept"
              icon="checkmark-circle"
              size="lg"
              style={styles.accept}
              loading={busy === 'accept'}
              disabled={busy !== null}
              onPress={() => void respond(true)}
            />
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

function RouteStop({ kind, label }: { kind: 'pickup' | 'dropoff'; label: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.stop}>
      <View
        style={[
          styles.stopDot,
          kind === 'dropoff' && styles.stopSquare,
          { backgroundColor: kind === 'pickup' ? colors.lime : colors.textPrimary },
        ]}
      />
      <View style={styles.flex}>
        <Text variant="micro" tone="muted">
          {kind === 'pickup' ? 'PICKUP' : 'DROP-OFF'}
        </Text>
        <Text variant="bodyStrong" numberOfLines={2}>
          {label}
        </Text>
      </View>
      <Icon name={kind === 'pickup' ? 'cube-outline' : 'flag-outline'} size={16} color={colors.textMuted} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrimStrong },
    sheet: {
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
      gap: spacing.lg,
      padding: spacing.xl,
      borderTopLeftRadius: radii.xl,
      borderTopRightRadius: radii.xl,
      backgroundColor: colors.surface,
    },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
    flex: { flex: 1, minWidth: 0, gap: 2 },
    liveRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
    eyebrow: { letterSpacing: 1.2 },
    ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
    ringLabel: { position: 'absolute', alignItems: 'center' },
    route: {
      gap: 0,
      padding: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surfaceRaised,
    },
    // Centred under the 12 px stop dots.
    routeLine: { width: 2, height: 16, marginLeft: 5, backgroundColor: colors.border },
    stop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    stopDot: { width: 12, height: 12, borderRadius: 6 },
    stopSquare: { borderRadius: 2 },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    actions: { flexDirection: 'row', gap: spacing.md },
    decline: { flex: 1 },
    accept: { flex: 2 },
  });
