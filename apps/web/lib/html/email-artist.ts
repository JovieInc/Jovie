import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { discogReleases as releases } from '@/lib/db/schema/content';
import { creatorProfiles as profiles } from '@/lib/db/schema/profiles';
import { captureError } from '@/lib/error-tracking';
import { emailSubscriptionProfile } from '@/lib/notifications/audience-alert-state';
import { publicReleaseEligibilitySqlPredicate } from '@/lib/profile/public-release-eligibility';
import { imageSource } from './message';

async function latestRelease(id: string) {
  const [release] = await db
    .select({
      title: releases.title,
      kind: releases.releaseType,
      date: releases.releaseDate,
      cover: releases.artworkUrl,
    })
    .from(releases)
    .where(
      and(
        eq(releases.creatorProfileId, id),
        publicReleaseEligibilitySqlPredicate()
      )
    )
    .orderBy(desc(releases.releaseDate))
    .limit(1);
  const artwork = imageSource(release?.cover ?? null);
  if (!artwork || !release?.date) return undefined;
  const kind =
    release.kind === 'ep'
      ? 'EP'
      : release.kind.charAt(0).toUpperCase() + release.kind.slice(1);
  const date = release.date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return { title: release.title, artwork, details: `${kind}, ${date}` };
}

export async function publicArtist(id: string) {
  const [artist] = await db
    .select({
      name: profiles.displayName,
      handle: profiles.usernameNormalized,
      avatar: profiles.avatarUrl,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.id, id),
        eq(profiles.isPublic, true),
        eq(profiles.isClaimed, true)
      )
    )
    .limit(1);
  if (!artist?.handle) return undefined;
  const release = await latestRelease(id).catch(error => {
    void captureError('Message release preview failed', error);
    return undefined;
  });
  return { ...artist, release, name: artist.name?.trim() || artist.handle };
}

export async function subscriptionArtist(id: string, email: string) {
  const profileId = await emailSubscriptionProfile(id, email);
  return profileId ? publicArtist(profileId) : null;
}
