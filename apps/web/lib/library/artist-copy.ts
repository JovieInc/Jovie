import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { requestLibraryAssetShareMutation } from './asset-share/client-mutations';
import { releaseItemLink, resolveItemLink } from './item-link';
import { resolvePrimaryShareTarget } from './share-targets';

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

export async function requestReleaseCopy(input: {
  profileId: string;
  releaseId: string;
  title: string;
  path: string;
}) {
  const { profileId, releaseId, title, path } = input;
  const share = await requestLibraryAssetShareMutation(
    '/api/library/asset-share',
    'POST',
    {
      profileId,
      assetId: releaseId,
      itemKind: 'release',
      title,
      smartLinkPath: path.split('/').slice(0, 3).join('/'),
    }
  );
  if (
    share.assetId !== releaseId ||
    (!share.openToEveryone && (share.tokenRevokedAt || !share.accessToken))
  )
    throw new Error('Access unavailable');
  const link = resolveItemLink(
    path,
    share.openToEveryone ? null : share.accessToken
  );
  if (!link) throw new Error('Invalid release path');
  return link.copy;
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
