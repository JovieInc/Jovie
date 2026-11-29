import type { MediaCanvasItem } from '@/components/organisms/media-canvas/MediaCanvasViewer';
import { getLibraryItemKind, type LibraryReleaseAsset } from './library-data';
import { isLibraryTakeAsset } from './library-take-assets';

export type LibraryViewerMediaKind = MediaCanvasItem['kind'];

/**
 * Hosts whose links are player pages, not media files. A `<video>` element
 * cannot play them, so they never reach the canvas viewer.
 */
const PLAYER_PAGE_HOST =
  /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com)$/i;

/** An absolute http(s) URL or a same-origin root path; anything else is null. */
function viewableUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? trimmed
      : null;
  } catch {
    return null;
  }
}

function directVideoUrl(value: string | null | undefined): string | null {
  const url = viewableUrl(value);
  if (!url || url.startsWith('/')) return url;
  return PLAYER_PAGE_HOST.test(new URL(url).hostname) ? null : url;
}

/**
 * The media one Work item can open full-canvas: its artwork or product
 * image, then its direct video file (a release canvas or a studio take).
 * YouTube items carry only a player link and a hosted thumbnail, so they
 * open on YouTube instead and contribute nothing here.
 */
export function libraryAssetViewerMedia(
  asset: LibraryReleaseAsset
): MediaCanvasItem[] {
  if (asset.source?.provider === 'youtube') return [];
  const kind = getLibraryItemKind(asset);
  if (kind === 'document') return [];

  const items: MediaCanvasItem[] = [];
  const imageUrl = viewableUrl(asset.artworkUrl);
  if (imageUrl) {
    items.push({
      kind: 'image',
      src: imageUrl,
      alt:
        kind === 'merch'
          ? `Product image for ${asset.title}`
          : `Artwork for ${asset.title}`,
      label: asset.title,
    });
  }

  const videoUrl = directVideoUrl(asset.videoUrl);
  if (videoUrl) {
    items.push({
      kind: 'video',
      src: videoUrl,
      ...(imageUrl ? { poster: imageUrl } : {}),
      alt: isLibraryTakeAsset(asset)
        ? `Recording of ${asset.title}`
        : `Canvas video for ${asset.title}`,
      label: asset.title,
    });
  }

  return items;
}

/**
 * Viewer items for a set of Work items, in their on-screen order. The same
 * file shared by several items (stacked versions reuse artwork) appears
 * once, because the viewer keys its filmstrip by `src`.
 */
export function buildLibraryMediaViewerItems(
  assets: readonly LibraryReleaseAsset[]
): MediaCanvasItem[] {
  const seen = new Set<string>();
  const items: MediaCanvasItem[] = [];
  for (const asset of assets) {
    for (const item of libraryAssetViewerMedia(asset)) {
      if (seen.has(item.src)) continue;
      seen.add(item.src);
      items.push(item);
    }
  }
  return items;
}

/** The item a trigger on `asset` opens: the requested kind, else its first. */
export function libraryAssetViewerTarget(
  asset: LibraryReleaseAsset,
  kind?: LibraryViewerMediaKind
): MediaCanvasItem | null {
  const media = libraryAssetViewerMedia(asset);
  return (kind ? media.find(item => item.kind === kind) : media[0]) ?? null;
}
