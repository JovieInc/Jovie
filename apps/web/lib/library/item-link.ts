import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { publicReleaseBlocker } from '@/lib/profile/public-release-eligibility.shared';
import { resolveItemLink } from './item-path';

export { merchItemPath, resolveItemLink } from './item-path';

type ReleaseItem = Pick<
  LibraryReleaseAsset,
  | 'visitorBlocker'
  | 'id'
  | 'smartLinkPath'
  | 'share'
  | 'status'
  | 'profileVisibility'
  | 'itemKind'
> &
  Partial<
    Pick<
      LibraryReleaseAsset,
      | 'approvalStatus'
      | 'releaseDate'
      | 'releaseTimeZone'
      | 'revealDate'
      | 'providerCount'
      | 'artworkUrl'
      | 'lifecycleStatus'
    >
  >;

export function releaseLinkBlocker(asset: ReleaseItem) {
  return publicReleaseBlocker(
    {
      ...asset,
      deletedAt: asset.lifecycleStatus === 'archived' ? 'archived' : null,
      approvalStatus: asset.approvalStatus ?? null,
      releaseDate: asset.releaseDate,
      artworkUrl: asset.artworkUrl,
      hasProviderLinks: Boolean(asset.providerCount),
    },
    new Date(),
    { requireProviderLinks: true }
  );
}

export function releaseItemLink(asset: ReleaseItem) {
  if (asset.visitorBlocker) return null;
  if (asset.itemKind && asset.itemKind !== 'release') return null;
  const blocker = releaseLinkBlocker(asset);
  const share = asset.share;
  const key =
    share && share.assetId === asset.id && !share.tokenRevokedAt
      ? share.accessToken
      : null;
  const link = resolveItemLink(asset.smartLinkPath, blocker ? key : null);
  if (!link) return null;
  return { ...link, blocker, copy: blocker && !key ? null : link.copy };
}
