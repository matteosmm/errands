import { supabase } from '@/lib/supabase/client';
import type { RatingRow } from '@/types/database';

import { AppError, toAppError } from './errors';

export const ratingsApi = {
  /**
   * Rating is server-side only: it checks the job is confirmed, that the caller
   * was part of it, and that they have not already rated.
   */
  async submit(jobId: string, stars: number, review?: string): Promise<RatingRow> {
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      throw new AppError('Choose between 1 and 5 stars.', 'validation');
    }

    const { data, error } = await supabase.rpc('submit_rating', {
      p_job_id: jobId,
      p_stars: stars,
      p_review: review?.trim() || null,
    });
    if (error) throw toAppError(error, 'Could not submit your rating.');
    return data as RatingRow;
  },

  async getForJob(jobId: string): Promise<RatingRow[]> {
    const { data, error } = await supabase.from('ratings').select('*').eq('job_id', jobId);
    if (error) throw toAppError(error, 'Could not load ratings.');
    return data ?? [];
  },

  /** Jobs the user has finished but not yet rated — drives the "rate now" prompt. */
  async pendingForUser(userId: string): Promise<string[]> {
    const { data, error } = await supabase
      .from('jobs')
      .select('id')
      .or(`client_id.eq.${userId},worker_id.eq.${userId}`)
      .in('status', ['confirmed']);
    if (error) throw toAppError(error, 'Could not check pending ratings.');

    const jobIds = (data ?? []).map((row) => row.id);
    if (jobIds.length === 0) return [];

    const { data: rated, error: ratedError } = await supabase
      .from('ratings')
      .select('job_id')
      .eq('rater_id', userId)
      .in('job_id', jobIds);
    if (ratedError) throw toAppError(ratedError, 'Could not check pending ratings.');

    const done = new Set((rated ?? []).map((r) => r.job_id));
    return jobIds.filter((id) => !done.has(id));
  },
};
