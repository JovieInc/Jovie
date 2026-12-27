import { APP_ROUTES } from '@/constants/routes';

/**
 * Temporary claim aliases (JOV-17949). `/you` and `/u` send visitors to the
 * live `/claim` page until the parked claim page replaces them. Matching is
 * case-insensitive and limited to a single path segment so artist pages stay
 * on the profile route.
 */
const CLAIM_ALIAS_SEGMENTS = new Set(['you', 'u']);

export const CLAIM_ALIAS_REDIRECT_STATUS = 307;

export function resolveClaimAliasRedirect(pathname: string): string | null {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length !== 1) return null;

  let segment: string;
  try {
    segment = decodeURIComponent(segments[0] ?? '');
  } catch {
    return null;
  }

  return CLAIM_ALIAS_SEGMENTS.has(segment.toLowerCase())
    ? APP_ROUTES.CLAIM
    : null;
}
