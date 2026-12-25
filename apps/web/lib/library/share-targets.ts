/** Campaign destinations are always plain. Only artist Copy can include a key. */
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { isLibraryTakeAsset } from '@/app/app/(shell)/library/library-take-assets';
import { merchItemPath, releaseItemLink, resolveItemLink } from './item-link';

export type ShareTargetKind = 'smart_link' | 'share_page' | 'artwork' | 'video';

export interface ShareTarget {
  readonly kind: ShareTargetKind;
  readonly label: string;
  readonly url: string;
  /** Jovie page whose visits read `utm_*`; offer the placement picker. */
  readonly trackable: boolean;
}

type ShareTargetAsset = Pick<
  LibraryReleaseAsset,
  | 'id'
  | 'itemKind'
  | 'status'
  | 'smartLinkPath'
  | 'profileVisibility'
  | 'share'
  | 'artworkUrl'
  | 'videoUrl'
>;

function absoluteHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function isReleaseLike(asset: ShareTargetAsset): boolean {
  return asset.itemKind === undefined || asset.itemKind === 'release';
}

export function resolveSmartLinkUrl(asset: ShareTargetAsset): string | null {
  return releaseItemLink(asset)?.plain ?? null;
}

/**
 * The shareable targets for one row, most useful first. Private studio takes
 * share nothing from here; their only exit is the take's own share drop.
 */
export function resolveShareTargets(
  asset: ShareTargetAsset
): readonly ShareTarget[] {
  if (isLibraryTakeAsset(asset)) return [];

  const targets: ShareTarget[] = [];
  const smartLinkUrl = resolveSmartLinkUrl(asset);
  if (smartLinkUrl) {
    targets.push({
      kind: 'smart_link',
      label: 'Smart Link',
      url: smartLinkUrl,
      trackable: true,
    });
  }

  const share = asset.share;
  const shareUrl = share?.tokenRevokedAt ? null : share?.shareUrl;
  if (
    asset.itemKind === 'merch' &&
    shareUrl &&
    share &&
    share.assetId === asset.id
  ) {
    const handle = absoluteHttpUrl(shareUrl)
      ? new URL(shareUrl).pathname.split('/')[1]
      : '';
    const path = merchItemPath(handle, asset.id);
    const isPublic = share.openToEveryone === true;
    const link =
      path && resolveItemLink(path, isPublic ? null : share.accessToken);
    if (link && link.plain === shareUrl && (isPublic || share.accessToken)) {
      targets.push({
        kind: 'share_page',
        label: isPublic ? 'Share Page' : 'Private Link',
        url: link.copy,
        trackable: isPublic,
      });
    }
  }
  if (
    asset.itemKind !== 'merch' &&
    !isReleaseLike(asset) &&
    share &&
    shareUrl &&
    shareUrl !== smartLinkUrl
  ) {
    const isPublic = share.visibility === 'public';
    targets.push({
      kind: 'share_page',
      label: isPublic ? 'Share Page' : 'Private Link',
      url: shareUrl,
      trackable: isPublic,
    });
  }

  const artworkUrl = absoluteHttpUrl(asset.artworkUrl);
  if (artworkUrl) {
    targets.push({
      kind: 'artwork',
      label: isReleaseLike(asset) ? 'Album Art' : 'Artwork',
      url: artworkUrl,
      trackable: false,
    });
  }

  const videoUrl = absoluteHttpUrl(asset.videoUrl);
  if (videoUrl) {
    targets.push({
      kind: 'video',
      label: 'Video',
      url: videoUrl,
      trackable: false,
    });
  }

  return targets;
}

/** The one link a row's copy button copies: the work's live address. */
export function resolvePrimaryShareTarget(
  asset: ShareTargetAsset
): ShareTarget | null {
  if (isReleaseLike(asset)) {
    const url = releaseItemLink(asset)?.copy;
    return url
      ? { kind: 'smart_link', label: 'Smart Link', url, trackable: false }
      : null;
  }
  return (
    resolveShareTargets(asset).find(
      target => target.kind === 'smart_link' || target.kind === 'share_page'
    ) ?? null
  );
}
