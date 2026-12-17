import { QueryClient } from '@tanstack/react-query';

import { AppError } from '@/lib/api/errors';

/**
 * Query defaults tuned for slow, intermittent mobile data.
 *
 * Retrying a permission or validation failure just burns battery and data, so
 * only genuinely retryable errors get a second attempt.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 30 * 60_000,
      retry: (failureCount, error) => {
        if (error instanceof AppError && !error.retryable) return false;
        return failureCount < 2;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
    mutations: {
      retry: false,
    },
  },
});

/** Central place for cache keys so invalidation never guesses. */
export const queryKeys = {
  categories: ['categories'] as const,

  profile: (userId: string) => ['profile', userId] as const,
  myProfile: ['profile', 'me'] as const,
  workerProfile: (userId: string) => ['worker-profile', userId] as const,
  skills: (userId: string) => ['skills', userId] as const,
  reviews: (userId: string) => ['reviews', userId] as const,
  ratingBreakdown: (userId: string) => ['rating-breakdown', userId] as const,

  errandFeed: (params: unknown) => ['errands', 'feed', params] as const,
  errand: (errandId: string) => ['errands', errandId] as const,
  myErrands: (userId: string) => ['errands', 'mine', userId] as const,
  savedErrands: (userId: string) => ['errands', 'saved', userId] as const,
  savedIds: (userId: string) => ['errands', 'saved-ids', userId] as const,

  workers: (params: unknown) => ['workers', params] as const,

  applicationsForErrand: (errandId: string) => ['applications', 'errand', errandId] as const,
  myApplications: (userId: string) => ['applications', 'worker', userId] as const,
  myApplicationFor: (errandId: string, userId: string) =>
    ['applications', 'mine', errandId, userId] as const,

  job: (jobId: string) => ['jobs', jobId] as const,
  jobByErrand: (errandId: string) => ['jobs', 'errand', errandId] as const,
  activeJobs: (userId: string) => ['jobs', 'active', userId] as const,
  completedJobs: (userId: string) => ['jobs', 'completed', userId] as const,
  jobHistory: (jobId: string) => ['jobs', 'history', jobId] as const,
  earnings: (userId: string) => ['earnings', userId] as const,

  conversations: (userId: string) => ['conversations', userId] as const,
  conversation: (conversationId: string) => ['conversations', 'detail', conversationId] as const,
  messages: (conversationId: string) => ['messages', conversationId] as const,

  notifications: (userId: string) => ['notifications', userId] as const,
  unreadNotifications: (userId: string) => ['notifications', 'unread', userId] as const,

  payments: (jobId: string) => ['payments', jobId] as const,
  transactions: (userId: string) => ['transactions', userId] as const,
} as const;
