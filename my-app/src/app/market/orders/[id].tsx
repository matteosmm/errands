import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { OrderTimeline } from '@/components/market/OrderTimeline';
import { ParcelArt } from '@/components/market/ParcelArt';
import { MapCard } from '@/components/maps/MapCard';
import type { MapMarker } from '@/components/maps/types';
import { Appear, PressableScale, springs } from '@/components/motion';
import { Badge, BottomSheet, Button, ErrorState, Icon, Input, ListSkeleton, Text, type IconName } from '@/components/ui';
import { layout, mapTheme, radii, spacing } from '@/constants/theme';
import { useCourierBroadcast } from '@/hooks/useCourierBroadcast';
import { useGoBack } from '@/hooks/useGoBack';
import { useMarketChat } from '@/hooks/useMarketChat';
import { useOrder, useOrderCode, useOrderEvents, useUpdateOrderStatus } from '@/hooks/useMarketplace';
import { useTravelEstimate } from '@/hooks/useTravelEstimate';
import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE, type OrderStatus } from '@/lib/api/marketplace';
import { formatDistance } from '@/lib/location';
import { externalMapsName, openExternalDirections } from '@/lib/maps/navigation';
import { formatDuration } from '@/lib/maps/routing';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { LatLng } from '@/types/models';
import { confirmAction } from '@/utils/confirm';
import { formatMoney, formatRelativeTime } from '@/utils/format';

/** A courier fix older than this is shown as stale rather than live. */
const STALE_MS = 2 * 60_000;

/** The dark surround of map mode — the card and its notch sit on this. */
const BACKDROP = '#16181B';
const INK = '#1F2126';
const JOURNEY = '#F26B1D';

/** Short status for the chip beside the order number. */
const STATUS_CHIP: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Preparing',
  ready: 'Ready',
  shipped: 'In transit',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

type ViewMode = 'map' | 'details';

/**
 * One order, live, for both sides of it — in two views.
 *
 * Map mode (the default while there is somewhere to show) is the tracker: the
 * journey drawn as a dashed line from where the goods are to where they are
 * going, the courier moving along it, and an info card with who is sending
 * and who is receiving. The close button in the card's notch switches to the
 * details view — timeline, totals, contact and actions — which has a Map
 * button to switch back.
 */
