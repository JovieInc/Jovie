import 'server-only';
import { and, eq } from 'drizzle-orm';
import { getCreatorPlan } from '@/app/[username]/[slug]/_lib/data';
import { db } from '@/lib/db';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
  discogTracks,
} from '@/lib/db/schema/content';
import { readPublicCreatorVisibilityByUsername } from '@/lib/profile/public-creator-visibility.server';
import { publicReleaseEligibilitySqlPredicate } from '@/lib/profile/public-release-eligibility';
import type { LibraryAssetSharePublicView } from './asset-share';

export async function releaseIsOpen(
  view: Pick<LibraryAssetSharePublicView, 'artistHandle' | 'assetId'>
) {
  const creator = await readPublicCreatorVisibilityByUsername(
    view.artistHandle
  );
  if (!creator) return false;
  const [row] = await db
    .select({ id: discogReleases.id })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.creatorProfileId, creator.id),
        eq(discogReleases.id, view.assetId),
        publicReleaseEligibilitySqlPredicate()
      )
    )
    .limit(1);
  return Boolean(row);
}

export async function privateTrackView(
  view: LibraryAssetSharePublicView,
  slug: string
) {
  const [parent] = await db
    .select({
      creatorProfileId: discogReleases.creatorProfileId,
      releaseDate: discogReleases.releaseDate,
    })
    .from(discogReleases)
    .where(eq(discogReleases.id, view.assetId))
    .limit(1);
  if (!parent) return null;
  if (parent.releaseDate && new Date(parent.releaseDate) > new Date()) {
    const plan = await getCreatorPlan(parent.creatorProfileId);
    if (!plan.canAccessFutureReleases) return null;
  }
  const [current] = await db
    .select({
      title: discogReleaseTracks.title,
      recordingTitle: discogRecordings.title,
      previewUrl: discogRecordings.previewUrl,
    })
    .from(discogReleaseTracks)
    .innerJoin(
      discogRecordings,
      eq(discogRecordings.id, discogReleaseTracks.recordingId)
    )
    .where(
      and(
        eq(discogReleaseTracks.releaseId, view.assetId),
        eq(discogReleaseTracks.slug, slug)
      )
    )
    .limit(1);
  const track = current
    ? {
        title: current.title ?? current.recordingTitle,
        previewUrl: current.previewUrl,
      }
    : (
        await db
          .select({
            title: discogTracks.title,
            previewUrl: discogTracks.previewUrl,
          })
          .from(discogTracks)
          .where(
            and(
              eq(discogTracks.releaseId, view.assetId),
              eq(discogTracks.slug, slug)
            )
          )
          .limit(1)
      )[0];
  if (!track?.title) return null;
  return {
    ...view,
    title: track.title,
    previewUrl: track.previewUrl?.startsWith('https://')
      ? track.previewUrl
      : null,
  };
}
