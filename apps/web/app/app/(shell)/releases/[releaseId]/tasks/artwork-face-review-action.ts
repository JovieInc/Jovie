'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireProfileId } from '@/app/app/(shell)/dashboard/requireProfileId';
import { buildReleaseTasksRoute } from '@/constants/routes';
import { mergeOwnedArtworkMetadata } from '@/lib/chat/release-writes';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import {
  artworkFaceReviewInput,
  artworkFaceReviewKey,
} from '@/lib/services/canvas/artwork-face-review';

export async function saveArtworkFaceReview(releaseId: string, input: unknown) {
  const parsed = artworkFaceReviewInput.safeParse(input);
  if (!z.string().uuid().safeParse(releaseId).success || !parsed.success) {
    return { error: 'Describe each face before saving the review.' } as const;
  }

  const [profileId, entitlements] = await Promise.all([
    requireProfileId(),
    getCurrentUserEntitlements(),
  ]);
  if (!entitlements.canAccessTasksWorkspace) {
    return { error: 'Your plan does not include release tasks.' } as const;
  }

  const review = { ...parsed.data, reviewedAt: new Date().toISOString() };
  const updated = await mergeOwnedArtworkMetadata({
    releaseId,
    creatorProfileId: profileId,
    artworkUrl: review.artworkUrl,
    patch: { [artworkFaceReviewKey]: review },
  });

  if (!updated) {
    return {
      error: 'Refresh the release and review the current artwork.',
    } as const;
  }
  revalidatePath(buildReleaseTasksRoute(releaseId));
  return { review } as const;
}
