import { sql as drizzleSql } from 'drizzle-orm';
import { z } from 'zod';
import {
  invalidateReleaseCaches,
  invalidateSmartLinkContentCache,
} from '@/lib/cache/releases';
import { kickQueue } from '@/lib/cron/kick-queue';
import { db } from '@/lib/db';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import { IngestionRetryLaterError } from '@/lib/ingestion/jobs/open-retry-job';
import { prepareCatalogDiscovery } from './discovery';
import { getReleaseById } from './queries';

const schema = z.object({
  releaseId: z.string().uuid(),
  creatorProfileId: z.string().uuid(),
  storefront: z.string().regex(/^[a-z]{2}$/),
});

// One durable slot per release. Restarting the import never resets a lease,
// backoff or completed check. A later refill can reuse a terminal slot.
export async function queueDiscovery(
  releaseId: string,
  creatorProfileId: string,
  storefront: string,
  refill = false
) {
  const payload = { releaseId, creatorProfileId, storefront };
  const now = new Date();
  await db
    .insert(ingestionJobs)
    .values({
      jobType: 'release_discovery',
      dedupKey: 'release_discovery:' + releaseId,
      payload,
      maxAttempts: 8,
    })
    .onConflictDoUpdate({
      target: ingestionJobs.dedupKey,
      targetWhere: drizzleSql`dedup_key IS NOT NULL`,
      set: {
        status: 'pending',
        attempts: 0,
        runAt: now,
        nextRunAt: null,
        error: null,
        updatedAt: now,
        payload,
      },
      setWhere: drizzleSql`${ingestionJobs.status} IN ('failed','succeeded') AND (${refill} OR ${ingestionJobs.status}='failed')`,
    });
}

export async function processDiscoveryJob(payload: unknown) {
  const { releaseId, creatorProfileId, storefront } = schema.parse(payload);
  const release = await getReleaseById(releaseId);
  if (
    !release ||
    release.deletedAt ||
    release.creatorProfileId !== creatorProfileId
  )
    return;
  const [run] = await prepareCatalogDiscovery([release], storefront);
  const result = await run().catch(() => {
    throw new IngestionRetryLaterError('Release discovery deferred');
  });
  if (result.errors.some(message => message.includes('lookup failed')))
    throw new IngestionRetryLaterError('Recording discovery deferred');
  // Store verified absence too. Preserve concurrent edits to other metadata.
  const updated = await db.execute(drizzleSql`
 UPDATE discog_releases r SET metadata=coalesce(r.metadata,'{}'::jsonb) ||
 jsonb_build_object('discoveryCheckedAt',${new Date().toISOString()}::text)
 FROM creator_profiles cp
 WHERE r.id=${releaseId} AND cp.id=r.creator_profile_id AND cp.id=${creatorProfileId}
 RETURNING cp.user_id`);
  const user = updated.rows[0]?.user_id;
  if (typeof user === 'string') invalidateReleaseCaches(user, creatorProfileId);
  else invalidateSmartLinkContentCache(creatorProfileId);
  return result;
}

// Queue all pages before the first starts writing. Snapshot IDs,
// not offsets: reordering the artist catalog cannot skip an album.
export async function queueCatalogPages(
  creatorProfileId: string,
  spotifyArtistId: string,
  market: string,
  ids: string[],
  size: number
) {
  const jobs = [];
  for (let start = 0; start < ids.length; start += size) {
    const batchIds = ids.slice(start, start + size);
    jobs.push({
      jobType: 'spotify_catalog_page',
      // Give the inline page a head start, then recover any interrupted writes.
      runAt: new Date(Date.now() + (start === 0 ? 15 * 60_000 : 0)),
      payload: { creatorProfileId, spotifyArtistId, market, batchIds },
      dedupKey: [
        'spotify_catalog_page',
        creatorProfileId,
        spotifyArtistId,
        ...batchIds,
      ].join(':'),
      maxAttempts: 8,
    });
  }
  await db
    .insert(ingestionJobs)
    .values(jobs)
    .onConflictDoUpdate({
      target: ingestionJobs.dedupKey,
      targetWhere: drizzleSql`dedup_key is not null`,
      set: { status: 'pending', attempts: 0, error: null, runAt: new Date() },
      setWhere: drizzleSql`${ingestionJobs.status}='failed'`,
    });
  kickQueue('ingestion');
}
