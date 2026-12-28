import { sql as drizzleSql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { IngestionRetryLaterError } from './open-retry-job';
export async function processCatalogPage(payload: unknown) {
  const { creatorProfileId, spotifyArtistId, market, batchIds } = z
    .object({
      creatorProfileId: z.string().uuid(),
      spotifyArtistId: z.string(),
      market: z.string(),
      batchIds: z.array(z.string()).max(20),
    })
    .parse(payload);
  const { getSpotifyArtistIdForProfile, importReleasesFromSpotify } =
    await import('@/lib/discography/spotify-import');
  if (
    (await getSpotifyArtistIdForProfile(creatorProfileId)) !== spotifyArtistId
  )
    return;
  const completed = await db.execute(drizzleSql`
    SELECT r.metadata->>'spotifyId' AS album FROM discog_releases r
    JOIN ingestion_jobs j ON j.dedup_key='release_discovery:' || r.id::text
    WHERE r.creator_profile_id=${creatorProfileId} AND r.deleted_at IS NULL
  `);
  const done = new Set(completed.rows.map(row => row.album));
  const remaining = batchIds.filter(id => !done.has(id));
  if (!remaining.length) return;
  const result = await importReleasesFromSpotify(
    creatorProfileId,
    spotifyArtistId,
    { market, batchIds: remaining }
  );
  if (
    result.failed ||
    result.inFlightAlbums ||
    (!result.success && !result.sharedAlbums)
  )
    throw new IngestionRetryLaterError('Catalog page incomplete');
}
