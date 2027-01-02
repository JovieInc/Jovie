import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { releaseItemLink, resolveItemLink } from './item-link';
import { requestReleaseCopy } from './request-release-copy';
import { resolvePrimaryShareTarget } from './share-targets';

export { requestReleaseCopy } from './request-release-copy';

/** A first copy can precede opening the inspector. Ensure only on demand. */
export async function artistCopyUrl(asset: LibraryReleaseAsset) {
  const ready = resolvePrimaryShareTarget(asset)?.url;
  if (ready) return ready;
  if (!asset.profileId || !releaseItemLink(asset))
    throw new Error('Link unavailable');
  return requestReleaseCopy({
    profileId: asset.profileId,
    releaseId: asset.id,
    title: asset.title,
    path: asset.smartLinkPath,
  });
}

export async function copyTrackLink(track: {
  profileId?: string;
  releaseId?: string;
  title: string;
  smartLinkPath: string;
}) {
  const url =
    track.profileId && track.releaseId
      ? await requestReleaseCopy({
          profileId: track.profileId,
          releaseId: track.releaseId,
          title: track.title,
          path: track.smartLinkPath,
        })
      : resolveItemLink(track.smartLinkPath)?.plain;
  if (!url) throw new Error('Track unavailable');
  await navigator.clipboard.writeText(url);
}
