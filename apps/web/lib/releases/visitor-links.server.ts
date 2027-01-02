import 'server-only';
import { and, eq } from 'drizzle-orm';
import { cache } from 'react';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { publicReleaseEligibilitySqlPredicate } from '@/lib/profile/public-release-eligibility';
import {
  profileVisitorBlocker,
  releaseVisitorBlocker,
} from '@/lib/profile/visitor-link';

// Keep publication outside the cached catalog. One read per artist, including
// when a request loads both the matrix and a selected release.
const readVisitorLinks = cache(async (profileId: string) => {
  const rows = await db
    .select({
      id: creatorProfiles.id,
      usernameNormalized: creatorProfiles.usernameNormalized,
      isPublic: creatorProfiles.isPublic,
      settings: creatorProfiles.settings,
      releaseId: discogReleases.id,
      slug: discogReleases.slug,
    })
    .from(creatorProfiles)
    .leftJoin(
      discogReleases,
      and(
        eq(discogReleases.creatorProfileId, creatorProfiles.id),
        publicReleaseEligibilitySqlPredicate()
      )
    )
    .where(eq(creatorProfiles.id, profileId));
  return {
    profile: rows[0],
    slugs: new Map(rows.map(row => [row.releaseId, row.slug])),
  };
});

export async function withVisitorLinks(
  releases: ReleaseViewModel[],
  profileId: string,
  handle: string
) {
  if (!releases.length) return releases;
  const { profile, slugs } = await readVisitorLinks(profileId);
  const blocker = profileVisitorBlocker(
    profile?.usernameNormalized === handle ? profile : null
  );
  return releases.map(release => {
    const visitorBlocker = releaseVisitorBlocker(
      blocker,
      release,
      slugs.get(release.id) === release.slug
    );
    return { ...release, visitorBlocker, isPublicLink: !visitorBlocker };
  });
}
