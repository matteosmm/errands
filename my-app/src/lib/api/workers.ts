import { config } from '@/constants/config';
import { supabase } from '@/lib/supabase/client';
import type { WorkerSearchRow } from '@/types/database';
import type { LatLng, WorkerFilters, WorkerSummary } from '@/types/models';

import { toAppError } from './errors';

export type WorkerPage = {
  items: WorkerSummary[];
  nextOffset: number | null;
};

export const workersApi = {
  async search(params: {
    location?: LatLng | null;
    filters?: Partial<WorkerFilters>;
    offset?: number;
    limit?: number;
  }): Promise<WorkerPage> {
    const limit = params.limit ?? config.pageSize;
    const offset = params.offset ?? 0;
    const filters = params.filters ?? {};

    const { data, error } = await supabase.rpc('search_workers', {
      p_lat: params.location?.latitude ?? null,
      p_lng: params.location?.longitude ?? null,
      p_radius_km: filters.radiusKm ?? config.defaultSearchRadiusKm,
      p_category_ids: filters.categoryIds?.length ? filters.categoryIds : null,
      p_search: filters.search?.trim() || null,
      p_min_rating: filters.minRating ?? null,
      p_verified_only: filters.verifiedOnly ?? false,
      p_availability: filters.availability ?? null,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw toAppError(error, 'Could not load workers.');

    const rows = (data ?? []) as WorkerSearchRow[];
    return {
      items: rows as WorkerSummary[],
      nextOffset: rows.length === limit ? offset + limit : null,
    };
  },
};
