type RatingSource = { rating_avg?: number | string | null; rating_count?: number | string | null } | null | undefined;

export type RatingSummary = {
  /** 0–5, already a number even if the database sent text. */
  value: number;
  count: number;
};

const toNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * How someone is rated *as a worker*.
 *
 * profiles.rating_avg mixes every rating a person received — including those
 * from people who worked for them when they were hiring. worker_profiles
 * carries worker-only figures (patch 013); before that patch runs it has none,
 * and the overall rating is the best there is.
 */
export function workerRating(profile: RatingSource, workerProfile?: RatingSource): RatingSummary {
  if (workerProfile && workerProfile.rating_count != null) {
    return { value: toNumber(workerProfile.rating_avg), count: toNumber(workerProfile.rating_count) };
  }
  return { value: toNumber(profile?.rating_avg), count: toNumber(profile?.rating_count) };
}

/**
 * How someone is rated when they hire: everything they received minus what
 * they received as a worker. Derived, so it can be a hair off the exact
 * figure — fine for display, never used for ranking.
 */
export function hiringRating(profile: RatingSource, workerProfile?: RatingSource): RatingSummary | null {
  if (!workerProfile || workerProfile.rating_count == null) return null;
  const totalCount = toNumber(profile?.rating_count);
  const workerCount = toNumber(workerProfile.rating_count);
  const count = totalCount - workerCount;
  if (count <= 0) return null;
  const sum = toNumber(profile?.rating_avg) * totalCount - toNumber(workerProfile.rating_avg) * workerCount;
  return { value: Math.min(5, Math.max(1, sum / count)), count };
}
