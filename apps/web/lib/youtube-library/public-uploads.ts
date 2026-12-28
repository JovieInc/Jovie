import 'server-only';

import { and, sql as drizzleSql, eq, notExists } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { removeYouTubeData } from '@/lib/db/remove-youtube-data';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import { socialLinks } from '@/lib/db/schema/links';
import { youtubeVideos } from '@/lib/db/schema/youtube-library';
import {
  hasYouTubeDataApiKey,
  parseYouTubeChannelInput,
  readPublicUploadPage,
} from '@/lib/youtube/resolve-channel';
import { STAGED_PUBLIC_UPLOAD } from './public-upload-state';
import { drizzleYouTubeLibraryRepository } from './repository';
import { buildVideoUpsertRow } from './sync';

const DAY_MS = 86_400_000;
const JOB = 'youtube_uploads_page';
const pageSchema = z.object({
  creatorProfileId: z.string().uuid(),
  linkId: z.string().uuid(),
  channelId: z.string().regex(/^UC[\w-]{22}$/),
  window: z.number().int().nonnegative(),
  pageToken: z.string().min(1).max(1024).optional(),
  uploadsPlaylistId: z.string().min(1).max(128).optional(),
});
type Page = z.infer<typeof pageSchema>;

function provenChannel() {
  return and(
    eq(socialLinks.platform, 'youtube'),
    eq(socialLinks.isActive, true),
    eq(socialLinks.state, 'active'),
    eq(socialLinks.verificationStatus, 'verified'),
    drizzleSql`${socialLinks.evidence}->'sources' @> '["artist_discovery_musicbrainz","artist_discovery_wikidata"]'::jsonb`,
    drizzleSql`${socialLinks.url} ~ '^https://(www[.])?youtube[.]com/channel/UC[A-Za-z0-9_-]{22}/?$'`
  );
}

async function stillProven(page: Page) {
  const [link] = await db
    .select({ url: socialLinks.url })
    .from(socialLinks)
    .where(
      and(
        provenChannel(),
        eq(socialLinks.id, page.linkId),
        eq(socialLinks.creatorProfileId, page.creatorProfileId),
        drizzleSql`${socialLinks.evidence}->'signals' @> ${JSON.stringify([`youtube:channel:${page.channelId}`])}::jsonb`
      )
    )
    .limit(1);
  const ref = link && parseYouTubeChannelInput(link.url);
  return ref?.kind === 'id' && ref.value === page.channelId;
}

async function enqueuePages(pages: Page[]) {
  if (!pages.length) return 0;
  const result = await db
    .insert(ingestionJobs)
    .values(
      pages.map(payload => ({
        jobType: JOB,
        payload,
        priority: 10,
        dedupKey: [
          JOB,
          payload.window,
          payload.linkId,
          payload.pageToken ?? '',
        ].join(':'),
      }))
    )
    .onConflictDoNothing()
    .returning({ id: ingestionJobs.id });
  return result.length;
}

export async function refreshPublicUploads(now = new Date()) {
  const cutoff = new Date(now.getTime() - 28 * DAY_MS);
  await db.execute(drizzleSql`
    WITH expired_cursors AS (
      UPDATE ${ingestionJobs}
      SET payload = payload - 'uploadsPlaylistId' - 'pageToken', dedup_key = NULL
      WHERE job_type = ${JOB} AND dedup_key IS NOT NULL
        AND created_at <= ${cutoff.toISOString()}::timestamp
    )
    DELETE FROM ${youtubeVideos}
    WHERE ${youtubeVideos.privacyStatus} = ${STAGED_PUBLIC_UPLOAD}
      AND ${youtubeVideos.lastSyncedAt} <= ${cutoff.toISOString()}::timestamp
  `);
  if (!hasYouTubeDataApiKey()) return 0;
  const window = Math.floor(now.getTime() / (7 * DAY_MS));
  const prefix = `${JOB}:${window}:`;
  const links = await db
    .select({
      linkId: socialLinks.id,
      creatorProfileId: socialLinks.creatorProfileId,
      url: socialLinks.url,
    })
    .from(socialLinks)
    .where(
      and(
        provenChannel(),
        notExists(
          db
            .select({ id: ingestionJobs.id })
            .from(ingestionJobs)
            .where(
              eq(
                ingestionJobs.dedupKey,
                drizzleSql`${prefix} || ${socialLinks.id}::text || ':'`
              )
            )
        )
      )
    )
    .orderBy(socialLinks.id)
    .limit(20);
  return enqueuePages(
    links.flatMap(({ linkId, creatorProfileId, url }) => {
      const ref = parseYouTubeChannelInput(url);
      return ref?.kind === 'id'
        ? [{ linkId, creatorProfileId, channelId: ref.value, window }]
        : [];
    })
  );
}

export async function processPublicUploadPage(payload: unknown) {
  if (!hasYouTubeDataApiKey()) return { skipped: true };
  const page = pageSchema.parse(payload);
  const now = new Date();
  if (now.getTime() >= (page.window + 2) * 7 * DAY_MS) return { skipped: true };
  if (!(await stillProven(page))) return { skipped: true };
  const { videos, nextPageToken, uploadsPlaylistId } =
    await readPublicUploadPage(
      page.channelId,
      page.pageToken,
      page.uploadsPlaylistId
    ).catch(() => {
      throw new Error('YouTube uploads page unavailable');
    });
  if (!(await stillProven(page))) return { skipped: true };
  const rows = videos.map(video => ({
    ...buildVideoUpsertRow(video, page.creatorProfileId, now),
    privacyStatus: STAGED_PUBLIC_UPLOAD,
  }));
  const { size: imported } =
    await drizzleYouTubeLibraryRepository.upsertVideos(rows);
  // The artist may have unlinked the channel while this page was being saved.
  // Unlinking deletes what it can see, so a late save deletes itself.
  if (!(await stillProven(page))) {
    await removeYouTubeData(db, page.creatorProfileId, [page.channelId]);
    return { skipped: true };
  }
  if (nextPageToken && nextPageToken !== page.pageToken) {
    await enqueuePages([
      { ...page, pageToken: nextPageToken, uploadsPlaylistId },
    ]);
  }
  return { imported };
}
