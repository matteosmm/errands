import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';

import { config } from '@/constants/config';
import { applicationsApi } from '@/lib/api/applications';
import { categoriesApi } from '@/lib/api/categories';
import { chatApi } from '@/lib/api/chat';
import { errandsApi } from '@/lib/api/errands';
import { jobsApi } from '@/lib/api/jobs';
import { notificationsApi } from '@/lib/api/notifications';
import { profilesApi } from '@/lib/api/profiles';
import { ratingsApi } from '@/lib/api/ratings';
import { savedApi } from '@/lib/api/saved';
import { workersApi } from '@/lib/api/workers';
import { cacheKeys, offlineCache } from '@/lib/offline/cache';
import { queryKeys } from '@/lib/query/client';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import type { ApplyInput, Category, ErrandFilters, JobStatus, LatLng, WorkerFilters } from '@/types/models';

/* -------------------------------------------------------------------------- */
/* Categories                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Categories change rarely and are needed on almost every screen, so they are
 * cached on disk and served instantly while a refresh happens in the
 * background.
 */
export function useCategories() {
  const query = useQuery({
    queryKey: queryKeys.categories,
    queryFn: categoriesApi.list,
    staleTime: 24 * 60 * 60 * 1000,
  });

  useEffect(() => {
    if (query.data) void offlineCache.set(cacheKeys.categories, query.data);
  }, [query.data]);

  return query;
}

export function useCachedCategories(): Category[] {
  const { data } = useCategories();
  return data ?? [];
}

/* -------------------------------------------------------------------------- */
/* Errand feed                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * `origin` searches around somewhere other than the user — the map's
 * "Search this area". Defaults to the user's own location.
 *
 * Without a real fix the stored location is the Lusaka fallback, and searching
 * around it hid every errand posted anywhere else (the Copperbelt ones, say).
 * So no fix means no distance filter: every open errand, newest first.
 */
export function useErrandFeed(filters: Partial<ErrandFilters>, enabled = true, origin?: LatLng | null) {
  const userCoords = useLocationStore((state) => state.location.coords);
  const isFallback = useLocationStore((state) => state.location.isFallback);
  const coords = origin ?? (isFallback ? null : userCoords);

  return useInfiniteQuery({
    queryKey: queryKeys.errandFeed({ ...filters, lat: coords?.latitude ?? null, lng: coords?.longitude ?? null }),
    initialPageParam: 0,
    enabled,
    queryFn: ({ pageParam }) =>
      errandsApi.feed({ location: coords, filters, offset: pageParam as number }),
    getNextPageParam: (lastPage) => lastPage.nextOffset,
  });
}

export function useErrand(errandId: string | undefined) {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.errand(errandId ?? ''),
    enabled: Boolean(errandId),
    queryFn: () => errandsApi.getById(errandId as string, userId),
  });
}

export function useMyErrands() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.myErrands(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => errandsApi.listByClient(userId as string),
  });
}

/* -------------------------------------------------------------------------- */
/* Workers                                                                     */
/* -------------------------------------------------------------------------- */

export function useWorkerSearch(filters: Partial<WorkerFilters>, enabled = true) {
  const coords = useLocationStore((state) => state.location.coords);

  return useInfiniteQuery({
    queryKey: queryKeys.workers({ ...filters, lat: coords.latitude, lng: coords.longitude }),
    initialPageParam: 0,
    enabled,
    queryFn: ({ pageParam }) =>
      workersApi.search({ location: coords, filters, offset: pageParam as number }),
    getNextPageParam: (lastPage) => lastPage.nextOffset,
  });
}

export function usePublicProfile(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.profile(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => profilesApi.getPublicProfile(userId as string),
  });
}

export function useWorkerProfile(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.workerProfile(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => profilesApi.getWorkerProfile(userId as string),
  });
}

export function useSkills(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.skills(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => profilesApi.getSkills(userId as string),
  });
}

export function useReviews(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.reviews(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => profilesApi.getReviews(userId as string),
  });
}

