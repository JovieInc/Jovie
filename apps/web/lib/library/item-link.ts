import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { BASE_URL } from '@/constants/app';
import { publicReleaseBlocker } from '@/lib/profile/public-release-eligibility.shared';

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

export function merchItemPath(handle: string, assetId: string) {
  const id = assetId.replace(/^merch-/, '');
  const artist = handle.trim().toLowerCase();
  if (
    !/^[a-z0-9_.-]+$/.test(artist) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
  )
    return null;
  const path = '/' + artist + '/merch/' + id;
  return resolveItemLink(path) ? path : null;
}

/** The claim step of a Jovie link (`/l/{code}`). */
export function jovieLinkClaimPath(code: string) {
  return `/l/${code}/claim`;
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
