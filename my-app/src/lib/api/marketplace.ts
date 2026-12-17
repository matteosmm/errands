import { config } from '@/constants/config';
import type { IconName } from '@/components/ui/Icon';
import { distanceKm } from '@/lib/location';
import { createChannel, disposeChannel } from '@/lib/supabase/channels';
import { supabase } from '@/lib/supabase/client';
import type {
  BusinessType,
  DeliveryPricingMode,
  Fulfilment,
  ListingType,
  MarketOrderEventRow,
} from '@/types/database';
import type { LatLng } from '@/types/models';

import { AppError, isMissingSchema, toAppError, unwrap, unwrapMaybe } from './errors';
import { PUBLIC_PROFILE_COLUMNS } from './profiles';
import { uploadsApi } from './uploads';
import { formatMoney } from '@/utils/format';

/**
 * Smart Market: stores and businesses, quick sales between members, orders
 * with delivery or pickup, and live delivery tracking.
 *
 * Everything that changes stock, price or an order's state goes through RPCs
 * (place_order, update_order_status, update_courier_location) so the rules
 * live in the database. Calls added by supabase/patches/007_smart_market.sql
 * fall back to the older functions where they can, so a database that has
 * not had the patch keeps working with the original features.
 */

type StoreProductRow = Omit<ProductSummary, 'seller_name' | 'seller_avatar' | 'seller_rating' | 'category_name' | 'cover_image' | 'distance_km'> & {
  images: { public_url: string; position: number }[];
  seller: { full_name: string; avatar_url: string | null; rating_avg: number } | null;
  category: { name: string } | null;
};

export type ProductCondition = 'new' | 'like_new' | 'good' | 'fair' | 'for_parts';
export type ProductStatus = 'draft' | 'active' | 'reserved' | 'sold' | 'removed';
export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'ready'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded';

export type { BusinessType, Fulfilment, ListingType };

export const CONDITION_LABEL: Record<ProductCondition, string> = {
  new: 'Brand new',
  like_new: 'Like new',
  good: 'Good',
  fair: 'Fair',
  for_parts: 'For parts',
};

export const BUSINESS_TYPES: { value: BusinessType; label: string; icon: IconName }[] = [
  { value: 'shop', label: 'Shop', icon: 'storefront-outline' },
  { value: 'food', label: 'Food & drinks', icon: 'fast-food-outline' },
  { value: 'services', label: 'Services', icon: 'construct-outline' },
  { value: 'fashion', label: 'Fashion', icon: 'shirt-outline' },
  { value: 'electronics', label: 'Electronics', icon: 'phone-portrait-outline' },
  { value: 'hardware', label: 'Hardware', icon: 'hammer-outline' },
  { value: 'pharmacy', label: 'Pharmacy', icon: 'medkit-outline' },
  { value: 'wholesale', label: 'Wholesale', icon: 'cube-outline' },
  { value: 'other', label: 'Other', icon: 'grid-outline' },
];

export function businessTypeMeta(type: BusinessType | null | undefined) {
  return BUSINESS_TYPES.find((entry) => entry.value === type) ?? BUSINESS_TYPES[0];
}

