import { requestLibraryAssetShareMutation } from './asset-share/share-mutation';
import { resolveItemLink } from './item-path';

// Marketing first-load clients copy a path through release-actions. Keep this
// file off item-link so artist midnight eligibility stays out of that ratchet.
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
