import { supabase } from '@/lib/supabase/client';
import type { ErrandSummary } from '@/types/models';

import { toAppError } from './errors';

export const savedApi = {
  async list(userId: string): Promise<ErrandSummary[]> {
    const { data, error } = await supabase
      .from('saved_errands')
      .select(
        `created_at,
         errand:errands(
           *,
           category:categories!errands_category_id_fkey(name, slug),
           images:errand_images(public_url, position),
           client:profiles!errands_client_id_fkey(id, full_name, avatar_url, rating_avg, rating_count)
         )`,
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your saved errands.');

    type Row = {
      errand: {
        id: string;
        title: string;
        description: string;
        status: ErrandSummary['status'];
        budget_amount: number | null;
        currency: string;
        city: string | null;
        address_label: string | null;
        latitude: number | null;
        longitude: number | null;
        is_urgent: boolean;
        applications_count: number;
        deadline: string | null;
        published_at: string;
        category: { name: string; slug: string } | null;
        images: { public_url: string; position: number }[];
        client: ErrandSummary['client'];
      } | null;
    };

    return ((data ?? []) as unknown as Row[])
      .map((row) => row.errand)
      .filter((errand): errand is NonNullable<Row['errand']> => Boolean(errand))
      .map((errand) => ({
        id: errand.id,
        title: errand.title,
        description: errand.description,
        status: errand.status,
        budget_amount: errand.budget_amount,
        currency: errand.currency,
        city: errand.city,
        address_label: errand.address_label,
        latitude: errand.latitude,
        longitude: errand.longitude,
        distance_km: null,
        is_urgent: errand.is_urgent,
        applications_count: errand.applications_count,
        deadline: errand.deadline,
        published_at: errand.published_at,
        cover_image:
          [...(errand.images ?? [])].sort((a, b) => a.position - b.position)[0]?.public_url ?? null,
        category_name: errand.category?.name ?? null,
        category_slug: errand.category?.slug ?? null,
        client: errand.client,
      }));
  },

  async ids(userId: string): Promise<Set<string>> {
    const { data, error } = await supabase
      .from('saved_errands')
      .select('errand_id')
      .eq('user_id', userId);
    if (error) throw toAppError(error, 'Could not load your saved errands.');
    return new Set((data ?? []).map((row) => row.errand_id));
  },

  async save(userId: string, errandId: string): Promise<void> {
    const { error } = await supabase
      .from('saved_errands')
      .upsert({ user_id: userId, errand_id: errandId }, { onConflict: 'user_id,errand_id' });
    if (error) throw toAppError(error, 'Could not save that errand.');
  },

  async unsave(userId: string, errandId: string): Promise<void> {
    const { error } = await supabase
      .from('saved_errands')
      .delete()
      .eq('user_id', userId)
      .eq('errand_id', errandId);
    if (error) throw toAppError(error, 'Could not remove that errand.');
  },

  async toggle(userId: string, errandId: string, currentlySaved: boolean): Promise<boolean> {
    if (currentlySaved) {
      await savedApi.unsave(userId, errandId);
      return false;
    }
    await savedApi.save(userId, errandId);
    return true;
  },
};
