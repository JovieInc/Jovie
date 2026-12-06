/**
 * Share targets: the things a creator can share from one library row.
 *
 * A row shares what the read model actually carries for it, never an invented
 * slot: the release's smart link, its share page (public or private), its
 * artwork and its video. Jovie-hosted pages are `trackable`, so share menus can
 * offer the channel → placement UTM picker for them; a raw file URL is copied
 * as is, since UTM params on a CDN file attribute nothing.
 *
 * Every URL is the live address of the work, so a copied link always opens its
 * latest form.
 */

import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { isLibraryTakeAsset } from '@/app/app/(shell)/library/library-take-assets';
import { BASE_URL } from '@/constants/app';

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

/**
 * Public smart link for a released release; null otherwise. A release hidden
 * from the profile offers none. The share drop's own private setting governs
 * its token page, not the smart link, so that page is offered beside it.
 */
export function resolveSmartLinkUrl(asset: ShareTargetAsset): string | null {
  if (!isReleaseLike(asset) || asset.status !== 'released') return null;
  if (asset.profileVisibility === 'hidden') return null;
  const path = asset.smartLinkPath;
  if (!path?.startsWith('/') || path.startsWith('/app')) return null;
  return new URL(path, BASE_URL).toString();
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
  if (share && shareUrl && shareUrl !== smartLinkUrl) {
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
  return (
    resolveShareTargets(asset).find(
      target => target.kind === 'smart_link' || target.kind === 'share_page'
    ) ?? null
  );
}
