import { FeatureGate } from '@/components/ui/FeatureGate';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Chip, ChipGroup, Icon, Input, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useImagePicker } from '@/hooks/useImagePicker';
import { useCreateProduct, useMyStores, useProductCategories } from '@/hooks/useMarketplace';
import { CONDITION_LABEL, type ProductCondition } from '@/lib/api/marketplace';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const CONDITIONS: ProductCondition[] = ['new', 'like_new', 'good', 'fair', 'for_parts'];
const MAX_IMAGES = 6;
/** How long a quick sale stays up. null = until sold or removed. */
const QUICK_DAYS: (number | null)[] = [1, 3, 7, null];

function NewListingScreen() {
  const { storeId: requestedStoreId, quick } = useLocalSearchParams<{ storeId?: string; quick?: string }>();
  const router = useRouter();
  const goBack = useGoBack('/market');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);

  const { pickFromLibrary, takePhoto, isPicking } = useImagePicker();
  const categoriesQuery = useProductCategories();
  const storesQuery = useMyStores();
  const createProduct = useCreateProduct();
  const location = useLocationStore((state) => state.location);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [storeId, setStoreId] = useState<string | null>(requestedStoreId ?? null);
  const [condition, setCondition] = useState<ProductCondition>('good');
  const [negotiable, setNegotiable] = useState(true);
  const [images, setImages] = useState<string[]>([]);
  const [quickDays, setQuickDays] = useState<number | null>(quick === '1' ? 3 : 7);

  const addImages = async (source: 'library' | 'camera') => {
    const uris =
      source === 'camera'
        ? await takePhoto()
        : await pickFromLibrary({ allowsMultipleSelection: true, selectionLimit: MAX_IMAGES });
    setImages((current) => [...current, ...uris.filter((u) => !current.includes(u))].slice(0, MAX_IMAGES));
  };

  // Listing items for sale is free.
  const publish = async () => {
    const parsedPrice = Number(price.replace(/[^\d.]/g, ''));
    if (title.trim().length < 3) return showToast('Give the listing a clearer title.', 'error');
    if (description.trim().length < 10) return showToast('Add a bit more detail.', 'error');
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      return showToast('Enter a valid price.', 'error');
    }
    if (!categoryId) return showToast('Choose a category.', 'error');

    const result = await createProduct.mutateAsync({
      title,
      description,
      categoryId,
      price: parsedPrice,
      condition,
      quantity: Math.max(1, Number(quantity.replace(/[^\d]/g, '')) || 1),
      isNegotiable: negotiable,
      city: location.city,
      addressLabel: location.label,
      location: location.isFallback ? null : location.coords,
      imageUris: images,
      storeId,
      // Store stock is a catalogue item; anything from a person is a quick sale.
      listingType: storeId ? 'item' : 'quick_sale',
      expiresInDays: storeId ? null : quickDays,
    });

    router.replace(`/market/${result.productId}`);
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text variant="heading">{storeId ? 'Add a product' : 'Quick sell'}</Text>
        </View>

        <View style={styles.photoGrid}>
          {images.map((uri) => (
            <View key={uri} style={styles.photo}>
              <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <Pressable
                onPress={() => setImages((current) => current.filter((item) => item !== uri))}
                style={styles.photoRemove}
                accessibilityLabel="Remove photo"
              >
                <Icon name="close" size={14} color={colors.textInverse} />
              </Pressable>
            </View>
          ))}

          {images.length < MAX_IMAGES ? (
            <Pressable
              onPress={() => void addImages('library')}
              style={[styles.photo, styles.photoAdd]}
              accessibilityLabel="Add photos"
            >
              <Icon name="images-outline" size={22} color={colors.accent} />
              <Text variant="micro" tone="muted">
                Add
              </Text>
            </Pressable>
          ) : null}
        </View>

        <Button
          label="Take a photo"
          variant="secondary"
          icon="camera-outline"
          loading={isPicking}
          onPress={() => void addImages('camera')}
        />

        <Input label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Samsung A15, 128GB" maxLength={120} />
        <Input
          label="Description"
          value={description}
          onChangeText={setDescription}
          placeholder="Condition, age, what is included, any faults."
          multiline
          maxLength={4000}
          hint={`${description.length}/4000`}
        />

        <View style={styles.row}>
          <Input
            containerStyle={styles.flex}
            label="Price"
            value={price}
            onChangeText={setPrice}
            keyboardType="numeric"
            prefix="K"
            placeholder="0"
          />
          <Input
            containerStyle={styles.flex}
            label="Quantity"
            value={quantity}
            onChangeText={setQuantity}
            keyboardType="numeric"
          />
        </View>

        <View style={styles.group}>
          <View style={styles.groupHeading}>
            <Text variant="captionStrong" tone="secondary">Publish as</Text>
            {(storesQuery.data ?? []).length === 0 ? (
              <Text variant="captionStrong" tone="accent" onPress={() => router.push('/market/store-signup')} accessibilityRole="link">
                Register a store
              </Text>
            ) : null}
          </View>
          <ChipGroup scroll={false}>
            <Chip label="Personal listing" selected={storeId === null} onPress={() => setStoreId(null)} />
            {(storesQuery.data ?? []).map((store) => (
              <Chip key={store.id} label={store.name} selected={storeId === store.id} onPress={() => setStoreId(store.id)} />
            ))}
          </ChipGroup>
          <Text variant="caption" tone="muted">
            {storeId
              ? 'This item appears in your store and across Smart Market.'
              : 'A quick sale from you personally — shown in Quick sales and on the map.'}
          </Text>
        </View>

        {!storeId ? (
          <View style={styles.group}>
            <Text variant="captionStrong" tone="secondary">
              Sale ends in
            </Text>
            <ChipGroup scroll={false}>
              {QUICK_DAYS.map((days) => (
                <Chip
                  key={days ?? 'open'}
                  label={days === null ? 'When sold' : `${days} day${days === 1 ? '' : 's'}`}
                  icon={days === null ? 'infinite-outline' : 'flash-outline'}
                  selected={quickDays === days}
                  onPress={() => setQuickDays(days)}
                />
              ))}
            </ChipGroup>
            <Text variant="caption" tone="muted">
              Short sales get a countdown badge and sit at the top of Quick sales. It is listed from{' '}
              {location.isFallback ? 'your city' : location.label}, so buyers can pick it up or ask you to deliver.
            </Text>
          </View>
        ) : null}

        <View style={styles.group}>
          <Text variant="captionStrong" tone="secondary">
            Category
          </Text>
          <ChipGroup scroll={false}>
            {(categoriesQuery.data ?? []).map((category) => (
              <Chip
                key={category.id}
                label={category.name}
                selected={categoryId === category.id}
                onPress={() => setCategoryId(category.id)}
              />
            ))}
          </ChipGroup>
        </View>

        <View style={styles.group}>
          <Text variant="captionStrong" tone="secondary">
            Condition
          </Text>
          <ChipGroup scroll={false}>
            {CONDITIONS.map((value) => (
              <Chip
                key={value}
                label={CONDITION_LABEL[value]}
                selected={condition === value}
                onPress={() => setCondition(value)}
              />
            ))}
          </ChipGroup>
        </View>

        <Card>
          <View style={styles.switchRow}>
            <View style={styles.flex}>
              <Text variant="bodyStrong">Price negotiable</Text>
              <Text variant="caption" tone="muted">
                Buyers can message you to agree a price.
              </Text>
            </View>
            <Switch
              value={negotiable}
              onValueChange={setNegotiable}
              trackColor={{ true: colors.lime, false: colors.borderStrong }}
              thumbColor={colors.textPrimary}
            />
          </View>
        </Card>

        <Text variant="caption" tone="muted">
          Listed from {location.label}
          {location.isFallback ? ' — turn on location for accurate distances.' : '.'}
        </Text>

        <Button label="Publish listing" loading={createProduct.isPending} onPress={() => void publish()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.lg },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    photo: {
      width: '31%',
      aspectRatio: 1,
      borderRadius: radii.md,
      overflow: 'hidden',
      backgroundColor: colors.surfaceRaised,
    },
    photoAdd: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      borderWidth: 1,
      borderColor: colors.border,
      borderStyle: 'dashed',
    },
    photoRemove: {
      position: 'absolute',
      top: 6,
      right: 6,
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.scrimStrong,
    },
    row: { flexDirection: 'row', gap: spacing.md },
    flex: { flex: 1 },
    group: { gap: spacing.md },
    groupHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  });

/** Paused from the admin console → explain instead of failing every action. */
export default function GatedNewListingScreen() {
  return (
    <FeatureGate feature="marketplace" title="The marketplace">
      <NewListingScreen />
    </FeatureGate>
  );
}
