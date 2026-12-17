import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Animated, { Easing, FadeInRight, FadeOutLeft, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DeliveryPricingPicker } from '@/components/delivery/DeliveryPricingPicker';
import { LocationPicker } from '@/components/maps/LocationPicker';
import { PressableScale } from '@/components/motion';
import { Button, Chip, ChipGroup, Icon, Input, Text, type IconName } from '@/components/ui';
import { FeatureGate } from '@/components/ui/FeatureGate';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useImagePicker } from '@/hooks/useImagePicker';
import { useCreateStore } from '@/hooks/useMarketplace';
import { BUSINESS_TYPES, type BusinessType } from '@/lib/api/marketplace';
import { useLocationStore } from '@/store/locationStore';
import { useMarketModeStore } from '@/store/marketModeStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { DeliveryPricingMode } from '@/types/database';
import type { PlaceSelection } from '@/types/models';
import { formatMoney } from '@/utils/format';

const STEPS = ['Your business', 'Look & contact', 'Location', 'Delivery & pickup'] as const;
const HOURS_PRESETS = ['Mon–Sat 08:00–18:00', 'Every day 07:00–21:00', 'Mon–Fri 08:00–17:00', 'By appointment'];
const RADII = [3, 5, 10, 20];

/**
 * Registering a store, a stall or a service, in four short steps. Each step
 * asks only what a customer will actually see or rely on: what you are, how
 * to recognise and reach you, where you are, and how goods get to them.
 */
