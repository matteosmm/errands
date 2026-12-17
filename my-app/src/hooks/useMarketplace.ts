import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { config } from '@/constants/config';
import { errandsApi } from '@/lib/api/errands';
import {
  marketplaceApi,
  type BusinessType,
  type ListingType,
  type OrderStatus,
  type PlaceOrderInput,
  type UpdateMarketStoreInput,
} from '@/lib/api/marketplace';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import type { JobKind } from '@/types/database';
import type { ErrandFilters, LatLng } from '@/types/models';

/* -------------------------------------------------------------------------- */
/* Professional jobs                                                           */
/* -------------------------------------------------------------------------- */

/**
 * The errand feed narrowed to one kind. Professional postings are the same
 * shape as errands, just filtered — so the same card renders both.
 */
export function useErrandFeedByType(
  jobType: JobKind,
  filters: Partial<ErrandFilters>,
  enabled = true,
) {
  const userCoords = useLocationStore((state) => state.location.coords);
  const isFallback = useLocationStore((state) => state.location.isFallback);
  // No real fix: no distance filter, as in useErrandFeed.
  const coords = isFallback ? null : userCoords;

  return useInfiniteQuery({
    queryKey: ['errands', 'feed', jobType, { ...filters, lat: coords?.latitude ?? null, lng: coords?.longitude ?? null }],
    initialPageParam: 0,
    enabled,
    queryFn: ({ pageParam }) =>
      errandsApi.feedByType(jobType, {
        location: coords,
        filters,
        offset: pageParam as number,
      }),
    getNextPageParam: (lastPage) => lastPage.nextOffset,
  });
}

/* -------------------------------------------------------------------------- */
/* Marketplace                                                                 */
/* -------------------------------------------------------------------------- */

export function useProductCategories() {
  return useQuery({
    queryKey: ['market', 'categories'],
    queryFn: marketplaceApi.categories,
    staleTime: 24 * 60 * 60 * 1000,
  });
}

export function useMarketStores() {
  return useQuery({
    queryKey: ['market', 'stores'],
    queryFn: marketplaceApi.stores,
    staleTime: 5 * 60 * 1000,
  });
}

export function useMarketStore(storeId: string | undefined) {
  return useQuery({
    queryKey: ['market', 'store', storeId],
    enabled: Boolean(storeId),
    queryFn: () => marketplaceApi.getStore(storeId as string),
  });
}

export function useStoreProducts(storeId: string | undefined) {
  return useQuery({
    queryKey: ['market', 'store-products', storeId],
    enabled: Boolean(storeId),
    queryFn: () => marketplaceApi.productsByStore(storeId as string),
  });
}

export function useMyStores() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  return useQuery({
    queryKey: ['market', 'my-stores', userId],
    enabled: Boolean(userId),
    queryFn: () => marketplaceApi.myStores(userId as string),
  });
}

export function useCreateStore() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  return useMutation({
    mutationFn: (input: Parameters<typeof marketplaceApi.createStore>[1]) => {
      if (!userId) throw new Error('Sign in to register a store.');
      return marketplaceApi.createStore(userId, input);
    },
    onSuccess: () => {
      showToast('Your store is ready. Add your first product.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['market', 'stores'] });
      void queryClient.invalidateQueries({ queryKey: ['market', 'my-stores'] });
    },
    onError: (error) => showError(error, 'Could not register your store.'),
  });
}

export function useProductFeed(
  params: { search?: string; categoryIds?: string[]; maxPrice?: number | null; listingType?: ListingType | null },
  enabled = true,
) {
  const coords = useLocationStore((state) => state.location.coords);

  return useInfiniteQuery({
    queryKey: ['market', 'browse', { ...params, lat: coords.latitude, lng: coords.longitude }],
    initialPageParam: 0,
    enabled,
    queryFn: ({ pageParam }) =>
      marketplaceApi.browse({
        location: coords,
        search: params.search,
        categoryIds: params.categoryIds,
        maxPrice: params.maxPrice ?? null,
        listingType: params.listingType ?? null,
        offset: pageParam as number,
        limit: config.pageSize,
      }),
    getNextPageParam: (lastPage) => lastPage.nextOffset,
  });
}

