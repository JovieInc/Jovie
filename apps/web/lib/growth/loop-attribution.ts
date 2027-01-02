/**
 * Growth loop attribution from stored first-touch JSON (acquisition journey).
 * Mirrors scripts/lib/growth-registry.mjs loopIdFromFirstTouch.
 */

import type { AcquisitionFirstTouch } from '@/lib/db/schema/acquisition';

const SEO_GSC_LOOP_ID = 'seo-gsc-pages';

const SEO_ORGANIC_ROUTE_KINDS = new Set([
  'blog',
  'alternatives',
  'compare',
  'artists',
  'artist-profiles',
  'artist-profile',
  'seo-landing',
]);

export function loopIdFromFirstTouch(
  firstTouch: AcquisitionFirstTouch | null | undefined,
  registeredLoopIds: ReadonlySet<string>
): string | null {
  const campaign = firstTouch?.campaign?.toLowerCase();
  if (campaign && registeredLoopIds.has(campaign)) {
    return campaign;
  }
  const source = firstTouch?.source?.toLowerCase();
  const medium = firstTouch?.medium?.toLowerCase();
  if (
    source === 'google' &&
    medium === 'organic' &&
    registeredLoopIds.has(SEO_GSC_LOOP_ID)
  ) {
    return SEO_GSC_LOOP_ID;
  }
  const routeKind = firstTouch?.routeKind?.toLowerCase();
  if (
    routeKind &&
    SEO_ORGANIC_ROUTE_KINDS.has(routeKind) &&
    registeredLoopIds.has(SEO_GSC_LOOP_ID)
  ) {
    return SEO_GSC_LOOP_ID;
  }
  return null;
}
