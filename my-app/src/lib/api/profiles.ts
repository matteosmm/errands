import { supabase } from '@/lib/supabase/client';
import type { AvailabilityStatus, ProfileRow, WorkerProfileRow } from '@/types/database';
import type { Category, PublicProfile, Review } from '@/types/models';

import { toAppError, unwrap, unwrapMaybe } from './errors';
import { uploadsApi } from './uploads';

/**
 * `phone` and `email` are revoked at the column level for other users, so every
 * query for someone else must name its columns explicitly.
 */
export const PUBLIC_PROFILE_COLUMNS =
  'id, full_name, avatar_url, city, bio, rating_avg, rating_count, jobs_completed, errands_posted, verification_status, latitude, longitude, created_at';

export type ProfileUpdate = {
  full_name?: string;
  phone?: string | null;
  bio?: string | null;
  city?: string | null;
  area?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  avatar_url?: string | null;
  onboarding_completed?: boolean;
  job_alerts?: boolean;
};

export type WorkerProfileUpdate = {
  headline?: string | null;
  description?: string | null;
  hourly_rate?: number | null;
  min_price?: number | null;
  availability?: AvailabilityStatus;
  service_radius_km?: number;
  is_active?: boolean;
};

export const profilesApi = {
  /** The caller's own row, including the private contact columns. */
  async getMyProfile(): Promise<ProfileRow | null> {
    const { data, error } = await supabase.rpc('my_profile', {});
    if (error) throw toAppError(error, 'Could not load your profile.');

    // A composite-returning function with no matching row comes back from
    // PostgREST as an object of nulls rather than null. Passing that on would
    // hand the app a profile whose id is null: routing would send the user to
    // profile setup, where every save silently no-ops for want of an id.
    const row = data as ProfileRow | null;
    return row && row.id ? row : null;
  },

  async getPublicProfile(userId: string): Promise<PublicProfile | null> {
    const result = await supabase
      .from('profiles')
      .select(PUBLIC_PROFILE_COLUMNS)
      .eq('id', userId)
      .maybeSingle();
    return unwrapMaybe(result as never, 'Profile not found.') as PublicProfile | null;
  },

  async updateProfile(userId: string, patch: ProfileUpdate): Promise<ProfileRow> {
    // Upsert rather than update: the row is normally created by the
    // handle_new_user trigger, but an account that predates the schema has no
    // row and a plain update would match nothing and silently succeed. RLS
    // still restricts this to the caller's own id.
    const { error } = await supabase
      .from('profiles')
      .upsert({ id: userId, ...patch }, { onConflict: 'id' });
    if (error) throw toAppError(error, 'Could not save your profile.');

    // Read back through the RPC so the private columns come with it.
    const profile = await profilesApi.getMyProfile();
    if (!profile) throw toAppError(new Error('Profile missing after update.'));
    return profile;
  },

  async setAvatar(userId: string, localUri: string): Promise<string> {
    const { publicUrl } = await uploadsApi.uploadAvatar(userId, localUri);
    await profilesApi.updateProfile(userId, { avatar_url: publicUrl });
    return publicUrl;
  },

  /** Contact details are only released to counterparties; the DB enforces it. */
  async getContactInfo(userId: string): Promise<{ phone: string | null; email: string | null }> {
    const { data, error } = await supabase.rpc('contact_info', { p_user_id: userId });
    if (error) throw toAppError(error, 'Those contact details are not available.');
    const row = Array.isArray(data) ? data[0] : data;
    return { phone: row?.phone ?? null, email: row?.email ?? null };
  },

  /* ---------------------------------------------------------------------- */
  /* Worker profile                                                          */
  /* ---------------------------------------------------------------------- */

  async getWorkerProfile(userId: string): Promise<WorkerProfileRow | null> {
    const result = await supabase
      .from('worker_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    return unwrapMaybe(result, 'Worker profile not found.');
  },

  /** Creating a worker profile is how an account gains the worker capability. */
  async upsertWorkerProfile(userId: string, patch: WorkerProfileUpdate): Promise<WorkerProfileRow> {
    const result = await supabase
      .from('worker_profiles')
      .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' })
      .select('*')
      .single();
    return unwrap(result, 'Could not save your worker profile.');
  },

  async getSkills(userId: string): Promise<Category[]> {
    const { data, error } = await supabase
      .from('user_skills')
      .select('category_id, categories(*)')
      .eq('user_id', userId);
    if (error) throw toAppError(error, 'Could not load skills.');
    return (data ?? [])
      .map((row) => (row as unknown as { categories: Category | null }).categories)
      .filter((c): c is Category => Boolean(c));
  },

  /** Replaces the whole skill set — the picker always sends the full list. */
  async setSkills(userId: string, categoryIds: string[]): Promise<void> {
    const { error: deleteError } = await supabase
      .from('user_skills')
      .delete()
      .eq('user_id', userId);
    if (deleteError) throw toAppError(deleteError, 'Could not update your skills.');

    if (categoryIds.length === 0) return;

    const { error } = await supabase
      .from('user_skills')
      .insert(categoryIds.map((category_id) => ({ user_id: userId, category_id })));
    if (error) throw toAppError(error, 'Could not update your skills.');
  },

  /* ---------------------------------------------------------------------- */
  /* Reviews                                                                 */
  /* ---------------------------------------------------------------------- */

  async getReviews(userId: string, limit = 20, offset = 0): Promise<Review[]> {
    const { data, error } = await supabase
      .from('ratings')
      .select(`*, rater:profiles!ratings_rater_id_fkey(id, full_name, avatar_url)`)
      .eq('ratee_id', userId)
      .not('review', 'is', null)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw toAppError(error, 'Could not load reviews.');
    return (data ?? []) as unknown as Review[];
  },

  async getRatingBreakdown(userId: string): Promise<Record<1 | 2 | 3 | 4 | 5, number>> {
    const { data, error } = await supabase.from('ratings').select('stars').eq('ratee_id', userId);
    if (error) throw toAppError(error, 'Could not load ratings.');

    const breakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;
    for (const row of data ?? []) {
      const stars = Math.min(5, Math.max(1, Math.round(row.stars))) as 1 | 2 | 3 | 4 | 5;
      breakdown[stars] += 1;
    }
    return breakdown;
  },

  /* ---------------------------------------------------------------------- */
  /* Verification                                                            */
  /* ---------------------------------------------------------------------- */

  async requestVerification(
    userId: string,
    documentType: string,
    documentUri: string,
    selfieUri?: string,
  ): Promise<void> {
    const document = await uploadsApi.uploadVerificationDocument(userId, documentUri);
    const selfie = selfieUri
      ? await uploadsApi.uploadVerificationDocument(userId, selfieUri)
      : null;

    const { error } = await supabase.from('verification_requests').insert({
      user_id: userId,
      document_type: documentType,
      document_path: document.path,
      selfie_path: selfie?.path ?? null,
      status: 'pending',
    });
    if (error) throw toAppError(error, 'Could not submit your verification request.');
  },
};
