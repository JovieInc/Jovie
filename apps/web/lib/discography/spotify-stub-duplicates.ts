/**
 * Archive stub copies of a Spotify album the Library already holds
 * (JOV-18073).
 *
 * Re-imports between March and April 2026 created extra rows for one Spotify
 * album: no release date, no UPC, the same album link, and only recordings the
 * imported release already carries. Tim White's Library showed 28 such copies
 * of two EPs. The import now matches by album link, so no new copies appear;
 * this archives the old ones when the album is imported again. Archiving is the
 * Library's reversible lifecycle action, and each copy's slug redirects to the
 * release that stays. A row with its own date, UPC or recording is never
 * touched.
 */

import 'server-only';

import { and, eq, inArray, isNull, like, ne } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  discogReleases,
  discogReleaseTracks,
  providerLinks,
} from '@/lib/db/schema/content';
import { archiveRelease } from '@/lib/releases/release-lifecycle.server';
import { createSlugRedirect } from './slug';

const SPOTIFY_ALBUM_ID = /^[A-Za-z0-9]{22}$/;

export async function archiveSpotifyStubDuplicates(
  creatorProfileId: string,
  keepReleaseId: string,
  providerAlbumId: string
): Promise<string[]> {
  if (!SPOTIFY_ALBUM_ID.test(providerAlbumId)) return [];

  const rows = await db
    .select({ id: discogReleases.id, slug: discogReleases.slug })
    .from(discogReleases)
    .innerJoin(providerLinks, eq(providerLinks.releaseId, discogReleases.id))
    .where(
      and(
        eq(discogReleases.creatorProfileId, creatorProfileId),
        ne(discogReleases.id, keepReleaseId),
        isNull(discogReleases.deletedAt),
        isNull(discogReleases.releaseDate),
        isNull(discogReleases.upc),
        eq(providerLinks.providerId, 'spotify'),
        eq(providerLinks.ownerType, 'release'),
        like(providerLinks.url, `%/album/${providerAlbumId}%`)
      )
    );
  const stubs = [...new Map(rows.map(row => [row.id, row])).values()];
  if (stubs.length === 0) return [];

  const tracks = await db
    .select({
      releaseId: discogReleaseTracks.releaseId,
      recordingId: discogReleaseTracks.recordingId,
    })
    .from(discogReleaseTracks)
    .where(
      inArray(discogReleaseTracks.releaseId, [
        keepReleaseId,
        ...stubs.map(stub => stub.id),
      ])
    );
  const kept = new Set(
    tracks
      .filter(track => track.releaseId === keepReleaseId)
      .map(track => track.recordingId)
  );
  if (kept.size === 0) return [];

  const archived: string[] = [];
  for (const stub of stubs) {
    const own = tracks.filter(track => track.releaseId === stub.id);
    if (own.some(track => !kept.has(track.recordingId))) continue;
    await archiveRelease({ releaseId: stub.id, creatorProfileId });
    await createSlugRedirect({
      creatorProfileId,
      oldSlug: stub.slug,
      contentType: 'release',
      contentId: keepReleaseId,
    });
    archived.push(stub.id);
  }
  return archived;
}