/* -------------------------------------------------------------------------- */
/* Saved errands                                                               */
/* -------------------------------------------------------------------------- */

export function useSavedErrands() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.savedErrands(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => savedApi.list(userId as string),
  });
}

export function useSavedIds() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.savedIds(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => savedApi.ids(userId as string),
  });
}

/** Optimistic bookmark toggle — the icon flips immediately and rolls back on failure. */
export function useToggleSaved() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: async ({ errandId, saved }: { errandId: string; saved: boolean }) => {
      if (!userId) throw new Error('Sign in to save errands.');
      return savedApi.toggle(userId, errandId, saved);
    },
    onMutate: async ({ errandId, saved }) => {
      if (!userId) return;
      const key = queryKeys.savedIds(userId);
      await queryClient.cancelQueries({ queryKey: key });

      const previous = queryClient.getQueryData<Set<string>>(key);
      const next = new Set(previous ?? []);
      if (saved) next.delete(errandId);
      else next.add(errandId);
      queryClient.setQueryData(key, next);

      return { previous };
    },
    onError: (error, _variables, context) => {
      if (userId && context?.previous) {
        queryClient.setQueryData(queryKeys.savedIds(userId), context.previous);
      }
      showError(error, 'Could not update your saved errands.');
    },
    onSettled: () => {
      if (!userId) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.savedErrands(userId) });
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Applications                                                                */
/* -------------------------------------------------------------------------- */

export function useApplicationsForErrand(errandId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.applicationsForErrand(errandId ?? ''),
    enabled: Boolean(errandId) && enabled,
    queryFn: () => applicationsApi.listForErrand(errandId as string),
  });
}

export function useMyApplications() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.myApplications(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => applicationsApi.listForWorker(userId as string),
  });
}

export function useMyApplicationFor(errandId: string | undefined) {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.myApplicationFor(errandId ?? '', userId ?? ''),
    enabled: Boolean(errandId && userId),
    queryFn: () => applicationsApi.getMineForErrand(errandId as string, userId as string),
  });
}

export function useApplyToErrand() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: (input: ApplyInput) => {
      if (!userId) throw new Error('Sign in to apply.');
      return applicationsApi.apply(userId, input);
    },
    onSuccess: (application) => {
      showToast('Application sent.', 'success');
      void queryClient.invalidateQueries({ queryKey: queryKeys.errand(application.errand_id) });
      if (userId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.myApplications(userId) });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.myApplicationFor(application.errand_id, userId),
        });
      }
    },
    onError: (error) => showError(error, 'Could not send your application.'),
  });
}

export function useAcceptApplication() {
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: (applicationId: string) => applicationsApi.accept(applicationId),
    onSuccess: (job) => {
      showToast('Worker selected. The job is now live.', 'success');
      void queryClient.invalidateQueries({ queryKey: queryKeys.errand(job.errand_id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.applicationsForErrand(job.errand_id) });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (error) => showError(error, 'Could not accept this applicant.'),
  });
}

export function useWithdrawApplication() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: (applicationId: string) => applicationsApi.withdraw(applicationId),
    onSuccess: (application) => {
      showToast('Application withdrawn.', 'info');
      if (userId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.myApplications(userId) });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.myApplicationFor(application.errand_id, userId),
        });
      }
    },
    onError: (error) => showError(error, 'Could not withdraw your application.'),
  });
}

/* -------------------------------------------------------------------------- */
/* Jobs                                                                        */
/* -------------------------------------------------------------------------- */

export function useJob(jobId: string | undefined) {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.job(jobId ?? ''),
    enabled: Boolean(jobId && userId),
    queryFn: () => jobsApi.getById(jobId as string, userId as string),
  });
}

export function useJobForErrand(errandId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.jobByErrand(errandId ?? ''),
    enabled: Boolean(errandId),
    queryFn: () => jobsApi.getByErrand(errandId as string),
  });
}

export function useActiveJobs() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.activeJobs(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => jobsApi.listActive(userId as string),
  });
}