export default function OrderTrackingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/market/orders');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const location = useLocationStore((state) => state.location);
  const showToast = useUIStore((state) => state.showToast);

  const orderQuery = useOrder(id);
  const eventsQuery = useOrderEvents(id);
  const order = orderQuery.data;
  const isBuyer = Boolean(order && order.buyer_id === userId);
  const isSeller = Boolean(order && !isBuyer);
  const codeQuery = useOrderCode(id, isBuyer);
  const updateStatus = useUpdateOrderStatus();
  const chat = useMarketChat();

  const [mode, setMode] = useState<ViewMode | null>(null);
  const [sharing, setSharing] = useState(true);
  const [codeSheet, setCodeSheet] = useState(false);
  const [code, setCode] = useState('');
  const [now, setNow] = useState(Date.now());

  const delivery = order?.fulfilment !== 'pickup';
  const shipped = order?.status === 'shipped';

  // Re-render every 15 s so "updated 40 s ago" and staleness stay truthful.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const broadcast = useCourierBroadcast(id, Boolean(isSeller && delivery && shipped && sharing));

  /** Where the goods are: the store's pin, or the seller's listing pin. */
  const origin: LatLng | null = useMemo(() => {
    if (!order) return null;
    const point = order.store ?? order.product;
    return point?.latitude != null && point.longitude != null ? { latitude: point.latitude, longitude: point.longitude } : null;
  }, [order]);

  const dropOff: LatLng | null =
    order?.delivery_latitude != null && order.delivery_longitude != null
      ? { latitude: order.delivery_latitude, longitude: order.delivery_longitude }
      : null;

  const courierFresh =
    order?.courier_latitude != null &&
    order.courier_longitude != null &&
    order.courier_updated_at != null &&
    now - new Date(order.courier_updated_at).getTime() < STALE_MS;
  const courier: LatLng | null =
    order?.courier_latitude != null && order.courier_longitude != null
      ? { latitude: order.courier_latitude, longitude: order.courier_longitude }
      : null;

  const me: LatLng | null = location.isFallback ? null : location.coords;

  // The journey: delivery runs shop → drop-off; pickup runs you → shop.
  const start = delivery ? origin : me;
  const end = delivery ? dropOff : origin;
  const routeFrom = delivery && shipped && courier ? courier : start;
  const live = Boolean(order && !['delivered', 'cancelled', 'refunded'].includes(order.status));
  const travel = useTravelEstimate(routeFrom, end, 'driving', live);

  // The dashed line is always drawn: the real route once it arrives, a straight
  // journey line until then — the shape of the trip matters more than streets.
  const journey: LatLng[] | null = travel.data?.geometry ?? (routeFrom && end ? [routeFrom, end] : null);

  const markers: MapMarker[] = useMemo(() => {
    const list: MapMarker[] = [];
    if (start) list.push({ id: 'start', ...start, kind: 'start', label: delivery ? 'Sender' : 'You' });
    if (end) list.push({ id: 'end', ...end, kind: 'end', label: delivery ? 'Receiver' : 'Store' });
    if (delivery && shipped && courier) list.push({ id: 'courier', ...courier, kind: 'courier', label: 'Courier' });
    return list;
  }, [courier, delivery, end, shipped, start]);

  const hasMap = Boolean(start || end);
  const view: ViewMode = mode ?? (hasMap ? 'map' : 'details');

  if (orderQuery.isPending) {
    return (
      <View style={[styles.screen, { padding: layout.screenPadding, paddingTop: insets.top + spacing.xl }]}>
        <ListSkeleton count={4} />
      </View>
    );
  }
  if (orderQuery.isError || !order) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.xl }]}>
        <ErrorState error={orderQuery.error ?? new Error('Order not found.')} onRetry={() => void orderQuery.refetch()} />
        <Button label="Back" variant="ghost" onPress={() => goBack()} />
      </View>
    );
  }

  const closed = !live;
  const cover = [...(order.product?.images ?? [])].sort((a, b) => a.position - b.position)[0]?.public_url;
  const counterpart = isBuyer ? order.seller : order.buyer;
  const orderNumber = `#${order.id.replace(/-/g, '').slice(0, 9).toUpperCase()}`;

  const move = async (status: OrderStatus, confirm?: { title: string; message: string; label: string; destructive?: boolean }) => {
    if (confirm) {
      const ok = await confirmAction({
        title: confirm.title,
        message: confirm.message,
        confirmLabel: confirm.label,
        destructive: confirm.destructive,
      });
      if (!ok) return;
    }
    try {
      await updateStatus.mutateAsync({ orderId: order.id, status });
      if (status === 'shipped') showToast('On the way. Your location is shared while this screen is open.', 'success', 4500);
    } catch {
      // Shown by the mutation.
    }
  };

  const completeWithCode = async () => {
    if (!/^\d{4}$/.test(code.trim())) {
      showToast('Enter the 4-digit code from the customer.', 'error');
      return;
    }
    try {
      await updateStatus.mutateAsync({ orderId: order.id, status: 'delivered', code: code.trim() });
      setCodeSheet(false);
      setCode('');
      showToast('Handed over. Order complete.', 'success');
    } catch {
      // Wrong code etc. — shown by the mutation; the sheet stays open.
    }
  };

  /* --------------------------------------------------------- ETA headline */
  let headline = ORDER_STATUS_LABEL[order.status];
  let subline: string | null = null;
  if (live) {
    if (delivery) {
      if (shipped && courier && travel.data) {
        headline = `Arriving in ~${formatDuration(travel.data.durationSeconds)}`;
        subline = `${formatDistance(travel.data.distanceMeters / 1000)} away · updated ${formatRelativeTime(order.courier_updated_at)}${courierFresh ? '' : ' (signal lost)'}`;
      } else if (shipped) {
        headline = 'On the way';
        subline = isBuyer ? 'Waiting for the courier’s location…' : null;
      } else if (travel.data) {
        subline = `About ${formatDuration(travel.data.durationSeconds)} from the shop once it leaves`;
      }
    } else if (travel.data) {
      subline = `${formatDuration(travel.data.durationSeconds)} drive to collect · ${formatDistance(travel.data.distanceMeters / 1000)}`;
    } else if (location.isFallback) {
      subline = 'Turn on location to see your travel time';
    }
  }

  /* ------------------------------------------------------- next actions */
  type Action = { label: string; icon: IconName; onPress: () => void; variant?: 'secondary' | 'danger' | 'outline' };
  const actions: Action[] = [];
  if (isBuyer) {
    if (order.status === 'pending') {
      actions.push({
        label: 'Cancel order',
        icon: 'close-circle-outline',
        variant: 'outline',
        onPress: () => void move('cancelled', { title: 'Cancel this order?', message: 'The seller has not accepted it yet.', label: 'Cancel order', destructive: true }),
      });
    }
    if (['confirmed', 'ready', 'shipped'].includes(order.status)) {
      actions.push({
        label: delivery ? 'I received it' : 'I collected it',
        icon: 'checkmark-done-outline',
        onPress: () =>
          void move('delivered', {
            title: delivery ? 'Confirm you received it?' : 'Confirm you collected it?',
            message: 'This completes the order for both of you.',
            label: 'Confirm',
          }),
      });
    }
  } else if (isSeller && live) {
    if (order.status === 'pending') {
      actions.push({
        label: 'Decline',
        icon: 'close-outline',
        variant: 'outline',
        onPress: () => void move('cancelled', { title: 'Decline this order?', message: 'The customer is told straight away and the stock goes back on sale.', label: 'Decline', destructive: true }),
      });
      actions.push({ label: 'Accept order', icon: 'checkmark-circle-outline', onPress: () => void move('confirmed') });
    } else if (order.status === 'confirmed') {
      actions.push({
        label: delivery ? 'Packed' : 'Ready for pickup',
        icon: 'cube-outline',
        variant: delivery ? 'secondary' : undefined,
        onPress: () => void move('ready'),
      });
      if (delivery) actions.push({ label: 'Start delivery', icon: 'bicycle-outline', onPress: () => void move('shipped') });
    } else if (order.status === 'ready') {
      if (delivery) actions.push({ label: 'Start delivery', icon: 'bicycle-outline', onPress: () => void move('shipped') });
      else actions.push({ label: 'Complete handover', icon: 'key-outline', onPress: () => setCodeSheet(true) });
    } else if (order.status === 'shipped') {
      actions.push({ label: 'Complete delivery', icon: 'key-outline', onPress: () => setCodeSheet(true) });
    }
  }
  const primaryAction = actions.find((action) => !action.variant) ?? actions[actions.length - 1];

  /* ------------------------------------------------- sender / receiver copy */
  const sender = delivery
    ? { title: 'Sender', place: order.store?.name ?? order.seller?.full_name ?? 'Seller', detail: order.store?.city ?? order.product?.city ?? order.store?.address_label ?? null }
    : { title: isBuyer ? 'You' : 'Customer', place: isBuyer ? location.city ?? 'Your location' : order.buyer?.full_name ?? 'Customer', detail: null };
  const receiver = delivery
    ? {
        title: 'Receiver',
        place: isBuyer ? 'You' : order.buyer?.full_name ?? 'Customer',
        detail: order.delivery_address ?? null,
      }
    : { title: 'Pickup at', place: order.store?.name ?? order.seller?.full_name ?? 'Seller', detail: order.store?.city ?? order.product?.city ?? null };

  const codeSheetNode = (
    <BottomSheet visible={codeSheet} onClose={() => setCodeSheet(false)} title="Handover code" height={0.5}>
      <Text variant="body" tone="secondary">
        Ask the customer for the 4-digit code on their order. It proves they received it.
      </Text>
      <Input
        label="Code"
        value={code}
        onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 4))}
        keyboardType="number-pad"
        icon="key-outline"
        placeholder="••••"
        maxLength={4}
      />
      <Button label="Complete order" icon="checkmark-done" loading={updateStatus.isPending} onPress={() => void completeWithCode()} />
    </BottomSheet>
  );

  /* ================================================================ MAP */
  if (view === 'map') {
    return (
      <View style={[styles.mapScreen, { paddingTop: insets.top + spacing.xs, paddingBottom: insets.bottom + spacing.md }]}>
        <View style={styles.mapHeader}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back" style={styles.mapBack}>
            <Icon name="chevron-back" size={22} color="#FFFFFF" />
          </Pressable>
          <Text variant="captionStrong" style={styles.mapTitle} numberOfLines={1}>
            {delivery ? 'Track delivery' : 'Pickup route'}
          </Text>
          <View style={styles.mapBack} />
        </View>

        <MapCard
          backdrop={BACKDROP}
          onClose={() => setMode('details')}
          closeLabel="Show order details"
          center={end ?? start ?? location.coords}
          zoom={14}
          mapType="streets"
          markers={markers}
          route={journey}
          routeStyle="dashed"
          routeColor={JOURNEY}
          fitToRoute={Boolean(journey && journey.length > 1)}
          fitToMarkers={!journey && markers.length > 1}
          routeBottomPadding={260}
          topOverlay={
            isSeller && delivery && shipped ? (
              <SharingBanner compact state={broadcast.state} sharing={sharing} onToggle={() => setSharing((value) => !value)} />
            ) : live && subline ? (
              <Animated.View entering={FadeInDown} style={styles.etaPill}>
                {shipped && courierFresh ? <LiveDot /> : <Icon name="time-outline" size={14} color={INK} />}
                <Text variant="micro" style={{ color: INK }} numberOfLines={1}>
                  {shipped && courier && travel.data ? headline : subline}
                </Text>
              </Animated.View>
            ) : null
          }
          overlay={
            <Animated.View
              entering={SlideInDown.springify().damping(springs.enter.damping).stiffness(springs.enter.stiffness)}
              style={styles.infoCard}
            >
              <View style={styles.infoTop}>
                <View style={styles.infoThumb}>
                  {cover ? (
                    <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Icon name="cube-outline" size={20} color={mapTheme.textMuted} />
                  )}
                </View>
                <View style={styles.flex}>
                  <View style={styles.idRow}>
                    <Text variant="bodyStrong" style={{ color: INK }} numberOfLines={1}>
                      {orderNumber}
                    </Text>
                    <View style={[styles.chip, order.status === 'shipped' && styles.chipLive]}>
                      <Text variant="micro" style={{ color: order.status === 'shipped' ? '#FFFFFF' : mapTheme.textSecondary }}>
                        {STATUS_CHIP[order.status]}
                      </Text>
                    </View>
                  </View>
                  <Text variant="caption" style={{ color: mapTheme.textSecondary }} numberOfLines={1}>
                    {order.product?.title ?? 'Order'}
                    {order.quantity > 1 ? ` ×${order.quantity}` : ''}
                  </Text>
                </View>
                <ParcelArt size={66} />
              </View>

              <View style={styles.legs}>
                <Leg icon="navigate" title={sender.title} place={sender.place} detail={sender.detail} />
                <View style={styles.legLine}>
                  <Dots />
                  {travel.data ? (
                    <Text variant="micro" style={{ color: JOURNEY }}>
                      {formatDuration(travel.data.durationSeconds)}
                    </Text>
                  ) : null}
                  <Dots />
                </View>
                <Leg icon="arrow-down" title={receiver.title} place={receiver.place} detail={receiver.detail} alignEnd />
              </View>

              {isBuyer && codeQuery.data && live && order.status !== 'pending' ? (
                <View style={styles.codeStrip}>
                  <Icon name="key" size={14} color={JOURNEY} />
                  <Text variant="micro" style={{ color: mapTheme.textSecondary, flex: 1 }}>
                    Handover code — share only when you have it
                  </Text>
                  <Text variant="subheading" style={{ color: INK, letterSpacing: 4 }}>
                    {codeQuery.data}
                  </Text>
                </View>
              ) : null}

              <View style={styles.infoActions}>
                {primaryAction ? (
                  <PressableScale onPress={primaryAction.onPress} style={styles.infoPrimary} accessibilityRole="button">
                    <Icon name={primaryAction.icon} size={16} color="#FFFFFF" />
                    <Text variant="bodyStrong" style={{ color: '#FFFFFF' }} numberOfLines={1}>
                      {primaryAction.label}
                    </Text>
                  </PressableScale>
                ) : !delivery && origin && live ? (
                  <PressableScale onPress={() => openExternalDirections(origin)} style={styles.infoPrimary} accessibilityRole="button">
                    <Icon name="navigate" size={16} color="#FFFFFF" />
                    <Text variant="bodyStrong" style={{ color: '#FFFFFF' }}>
                      Directions
                    </Text>
                  </PressableScale>
                ) : null}
                {counterpart ? (
                  <PressableScale
                    onPress={() => void chat.open({ otherUserId: counterpart.id, orderId: order.id })}
                    disabled={chat.opening}
                    style={styles.infoRound}
                    accessibilityRole="button"
                    accessibilityLabel={isBuyer ? 'Chat with the seller' : 'Chat with the customer'}
                  >
                    <Icon name="chatbubble-ellipses" size={18} color={INK} />
                  </PressableScale>
                ) : null}
                <PressableScale onPress={() => setMode('details')} style={styles.infoSecondary} accessibilityRole="button">
                  <Text variant="bodyStrong" style={{ color: INK }}>
                    Details
                  </Text>
                  <Icon name="chevron-forward" size={16} color={INK} />
                </PressableScale>
              </View>
            </Animated.View>
          }
        />
        {codeSheetNode}
      </View>
    );
  }

  /* ============================================================ DETAILS */
  return (
    <View style={styles.screen}>
      <View style={[styles.detailsHeader, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="micro" tone="muted">
            ORDER {orderNumber} · {delivery ? 'DELIVERY' : 'PICKUP'}
          </Text>
          <Text variant="heading" numberOfLines={1}>
            {headline}
          </Text>
        </View>
        {hasMap ? (
          <PressableScale onPress={() => setMode('map')} style={styles.mapButton} accessibilityRole="button" accessibilityLabel="Show the map">
            <Icon name="map" size={16} color={colors.textInverse} />
            <Text variant="captionStrong" style={{ color: colors.textInverse }}>
              Map
            </Text>
          </PressableScale>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={[styles.sheetContent, { paddingBottom: insets.bottom + 120 }]}>
        <Appear from="fade" style={styles.etaBlock}>
          <View style={styles.etaTop}>
            <View style={styles.flex}>
              {subline ? (
                <Text variant="caption" tone="secondary">
                  {subline}
                </Text>
              ) : null}
            </View>
            <Badge label={ORDER_STATUS_LABEL[order.status]} tone={ORDER_STATUS_TONE[order.status]} />
          </View>
        </Appear>

        {isSeller && delivery && shipped ? <SharingBanner state={broadcast.state} sharing={sharing} onToggle={() => setSharing((value) => !value)} /> : null}

        {isBuyer && codeQuery.data && ['confirmed', 'ready', 'shipped'].includes(order.status) ? (
          <Animated.View entering={FadeInDown.springify().damping(18)} style={styles.codeCard}>
            <Icon name="key" size={20} color="#B7EC92" />
            <View style={styles.flex}>
              <Text variant="captionStrong" style={{ color: '#D3E5DA' }}>
                Your handover code
              </Text>
              <Text variant="micro" style={{ color: '#B5CBBE' }}>
                Give it to the {delivery ? 'courier' : 'seller'} only when you have your order.
              </Text>
            </View>
            <Text variant="display" style={styles.code}>
              {codeQuery.data}
            </Text>
          </Animated.View>
        ) : null}

        <Appear delay={60} style={styles.card}>
          <OrderTimeline order={order} events={eventsQuery.data ?? []} />
        </Appear>

        <Appear delay={100} style={styles.card}>
          <View style={styles.itemRow}>
            <View style={styles.thumb}>
              {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Icon name="cube-outline" size={20} color={colors.textMuted} />}
            </View>
            <View style={styles.flex}>
              <Text variant="bodyStrong" numberOfLines={2}>
                {order.product?.title ?? 'Item'}
              </Text>
              <Text variant="caption" tone="muted">
                {order.quantity} × {formatMoney(Number(order.unit_price), order.currency)}
              </Text>
            </View>
          </View>
          <View style={styles.divider} />
          <Line label="Items" value={formatMoney(Number(order.unit_price) * order.quantity, order.currency)} />
          {delivery ? <Line label="Delivery" value={Number(order.delivery_fee ?? 0) > 0 ? formatMoney(Number(order.delivery_fee), order.currency) : 'Free'} /> : null}
          <Line label="Total" value={formatMoney(Number(order.total), order.currency)} strong />
          {order.delivery_address ? <Line label={delivery ? 'Drop-off' : 'Note'} value={order.delivery_address} /> : null}
          {order.delivery_note ? <Line label="Note" value={order.delivery_note} /> : null}
          <Line label="Placed" value={formatRelativeTime(order.created_at)} />
        </Appear>

        <Appear delay={140} style={styles.card}>
          <Text variant="micro" tone="muted">
            {isBuyer ? (order.store ? 'STORE' : 'SELLER') : 'CUSTOMER'}
          </Text>
          <View style={styles.partyRow}>
            <Pressable
              style={styles.flex}
              onPress={() => counterpart && router.push(`/workers/${counterpart.id}`)}
              accessibilityRole="link"
            >
              <Text variant="bodyStrong">{isBuyer ? order.store?.name ?? counterpart?.full_name ?? 'Seller' : counterpart?.full_name ?? 'Customer'}</Text>
              {isBuyer && order.store?.address_label ? (
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {order.store.address_label}
                </Text>
              ) : null}
            </Pressable>
            {!delivery && origin && !closed ? (
              <PressableScale
                onPress={() => openExternalDirections(origin)}
                style={styles.roundButton}
                accessibilityLabel={`Directions in ${externalMapsName()}`}
              >
                <Icon name="navigate" size={18} color={colors.accent} />
              </PressableScale>
            ) : null}
            {isBuyer && order.store?.phone ? (
              <PressableScale onPress={() => void Linking.openURL(`tel:${order.store?.phone}`)} style={styles.roundButton} accessibilityLabel="Call the store">
                <Icon name="call" size={18} color={colors.accent} />
              </PressableScale>
            ) : null}
            {counterpart ? (
              <PressableScale
                onPress={() => void chat.open({ otherUserId: counterpart.id, orderId: order.id })}
                disabled={chat.opening}
                style={styles.roundButton}
                accessibilityLabel={isBuyer ? 'Chat with the seller' : 'Chat with the customer'}
              >
                <Icon name="chatbubble-ellipses" size={18} color={colors.accent} />
              </PressableScale>
            ) : null}
          </View>
        </Appear>
      </ScrollView>

      {actions.length > 0 ? (
        <Animated.View entering={FadeIn} style={[styles.actionBar, { paddingBottom: insets.bottom + spacing.md }]}>
          {actions.map((action) => (
            <Button
              key={action.label}
              label={action.label}
              icon={action.icon}
              variant={action.variant}
              loading={updateStatus.isPending && !action.variant}
              onPress={action.onPress}
              style={styles.flex}
            />
          ))}
        </Animated.View>
      ) : null}

      {codeSheetNode}
    </View>
  );
}

/** One end of the journey: icon disc, who, and where. */
function Leg({
  icon,
  title,
  place,
  detail,
  alignEnd = false,
}: {
  icon: IconName;
  title: string;
  place: string;
  detail: string | null;
  alignEnd?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const disc = (
    <View style={styles.legDisc}>
      <Icon name={icon} size={15} color="#FFFFFF" />
    </View>
  );
  return (
    <View style={[styles.leg, alignEnd && styles.legEnd]}>
      {!alignEnd ? disc : null}
      <View style={[styles.legText, alignEnd && { alignItems: 'flex-end' }]}>
        <Text variant="captionStrong" style={{ color: INK }}>
          {title}
        </Text>
        <Text variant="micro" style={{ color: mapTheme.textSecondary }} numberOfLines={1}>
          {place}
        </Text>
        {detail ? (
          <Text variant="micro" style={{ color: mapTheme.textMuted }} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {alignEnd ? disc : null}
    </View>
  );
}

/** Three journey-orange dots — the info card's echo of the dashed route. */
function Dots() {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.dots}>
      {[0, 1, 2].map((index) => (
        <View key={index} style={styles.dot} />
      ))}
    </View>
  );
}

function LiveDot() {
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 1400 }), -1, false);
  }, [pulse]);
  const ring = useAnimatedStyle(() => ({ opacity: 0.6 * (1 - pulse.value), transform: [{ scale: 1 + pulse.value * 1.4 }] }));
  return (
    <View style={{ width: 12, height: 12, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: '#34D399' }, ring]} />
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#34D399' }} />
    </View>
  );
}

