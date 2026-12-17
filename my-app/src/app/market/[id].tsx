import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { timeLeft } from '@/components/cards/ProductCard';
import { DeliveryOptions } from '@/components/delivery/DeliveryOptions';
import { LocationPicker } from '@/components/maps/LocationPicker';
import { Appear, PressableScale } from '@/components/motion';
import {
  Avatar,
  Badge,
  BottomSheet,
  Button,
  Card,
  Chip,
  ChipGroup,
  ErrorState,
  Icon,
  Input,
  Rating,
  Text,
  type IconName,
} from '@/components/ui';
import { FeatureGate } from '@/components/ui/FeatureGate';
import { layout, mapTheme, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useMarketChat } from '@/hooks/useMarketChat';
import { useDeliveryQuote, useDeliverySettings, useTripRoute } from '@/hooks/useDelivery';
import { useMarketStore, usePlaceOrder, useProduct } from '@/hooks/useMarketplace';
import { PARCEL_SIZES } from '@/lib/api/delivery';
import { useTravelEstimate } from '@/hooks/useTravelEstimate';
import { CONDITION_LABEL, deliveryFeeLabel, marketplaceApi, storeTerms, type Fulfilment } from '@/lib/api/marketplace';
import { distanceKm, formatDistance } from '@/lib/location';
import { externalMapsName, openExternalDirections } from '@/lib/maps/navigation';
import { formatDuration } from '@/lib/maps/routing';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { DeliveryService, DeliveryVehicle, ParcelSize } from '@/types/database';
import type { LatLng, PlaceSelection } from '@/types/models';
import { formatMoney, formatRelativeTime } from '@/utils/format';

