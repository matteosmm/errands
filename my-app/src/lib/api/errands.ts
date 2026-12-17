import { config } from '@/constants/config';
import { supabase } from '@/lib/supabase/client';
import type { ErrandRow, NearbyErrandRow } from '@/types/database';
import type {
  CreateErrandInput,
  Errand,
  ErrandFilters,
  ErrandSummary,
  LatLng,
} from '@/types/models';

import { AppError, isMissingSchema, toAppError, unwrap, unwrapMaybe } from './errors';
import { PUBLIC_PROFILE_COLUMNS } from './profiles';
import { uploadsApi } from './uploads';

export function toSummary(row: NearbyErrandRow): ErrandSummary {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    budget_amount: row.budget_amount,
    currency: row.currency,
    city: row.city,
    address_label: row.address_label,
    latitude: row.latitude,
    longitude: row.longitude,
    distance_km: row.distance_km,
    is_urgent: row.is_urgent,
    applications_count: row.applications_count,
    deadline: row.deadline,
    published_at: row.published_at,
    cover_image: row.cover_image,
    category_name: row.category_name,
    category_slug: row.category_slug,
    client: {
      id: row.client_id,
      full_name: row.client_name,
      avatar_url: row.client_avatar,
      rating_avg: row.client_rating,
      rating_count: row.client_rating_count,
    },
  };
}

export type FeedPage = {
  items: ErrandSummary[];
  nextOffset: number | null;
};