/** Stores near the user (or near `origin`), for the list and the map. */
export function useNearbyStores(
  params: { search?: string; businessType?: BusinessType | null; radiusKm?: number },
  origin?: LatLng | null,
) {
  const userCoords = useLocationStore((state) => state.location.coords);
  const coords = origin ?? userCoords;

  return useQuery({
    queryKey: ['market', 'nearby-stores', { ...params, lat: coords.latitude, lng: coords.longitude }],
    queryFn: () => marketplaceApi.nearbyStores({ ...params, location: coords }),
    staleTime: 60_000,
  });
}

export function useUpdateStore() {
  const queryClient = useQueryClient();
  const showError = useUIStore((state) => state.showError);
  return useMutation({
    mutationFn: ({ storeId, patch }: { storeId: string; patch: UpdateMarketStoreInput }) =>
      marketplaceApi.updateStore(storeId, patch),
    onSuccess: (store) => {
      queryClient.setQueryData(['market', 'store', store.id], store);
      void queryClient.invalidateQueries({ queryKey: ['market', 'my-stores'] });
      void queryClient.invalidateQueries({ queryKey: ['market', 'nearby-stores'] });
      void queryClient.invalidateQueries({ queryKey: ['market', 'stores'] });
    },
    onError: (error) => showError(error, 'Could not save the store.'),
  });
}

/** One order, kept live: status changes and the courier's position stream in. */
export function useOrder(orderId: string | undefined) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['market', 'order', orderId],
    enabled: Boolean(orderId),
    queryFn: () => marketplaceApi.getOrder(orderId as string),
  });

  useEffect(() => {
    if (!orderId) return;
    return marketplaceApi.subscribeToOrder(orderId, () => {
      void queryClient.invalidateQueries({ queryKey: ['market', 'order', orderId] });
      void queryClient.invalidateQueries({ queryKey: ['market', 'order-events', orderId] });
    });
  }, [orderId, queryClient]);

  return query;
}

export function useOrderEvents(orderId: string | undefined) {
  return useQuery({
    queryKey: ['market', 'order-events', orderId],
    enabled: Boolean(orderId),
    queryFn: () => marketplaceApi.orderEvents(orderId as string),
  });
}

/** Only the buyer gets a value back; RLS hides it from everyone else. */
export function useOrderCode(orderId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['market', 'order-code', orderId],
    enabled: Boolean(orderId) && enabled,
    queryFn: () => marketplaceApi.orderCode(orderId as string),
    staleTime: Infinity,
  });
}

export function useBusinessOrders(storeIds: string[]) {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  return useQuery({
    queryKey: ['market', 'business-orders', userId, storeIds],
    enabled: Boolean(userId),
    queryFn: () => marketplaceApi.businessOrders(userId as string, storeIds),
    refetchInterval: 30_000,
  });
}

export function useProduct(productId: string | undefined) {
  return useQuery({
    queryKey: ['market', 'product', productId],
    enabled: Boolean(productId),
    queryFn: () => marketplaceApi.getById(productId as string),
  });
}

export function useMyListings() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: ['market', 'listings', userId],
    enabled: Boolean(userId),
    queryFn: () => marketplaceApi.listBySeller(userId as string),
  });
}

export function useMyOrders(side: 'buying' | 'selling') {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: ['market', 'orders', side, userId],
    enabled: Boolean(userId),
    queryFn: () => marketplaceApi.myOrders(userId as string, side),
  });
}

export function usePlaceOrder() {
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: (input: PlaceOrderInput) => marketplaceApi.placeOrder(input),
    onSuccess: () => {
      showToast('Order placed. The seller has been notified.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['market'] });
    },
    onError: (error) => showError(error, 'Could not place that order.'),
  });
}

export function useUpdateOrderStatus() {
  const queryClient = useQueryClient();
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: ({ orderId, status, code }: { orderId: string; status: OrderStatus; code?: string }) =>
      marketplaceApi.updateOrderStatus(orderId, status, code),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['market'] });
    },
    onError: (error) => showError(error, 'Could not update that order.'),
  });
}

export function useCreateProduct() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: (input: Parameters<typeof marketplaceApi.create>[1]) => {
      if (!userId) throw new Error('Sign in to sell.');
      return marketplaceApi.create(userId, input);
    },
    onSuccess: ({ failedImages }) => {
      // Say so rather than claiming a clean publish.
      showToast(
        failedImages > 0
          ? `Listing published, but ${failedImages} photo${failedImages === 1 ? '' : 's'} did not upload.`
          : 'Your listing is live.',
        failedImages > 0 ? 'info' : 'success',
      );
      void queryClient.invalidateQueries({ queryKey: ['market'] });
    },
    onError: (error) => showError(error, 'Could not publish your listing.'),
  });
}