export function useCompletedJobs() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.completedJobs(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => jobsApi.listCompleted(userId as string),
  });
}

export function useJobTimeline(jobId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.jobHistory(jobId ?? ''),
    enabled: Boolean(jobId),
    queryFn: () => jobsApi.history(jobId as string),
  });
}

export function useTransitionJob() {
  const queryClient = useQueryClient();
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: ({ jobId, to, note }: { jobId: string; to: JobStatus; note?: string }) =>
      jobsApi.transition(jobId, to, note),
    onSuccess: (job) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.job(job.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobHistory(job.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.errand(job.errand_id) });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (error) => showError(error, 'Could not update the job.'),
  });
}

export function useEarnings() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.earnings(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => jobsApi.earnings(userId as string),
  });
}

export function useSubmitRating() {
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: ({ jobId, stars, review }: { jobId: string; stars: number; review?: string }) =>
      ratingsApi.submit(jobId, stars, review),
    onSuccess: (rating) => {
      showToast('Thanks for the feedback.', 'success');
      void queryClient.invalidateQueries({ queryKey: queryKeys.job(rating.job_id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.reviews(rating.ratee_id) });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (error) => showError(error, 'Could not submit your rating.'),
  });
}

/* -------------------------------------------------------------------------- */
/* Chat                                                                        */
/* -------------------------------------------------------------------------- */

export function useConversations() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.conversations(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => chatApi.listConversations(userId as string),
    staleTime: 15_000,
  });

  // Any new message anywhere reorders the inbox, so refresh on realtime insert.
  useEffect(() => {
    if (!userId) return;
    return chatApi.subscribeToInbox(userId, () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations(userId) });
    });
  }, [userId, queryClient]);

  return query;
}

export function useConversation(conversationId: string | undefined) {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.conversation(conversationId ?? ''),
    enabled: Boolean(conversationId && userId),
    queryFn: () => chatApi.getConversation(conversationId as string, userId as string),
  });
}

/* -------------------------------------------------------------------------- */
/* Notifications                                                               */
/* -------------------------------------------------------------------------- */

export function useNotifications() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.notifications(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => notificationsApi.list(userId as string),
  });

  useEffect(() => {
    if (!userId) return;
    return notificationsApi.subscribe(userId, () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(userId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.unreadNotifications(userId) });
    });
  }, [userId, queryClient]);

  return query;
}

export function useUnreadNotificationCount() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);

  return useQuery({
    queryKey: queryKeys.unreadNotifications(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => notificationsApi.unreadCount(userId as string),
    staleTime: 30_000,
  });
}

/* -------------------------------------------------------------------------- */
/* Create errand                                                               */
/* -------------------------------------------------------------------------- */

export function usePublishErrand() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  return useMutation({
    mutationFn: (input: Parameters<typeof errandsApi.create>[1]) => {
      if (!userId) throw new Error('Sign in to post an errand.');
      return errandsApi.create(userId, input);
    },
    onSuccess: ({ failedImages }) => {
      // Be honest about partial success rather than claiming a clean publish.
      if (failedImages > 0) {
        showToast(
          `Errand posted, but ${failedImages} photo${failedImages === 1 ? '' : 's'} did not upload.`,
          'info',
          5000,
        );
      } else {
        showToast('Your errand is live. Scroll down to see workers nearby who can do it.', 'success', 4500);
      }
      void queryClient.invalidateQueries({ queryKey: ['errands'] });
    },
    onError: (error) => showError(error, 'Could not publish your errand.'),
  });
}

export const feedDefaults: ErrandFilters = {
  search: '',
  categoryIds: [],
  radiusKm: config.defaultSearchRadiusKm,
  minBudget: null,
  maxBudget: null,
};

export const workerDefaults: WorkerFilters = {
  search: '',
  categoryIds: [],
  radiusKm: config.defaultSearchRadiusKm,
  minRating: null,
  verifiedOnly: false,
  availability: null,
};
