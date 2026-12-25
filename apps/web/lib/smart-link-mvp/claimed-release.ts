import 'server-only';
import { BASE_URL } from '@/constants/app';
import type { CreditProfile } from './artist-credits.server';
import { findCanonical } from './canonical';
import { routePath } from './canonical-route';
import { identityOf } from './identity';
import { readPublicRoute } from './public-route';
import type { SmartLinkPageRecord } from './store';

// Restrict candidates before choosing the canonical recording. A different
// artist's earlier edition must not hide a verified collaborator's page.
export async function claimedReleasePath(
  link: SmartLinkPageRecord,
  profiles: ReadonlyMap<string, CreditProfile>
): Promise<string | null> {
  if (link.kind !== 'track') return null;
  const owners = new Map<string, string>();
  for (const credit of link.artistCredits ?? []) {
    const profile = profiles.get(credit.spotifyId);
    if (profile?.isClaimed && profile.verified)
      owners.set(profile.handle, profile.profileId);
  }
  if (!owners.size) return null;
  const match = await findCanonical(identityOf(link), async route => {
    const owner = owners.get(route.username);
    if (
      !owner ||
      !/^\/[a-z0-9_.-]+\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)?$/i.test(routePath(route))
    )
      return null;
    return readPublicRoute(route, owner);
  });
  if (!match) return null;
  const url = new URL(match.pageUrl);
  return url.origin === new URL(BASE_URL).origin &&
    !url.pathname.startsWith('//')
    ? url.pathname
    : null;
}
