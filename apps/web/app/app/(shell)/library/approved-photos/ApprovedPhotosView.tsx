import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getCachedAuth } from '@/lib/auth/cached';
import { activePhotoOwner } from '@/lib/mobile/photos/approved-read';
import { signedPhotoLink } from '@/lib/mobile/photos/media-link';
import { listApprovedPhotos } from '@/lib/mobile/photos/store';
import { ApprovedPhotoGrid } from './ApprovedPhotoGrid';

export async function ApprovedPhotosView({
  cursor,
}: {
  readonly cursor?: string | string[] | undefined;
}) {
  const { userId } = await getCachedAuth();
  if (!userId) notFound();
  const owner = await activePhotoOwner(userId);
  if (!owner) notFound();

  const pageCursor = z.uuid().optional().safeParse(cursor);
  if (!pageCursor.success) notFound();
  const { photos, addedToday, nextCursor } = await listApprovedPhotos(
    owner,
    pageCursor.data
  );

  return (
    <ApprovedPhotoGrid
      addedToday={addedToday}
      nextCursor={nextCursor}
      photos={photos.map(photo => ({
        assetId: photo.assetId,
        capturedAt: photo.capturedAt,
        editedUrl: signedPhotoLink(owner.profileId, photo.versionId).url,
        originalUrl: photo.originalVersionId
          ? signedPhotoLink(owner.profileId, photo.originalVersionId).url
          : null,
      }))}
    />
  );
}
