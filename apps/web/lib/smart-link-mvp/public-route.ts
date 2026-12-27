import 'server-only';

import {
  getContentBySlug,
  getCreatorByUsername,
  getTrackBySlugInRelease,
} from '@/app/[username]/[slug]/_lib/data';
import { resolveOpaqueInternalProfileUsername } from '@/lib/profile/opaque-internal-profile-handle.server';
import type { PublicRoute, PublicRouteRead } from './canonical-route';

/**
 * The same reads `/{username}/{slug}` and `/{username}/{slug}/{trackSlug}`
 * make for a signed-out visitor. A route the page would 404 or redirect reads
 * as null, so an accepted route is the final page, not a hop.
 */
export async function readPublicRoute(
  route: PublicRoute,
  expectedProfileId?: string
): Promise<PublicRouteRead | null> {
  const username = route.username.toLowerCase();
  const opaque = await resolveOpaqueInternalProfileUsername(username);
  if (opaque.action !== 'serve') return null;
  const creator = await getCreatorByUsername(username);
  if (!creator) return null;
  if (
    expectedProfileId &&
    (creator.id !== expectedProfileId || !creator.isClaimed)
  )
    return null;
  const content = await getContentBySlug(creator.id, route.slug);
  if (content?.type !== 'release') return null;
  const artist = creator.displayName ?? creator.username ?? null;
  if (route.trackSlug === null) {
    return { ...content, releaseId: content.id, artist };
  }
  const track = await getTrackBySlugInRelease(content.id, route.trackSlug);
  if (!track) return null;
  return { ...track, releaseId: track.releaseId ?? content.id, artist };
}