function ProductDetailScreen() {
  const { width } = useWindowDimensions();
  const orderLock = useRef(false);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack('/market');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const location = useLocationStore((state) => state.location);

  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const productQuery = useProduct(id);
  const storeQuery = useMarketStore(productQuery.data?.store_id ?? undefined);
  const placeOrder = usePlaceOrder();
  const chat = useMarketChat();

  const [buying, setBuying] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [fulfilment, setFulfilment] = useState<Fulfilment>('delivery');
  const [dropOff, setDropOff] = useState<PlaceSelection | null>(
    location.isFallback ? null : { ...location.coords, label: location.label, city: location.city },
  );
  const [address, setAddress] = useState(location.isFallback ? '' : location.label);
  const [note, setNote] = useState('');
  const [imageIndex, setImageIndex] = useState(0);
  const [parcelSize, setParcelSize] = useState<ParcelSize>('small');
  const [service, setService] = useState<DeliveryService>('standard');
  const [vehicle, setVehicle] = useState<DeliveryVehicle | null>(null);

  const product = productQuery.data;
  const store = storeQuery.data;
  const isSeller = product?.seller_id === userId;

  // Where the goods are: the store's pin, or the seller's listing pin.
  const origin: LatLng | null =
    store?.latitude != null && store.longitude != null
      ? { latitude: store.latitude, longitude: store.longitude }
      : product?.latitude != null && product.longitude != null
        ? { latitude: product.latitude, longitude: product.longitude }
        : null;

  const pickupTravel = useTravelEstimate(
    location.isFallback ? null : location.coords,
    origin,
    'driving',
    buying && fulfilment === 'pickup',
  );

  const terms = store
    ? storeTerms(store)
    : { pickup: true, delivery: true, pricing: 'flat' as const, fee: 0, radiusKm: Infinity };

  // Stores that price by distance: the buyer picks a ride, Yango-style.
  const priced = buying && fulfilment === 'delivery' && terms.pricing === 'calculated' && origin !== null;
  const deliveryRoute = useTripRoute(priced ? origin : null, priced ? dropOff : null);
  const deliverySettings = useDeliverySettings();
  const deliveryQuote = useDeliveryQuote(
    priced && origin && dropOff && deliveryRoute.settled
      ? {
          pickup: { ...origin, label: store?.address_label ?? store?.name ?? 'Store', city: store?.city ?? null },
          dropoff: dropOff,
          distanceKm: deliveryRoute.distanceKm,
          durationMin: deliveryRoute.durationMin,
          parcelSize,
          service,
        }
      : null,
  );
  const deliveryOptions = priced ? deliveryQuote.data : undefined;

  // Keep a ride chosen: the motorbike if it can go, else the first that can.
  useEffect(() => {
    if (!deliveryOptions) return;
    if (deliveryOptions.some((option) => option.vehicle === vehicle && option.available)) return;
    const preferred = deliveryOptions.find((option) => option.vehicle === 'motorbike' && option.available);
    setVehicle((preferred ?? deliveryOptions.find((option) => option.available))?.vehicle ?? null);
  }, [deliveryOptions, vehicle]);

  // A store that only offers one option should open on that option.
  useEffect(() => {
    if (!store) return;
    if (!terms.delivery && terms.pickup) setFulfilment('pickup');
    if (terms.delivery && !terms.pickup) setFulfilment('delivery');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store?.id]);

  useEffect(() => {
    if (!id || isSeller) return;
    void marketplaceApi.trackView(id);
  }, [id, isSeller]);

  if (productQuery.isPending) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text tone="secondary">Loading…</Text>
      </View>
    );
  }

  if (productQuery.isError) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ErrorState error={productQuery.error} onRetry={() => void productQuery.refetch()} />
        <Button label="Back to Smart Market" variant="ghost" onPress={() => goBack()} />
      </View>
    );
  }

  if (!product) {
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
        <Text variant="heading" center>
          Listing unavailable
        </Text>
        <Button label="Go back" variant="secondary" fullWidth={false} onPress={() => goBack()} />
      </View>
    );
  }

  const quick = product.listing_type === 'quick_sale';
  const remaining = quick ? timeLeft(product.expires_at) : null;
  const ended = remaining === 'Ended';
  const soldOut = product.quantity <= 0 || product.status === 'sold';
  const closed = store ? !store.is_open : false;
  const unavailable = soldOut || ended || closed;

  const chosenRide = deliveryOptions?.find((option) => option.vehicle === vehicle && option.available) ?? null;
  const fee = fulfilment !== 'delivery' ? 0 : terms.pricing === 'calculated' ? chosenRide?.total ?? 0 : terms.fee;
  const itemsTotal = product.price * quantity;
  const outOfArea =
    fulfilment === 'delivery' &&
    store &&
    origin &&
    dropOff &&
    Number.isFinite(terms.radiusKm) &&
    distanceKm(origin, dropOff) > terms.radiusKm;

  const distanceAway = origin && !location.isFallback ? distanceKm(location.coords, origin) : null;

  // Buying is free — only applying for work needs the Job Seeker Pass.
  const openCheckout = () => setBuying(true);

  const confirmOrder = async () => {
    if (orderLock.current || unavailable) return;
    orderLock.current = true;
    try {
      const order = await placeOrder.mutateAsync({
        productId: product.id,
        quantity,
        fulfilment,
        address: fulfilment === 'delivery' ? address || dropOff?.label : undefined,
        note,
        dropOff: fulfilment === 'delivery' && dropOff ? { latitude: dropOff.latitude, longitude: dropOff.longitude } : null,
        quoteId: priced ? chosenRide?.quote_id ?? null : null,
      });
      setBuying(false);
      router.push(`/market/orders/${order.id}` as never);
    } catch {
      // The mutation shows the server's message; the checkout stays filled in.
      // A delivery price that expired meanwhile is simply fetched again.
      if (priced) void deliveryQuote.refetch();
    } finally {
      orderLock.current = false;
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.gallery}>
          {product.images.length > 0 ? (
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(event) => setImageIndex(Math.round(event.nativeEvent.contentOffset.x / width))}
            >
              {product.images.map((image) => (
                <Image
                  key={image.id}
                  source={{ uri: image.public_url }}
                  style={{ width, height: width }}
                  contentFit="cover"
                  transition={180}
                />
              ))}
            </ScrollView>
          ) : (
            <View style={[styles.galleryEmpty, { height: width * 0.6 }]}>
              <Icon name="image-outline" size={30} color={colors.textMuted} />
            </View>
          )}

          {product.images.length > 1 ? (
            <View style={styles.dots}>
              {product.images.map((image, index) => (
                <View key={image.id} style={[styles.dot, index === imageIndex && styles.dotActive]} />
              ))}
            </View>
          ) : null}

          <Pressable
            onPress={() => goBack()}
            style={[styles.circleButton, { top: insets.top + spacing.sm }]}
            accessibilityLabel="Back"
          >
            <Icon name="chevron-back" size={20} color={colors.textPrimary} />
          </Pressable>
        </View>

        <View style={styles.body}>
          <Appear style={styles.headline}>
            <View style={styles.badgeRow}>
              {quick ? <Badge label={remaining ? `Quick sale · ${remaining}` : 'Quick sale'} tone="warning" icon="flash" /> : null}
              <Badge label={CONDITION_LABEL[product.condition]} tone="neutral" />
              {product.category_name ? <Badge label={product.category_name} tone="accent" /> : null}
              {soldOut ? <Badge label="Sold out" tone="danger" /> : null}
            </View>

            <Text variant="title">{product.title}</Text>

            <View style={styles.priceRow}>
              <Text variant="display" tone="accent">
                {formatMoney(product.price, product.currency)}
              </Text>
              {product.is_negotiable && !store ? (
                <Text variant="caption" tone="muted">
                  Negotiable
                </Text>
              ) : null}
            </View>
          </Appear>

          {store ? (
            <Appear delay={60}>
              <PressableScale onPress={() => router.push(`/market/stores/${store.id}`)} style={styles.storeCard} accessibilityRole="button">
                <View style={styles.storeLogo}>
                  {store.logo_url ? (
                    <Image source={{ uri: store.logo_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Icon name="storefront-outline" size={22} color={colors.accent} />
                  )}
                </View>
                <View style={styles.flex}>
                  <View style={styles.storeNameRow}>
                    <Text variant="bodyStrong" numberOfLines={1} style={styles.shrink}>
                      {store.name}
                    </Text>
                    {store.is_verified ? <Icon name="shield-checkmark" size={15} color={colors.success} /> : null}
                  </View>
                  <Text variant="micro" tone={store.is_open ? 'success' : 'muted'}>
                    {store.is_open ? 'Open now' : 'Closed now'}
                    {distanceAway != null ? ` · ${formatDistance(distanceAway)} away` : ''}
                  </Text>
                  <View style={styles.storeTerms}>
                    {terms.delivery ? (
                      <MiniTerm icon="bicycle-outline" text={deliveryFeeLabel(terms)} />
                    ) : null}
                    {terms.pickup ? <MiniTerm icon="bag-handle-outline" text="Pickup" /> : null}
                  </View>
                </View>
                <Icon name="chevron-forward" size={16} color={colors.textMuted} />
              </PressableScale>
            </Appear>
          ) : null}

          <Card>
            <Fact icon="cube-outline" label="Available" value={`${product.quantity}`} />
            <Fact
              icon="location-outline"
              label="Location"
              value={product.address_label ?? product.city ?? 'Shared with the buyer'}
            />
            <Fact icon="eye-outline" label="Views" value={`${product.views_count}`} />
            <Fact icon="time-outline" label="Listed" value={formatRelativeTime(product.created_at)} last />
          </Card>

          <View style={styles.section}>
            <Text variant="subheading">Description</Text>
            <Text variant="body" tone="secondary">
              {product.description}
            </Text>
          </View>

          <View style={styles.section}>
            <Text variant="subheading">Seller</Text>
            <Card onPress={() => router.push(`/workers/${product.seller_id}`)}>
              <View style={styles.sellerRow}>
                <Avatar
                  uri={product.seller?.avatar_url}
                  name={product.seller?.full_name}
                  size={50}
                  verified={product.seller?.verification_status === 'verified'}
                />
                <View style={styles.flex}>
                  <Text variant="bodyStrong">{product.seller?.full_name ?? 'Seller'}</Text>
                  <Rating value={product.seller?.rating_avg ?? 0} count={product.seller?.rating_count ?? 0} compact />
                </View>
                {!isSeller ? (
                  <Button
                    label="Chat"
                    icon="chatbubble-ellipses-outline"
                    size="sm"
                    variant="secondary"
                    fullWidth={false}
                    loading={chat.opening}
                    onPress={() => void chat.open({ otherUserId: product.seller_id, productId: product.id })}
                  />
                ) : (
                  <Icon name="chevron-forward" size={16} color={colors.textMuted} />
                )}
              </View>
            </Card>
          </View>
        </View>
      </ScrollView>

      <View style={[styles.actionBar, { paddingBottom: insets.bottom + spacing.lg }]}>
        {isSeller ? (
          <Button label="Manage orders" style={styles.flex} onPress={() => router.push('/market/business' as never)} />
        ) : (
          <>
            <PressableScale
              onPress={() => void chat.open({ otherUserId: product.seller_id, productId: product.id })}
              disabled={chat.opening}
              style={styles.roundAction}
              accessibilityRole="button"
              accessibilityLabel="Chat with the seller"
            >
              <Icon name="chatbubble-ellipses-outline" size={20} color={colors.textPrimary} />
            </PressableScale>
            {origin ? (
              <PressableScale
                onPress={() => openExternalDirections(origin)}
                style={styles.roundAction}
                accessibilityRole="button"
                accessibilityLabel={`Directions in ${externalMapsName()}`}
              >
                <Icon name="navigate-outline" size={20} color={colors.textPrimary} />
              </PressableScale>
            ) : null}
            <Button
              label={soldOut ? 'Sold out' : ended ? 'Sale ended' : closed ? 'Store closed' : 'Buy now'}
              icon={unavailable ? undefined : 'bag-handle-outline'}
              style={styles.flex}
              disabled={unavailable}
              onPress={openCheckout}
            />
          </>
        )}
      </View>

      <BottomSheet visible={buying} onClose={() => setBuying(false)} title="Checkout" height={0.92}>
        <View style={styles.summaryRow}>
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {product.title}
            </Text>
            <Text variant="caption" tone="muted">
              {formatMoney(product.price, product.currency)} each · {product.quantity} available
            </Text>
          </View>
          <View style={styles.stepper}>
            <Pressable
              onPress={() => setQuantity((value) => Math.max(1, value - 1))}
              style={styles.stepButton}
              accessibilityLabel="One fewer"
              disabled={quantity <= 1}
            >
              <Icon name="remove" size={18} color={quantity <= 1 ? colors.textMuted : colors.textPrimary} />
            </Pressable>
            <Text variant="subheading" style={styles.stepValue}>
              {quantity}
            </Text>
            <Pressable
              onPress={() => setQuantity((value) => Math.min(product.quantity, value + 1))}
              style={styles.stepButton}
              accessibilityLabel="One more"
              disabled={quantity >= product.quantity}
            >
              <Icon name="add" size={18} color={quantity >= product.quantity ? colors.textMuted : colors.textPrimary} />
            </Pressable>
          </View>
        </View>

        <Text variant="captionStrong">How do you want it?</Text>
        <View style={styles.choiceRow}>
          <Choice
            icon="bicycle"
            title="Delivery"
            detail={
              !terms.delivery
                ? 'Not offered'
                : store
                  ? terms.pricing === 'calculated'
                    ? 'By distance'
                    : terms.fee > 0
                      ? `${formatMoney(terms.fee)} fee`
                      : 'Free'
                  : 'Arrange with seller'
            }
            active={fulfilment === 'delivery'}
            disabled={!terms.delivery}
            onPress={() => setFulfilment('delivery')}
          />
          <Choice
            icon="bag-handle"
            title="Pickup"
            detail={!terms.pickup ? 'Not offered' : distanceAway != null ? `${formatDistance(distanceAway)} away` : 'Collect it'}
            active={fulfilment === 'pickup'}
            disabled={!terms.pickup}
            onPress={() => setFulfilment('pickup')}
          />
        </View>

        {fulfilment === 'delivery' ? (
          <Animated.View key="delivery" entering={FadeIn.duration(200)} style={styles.panel}>
            <Text variant="captionStrong">Drop-off point</Text>
            <LocationPicker
              value={dropOff}
              onChange={(place) => {
                setDropOff(place);
                setAddress(place.label);
              }}
              height={220}
            />
            {outOfArea ? (
              <View style={styles.warning}>
                <Icon name="alert-circle" size={16} color={colors.warning} />
                <Text variant="caption" style={{ color: colors.warning, flex: 1 }}>
                  That is outside {store?.name}'s {terms.radiusKm} km delivery area. Choose pickup or a closer drop-off.
                </Text>
              </View>
            ) : null}
            <Input
              label="Address details"
              value={address}
              onChangeText={setAddress}
              placeholder="House number, gate colour, landmark"
              icon="home-outline"
            />
            {terms.pricing === 'calculated' ? (
              <View style={styles.rides}>
                <Text variant="captionStrong">Parcel size</Text>
                <ChipGroup>
                  {PARCEL_SIZES.map((entry) => (
                    <Chip
                      key={entry.value}
                      label={entry.label}
                      selected={parcelSize === entry.value}
                      onPress={() => setParcelSize(entry.value)}
                    />
                  ))}
                </ChipGroup>
                <Text variant="captionStrong">Delivery</Text>
                <DeliveryOptions
                  options={deliveryOptions}
                  loading={priced && (deliveryQuote.isFetching || !deliveryRoute.settled)}
                  error={priced && dropOff ? deliveryQuote.error : null}
                  onRetry={() => void deliveryQuote.refetch()}
                  selected={vehicle}
                  onSelect={setVehicle}
                  service={service}
                  onServiceChange={setService}
                  discounts={
                    deliverySettings.data
                      ? { pamodzi: deliverySettings.data.pamodzi_discount, scheduled: deliverySettings.data.scheduled_discount }
                      : undefined
                  }
                  emptyHint={origin ? 'Choose the drop-off to see delivery prices.' : 'This store has not set its location yet.'}
                />
              </View>
            ) : null}
          </Animated.View>
        ) : (
          <Animated.View key="pickup" entering={FadeIn.duration(200)} style={styles.panel}>
            <View style={styles.pickupCard}>
              <Icon name="location" size={20} color={mapTheme.route} />
              <View style={styles.flex}>
                <Text variant="bodyStrong">{store?.name ?? product.seller?.full_name ?? 'Seller'}</Text>
                <Text variant="caption" tone="muted" numberOfLines={2}>
                  {store?.address_label ?? product.address_label ?? product.city ?? 'Location shared after you order'}
                </Text>
                {pickupTravel.data ? (
                  <Text variant="captionStrong" style={{ color: mapTheme.route }}>
                    {formatDuration(pickupTravel.data.durationSeconds)} drive ·{' '}
                    {formatDistance(pickupTravel.data.distanceMeters / 1000)}
                  </Text>
                ) : pickupTravel.isFetching ? (
                  <Text variant="caption" tone="muted">
                    Working out travel time…
                  </Text>
                ) : null}
                {store?.hours_summary ? (
                  <Text variant="micro" tone="muted">
                    {store.hours_summary}
                  </Text>
                ) : null}
              </View>
            </View>
            {origin ? (
              <Button
                label={`Directions in ${externalMapsName()}`}
                variant="secondary"
                icon="navigate-outline"
                size="sm"
                onPress={() => openExternalDirections(origin)}
              />
            ) : null}
            <Text variant="micro" tone="muted">
              You will get a 4-digit code with your order. Give it to the seller when you collect.
            </Text>
          </Animated.View>
        )}

        <Input label="Note for the seller" value={note} onChangeText={setNote} placeholder="Optional" multiline />

        <View style={styles.totals}>
          <TotalRow label={`Items (${quantity})`} value={formatMoney(itemsTotal, product.currency)} />
          {fulfilment === 'delivery' ? (
            <TotalRow
              label={terms.pricing === 'calculated' && chosenRide ? `Delivery · ${chosenRide.label}` : 'Delivery'}
              value={
                terms.pricing === 'calculated'
                  ? chosenRide
                    ? formatMoney(chosenRide.total, product.currency)
                    : 'Choose a ride'
                  : fee > 0
                    ? formatMoney(fee, product.currency)
                    : store
                      ? 'Free'
                      : 'Arrange with seller'
              }
            />
          ) : null}
          <View style={styles.totalDivider} />
          <TotalRow label="Total" value={formatMoney(itemsTotal + fee, product.currency)} strong />
        </View>

        <Button
          label={`Place order · ${formatMoney(itemsTotal + fee, product.currency)}`}
          icon="checkmark-circle-outline"
          loading={placeOrder.isPending}
          disabled={
            unavailable ||
            Boolean(outOfArea) ||
            (fulfilment === 'delivery' && !dropOff && !address.trim()) ||
            (priced && !chosenRide?.quote_id)
          }
          onPress={() => void confirmOrder()}
        />
        <Text variant="micro" tone="muted" center>
          You can follow your order live — and cancel it until the seller accepts.
        </Text>
      </BottomSheet>
    </View>
  );
}

