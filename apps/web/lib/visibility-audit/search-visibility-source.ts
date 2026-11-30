import 'server-only';

import { and, eq } from 'drizzle-orm';
import { BASE_URL } from '@/constants/app';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { publicReleaseEligibilitySqlPredicate } from '@/lib/profile/public-release-eligibility';
import {
  projectSearchVisibility,
  type SearchVisibilityInput,
} from './search-visibility';

/** The audit consumes collected receipts and resolves ownership directly from public identities. */
export async function loadArtistSearchVisibility(
  evidence: SearchVisibilityInput,
  auditProfileUrl: string
) {
  const [profile] = await db
    .select({
      id: creatorProfiles.id,
      username: creatorProfiles.usernameNormalized,
      displayName: creatorProfiles.displayName,
    })
    .from(creatorProfiles)
    .where(
      and(
        eq(creatorProfiles.id, evidence.creatorProfileId),
        eq(creatorProfiles.isPublic, true)
      )
    )
    .limit(1);

  if (!profile) return null;
  const profileUrl = `${BASE_URL}/${profile.username}`;
  if (profileUrl !== auditProfileUrl) return null;

  const releases = await db
    .select({ id: discogReleases.id, slug: discogReleases.slug })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.creatorProfileId, profile.id),
        publicReleaseEligibilitySqlPredicate()
      )
    );

  return projectSearchVisibility(
    evidence,
    profile.displayName || profile.username,
    [
      { id: profile.id, kind: 'profile', url: profileUrl },
      ...releases.map(release => ({
        id: release.id,
        kind: 'release' as const,
        url: `${profileUrl}/${release.slug}`,
      })),
    ],
    new Date()
  );
}