function StoreSignupScreen() {
  const router = useRouter();
  const goBack = useGoBack('/market/business');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);
  const location = useLocationStore((state) => state.location);
  const setMode = useMarketModeStore((state) => state.setMode);
  const { pickFromLibrary } = useImagePicker();
  const createStore = useCreateStore();

  const [step, setStep] = useState(0);
  const [businessType, setBusinessType] = useState<BusinessType>('shop');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [logoUri, setLogoUri] = useState<string | null>(null);
  const [coverUri, setCoverUri] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [hours, setHours] = useState(HOURS_PRESETS[0]);
  const [place, setPlace] = useState<PlaceSelection | null>(
    location.isFallback ? null : { ...location.coords, label: location.label, city: location.city },
  );
  const [offersPickup, setOffersPickup] = useState(true);
  const [offersDelivery, setOffersDelivery] = useState(false);
  const [fee, setFee] = useState('20');
  const [pricing, setPricing] = useState<DeliveryPricingMode>('calculated');
  const [radius, setRadius] = useState(5);

  const progress = useSharedValue(1 / STEPS.length);
  useEffect(() => {
    progress.value = withTiming((step + 1) / STEPS.length, { duration: 320, easing: Easing.out(Easing.cubic) });
  }, [step, progress]);
  const progressStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  const stepError = (): string | null => {
    if (step === 0) {
      if (name.trim().length < 2) return 'Enter your business name.';
      if (description.trim().length < 10) return 'Tell customers a little about what you offer.';
    }
    if (step === 1 && phone.replace(/\D/g, '').length < 9) return 'Add a phone number customers can call.';
    if (step === 2 && !place) return 'Pin where customers can find you.';
    if (step === 3) {
      if (!offersPickup && !offersDelivery) return 'Offer pickup, delivery, or both.';
      if (offersDelivery && pricing === 'flat' && !(Number(fee) >= 0)) return 'Enter a delivery fee.';
    }
    return null;
  };

  const next = async () => {
    const error = stepError();
    if (error) {
      showToast(error, 'error');
      return;
    }
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      return;
    }
    try {
      await createStore.mutateAsync({
        name,
        description,
        phone,
        email,
        businessType,
        hoursSummary: hours,
        city: place?.city ?? location.city,
        addressLabel: place?.label ?? location.label,
        location: place ? { latitude: place.latitude, longitude: place.longitude } : null,
        offersPickup,
        offersDelivery,
        deliveryFee: offersDelivery && pricing === 'flat' ? Number(fee) || 0 : 0,
        deliveryPricing: pricing,
        deliveryRadiusKm: radius,
        logoUri,
        coverUri,
      });
      setMode('business');
      router.replace('/market/business' as never);
    } catch {
      // The mutation shows the server's message; the form stays as it was.
    }
  };

  const pick = async (kind: 'logo' | 'cover') => {
    const [uri] = await pickFromLibrary({ aspect: kind === 'logo' ? [1, 1] : [16, 9] });
    if (uri) (kind === 'logo' ? setLogoUri : setCoverUri)(uri);
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable
          onPress={() => (step > 0 ? setStep(step - 1) : goBack())}
          hitSlop={12}
          accessibilityLabel={step > 0 ? 'Previous step' : 'Back'}
        >
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="micro" tone="muted">
            STEP {step + 1} OF {STEPS.length}
          </Text>
          <Text variant="heading">{STEPS[step]}</Text>
        </View>
      </View>
      <View style={styles.track}>
        <Animated.View style={[styles.fill, progressStyle]} />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <Animated.View key={step} entering={FadeInRight.duration(260)} exiting={FadeOutLeft.duration(160)} style={styles.stepBody}>
          {step === 0 ? (
            <>
              <Text variant="body" tone="secondary">
                What kind of business is it?
              </Text>
              <View style={styles.typeGrid}>
                {BUSINESS_TYPES.map((type) => {
                  const active = businessType === type.value;
                  return (
                    <PressableScale
                      key={type.value}
                      onPress={() => setBusinessType(type.value)}
                      haptic="selection"
                      style={[styles.typeTile, active && styles.typeTileActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Icon name={type.icon} size={22} color={active ? '#FFFFFF' : colors.accent} />
                      <Text variant="micro" style={active ? { color: '#FFFFFF' } : undefined} center>
                        {type.label}
                      </Text>
                    </PressableScale>
                  );
                })}
              </View>
              <Input
                label={businessType === 'services' ? 'Business or service name' : 'Store name'}
                value={name}
                onChangeText={setName}
                placeholder="e.g. Kabwata Fresh Market"
                maxLength={100}
                icon="storefront-outline"
              />
              <Input
                label="What do you offer?"
                value={description}
                onChangeText={setDescription}
                placeholder="What you sell, what makes you different, anything customers should know."
                multiline
                maxLength={2000}
                hint={`${description.length}/2000`}
              />
            </>
          ) : step === 1 ? (
            <>
              <PressableScale onPress={() => void pick('cover')} style={styles.coverPicker} accessibilityRole="button" accessibilityLabel="Choose a cover photo">
                {coverUri ? (
                  <Image source={{ uri: coverUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <View style={styles.coverHint}>
                    <Icon name="image-outline" size={24} color="#D3E5DA" />
                    <Text variant="caption" style={{ color: '#D3E5DA' }}>
                      Add a cover photo of your shop front or products
                    </Text>
                  </View>
                )}
                <PressableScale onPress={() => void pick('logo')} style={styles.logoPicker} accessibilityRole="button" accessibilityLabel="Choose a logo">
                  {logoUri ? (
                    <Image source={{ uri: logoUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Icon name="camera-outline" size={22} color={colors.accent} />
                  )}
                </PressableScale>
              </PressableScale>
              <Text variant="micro" tone="muted">
                Photos are optional, but stores with a logo and cover get noticeably more visits.
              </Text>
              <Input label="Business phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" icon="call-outline" placeholder="0977 123 456" />
              <Input
                label="Business email (optional)"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                icon="mail-outline"
                placeholder="shop@example.com"
              />
              <Input label="Opening hours" value={hours} onChangeText={setHours} icon="time-outline" maxLength={120} />
              <ChipGroup>
                {HOURS_PRESETS.map((preset) => (
                  <Chip key={preset} label={preset} selected={hours === preset} onPress={() => setHours(preset)} />
                ))}
              </ChipGroup>
            </>
          ) : step === 2 ? (
            <>
              <Text variant="body" tone="secondary">
                Tap the map where customers should come to, or search an address. This is the pin they see and get
                directions to.
              </Text>
              <LocationPicker value={place} onChange={setPlace} height={300} />
              {place ? (
                <View style={styles.placeRow}>
                  <Icon name="location" size={16} color={colors.accent} />
                  <Text variant="caption" style={styles.flex}>
                    {place.label}
                  </Text>
                </View>
              ) : null}
            </>
          ) : (
            <>
              <ToggleCard
                icon="bag-handle-outline"
                title="Customers can pick up"
                body="They see your location, the route and how long it takes to get to you."
                value={offersPickup}
                onChange={setOffersPickup}
              />
              <ToggleCard
                icon="bicycle-outline"
                title="We deliver"
                body="You (or your staff) deliver, and customers track you live on a map."
                value={offersDelivery}
                onChange={setOffersDelivery}
              />
              {offersDelivery ? (
                <Animated.View entering={FadeInRight.duration(220)} style={styles.deliveryBox}>
                  <Text variant="captionStrong">Delivery price</Text>
                  <DeliveryPricingPicker value={pricing} onChange={setPricing} fee={fee} onFeeChange={setFee} />
                  <Text variant="captionStrong">How far do you deliver?</Text>
                  <ChipGroup>
                    {RADII.map((km) => (
                      <Chip key={km} label={`${km} km`} selected={radius === km} onPress={() => setRadius(km)} />
                    ))}
                  </ChipGroup>
                </Animated.View>
              ) : null}

              <View style={styles.summary}>
                <Text variant="micro" tone="muted">
                  CUSTOMERS WILL SEE
                </Text>
                <Text variant="bodyStrong">{name || 'Your store'}</Text>
                <Text variant="caption" tone="secondary">
                  {[
                    BUSINESS_TYPES.find((type) => type.value === businessType)?.label,
                    hours,
                    offersPickup ? 'Pickup' : null,
                    offersDelivery
                      ? `${pricing === 'calculated' ? 'Delivery by distance' : pricing === 'free' || !(Number(fee) > 0) ? 'Free delivery' : `Delivery ${formatMoney(Number(fee))}`} within ${radius} km`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            </>
          )}
        </Animated.View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {step > 0 ? (
          <Button label="Back" variant="secondary" fullWidth={false} onPress={() => setStep(step - 1)} style={styles.backButton} />
        ) : null}
        <Button
          label={step === STEPS.length - 1 ? 'Open my store' : 'Continue'}
          icon={step === STEPS.length - 1 ? 'storefront-outline' : 'arrow-forward'}
          iconPosition={step === STEPS.length - 1 ? 'left' : 'right'}
          loading={createStore.isPending}
          onPress={() => void next()}
          style={styles.flex}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function ToggleCard({
  icon,
  title,
  body,
  value,
  onChange,
}: {
  icon: IconName;
  title: string;
  body: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Pressable onPress={() => onChange(!value)} style={[styles.toggleCard, value && styles.toggleCardOn]} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <View style={styles.toggleIcon}>
        <Icon name={icon} size={20} color={colors.accent} />
      </View>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="caption" tone="muted">
          {body}
        </Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.lime, false: colors.borderStrong }} thumbColor="#FFFFFF" />
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1, gap: 2 },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: layout.screenPadding, paddingBottom: spacing.md },
    track: { height: 4, marginHorizontal: layout.screenPadding, borderRadius: 2, backgroundColor: colors.surfaceSunken, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 2, backgroundColor: colors.lime },
    content: { padding: layout.screenPadding, paddingBottom: spacing.huge, width: '100%', maxWidth: 720, alignSelf: 'center' },
    stepBody: { gap: spacing.lg },

    typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    typeTile: {
      width: '31%',
      flexGrow: 1,
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    typeTileActive: { backgroundColor: '#163D2B', borderColor: '#163D2B' },

    coverPicker: { height: 150, borderRadius: radii.lg, overflow: 'visible', backgroundColor: '#163D2B', marginBottom: spacing.xl },
    coverHint: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.xl },
    logoPicker: {
      position: 'absolute',
      left: spacing.lg,
      bottom: -spacing.xl,
      width: 72,
      height: 72,
      borderRadius: radii.lg,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 3,
      borderColor: colors.background,
    },
    placeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },

    toggleCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    toggleCardOn: { borderColor: colors.accent },
    toggleIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
    deliveryBox: { gap: spacing.md },
    summary: {
      gap: 4,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surfaceSunken,
    },

    footer: {
      flexDirection: 'row',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
    },
    backButton: { minWidth: 96 },
  });

export default function GatedStoreSignup() {
  return (
    <FeatureGate feature="marketplace" title="Smart Market">
      <StoreSignupScreen />
    </FeatureGate>
  );
}
