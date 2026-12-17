/**
 * Puts a ceiling on a promise.
 *
 * Startup work has to be bounded. A request that never settles is worse than
 * one that fails: a failure has a fallback path, whereas a hang leaves the app
 * sitting on its splash screen forever with nothing on screen to explain it.
 * That is especially true here — Errands is used on mobile data that regularly
 * stalls mid-handshake rather than refusing outright, so a socket can sit open
 * far longer than any user will wait.
 *
 * Rejects with `TimeoutError` so callers can tell "slow" from "broken".
 */
export class TimeoutError extends Error {
  constructor(public readonly label: string, public readonly ms: number) {
    super(`${label} timed out after ${ms}ms`);
    this.name = 'TimeoutError';
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Resolves to `fallback` instead of rejecting when the deadline passes. */
export async function withTimeoutOr<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  fallback: T,
): Promise<T> {
  try {
    return await withTimeout(promise, ms, label);
  } catch {
    return fallback;
  }
}
