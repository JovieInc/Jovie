import 'server-only';

import { createHash } from 'node:crypto';
import { and, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import {
  faceReviewInput,
  faceReviewRecordsKey,
  readFaceReview,
} from './face-review';
import { requireOwnedReleaseProfile } from './owned-profile';

function activeRelease(profileId: string, releaseId: string) {
  return and(
    eq(discogReleases.id, releaseId),
    eq(discogReleases.creatorProfileId, profileId),
    isNull(discogReleases.deletedAt)
  );
}

function artworkFingerprint(artworkUrl: string) {
  return createHash('sha256').update(artworkUrl).digest('hex');
}

export async function loadReleaseFaceReview(
  profileId: string,
  releaseId: string
) {
  const [release] = await db
    .select({
      title: discogReleases.title,
      artworkUrl: discogReleases.artworkUrl,
      review: drizzleSql<unknown>`${discogReleases.metadata} -> ${faceReviewRecordsKey}::text`,
    })
    .from(discogReleases)
    .where(activeRelease(profileId, releaseId))
    .limit(1);

  if (!release) return null;

  const artworkKey = release.artworkUrl
    ? artworkFingerprint(release.artworkUrl)
    : null;

  return {
    title: release.title,
    artworkUrl: release.artworkUrl,
    artworkKey,
    faces: artworkKey ? readFaceReview(release.review, artworkKey) : [],
  };
}

export async function saveReleaseFaceReview(
  profileId: string,
  releaseId: string,
  review: unknown
) {
  const input = faceReviewInput.safeParse(review);
  if (!input.success) return 'invalid';

  await requireOwnedReleaseProfile(profileId);
  const release = await loadReleaseFaceReview(profileId, releaseId);
  if (!release?.artworkUrl || release.artworkKey !== input.data.artworkKey) {
    return 'artwork-changed';
  }

  const { faceNumber, status, artworkKey } = input.data;
  const metadata = drizzleSql`coalesce(${discogReleases.metadata}, '{}'::jsonb)`;
  const currentReview = drizzleSql`(${metadata} -> ${faceReviewRecordsKey}::text)`;
  const existingFaces = drizzleSql`case
    when ${currentReview} ->> 'artworkKey' = ${artworkKey}
      and jsonb_typeof(${currentReview} -> 'faces') = 'object'
    then ${currentReview} -> 'faces'
    else '{}'::jsonb
  end`;
  const savedFace = JSON.stringify({
    [faceNumber]: { status, recordedAt: new Date().toISOString() },
  });

  // Patch the live row so concurrent edits to other face numbers and metadata
  // survive. The artwork predicate rejects forms submitted after replacement.
  const updated = await db
    .update(discogReleases)
    .set({
      metadata: drizzleSql`jsonb_set(
        ${metadata},
        array[${faceReviewRecordsKey}::text],
        jsonb_build_object('artworkKey', ${artworkKey}::text, 'faces', (${existingFaces}) || ${savedFace}::jsonb)
      )`,
    })
    .where(
      and(
        activeRelease(profileId, releaseId),
        eq(discogReleases.artworkUrl, release.artworkUrl)
      )
    )
    .returning({ id: discogReleases.id });

  return updated.length ? 'saved' : 'artwork-changed';
}
