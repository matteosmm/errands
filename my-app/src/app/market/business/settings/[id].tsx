import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DeliveryPricingPicker } from '@/components/delivery/DeliveryPricingPicker';
import { LocationPicker } from '@/components/maps/LocationPicker';
import { Appear, PressableScale } from '@/components/motion';
import { Button, Chip, ChipGroup, ErrorState, Icon, Input, ListSkeleton, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useImagePicker } from '@/hooks/useImagePicker';
import { useMarketStore, useUpdateStore } from '@/hooks/useMarketplace';
import { BUSINESS_TYPES, marketplaceApi, storeTerms, type BusinessType } from '@/lib/api/marketplace';
import { useAuthStore } from '@/store/authStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { DeliveryPricingMode } from '@/types/database';
import type { PlaceSelection } from '@/types/models';

const RADII = [3, 5, 10, 20, 30];

/** Everything about a store a customer relies on, editable in one place. */
export default function StoreSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const goBack = useGoBack('/market/business');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const userId = useAuthStore((state) => state.session?.user.id);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const { pickFromLibrary } = useImagePicker();

  const storeQuery = useMarketStore(id);
  const updateStore = useUpdateStore();
  const store = storeQuery.data;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [phone, setPhone] = useState('');
  const [hours, setHours] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('shop');
  const [place, setPlace] = useState<PlaceSelection | null>(null);
  const [pickup, setPickup] = useState(true);
  const [delivery, setDelivery] = useState(false);
  const [fee, setFee] = useState('0');
  const [pricing, setPricing] = useState<DeliveryPricingMode>('calculated');
  const [radius, setRadius] = useState(10);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState<'logo' | 'cover' | null>(null);

  useEffect(() => {
    if (!store) return;
    const terms = storeTerms(store);
    setName(store.name);
    setDescription(store.description);
    setPhone(store.phone ?? '');
    setHours(store.hours_summary ?? '');
    setBusinessType(store.business_type ?? 'shop');
    setPlace(
      store.latitude != null && store.longitude != null
        ? { latitude: store.latitude, longitude: store.longitude, label: store.address_label ?? store.city ?? 'Store location', city: store.city }
        : null,
    );
    setPickup(terms.pickup);
    setDelivery(terms.delivery);
    setFee(String(store.delivery_fee ?? 0));
    setPricing(terms.pricing);
    setRadius(terms.radiusKm);
    setLogoUrl(store.logo_url);
    setCoverUrl(store.cover_url);
  }, [store]);

  if (storeQuery.isPending) {
    return (
      <View style={[styles.screen, { padding: layout.screenPadding, paddingTop: insets.top + spacing.xl }]}>
        <ListSkeleton count={3} />
      </View>
    );
  }
  if (storeQuery.isError || !store) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.xl }]}>
        <ErrorState error={storeQuery.error} onRetry={() => void storeQuery.refetch()} />
      </View>
    );
  }

  const changeImage = async (kind: 'logo' | 'cover') => {
    if (!userId) return;
    const [uri] = await pickFromLibrary({ aspect: kind === 'logo' ? [1, 1] : [16, 9] });
    if (!uri) return;
    setUploading(kind);
    try {
      const url = await marketplaceApi.uploadStoreImage(userId, uri);
      (kind === 'logo' ? setLogoUrl : setCoverUrl)(url);
    } catch (error) {
      showError(error, 'Could not upload that photo.');
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    if (name.trim().length < 2) return showToast('Enter the store name.', 'error');
    if (!pickup && !delivery) return showToast('Offer pickup, delivery, or both.', 'error');
    try {
      await updateStore.mutateAsync({
        storeId: store.id,
        patch: {
          name: name.trim(),
          description: description.trim(),
          phone: phone.trim() || null,
          hours_summary: hours.trim() || null,
          business_type: businessType,
          latitude: place?.latitude ?? null,
          longitude: place?.longitude ?? null,
          address_label: place?.label ?? null,
          city: place?.city ?? store.city,
          offers_pickup: pickup,
          offers_delivery: delivery,
          delivery_fee: delivery ? Math.max(0, Number(fee) || 0) : 0,
          delivery_pricing: pricing,
          delivery_radius_km: radius,
          logo_url: logoUrl,
          cover_url: coverUrl,
        },
      });
      showToast('Store saved.', 'success');
      goBack();
    } catch {
      // Shown by the mutation.
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading" style={styles.flex}>
          Store settings
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 120 }]} keyboardShouldPersistTaps="handled">
        <Appear style={styles.images}>
          <PressableScale onPress={() => void changeImage('cover')} style={styles.cover} accessibilityRole="button" accessibilityLabel="Change cover photo">
            {coverUrl ? <Image source={{ uri: coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
            <View style={styles.coverBadge}>
              <Icon name={uploading === 'cover' ? 'hourglass-outline' : 'camera-outline'} size={14} color="#FFFFFF" />
              <Text variant="micro" style={{ color: '#FFFFFF' }}>
                Cover
              </Text>
            </View>
          </PressableScale>
          <PressableScale onPress={() => void changeImage('logo')} style={styles.logo} accessibilityRole="button" accessibilityLabel="Change logo">
            {logoUrl ? (
              <Image source={{ uri: logoUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : (
              <Icon name={uploading === 'logo' ? 'hourglass-outline' : 'camera-outline'} size={22} color={colors.accent} />
            )}
          </PressableScale>
        </Appear>

        <Group title="Business" icon="storefront-outline">
          <Input label="Name" value={name} onChangeText={setName} maxLength={100} />
          <Input label="About" value={description} onChangeText={setDescription} multiline maxLength={2000} />
          <ChipGroup>
            {BUSINESS_TYPES.map((type) => (
              <Chip
                key={type.value}
                label={type.label}
                icon={type.icon}
                selected={businessType === type.value}
                onPress={() => setBusinessType(type.value)}
              />
            ))}
          </ChipGroup>
          <Input label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" icon="call-outline" />
          <Input label="Opening hours" value={hours} onChangeText={setHours} icon="time-outline" maxLength={120} placeholder="Mon–Sat 08:00–18:00" />
        </Group>

        <Group title="Location" icon="location-outline">
          <LocationPicker value={place} onChange={setPlace} height={240} />
        </Group>

        <Group title="Delivery & pickup" icon="bicycle-outline">
          <Row label="Customers can pick up" value={pickup} onChange={setPickup} />
          <Row label="We deliver" value={delivery} onChange={setDelivery} />
          {delivery ? (
            <>
              <Text variant="captionStrong">Delivery price</Text>
              <DeliveryPricingPicker value={pricing} onChange={setPricing} fee={fee} onFeeChange={setFee} />
              <Text variant="captionStrong">Delivery area</Text>
              <ChipGroup>
                {RADII.map((km) => (
                  <Chip key={km} label={`${km} km`} selected={radius === km} onPress={() => setRadius(km)} />
                ))}
              </ChipGroup>
            </>
          ) : null}
        </Group>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button label="Save store" icon="checkmark" loading={updateStore.isPending} disabled={uploading !== null} onPress={() => void save()} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Group({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Appear style={styles.group}>
      <View style={styles.groupTitle}>
        <Icon name={icon} size={15} color={colors.textMuted} />
        <Text variant="micro" tone="muted">
          {title.toUpperCase()}
        </Text>
      </View>
      <View style={styles.groupBody}>{children}</View>
    </Appear>
  );
}

function Row({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.row}>
      <Text variant="body" style={styles.flex}>
        {label}
      </Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.lime, false: colors.borderStrong }} thumbColor="#FFFFFF" />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: layout.screenPadding, paddingBottom: spacing.md },
    content: { paddingHorizontal: layout.screenPadding, gap: spacing.xl, width: '100%', maxWidth: 720, alignSelf: 'center' },
    images: { marginBottom: spacing.xl },
    cover: { height: 140, borderRadius: radii.lg, overflow: 'hidden', backgroundColor: '#163D2B' },
    coverBadge: {
      position: 'absolute',
      right: spacing.sm,
      bottom: spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      borderRadius: radii.pill,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    logo: {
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
    group: { gap: spacing.sm },
    groupTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    groupBody: {
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    footer: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: layout.screenPadding,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
    },
  });
