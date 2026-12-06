import { and, sql as drizzleSql, eq, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import {
  findExistingRelease,
  type IncomingReleaseIdentity,
} from './release-identity';

export async function findExistingSpotifyRelease(
  creatorProfileId: string,
  incoming: IncomingReleaseIdentity
) {
  // Spotify IDs can vary by market/edition. Reuse the existing creator release
  // by provider ID or UPC, or by title only when it is also the same artists on
  // the same date (a market edition). Title alone never merges releases: a
  // solo recording and a later collaboration can share a title.
  const spotifyAlbumLinkExists = drizzleSql<boolean>`EXISTS (
    SELECT 1 FROM provider_links pl
    WHERE pl.release_id = ${discogReleases.id}
      AND pl.owner_type = 'release'
      AND pl.provider_id = 'spotify'
      AND pl.url LIKE ${`%/album/${incoming.providerAlbumId}%`}
  )`;
  const candidateReleases = await db
    .select({
      id: discogReleases.id,
      slug: discogReleases.slug,
      title: discogReleases.title,
      upc: discogReleases.upc,
      releaseDate: discogReleases.releaseDate,
      metadata: discogReleases.metadata,
      providerLinked: spotifyAlbumLinkExists.as('provider_linked'),
    })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.creatorProfileId, creatorProfileId),
        or(
          drizzleSql`${discogReleases.metadata} ->> 'spotifyId' = ${incoming.providerAlbumId}`,
          spotifyAlbumLinkExists,
          incoming.upc ? eq(discogReleases.upc, incoming.upc) : undefined,
          drizzleSql`regexp_replace(lower(${discogReleases.title}), '[^a-z0-9]+', '', 'g') = ${incoming.normalizedTitle}`
        )
      )
    );
  return findExistingRelease(incoming, candidateReleases);
}
