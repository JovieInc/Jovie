import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { BASE_URL } from '@/constants/app';
import { publicReleaseBlocker } from '@/lib/profile/public-release-eligibility.shared';

// Work media can have a file or video URL without a Jovie page.
export function hasItemPage(kind: LibraryReleaseAsset['itemKind']) {
  return kind === undefined || kind === 'release' || kind === 'merch';
}

type ReleaseItem = Pick<
  LibraryReleaseAsset,
  'id' | 'smartLinkPath' | 'share' | 'status' | 'profileVisibility' | 'itemKind'
> &
  Partial<
    Pick<
      LibraryReleaseAsset,
      | 'approvalStatus'
      | 'releaseDate'
      | 'revealDate'
      | 'providerCount'
      | 'artworkUrl'
      | 'lifecycleStatus'
    >
  >;

// JOV-16992, canon/PRODUCT.md#item-addresses. Only trusted, same-origin release and track paths may receive a credential.
export function resolveItemLink(path: string | undefined, key?: string | null) {
  if (!path || !/^\/[a-z0-9_.-]+\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)?$/i.test(path))
    return null;
  const parts = path.split('/');
  if (
    ['app', 'a', 'p', 'api', 'drop', 'r'].includes(parts[1]) ||
    parts.some(part => part === '.' || part === '..')
  )
    return null;
  const url = new URL(path, BASE_URL);
  const plain = url.href;
  if (key) url.searchParams.set('key', key);
  return { plain, copy: url.href };
}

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