function Choice({
  icon,
  title,
  detail,
  active,
  disabled,
  onPress,
}: {
  icon: IconName;
  title: string;
  detail: string;
  active: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      haptic="selection"
      style={[styles.choice, active && styles.choiceActive, disabled && styles.choiceDisabled]}
      accessibilityRole="radio"
      accessibilityState={{ selected: active, disabled }}
    >
      <Icon name={icon} size={22} color={active ? '#FFFFFF' : colors.accent} />
      <Text variant="bodyStrong" style={active ? { color: '#FFFFFF' } : undefined}>
        {title}
      </Text>
      <Text variant="micro" style={{ color: active ? '#D3E5DA' : colors.textMuted }}>
        {detail}
      </Text>
    </PressableScale>
  );
}

function MiniTerm({ icon, text }: { icon: IconName; text: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.miniTerm}>
      <Icon name={icon} size={11} color={colors.textSecondary} />
      <Text variant="micro" tone="secondary">
        {text}
      </Text>
    </View>
  );
}

function TotalRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.totalRow}>
      <Text variant={strong ? 'bodyStrong' : 'caption'} tone={strong ? 'primary' : 'secondary'}>
        {label}
      </Text>
      <Text variant={strong ? 'subheading' : 'captionStrong'} tone={strong ? 'accent' : 'primary'}>
        {value}
      </Text>
    </View>
  );
}

