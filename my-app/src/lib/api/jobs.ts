import { supabase } from '@/lib/supabase/client';
import type { JobEventRow, JobRow, JobStatus, RatingRow } from '@/types/database';
import type { JobWithParties } from '@/types/models';

import { toAppError, unwrapMaybe } from './errors';
import { PUBLIC_PROFILE_COLUMNS } from './profiles';

const JOB_SELECT = `*,
  errand:errands(id, title, description, address_label, city),
  client:profiles!jobs_client_id_fkey(${PUBLIC_PROFILE_COLUMNS}),
  worker:profiles!jobs_worker_id_fkey(${PUBLIC_PROFILE_COLUMNS})`;

const ACTIVE_STATUSES: JobStatus[] = ['worker_selected', 'accepted', 'in_progress', 'completed'];
const FINISHED_STATUSES: JobStatus[] = ['confirmed', 'rated'];

/**
 * Mirrors `public.is_valid_job_transition` so the UI can grey out impossible
 * actions. The database remains the authority — this is presentation only.
 */
const TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  posted: ['applications', 'cancelled', 'expired'],
  applications: ['posted', 'worker_selected', 'cancelled', 'expired'],
  worker_selected: ['accepted', 'cancelled'],
  accepted: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: ['confirmed', 'in_progress'],
  confirmed: ['rated'],
  rated: [],
  cancelled: [],
  expired: [],
};

/** Which party is allowed to make each move. */
const ACTOR_FOR: Partial<Record<JobStatus, 'client' | 'worker' | 'both'>> = {
  accepted: 'worker',
  in_progress: 'worker',
  completed: 'worker',
  confirmed: 'client',
  cancelled: 'both',
};

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function nextActionsFor(status: JobStatus, viewerRole: 'client' | 'worker'): JobStatus[] {
  return (TRANSITIONS[status] ?? []).filter((next) => {
    const actor = ACTOR_FOR[next];
    return actor === 'both' || actor === viewerRole;
  });
}

export const jobsApi = {
  async getById(jobId: string, viewerId: string): Promise<JobWithParties | null> {
    const result = await supabase.from('jobs').select(JOB_SELECT).eq('id', jobId).maybeSingle();
    const job = unwrapMaybe(result as never, 'Job not found.') as JobWithParties | null;
    if (!job) return null;

    const { data: rating } = await supabase
      .from('ratings')
      .select('*')
      .eq('job_id', jobId)
      .eq('rater_id', viewerId)
      .maybeSingle();

    return { ...job, my_rating: (rating as RatingRow | null) ?? null };
  },

  async getByErrand(errandId: string): Promise<JobRow | null> {
    const result = await supabase.from('jobs').select('*').eq('errand_id', errandId).maybeSingle();
    return unwrapMaybe(result, 'Job not found.');
  },

  async listActive(userId: string): Promise<JobWithParties[]> {
    const { data, error } = await supabase
      .from('jobs')
      .select(JOB_SELECT)
      .or(`client_id.eq.${userId},worker_id.eq.${userId}`)
      .in('status', ACTIVE_STATUSES)
      .order('updated_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your active jobs.');
    return (data ?? []) as unknown as JobWithParties[];
  },

  async listCompleted(userId: string): Promise<JobWithParties[]> {
    const { data, error } = await supabase
      .from('jobs')
      .select(JOB_SELECT)
      .or(`client_id.eq.${userId},worker_id.eq.${userId}`)
      .in('status', FINISHED_STATUSES)
      .order('confirmed_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your job history.');
    return (data ?? []) as unknown as JobWithParties[];
  },

  async history(jobId: string): Promise<JobEventRow[]> {
    const { data, error } = await supabase
      .from('job_events')
      .select('*')
      .eq('job_id', jobId)
      .order('created_at', { ascending: true });
    if (error) throw toAppError(error, 'Could not load the job timeline.');
    return data ?? [];
  },

  /** The only way the app moves a job forward. The server re-validates. */
  async transition(jobId: string, to: JobStatus, note?: string): Promise<JobRow> {
    const { data, error } = await supabase.rpc('transition_job_status', {
      p_job_id: jobId,
      p_to: to,
      p_note: note ?? null,
    });
    if (error) throw toAppError(error, 'Could not update the job.');
    return data as JobRow;
  },

  /** Worker earnings, summed from settled payments. */
  async earnings(workerId: string): Promise<{ total: number; pending: number; currency: string }> {
    const { data, error } = await supabase
      .from('payments')
      .select('amount, status, currency')
      .eq('worker_id', workerId);
    if (error) throw toAppError(error, 'Could not load your earnings.');

    let total = 0;
    let pending = 0;
    let currency = 'ZMW';
    for (const row of data ?? []) {
      currency = row.currency ?? currency;
      if (row.status === 'successful') total += Number(row.amount);
      else if (row.status === 'pending' || row.status === 'processing') pending += Number(row.amount);
    }
    return { total, pending, currency };
  },
};