function SharingBanner({
  state,
  sharing,
  onToggle,
  compact = false,
}: {
  state: ReturnType<typeof useCourierBroadcast>['state'];
  sharing: boolean;
  onToggle: () => void;
  compact?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const live = sharing && state === 'sharing';
  const message = !sharing
    ? 'Paused — the customer sees your last position.'
    : state === 'denied'
      ? 'Location is off. Turn it on so the customer can follow you.'
      : state === 'error'
        ? 'Could not send your position. Retrying as you move.'
        : state === 'starting'
          ? 'Starting location sharing…'
          : compact
            ? 'Sharing your location · keep this open'
            : 'Sharing your live location. Keep this screen open while delivering.';

  return (
    <Animated.View
      entering={FadeInDown}
      style={[styles.sharing, compact && styles.sharingCompact, !live && styles.sharingIdle]}
    >
      {live ? <LiveDot /> : <View style={[styles.idleDot, { backgroundColor: colors.warning }]} />}
      <Text variant={compact ? 'micro' : 'caption'} style={[styles.flex, compact ? { color: INK } : null]} numberOfLines={2}>
        {message}
      </Text>
      <Button label={sharing ? 'Pause' : 'Resume'} size="sm" variant="secondary" fullWidth={false} onPress={onToggle} />
    </Animated.View>
  );
}

function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.line}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'caption'} tone={strong ? 'accent' : 'primary'} style={styles.lineValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1, gap: 2 },

    /* map mode */
    mapScreen: { flex: 1, backgroundColor: BACKDROP, paddingHorizontal: spacing.md, gap: spacing.sm },
    mapHeader: { flexDirection: 'row', alignItems: 'center', height: 40 },
    mapBack: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    mapTitle: { flex: 1, textAlign: 'center', color: '#D7DADF', letterSpacing: 0.4 },
    etaPill: {
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      maxWidth: '92%',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.pill,
      backgroundColor: 'rgba(255,255,255,0.95)',
      shadowColor: mapTheme.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.9,
      shadowRadius: 6,
      elevation: 4,
    },
    infoCard: {
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: 26,
      borderCurve: 'continuous',
      backgroundColor: '#FFFFFF',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.18,
      shadowRadius: 18,
      elevation: 10,
    },
    infoTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    infoThumb: {
      width: 48,
      height: 48,
      borderRadius: 24,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: mapTheme.surfaceMuted,
      borderWidth: 2,
      borderColor: mapTheme.border,
    },
    idRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    chip: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radii.pill,
      backgroundColor: mapTheme.surfaceMuted,
    },
    chipLive: { backgroundColor: JOURNEY },
    legs: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    leg: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    legEnd: { justifyContent: 'flex-end' },
    legText: { flexShrink: 1, gap: 1 },
    legDisc: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: INK,
    },
    legLine: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 90 },
    dots: { flexDirection: 'row', gap: 3 },
    dot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: JOURNEY },
    codeStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.md,
      backgroundColor: '#FFF4EC',
    },
    infoActions: { flexDirection: 'row', gap: spacing.sm },
    infoPrimary: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      height: 46,
      borderRadius: radii.pill,
      backgroundColor: INK,
    },
    infoRound: {
      width: 46,
      height: 46,
      borderRadius: 23,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: mapTheme.surfaceMuted,
    },
    infoSecondary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      height: 46,
      paddingHorizontal: spacing.lg,
      borderRadius: radii.pill,
      backgroundColor: mapTheme.surfaceMuted,
    },

    /* details mode */
    detailsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.md,
    },
    mapButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      height: 38,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      backgroundColor: colors.textPrimary,
    },
    sheetContent: { paddingHorizontal: layout.screenPadding, gap: spacing.lg, width: '100%', maxWidth: 760, alignSelf: 'center' },
    etaBlock: { gap: spacing.xs },
    etaTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },

    codeCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: '#163D2B',
    },
    code: { color: '#FFFFFF', letterSpacing: 6 },

    sharing: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: 'rgba(52, 211, 153, 0.12)',
      borderWidth: 1,
      borderColor: colors.success,
    },
    sharingCompact: { backgroundColor: 'rgba(255,255,255,0.95)', paddingVertical: spacing.sm },
    sharingIdle: { backgroundColor: 'rgba(245, 165, 36, 0.14)', borderColor: colors.warning },
    idleDot: { width: 10, height: 10, borderRadius: 5 },

    card: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    itemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    thumb: {
      width: 56,
      height: 56,
      borderRadius: radii.md,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
    },
    divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xs },
    line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg },
    lineValue: { flexShrink: 1, textAlign: 'right' },
    partyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    roundButton: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },

    actionBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.md,
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
  });