export type ProductSummary = {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  price: number;
  currency: string;
  condition: ProductCondition;
  city: string | null;
  quantity: number;
  is_negotiable: boolean;
  created_at: string;
  distance_km: number | null;
  seller_name: string;
  seller_avatar: string | null;
  seller_rating: number;
  category_name: string | null;
  cover_image: string | null;
  store_id?: string | null;
  /* patch 007 */
  store_name?: string | null;
  listing_type?: ListingType;
  expires_at?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export type MarketStore = {
  id: string;
  owner_id: string;
  slug: string;
  name: string;
  description: string;
  logo_url: string | null;
  cover_url: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  city: string | null;
  address_label: string | null;
  latitude: number | null;
  longitude: number | null;
  status: 'draft' | 'pending' | 'active' | 'suspended' | 'closed';
  is_open: boolean;
  is_verified: boolean;
  created_at: string;
  /* patch 007 — absent until it runs, so read with defaults */
  business_type?: BusinessType;
  offers_pickup?: boolean;
  offers_delivery?: boolean;
  delivery_fee?: number;
  delivery_radius_km?: number;
  hours_summary?: string | null;
  /* patch 010 */
  delivery_pricing?: DeliveryPricingMode;
};

export type NearbyStore = MarketStore & {
  distance_km: number | null;
  product_count: number;
};

/** A store's handover options, with the defaults pre-007 stores behave as. */
export function storeTerms(
  store: Pick<MarketStore, 'offers_pickup' | 'offers_delivery' | 'delivery_fee' | 'delivery_radius_km' | 'delivery_pricing'>,
) {
  const pricing: DeliveryPricingMode = store.delivery_pricing ?? 'flat';
  return {
    pickup: store.offers_pickup ?? true,
    delivery: store.offers_delivery ?? true,
    /** How delivery is charged: the store's own fee, the distance formula, or free. */
    pricing,
    fee: pricing === 'free' ? 0 : Number(store.delivery_fee ?? 0),
    radiusKm: Number(store.delivery_radius_km ?? 10),
  };
}

/** A store's delivery charge for chips and cards: 'Delivery K20', 'Delivery by distance', 'Free delivery'. */
export function deliveryFeeLabel(terms: { pricing: DeliveryPricingMode; fee: number }): string {
  if (terms.pricing === 'calculated') return 'Delivery by distance';
  return terms.fee > 0 ? `Delivery ${formatMoney(terms.fee)}` : 'Free delivery';
}

/** What a store charges for delivery, in a few words. */
export const DELIVERY_PRICING_LABEL: Record<DeliveryPricingMode, string> = {
  calculated: 'Priced by distance',
  flat: 'Flat fee',
  free: 'Free delivery',
};

export type CreateMarketStoreInput = {
  name: string;
  description: string;
  phone: string;
  email?: string;
  website?: string;
  city?: string | null;
  addressLabel?: string | null;
  location?: LatLng | null;
  businessType?: BusinessType;
  offersPickup?: boolean;
  offersDelivery?: boolean;
  deliveryFee?: number;
  deliveryRadiusKm?: number;
  deliveryPricing?: DeliveryPricingMode;
  hoursSummary?: string | null;
  logoUri?: string | null;
  coverUri?: string | null;
};

export type UpdateMarketStoreInput = Partial<{
  name: string;
  description: string;
  phone: string | null;
  city: string | null;
  address_label: string | null;
  latitude: number | null;
  longitude: number | null;
  is_open: boolean;
  business_type: BusinessType;
  offers_pickup: boolean;
  offers_delivery: boolean;
  delivery_fee: number;
  delivery_radius_km: number;
  delivery_pricing: DeliveryPricingMode;
  hours_summary: string | null;
  logo_url: string | null;
  cover_url: string | null;
}>;

export type Product = ProductSummary & {
  category_id: string | null;
  status: ProductStatus;
  address_label: string | null;
  latitude: number | null;
  longitude: number | null;
  views_count: number;
  images: { id: string; public_url: string; position: number }[];
  seller: {
    id: string;
    full_name: string;
    avatar_url: string | null;
    rating_avg: number;
    rating_count: number;
    verification_status: string;
  } | null;
};

export type Order = {
  id: string;
  product_id: string;
  buyer_id: string;
  seller_id: string;
  quantity: number;
  unit_price: number;
  total: number;
  currency: string;
  status: OrderStatus;
  delivery_address: string | null;
  delivery_note: string | null;
  created_at: string;
  updated_at?: string;
  product?: { title: string; cover?: string | null } | null;
  /* patch 007 */
  store_id?: string | null;
  fulfilment?: Fulfilment;
  delivery_latitude?: number | null;
  delivery_longitude?: number | null;
  delivery_fee?: number;
  courier_latitude?: number | null;
  courier_longitude?: number | null;
  courier_heading?: number | null;
  courier_updated_at?: string | null;
  ready_at?: string | null;
  dispatched_at?: string | null;
  completed_at?: string | null;
};

type PartyProfile = { id: string; full_name: string; avatar_url: string | null; rating_avg: number; rating_count: number };

/** Everything the tracking screen needs, in one read. */
export type OrderDetail = Order & {
  product: {
    id: string;
    title: string;
    latitude: number | null;
    longitude: number | null;
    address_label: string | null;
    city: string | null;
    images: { public_url: string; position: number }[];
  } | null;
  store: Pick<
    MarketStore,
    'id' | 'name' | 'logo_url' | 'phone' | 'address_label' | 'city' | 'latitude' | 'longitude' | 'hours_summary' | 'owner_id'
  > | null;
  buyer: PartyProfile | null;
  seller: PartyProfile | null;
};

export type CreateProductInput = {
  title: string;
  description: string;
  categoryId: string | null;
  price: number;
  condition: ProductCondition;
  quantity: number;
  isNegotiable: boolean;
  city: string | null;
  addressLabel: string | null;
  location: LatLng | null;
  imageUris: string[];
  storeId?: string | null;
  listingType?: ListingType;
  /** Quick sales end on their own after this many days. */
  expiresInDays?: number | null;
};

export type PlaceOrderInput = {
  productId: string;
  quantity: number;
  fulfilment: Fulfilment;
  address?: string;
  note?: string;
  dropOff?: LatLng | null;
  /** The delivery price the buyer chose, for stores that price by distance. */
  quoteId?: string | null;
};

/** The order's place in its own lifecycle, for steppers and badges. */
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Waiting for the seller',
  confirmed: 'Accepted · preparing',
  ready: 'Ready',
  shipped: 'On the way',
  delivered: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export const ORDER_STATUS_TONE: Record<OrderStatus, 'warning' | 'info' | 'accent' | 'success' | 'danger' | 'neutral'> = {
  pending: 'warning',
  confirmed: 'info',
  ready: 'accent',
  shipped: 'info',
  delivered: 'success',
  cancelled: 'danger',
  refunded: 'neutral',
};

const NEW_STORE_COLUMNS = [
  'business_type',
  'offers_pickup',
  'offers_delivery',
  'delivery_fee',
  'delivery_radius_km',
  'hours_summary',
  'delivery_pricing',
] as const;

function withoutPricingMode<T extends Record<string, unknown>>(row: T): T {
  const copy = { ...row };
  delete copy.delivery_pricing;
  return copy;
}

function withoutNewStoreColumns<T extends Record<string, unknown>>(row: T): T {
  const copy = { ...row };
  for (const column of NEW_STORE_COLUMNS) delete copy[column];
  return copy;
}

export const marketplaceApi = {
  /* ----------------------------------------------------------------- stores */

  async stores(): Promise<MarketStore[]> {
    const { data, error } = await supabase
      .from('market_stores')
      .select('*')
      .eq('status', 'active')
      .order('is_verified', { ascending: false })
      .order('name');
    if (error) throw toAppError(error, 'Could not load stores.');
    return (data ?? []) as MarketStore[];
  },

  /** Stores for the list and the map, nearest first, with how much each sells. */
  async nearbyStores(params: {
    location?: LatLng | null;
    search?: string;
    businessType?: BusinessType | null;
    radiusKm?: number;
  }): Promise<NearbyStore[]> {
    const { data, error } = await supabase.rpc('nearby_stores', {
      p_lat: params.location?.latitude ?? null,
      p_lng: params.location?.longitude ?? null,
      p_radius_km: params.radiusKm ?? 50,
      p_search: params.search?.trim() || null,
      p_business_type: params.businessType ?? null,
      p_limit: 150,
    });
    if (!error) {
      return ((data ?? []) as NearbyStore[]).map((store) => ({
        ...store,
        product_count: Number(store.product_count) || 0,
      }));
    }
    if (!isMissingSchema(error)) throw toAppError(error, 'Could not load stores.');

    // Before patch 007: the plain list, with distance worked out here.
    const stores = await marketplaceApi.stores();
    const term = params.search?.trim().toLowerCase();
    return stores
      .filter((store) => !term || store.name.toLowerCase().includes(term) || store.description.toLowerCase().includes(term))
      .map((store) => ({
        ...store,
        product_count: 0,
        distance_km:
          params.location && store.latitude != null && store.longitude != null
            ? distanceKm(params.location, { latitude: store.latitude, longitude: store.longitude })
            : null,
      }))
      .sort((a, b) => (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity));
  },

  async getStore(storeId: string): Promise<MarketStore | null> {
    const result = await supabase.from('market_stores').select('*').eq('id', storeId).maybeSingle();
    return unwrapMaybe(result as never, 'Store not found.') as MarketStore | null;
  },

  async myStores(userId: string): Promise<MarketStore[]> {
    const { data, error } = await supabase
      .from('market_stores')
      .select('*')
      .eq('owner_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your stores.');
    return (data ?? []) as MarketStore[];
  },

  async createStore(ownerId: string, input: CreateMarketStoreInput): Promise<MarketStore> {
    const name = input.name.trim();
    if (name.length < 2) throw new AppError('Enter a store name.', 'validation');
    if (input.description.trim().length < 10) {
      throw new AppError('Tell customers a little more about the store.', 'validation');
    }
    if (input.offersPickup === false && input.offersDelivery === false) {
      throw new AppError('Offer pickup, delivery, or both.', 'validation');
    }

    // Images first: a failed upload should not leave a half-made store behind.
    const [logoUrl, coverUrl] = await Promise.all([
      input.logoUri ? uploadsApi.uploadProductImage(ownerId, input.logoUri).then((u) => u.publicUrl) : null,
      input.coverUri ? uploadsApi.uploadProductImage(ownerId, input.coverUri).then((u) => u.publicUrl) : null,
    ]);

    const slugBase = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'store';
    const row = {
      owner_id: ownerId,
      slug: `${slugBase}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      description: input.description.trim(),
      phone: input.phone.trim() || null,
      email: input.email?.trim() || null,
      website: input.website?.trim() || null,
      city: input.city ?? null,
      address_label: input.addressLabel ?? null,
      latitude: input.location?.latitude ?? null,
      longitude: input.location?.longitude ?? null,
      logo_url: logoUrl,
      cover_url: coverUrl,
      business_type: input.businessType ?? 'shop',
      offers_pickup: input.offersPickup ?? true,
      offers_delivery: input.offersDelivery ?? false,
      delivery_fee: input.deliveryFee ?? 0,
      delivery_radius_km: input.deliveryRadiusKm ?? 10,
      delivery_pricing: input.deliveryPricing ?? 'flat',
      hours_summary: input.hoursSummary?.trim() || null,
    };

    let result = await supabase.from('market_stores').insert(row as never).select('*').single();
    if (result.error && isMissingSchema(result.error)) {
      // Before patch 010: everything but the pricing mode.
      result = await supabase.from('market_stores').insert(withoutPricingMode(row) as never).select('*').single();
    }
    if (result.error && isMissingSchema(result.error)) {
      result = await supabase.from('market_stores').insert(withoutNewStoreColumns(row) as never).select('*').single();
    }
    return unwrap(result as never, 'Could not register your store.') as MarketStore;
  },

  async updateStore(storeId: string, patch: UpdateMarketStoreInput): Promise<MarketStore> {
    let result = await supabase.from('market_stores').update(patch as never).eq('id', storeId).select('*').single();
    if (result.error && isMissingSchema(result.error)) {
      // Before patch 010: keep the other delivery settings, drop the pricing mode.
      result = await supabase
        .from('market_stores')
        .update(withoutPricingMode(patch as Record<string, unknown>) as never)
        .eq('id', storeId)
        .select('*')
        .single();
    }
    if (result.error && isMissingSchema(result.error)) {
      result = await supabase
        .from('market_stores')
        .update(withoutNewStoreColumns(patch as Record<string, unknown>) as never)
        .eq('id', storeId)
        .select('*')
        .single();
    }
    return unwrap(result as never, 'Could not save the store.') as MarketStore;
  },

  async uploadStoreImage(userId: string, localUri: string): Promise<string> {
    const upload = await uploadsApi.uploadProductImage(userId, localUri);
    return upload.publicUrl;
  },

  async productsByStore(storeId: string): Promise<ProductSummary[]> {
    const { data, error } = await supabase
      .from('products')
      .select('*, images:product_images(public_url, position), seller:profiles!products_seller_id_fkey(full_name, avatar_url, rating_avg), category:product_categories(name)')
      .eq('store_id', storeId)
      .eq('status', 'active')
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load store products.');
    const rows = (data ?? []) as unknown as StoreProductRow[];
    return rows.map((row) => ({
      ...row,
      seller_name: row.seller?.full_name ?? '',
      seller_avatar: row.seller?.avatar_url ?? null,
      seller_rating: row.seller?.rating_avg ?? 0,
      category_name: row.category?.name ?? null,
      cover_image: [...(row.images ?? [])].sort((a, b) => a.position - b.position)[0]?.public_url ?? null,
      distance_km: null,
    }));
  },

  /* --------------------------------------------------------------- products */

  async categories() {
    const { data, error } = await supabase
      .from('product_categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order');
    if (error) throw toAppError(error, 'Could not load categories.');
    return data ?? [];
  },

  async browse(params: {
    location?: LatLng | null;
    search?: string;
    categoryIds?: string[];
    maxPrice?: number | null;
    listingType?: ListingType | null;
    offset?: number;
    limit?: number;
  }): Promise<{ items: ProductSummary[]; nextOffset: number | null }> {
    const limit = params.limit ?? config.pageSize;
    const offset = params.offset ?? 0;

    const args = {
      p_lat: params.location?.latitude ?? null,
      p_lng: params.location?.longitude ?? null,
      p_radius_km: 100,
      p_category_ids: params.categoryIds?.length ? params.categoryIds : null,
      p_search: params.search?.trim() || null,
      p_max_price: params.maxPrice ?? null,
      p_limit: limit,
      p_offset: offset,
    };

    let { data, error } = await supabase.rpc(
      'browse_products',
      params.listingType ? { ...args, p_listing_type: params.listingType } : args,
    );
    // Pre-007 databases do not know p_listing_type: browse everything instead
    // of failing, and return nothing for a quick-sales-only view.
    if (error && params.listingType && isMissingSchema(error)) {
      if (params.listingType === 'quick_sale') return { items: [], nextOffset: null };
      ({ data, error } = await supabase.rpc('browse_products', args));
    }
    if (error) throw toAppError(error, 'Could not load Smart Market.');

    const rows = (data ?? []) as ProductSummary[];
    return { items: rows, nextOffset: rows.length === limit ? offset + limit : null };
  },

  async getById(productId: string): Promise<Product | null> {
    const result = await supabase
      .from('products')
      .select(
        `*,
         images:product_images(id, public_url, position),
         seller:profiles!products_seller_id_fkey(${PUBLIC_PROFILE_COLUMNS}),
         category:product_categories(name)`,
      )
      .eq('id', productId)
      .maybeSingle();

    const row = unwrapMaybe(result as never, 'Listing not found.') as Product | null;
    if (!row) return null;

    return { ...row, images: [...(row.images ?? [])].sort((a, b) => a.position - b.position) };
  },

  async listBySeller(sellerId: string) {
    const { data, error } = await supabase
      .from('products')
      .select('*, images:product_images(public_url, position)')
      .eq('seller_id', sellerId)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your listings.');
    return data ?? [];
  },

  /**
   * Creates the listing, then uploads images. A failed upload leaves the
   * listing intact and is reported, rather than silently dropping photos.
   */
  async create(
    sellerId: string,
    input: CreateProductInput,
  ): Promise<{ productId: string; failedImages: number }> {
    if (input.title.trim().length < 3) {
      throw new AppError('Give the listing a clearer title.', 'validation');
    }
    if (input.price < 0) throw new AppError('Enter a valid price.', 'validation');

    const row = {
      seller_id: sellerId,
      category_id: input.categoryId,
      title: input.title.trim(),
      description: input.description.trim(),
      price: input.price,
      currency: config.currency,
      condition: input.condition,
      quantity: input.quantity,
      is_negotiable: input.isNegotiable,
      store_id: input.storeId ?? null,
      city: input.city,
      address_label: input.addressLabel,
      latitude: input.location?.latitude ?? null,
      longitude: input.location?.longitude ?? null,
      listing_type: input.listingType ?? (input.storeId ? 'item' : 'quick_sale'),
      expires_at: input.expiresInDays
        ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
        : null,
    };

    let result = await supabase.from('products').insert(row as never).select('id').single();
    if (result.error && isMissingSchema(result.error)) {
      const { listing_type: _type, expires_at: _expires, ...legacy } = row;
      result = await supabase.from('products').insert(legacy as never).select('id').single();
    }

    const product = unwrap(result as never, 'Could not publish your listing.') as { id: string };

    let failedImages = 0;
    for (const [index, uri] of input.imageUris.entries()) {
      try {
        const upload = await uploadsApi.uploadProductImage(sellerId, uri);
        const { error } = await supabase.from('product_images').insert({
          product_id: product.id,
          storage_path: upload.path,
          public_url: upload.publicUrl,
          position: index,
        });
        if (error) throw error;
      } catch (uploadError) {
        console.warn('[errands] product image upload failed', uploadError);
        failedImages += 1;
      }
    }

    return { productId: product.id, failedImages };
  },

  async setStatus(productId: string, status: ProductStatus) {
    const { error } = await supabase.from('products').update({ status }).eq('id', productId);
    if (error) throw toAppError(error, 'Could not update the listing.');
  },

  async remove(productId: string) {
    const { error } = await supabase.from('products').delete().eq('id', productId);
    if (error) throw toAppError(error, 'Could not delete the listing.');
  },

  async trackView(productId: string) {
    const { error } = await supabase.rpc('increment_product_views', { p_product_id: productId });
    if (error) console.warn('[errands] product view tracking failed', error.message);
  },

  /* ----------------------------------------------------------------- orders */

  /** Price, seller, stock and delivery fee all come from the database. */
  async placeOrder(input: PlaceOrderInput): Promise<Order> {
    const base = {
      p_product_id: input.productId,
      p_quantity: input.quantity,
      p_delivery_address: input.address?.trim() || null,
      p_delivery_note: input.note?.trim() || null,
    };

    const { data, error } = await supabase.rpc('place_order', {
      ...base,
      p_fulfilment: input.fulfilment,
      p_delivery_lat: input.fulfilment === 'delivery' ? input.dropOff?.latitude ?? null : null,
      p_delivery_lng: input.fulfilment === 'delivery' ? input.dropOff?.longitude ?? null : null,
      // Only sent when there is one, so builds keep working before patch 010.
      ...(input.fulfilment === 'delivery' && input.quoteId ? { p_quote_id: input.quoteId } : {}),
    });
    if (!error) return data as Order;
    if (!isMissingSchema(error)) throw toAppError(error, 'Could not place that order.');

    // Pre-007: the original four-argument order. Pickup is noted for the seller.
    const legacy = await supabase.rpc('place_order', {
      ...base,
      p_delivery_address: input.fulfilment === 'pickup' ? 'Pickup from the seller' : base.p_delivery_address,
    });
    if (legacy.error) throw toAppError(legacy.error, 'Could not place that order.');
    return legacy.data as Order;
  },

  async updateOrderStatus(orderId: string, status: OrderStatus, code?: string): Promise<Order> {
    const { data, error } = await supabase.rpc(
      'update_order_status',
      code ? { p_order_id: orderId, p_status: status, p_code: code.trim() } : { p_order_id: orderId, p_status: status },
    );
    if (error) throw toAppError(error, 'Could not update that order.');
    return data as Order;
  },

  async getOrder(orderId: string): Promise<OrderDetail | null> {
    const profile = 'id, full_name, avatar_url, rating_avg, rating_count';
    const withStore = `*,
      product:products(id, title, latitude, longitude, address_label, city, images:product_images(public_url, position)),
      store:market_stores(id, name, logo_url, phone, address_label, city, latitude, longitude, hours_summary, owner_id),
      buyer:profiles!orders_buyer_id_fkey(${profile}),
      seller:profiles!orders_seller_id_fkey(${profile})`;

    let result = await supabase.from('orders').select(withStore).eq('id', orderId).maybeSingle();
    if (result.error && isMissingSchema(result.error)) {
      // Pre-007: no store link on orders.
      result = await supabase
        .from('orders')
        .select(withStore.replace(/store:market_stores\([^)]*\),?/, ''))
        .eq('id', orderId)
        .maybeSingle();
    }
    const row = unwrapMaybe(result as never, 'Order not found.') as OrderDetail | null;
    if (!row) return null;
    return { ...row, store: row.store ?? null };
  },

  async orderEvents(orderId: string): Promise<MarketOrderEventRow[]> {
    const { data, error } = await supabase
      .from('market_order_events')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissingSchema(error)) return [];
      throw toAppError(error, 'Could not load the order history.');
    }
    return (data ?? []) as MarketOrderEventRow[];
  },

  /** The buyer's handover code. Null for anyone else (RLS), or before 007. */
  async orderCode(orderId: string): Promise<string | null> {
    const { data, error } = await supabase
      .from('market_order_codes')
      .select('code')
      .eq('order_id', orderId)
      .maybeSingle();
    if (error) return null;
    return (data as { code: string } | null)?.code ?? null;
  },

  async updateCourierLocation(orderId: string, position: LatLng, heading?: number | null): Promise<void> {
    const { error } = await supabase.rpc('update_courier_location', {
      p_order_id: orderId,
      p_lat: position.latitude,
      p_lng: position.longitude,
      p_heading: heading ?? null,
    });
    if (error) throw toAppError(error, 'Could not share your location.');
  },

  /** Order row changes (status, courier position) and new timeline entries. */
  subscribeToOrder(orderId: string, onChange: () => void): () => void {
    const channel = createChannel(`order:${orderId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` }, () =>
        onChange(),
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'market_order_events', filter: `order_id=eq.${orderId}` },
        () => onChange(),
      )
      .subscribe();
    return () => disposeChannel(channel);
  },

  async myOrders(userId: string, side: 'buying' | 'selling'): Promise<Order[]> {
    const column = side === 'buying' ? 'buyer_id' : 'seller_id';
    const { data, error } = await supabase
      .from('orders')
      .select('*, product:products(title, images:product_images(public_url, position))')
      .eq(column, userId)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your orders.');
    return ((data ?? []) as unknown as (Order & { product: { title: string; images?: { public_url: string; position: number }[] } | null })[]).map(
      (order) => ({
        ...order,
        product: order.product
          ? {
              title: order.product.title,
              cover: [...(order.product.images ?? [])].sort((a, b) => a.position - b.position)[0]?.public_url ?? null,
            }
          : null,
      }),
    );
  },

  /** Orders for the business dashboard: the user's own sales plus their stores'. */
  async businessOrders(userId: string, storeIds: string[]): Promise<Order[]> {
    let query = supabase
      .from('orders')
      .select('*, product:products(title, images:product_images(public_url, position))')
      .order('created_at', { ascending: false })
      .limit(100);
    query = storeIds.length
      ? query.or(`seller_id.eq.${userId},store_id.in.(${storeIds.join(',')})`)
      : query.eq('seller_id', userId);

    let { data, error } = await query;
    if (error && isMissingSchema(error)) {
      ({ data, error } = await supabase
        .from('orders')
        .select('*, product:products(title, images:product_images(public_url, position))')
        .eq('seller_id', userId)
        .order('created_at', { ascending: false })
        .limit(100));
    }
    if (error) throw toAppError(error, 'Could not load orders.');
    return ((data ?? []) as unknown as (Order & { product: { title: string; images?: { public_url: string; position: number }[] } | null })[]).map(
      (order) => ({
        ...order,
        product: order.product
          ? {
              title: order.product.title,
              cover: [...(order.product.images ?? [])].sort((a, b) => a.position - b.position)[0]?.public_url ?? null,
            }
          : null,
      }),
    );
  },
};
