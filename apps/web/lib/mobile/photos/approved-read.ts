import 'server-only';
import { z } from 'zod';
import type { approvedPhotoRead } from './contract';
import { signedPhotoLink } from './media-link';
import { listApprovedPhotos, type PhotoOwner } from './store';

export async function activePhotoOwner(
  userId: string
): Promise<PhotoOwner | null> {
  if (!z.uuid().safeParse(userId).success) return null;
  const { getSessionContext } = await import('@/lib/auth/session');
  const { profile } = await getSessionContext({
    clerkUserId: userId,
    requireUser: false,
  });
  return profile ? { userId, profileId: profile.id } : null;
}

export async function readApprovedPhotoPage(
  owner: PhotoOwner,
  { cursor, includeLinks }: z.infer<typeof approvedPhotoRead>
) {
  const page = await listApprovedPhotos(owner, cursor);
  return {
    ...page,
    photos: page.photos.map(
      ({ assetId, versionId, capturedAt, editSummary }) => ({
        assetId,
        versionId,
        capturedAt,
        editSummary,
        ...(includeLinks
          ? { link: signedPhotoLink(owner.profileId, versionId) }
          : {}),
      })
    ),
  };
}