function Fact({ icon, label, value, last = false }: { icon: IconName; label: string; value: string; last?: boolean }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.fact, !last && styles.factBorder]}>
      <Icon name={icon} size={16} color={colors.textMuted} />
      <Text variant="caption" tone="muted" style={styles.factLabel}>
        {label}
      </Text>
      <Text variant="caption" style={styles.factValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
    content: { paddingBottom: 120 },
    flex: { flex: 1, gap: 2 },
    shrink: { flexShrink: 1 },
    gallery: { backgroundColor: colors.surfaceSunken },
    galleryEmpty: { alignItems: 'center', justifyContent: 'center' },
    circleButton: {
      position: 'absolute',
      left: layout.screenPadding,
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glass,
      borderWidth: 1,
      borderColor: colors.borderStrong,
    },
    dots: { position: 'absolute', bottom: spacing.xxxl, alignSelf: 'center', flexDirection: 'row', gap: spacing.xs },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.borderStrong },
    dotActive: { width: 18, backgroundColor: colors.lime },

    body: {
      padding: layout.screenPadding,
      gap: spacing.xl,
      marginTop: -spacing.xxl,
      borderTopLeftRadius: radii.xl,
      borderTopRightRadius: radii.xl,
      backgroundColor: colors.background,
    },
    headline: { gap: spacing.md },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    priceRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },

    storeCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    storeLogo: {
      width: 52,
      height: 52,
      borderRadius: radii.md,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
    storeNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    storeTerms: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: 2 },
    rides: { gap: spacing.sm },
    miniTerm: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceSunken,
    },

    fact: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
    factBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
    factLabel: { width: 78 },
    factValue: { flex: 1, textAlign: 'right' },

    section: { gap: spacing.md },
    sellerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },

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

    roundAction: {
      width: 50,
      height: 50,
      borderRadius: 25,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },

    summaryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceSunken,
    },
    stepButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
    stepValue: { minWidth: 26, textAlign: 'center' },

    choiceRow: { flexDirection: 'row', gap: spacing.md },
    choice: {
      flex: 1,
      gap: 3,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surfaceSunken,
      borderWidth: 1,
      borderColor: colors.border,
    },
    choiceActive: { backgroundColor: '#163D2B', borderColor: '#163D2B' },
    choiceDisabled: { opacity: 0.4 },

    panel: { gap: spacing.md },
    warning: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: 'rgba(245, 165, 36, 0.12)',
    },
    pickupCard: {
      flexDirection: 'row',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surfaceSunken,
    },

    totals: { gap: spacing.sm, padding: spacing.lg, borderRadius: radii.lg, backgroundColor: colors.surfaceSunken },
    totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    totalDivider: { height: 1, backgroundColor: colors.border },
  });

export default function GatedProductDetail() {
  return (
    <FeatureGate feature="marketplace" title="Smart Market">
      <ProductDetailScreen />
    </FeatureGate>
  );
}
