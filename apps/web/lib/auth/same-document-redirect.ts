/**
 * Whether a post-auth hard navigation would reload the document the visitor
 * is already on (same origin + pathname). Used to skip redundant
 * `location.assign` after Email OTP on `/start` so OnboardingSessionBoundary
 * can keep the anonymous→account freeze shell long enough for idle preparing
 * copy to paint (ONB-48 / JOV-14952).
 */
export function isSameDocumentRedirect(
  redirectUrl: string,
  currentHref: string | undefined = globalThis.location?.href
): boolean {
  if (!currentHref) return false;
  try {
    const current = new URL(currentHref);
    const target = new URL(redirectUrl, current.origin);
    if (target.origin !== current.origin) return false;
    const normalize = (pathname: string) =>
      pathname.length > 1 && pathname.endsWith('/')
        ? pathname.slice(0, -1)
        : pathname;
    return normalize(current.pathname) === normalize(target.pathname);
  } catch {
    return false;
  }
}

/**
 * One post-auth navigation per sign-in. The email-code form hard-navigates to
 * its redirect the moment the session is finalized; the same session change
 * also re-runs AuthenticatedAuthEntryGuard, which used to `router.replace` to
 * the signed-in destination on top of it. Two navigations raced: the URL
 * flipped to /app on the soft one, then the hard one landed and cut off
 * whatever the visitor (or the production smoke) did next ("navigation to
 * /app/chat is interrupted by another navigation to /app").
 *
 * The form marks the hard navigation it starts; the guard yields to it.
 * The mark lives for this document only, which the navigation replaces.
 */
let postAuthHardNavigationTarget: string | null = null;

export function startPostAuthHardNavigation(redirectUrl: string): void {
  postAuthHardNavigationTarget = redirectUrl;
  globalThis.location?.assign(redirectUrl);
}

export function isPostAuthHardNavigationPending(): boolean {
  return postAuthHardNavigationTarget !== null;
}

/** Test seam: forget a mark left by an earlier case in the same module. */
export function resetPostAuthHardNavigationForTests(): void {
  postAuthHardNavigationTarget = null;
}