export const errandsApi = {
  /**
   * The main discovery query. Runs in the database so distance filtering and
   * ordering never pull rows the device does not need — the app targets
   * mid-range Android phones on mobile data.
   */
  async feed(params: {
    location?: LatLng | null;
    filters?: Partial<ErrandFilters>;
    offset?: number;
    limit?: number;
  }): Promise<FeedPage> {
    const limit = params.limit ?? config.pageSize;
    const offset = params.offset ?? 0;
    const filters = params.filters ?? {};

    const { data, error } = await supabase.rpc('nearby_errands', {
      p_lat: params.location?.latitude ?? null,
      p_lng: params.location?.longitude ?? null,
      p_radius_km: filters.radiusKm ?? config.defaultSearchRadiusKm,
      p_category_ids: filters.categoryIds?.length ? filters.categoryIds : null,
      p_search: filters.search?.trim() || null,
      p_min_budget: filters.minBudget ?? null,
      p_max_budget: filters.maxBudget ?? null,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw toAppError(error, 'Could not load errands.');

    const rows = (data ?? []) as NearbyErrandRow[];
    return {
      items: rows.map(toSummary),
      nextOffset: rows.length === limit ? offset + limit : null,
    };
  },

  /**
   * The same feed narrowed to quick errands or professional contracts. Returns
   * the identical shape, so one card component renders both.
   */
  async feedByType(
    jobType: 'errand' | 'professional',
    params: {
      location?: LatLng | null;
      filters?: Partial<ErrandFilters>;
      offset?: number;
      limit?: number;
    },
  ): Promise<FeedPage> {
    const limit = params.limit ?? config.pageSize;
    const offset = params.offset ?? 0;
    const filters = params.filters ?? {};

    const { data, error } = await supabase.rpc('nearby_errands_by_type', {
      p_job_type: jobType,
      p_lat: params.location?.latitude ?? null,
      p_lng: params.location?.longitude ?? null,
      p_radius_km: filters.radiusKm ?? config.defaultSearchRadiusKm,
      p_category_ids: filters.categoryIds?.length ? filters.categoryIds : null,
      p_search: filters.search?.trim() || null,
      p_min_budget: filters.minBudget ?? null,
      p_max_budget: filters.maxBudget ?? null,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw toAppError(error, 'Could not load jobs.');

    const rows = (data ?? []) as NearbyErrandRow[];
    return {
      items: rows.map(toSummary),
      nextOffset: rows.length === limit ? offset + limit : null,
    };
  },

  async getById(errandId: string, viewerId?: string | null): Promise<Errand | null> {
    // The category is named by its foreign key on purpose. Errands point at
    // categories twice since patch 004 (category_id and required_skill_id), and
    // a bare `categories(*)` is ambiguous: PostgREST refuses it with PGRST201,
    // which left every errand and job showing "unavailable".
    const result = await supabase
      .from('errands')
      .select(
        `*,
         client:profiles!errands_client_id_fkey(${PUBLIC_PROFILE_COLUMNS}),
         category:categories!errands_category_id_fkey(*),
         images:errand_images(*)`,
      )
      .eq('id', errandId)
      .maybeSingle();

    const row = unwrapMaybe(result as never, 'Errand not found.') as
      | (Errand & { images: Errand['images'] })
      | null;
    if (!row) return null;

    let isSaved = false;
    if (viewerId) {
      const { data } = await supabase
        .from('saved_errands')
        .select('errand_id')
        .eq('user_id', viewerId)
        .eq('errand_id', errandId)
        .maybeSingle();
      isSaved = Boolean(data);
    }

    return {
      ...row,
      images: [...(row.images ?? [])].sort((a, b) => a.position - b.position),
      distance_km: null,
      is_saved: isSaved,
    };
  },

  async listByClient(clientId: string): Promise<ErrandRow[]> {
    const { data, error } = await supabase
      .from('errands')
      .select('*')
      .eq('client_id', clientId)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your errands.');
    return data ?? [];
  },

  /**
   * Creates the errand row first, then uploads images. If an upload fails the
   * errand still exists with the images that made it — the publish flow tells
   * the user which ones did not, rather than silently dropping them.
   */
  async create(
    clientId: string,
    input: CreateErrandInput,
  ): Promise<{ errand: ErrandRow; failedImages: number }> {
    if (input.title.trim().length < 3) {
      throw new AppError('Give your errand a clearer title.', 'validation');
    }
    if (input.description.trim().length < 10) {
      throw new AppError('Add a bit more detail to the description.', 'validation');
    }

    const result = await supabase
      .from('errands')
      .insert({
        client_id: clientId,
        category_id: input.categoryId,
        title: input.title.trim(),
        description: input.description.trim(),
        budget_amount: input.budgetAmount,
        budget_min: input.budgetMin,
        budget_max: input.budgetMax,
        currency: config.currency,
        address_label: input.place?.label ?? null,
        city: input.place?.city ?? null,
        latitude: input.place?.latitude ?? null,
        longitude: input.place?.longitude ?? null,
        preferred_date: input.preferredDate,
        preferred_time: input.preferredTime,
        is_urgent: input.isUrgent,
        // Professional jobs say what they hire on (patches 004 and 013). Quick
        // errands send none of these, so they post on any database version.
        ...(input.jobType === 'professional'
          ? {
              job_type: 'professional' as const,
              required_qualifications: input.requiredQualifications.trim() || null,
              min_experience_years: input.minExperienceYears,
              requires_cv: input.requiresCv,
              requires_verified_worker: input.requiresVerifiedWorker,
            }
          : {}),
      })
      .select('*')
      .single();

    if (result.error && input.jobType === 'professional' && isMissingSchema(result.error)) {
      throw new AppError(
        'Professional jobs need the latest database update (patch 013). Ask an admin to run it, then try again.',
        'server',
        { code: result.error.code, cause: result.error },
      );
    }
    const errand = unwrap(result, 'Could not publish your errand.');

    let failedImages = 0;
    for (const [index, uri] of input.imageUris.entries()) {
      try {
        const upload = await uploadsApi.uploadErrandImage(clientId, uri);
        const { error } = await supabase.from('errand_images').insert({
          errand_id: errand.id,
          storage_path: upload.path,
          public_url: upload.publicUrl,
          position: index,
        });
        if (error) throw error;
      } catch (uploadError) {
        console.warn('[errands] image upload failed', uploadError);
        failedImages += 1;
      }
    }

    return { errand, failedImages };
  },

  async update(errandId: string, patch: Partial<ErrandRow>): Promise<ErrandRow> {
    // Lifecycle columns are revoked at the database level; strip them here too
    // so a mistake surfaces as a type error rather than a 403 at runtime.
    const {
      status: _status,
      client_id: _clientId,
      applications_count: _applications,
      views_count: _views,
      published_at: _published,
      cancelled_at: _cancelled,
      ...safe
    } = patch;

    const result = await supabase.from('errands').update(safe).eq('id', errandId).select('*').single();
    return unwrap(result, 'Could not update the errand.');
  },

  async cancel(errandId: string, reason?: string): Promise<ErrandRow> {
    const { data, error } = await supabase.rpc('cancel_errand', {
      p_errand_id: errandId,
      p_reason: reason ?? null,
    });
    if (error) throw toAppError(error, 'Could not cancel the errand.');
    return data as ErrandRow;
  },

  async remove(errandId: string): Promise<void> {
    const { error } = await supabase.from('errands').delete().eq('id', errandId);
    if (error) throw toAppError(error, 'Could not delete the errand.');
  },

  async trackView(errandId: string): Promise<void> {
    // Best-effort analytics: never let it break the screen.
    const { error } = await supabase.rpc('increment_errand_views', { p_errand_id: errandId });
    if (error) console.warn('[errands] view tracking failed', error.message);
  },

  async addImage(errandId: string, userId: string, localUri: string, position: number) {
    const upload = await uploadsApi.uploadErrandImage(userId, localUri);
    const result = await supabase
      .from('errand_images')
      .insert({
        errand_id: errandId,
        storage_path: upload.path,
        public_url: upload.publicUrl,
        position,
      })
      .select('*')
      .single();
    return unwrap(result, 'Could not attach that image.');
  },

  async removeImage(imageId: string, storagePath: string): Promise<void> {
    const { error } = await supabase.from('errand_images').delete().eq('id', imageId);
    if (error) throw toAppError(error, 'Could not remove that image.');
    await uploadsApi.remove('errand-images', [storagePath]).catch(() => undefined);
  },
};
