import type { PostgrestError } from '@supabase/supabase-js';

export type AppErrorKind =
  | 'network'
  | 'auth'
  | 'permission'
  | 'validation'
  | 'conflict'
  | 'not_found'
  | 'rate_limit'
  | 'server'
  | 'unknown';

/**
 * A single error shape for the whole app so screens can branch on `kind`
 * instead of pattern-matching Supabase internals.
 */
export class AppError extends Error {
  readonly kind: AppErrorKind;
  readonly code?: string;
  readonly cause?: unknown;
  /** True when retrying the exact same call could plausibly succeed. */
  readonly retryable: boolean;

  constructor(
    message: string,
    kind: AppErrorKind = 'unknown',
    options: { code?: string; cause?: unknown; retryable?: boolean } = {},
  ) {
    super(message);
    this.name = 'AppError';
    this.kind = kind;
    this.code = options.code;
    this.cause = options.cause;
    this.retryable = options.retryable ?? (kind === 'network' || kind === 'server');
  }
}

const POSTGRES_MESSAGES: Record<string, { message: string; kind: AppErrorKind }> = {
  '23505': { message: 'That already exists.', kind: 'conflict' },
  '23503': { message: 'Something this depends on no longer exists.', kind: 'validation' },
  '23514': { message: 'That action is not allowed right now.', kind: 'validation' },
  '42501': { message: 'You do not have permission to do that.', kind: 'permission' },
  P0002: { message: 'We could not find that.', kind: 'not_found' },
  PGRST116: { message: 'We could not find that.', kind: 'not_found' },
  PGRST301: { message: 'Your session has expired. Please sign in again.', kind: 'auth' },
  // A function or table the app expects has not been deployed yet — i.e. a
  // database patch has not been run. Saying so beats "something went wrong".
  PGRST202: { message: 'This needs the latest database update. Please try again later.', kind: 'server' },
  PGRST205: { message: 'This needs the latest database update. Please try again later.', kind: 'server' },
  PGRST204: { message: 'This needs the latest database update. Please try again later.', kind: 'server' },
  '42883': { message: 'This needs the latest database update. Please try again later.', kind: 'server' },
  '42P01': { message: 'This needs the latest database update. Please try again later.', kind: 'server' },
};

/** True when the error means "that RPC or table does not exist on the server". */
export function isMissingSchema(error: unknown): boolean {
  const code = isPostgrestError(error) ? error.code : error instanceof AppError ? error.code : undefined;
  return (
    code === 'PGRST200' ||
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42883' ||
    code === '42P01' ||
    code === '42703'
  );
}

function isPostgrestError(value: unknown): value is PostgrestError {
  return typeof value === 'object' && value !== null && 'message' in value && 'code' in value;
}

function looksLikeNetworkFailure(message: string): boolean {
  const lowered = message.toLowerCase();
  return (
    lowered.includes('network request failed') ||
    lowered.includes('failed to fetch') ||
    lowered.includes('timeout') ||
    lowered.includes('aborted') ||
    lowered.includes('unable to resolve host')
  );
}

/**
 * Turns anything thrown by Supabase, fetch or our own code into an AppError
 * with a message that is safe and useful to show a user.
 */
export function toAppError(error: unknown, fallback = 'Something went wrong.'): AppError {
  if (error instanceof AppError) return error;

  if (isPostgrestError(error)) {
    const mapped = error.code ? POSTGRES_MESSAGES[error.code] : undefined;
    if (mapped) {
      return new AppError(mapped.message, mapped.kind, { code: error.code, cause: error });
    }
    // RAISE EXCEPTION messages from our own RPCs are written for humans.
    return new AppError(error.message || fallback, 'validation', {
      code: error.code,
      cause: error,
    });
  }

  if (error instanceof Error) {
    if (looksLikeNetworkFailure(error.message)) {
      return new AppError(
        'No connection. Check your network and try again.',
        'network',
        { cause: error, retryable: true },
      );
    }
    return new AppError(error.message || fallback, 'unknown', { cause: error });
  }

  if (typeof error === 'string' && error.length > 0) {
    return new AppError(error, 'unknown');
  }

  return new AppError(fallback, 'unknown', { cause: error });
}

/** Unwraps a Supabase `{ data, error }` result or throws a normalized AppError. */
export function unwrap<T>(
  result: { data: T | null; error: PostgrestError | null },
  context: string,
): T {
  if (result.error) throw toAppError(result.error, context);
  if (result.data === null) throw new AppError(context, 'not_found');
  return result.data;
}

/** Same as `unwrap`, but a missing row is a legitimate `null` rather than an error. */
export function unwrapMaybe<T>(
  result: { data: T | null; error: PostgrestError | null },
  context: string,
): T | null {
  if (result.error) {
    if (result.error.code === 'PGRST116') return null;
    throw toAppError(result.error, context);
  }
  return result.data;
}

export function isOfflineError(error: unknown): boolean {
  return error instanceof AppError && error.kind === 'network';
}
