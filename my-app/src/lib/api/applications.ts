import { supabase } from '@/lib/supabase/client';
import type { ApplicationRow, JobRow } from '@/types/database';
import type { Application, ApplyInput } from '@/types/models';

import { AppError, toAppError, unwrap } from './errors';
import { PUBLIC_PROFILE_COLUMNS } from './profiles';
import { uploadsApi } from './uploads';

const WORKER_JOIN = `worker:profiles!applications_worker_id_fkey(${PUBLIC_PROFILE_COLUMNS})`;

/**
 * Applicants with their worker profile. There is no foreign key from
 * applications to worker_profiles — both point at profiles — so the worker
 * profile is reached *through* the applicant's profile. Asking for it directly
 * (`worker_profiles(*)` on applications) fails with PGRST200 and left the
 * applicants screen empty.
 */
const APPLICANT_JOIN = `worker:profiles!applications_worker_id_fkey(${PUBLIC_PROFILE_COLUMNS}, worker_profile:worker_profiles(*))`;

export const applicationsApi = {
  async apply(workerId: string, input: ApplyInput): Promise<ApplicationRow> {
    if (input.proposedPrice !== null && input.proposedPrice < 0) {
      throw new AppError('Enter a valid price.', 'validation');
    }

    // Professional applications carry a CV and qualifications (patch 013).
    // Quick errands send none of these columns, so they keep working on a
    // database that has not run the patch.
    const professional =
      input.cv != null || (input.qualifications?.trim().length ?? 0) > 0 || input.yearsExperience != null;

    const cv = input.cv ? await uploadsApi.uploadCv(workerId, input.cv) : null;

    const result = await supabase
      .from('applications')
      .insert({
        errand_id: input.errandId,
        worker_id: workerId,
        message: input.message.trim() || null,
        proposed_price: input.proposedPrice,
        ...(professional
          ? {
              qualifications: input.qualifications?.trim() || null,
              years_experience: input.yearsExperience ?? null,
              cv_path: cv?.path ?? null,
              cv_file_name: input.cv?.name ?? null,
            }
          : {}),
      })
      .select('*')
      .single();

    if (result.error && cv) {
      // Refused (rules, duplicate, network): do not leave an orphaned CV behind.
      void uploadsApi.remove('cvs', [cv.path]).catch(() => undefined);
    }
    if (result.error?.code === '23505') {
      throw new AppError('You have already applied for this errand.', 'conflict', {
        cause: result.error,
      });
    }
    // The professional-job rules raise plain, readable messages (P0001).
    if (result.error?.code === 'P0001') {
      throw new AppError(result.error.message, 'validation', { code: 'requirements', cause: result.error });
    }
    return unwrap(result, 'Could not send your application.');
  },

  /** A short-lived link to an applicant's CV. Only the applicant and the poster can open it. */
  async cvLink(cvPath: string): Promise<string> {
    return uploadsApi.signedUrl('cvs', cvPath, 10 * 60);
  },

  /** Everyone who applied to an errand. Only the errand owner can read this. */
  async listForErrand(errandId: string): Promise<Application[]> {
    const { data, error } = await supabase
      .from('applications')
      .select(`*, ${APPLICANT_JOIN}`)
      .eq('errand_id', errandId)
      .order('created_at', { ascending: true });
    if (error) throw toAppError(error, 'Could not load applicants.');

    type Row = Omit<Application, 'worker' | 'worker_profile'> & {
      worker: (Application['worker'] & { worker_profile?: Application['worker_profile'] | Application['worker_profile'][] }) | null;
    };
    return ((data ?? []) as unknown as Row[]).map(({ worker, ...application }) => {
      const nested = worker?.worker_profile;
      const workerProfile = Array.isArray(nested) ? (nested[0] ?? null) : (nested ?? null);
      const { worker_profile: _nested, ...profile } = worker ?? ({} as NonNullable<Row['worker']>);
      return {
        ...application,
        worker: worker ? (profile as Application['worker']) : null,
        worker_profile: workerProfile,
      } as Application;
    });
  },

  async listForWorker(workerId: string): Promise<Application[]> {
    const { data, error } = await supabase
      .from('applications')
      .select(
        `*, errand:errands(id, title, status, budget_amount, currency, client_id)`,
      )
      .eq('worker_id', workerId)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your applications.');
    return (data ?? []) as unknown as Application[];
  },

  async getMineForErrand(errandId: string, workerId: string): Promise<ApplicationRow | null> {
    const { data, error } = await supabase
      .from('applications')
      .select('*')
      .eq('errand_id', errandId)
      .eq('worker_id', workerId)
      .maybeSingle();
    if (error) throw toAppError(error, 'Could not check your application.');
    return data;
  },

  async updateMine(
    applicationId: string,
    patch: { message?: string | null; proposed_price?: number | null },
  ): Promise<ApplicationRow> {
    const result = await supabase
      .from('applications')
      .update(patch)
      .eq('id', applicationId)
      .select('*')
      .single();
    return unwrap(result, 'Could not update your application.');
  },

  async withdraw(applicationId: string): Promise<ApplicationRow> {
    const { data, error } = await supabase.rpc('withdraw_application', {
      p_application_id: applicationId,
    });
    if (error) throw toAppError(error, 'Could not withdraw your application.');
    return data as ApplicationRow;
  },

  /**
   * Accepting is a single transaction on the server: it creates the job, closes
   * every rival application, opens the conversation and notifies both sides.
   */
  async accept(applicationId: string): Promise<JobRow> {
    const { data, error } = await supabase.rpc('accept_application', {
      p_application_id: applicationId,
    });
    if (error) throw toAppError(error, 'Could not accept this applicant.');
    return data as JobRow;
  },
};
