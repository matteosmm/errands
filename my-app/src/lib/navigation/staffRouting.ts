/**
 * Where the staff-console redirect is allowed to fire from.
 *
 * Pulled out of the root layout because getting it wrong is silent and costly
 * in both directions:
 *
 * - Too narrow (the original bug) and a promoted account never shifts — it sits
 *   in the member tabs looking like an ordinary user.
 * - Too broad and the console becomes a one-room prison: every push out of it
 *   is undone on the next render, so a moderator can never open the errand a
 *   complaint is about.
 *
 * The member *roots* are the correct boundary. They are the only places an
 * account arrives at without having chosen to go there — sign-in, session
 * restore, and mid-session promotion all leave it in the tabs — whereas every
 * other route was reached by a deliberate push that should be honoured.
 *
 * `segments` is what `useSegments()` returns: the path split on '/', with route
 * groups still wrapped in parentheses.
 */
export function isMemberRootRoute(segments: readonly string[]): boolean {
  if (segments.length === 0) return true; // bare '/'
  return segments[0] === '(auth)' || segments[0] === '(tabs)';
}

/** True when the console should take over from wherever the user currently is. */
export function shouldRedirectToConsole(params: {
  role: string | null | undefined;
  viewingAs: 'staff' | 'member';
  staffViewHydrated: boolean;
  segments: readonly string[];
}): boolean {
  const { role, viewingAs, staffViewHydrated, segments } = params;

  const isStaff = role === 'admin' || role === 'moderator';
  if (!isStaff) return false;

  // Before hydration the stored preference is unknown, and the default is
  // 'staff' — acting on it would override a member-view choice on every cold
  // start.
  if (!staffViewHydrated) return false;
  if (viewingAs !== 'staff') return false;

  // Already there.
  if (segments[0] === 'admin') return false;

  return isMemberRootRoute(segments);
}
