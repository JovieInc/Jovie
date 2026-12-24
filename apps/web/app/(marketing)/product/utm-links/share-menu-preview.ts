import { isValidElement } from 'react';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import type { LibraryEntityAction } from '@/app/app/(shell)/library/library-entity-actions';
import { buildShareAction } from '@/app/app/(shell)/library/library-share-action';
import { BASE_URL } from '@/constants/app';
import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';
import { DEMO_VIDEO_PUBLIC_PATH } from '@/lib/demo-video';

/**
 * The Share menu a release row opens in Work, for the shared demo release
 * (JOV-17951). Every label and icon comes from `buildShareAction`, the
 * builder the app's row menu uses, so the page shows the app's own menu and
 * cannot drift from it.
 */

/** Smart Link, then Instagram, then Story: the open path on the page. */
export const SHARE_MENU_PREVIEW_PATH = [
  'share:smart_link',
  'share:smart_link:platform:instagram',
  'share:smart_link:platform:instagram:instagram-story',
] as const;

/**
 * Rows the channel column shows: Copy Link and the first four channels, in
 * the app's order. The live column scrolls on through every channel.
 */
export const SHARE_MENU_PREVIEW_CHANNEL_ROWS = 5;

/**
 * A row icon as plain data, so the page can send the menu to the browser as
 * props instead of a second copy of its markup: a brand glyph by platform,
 * or a Lucide icon by name.
 */
export type ShareMenuPreviewIcon =
  | { readonly kind: 'social'; readonly platform: string }
  | { readonly kind: 'lucide'; readonly name: string };

export interface ShareMenuPreviewRow {
  readonly label: string;
  readonly icon: ShareMenuPreviewIcon;
  readonly hasChildren: boolean;
  readonly highlighted: boolean;
}

export interface ShareMenuPreviewColumn {
  /** The row that opened this column ("Share" for the first). */
  readonly label: string;
  readonly rows: readonly ShareMenuPreviewRow[];
  /** Rows above this column's top edge: it opens beside its parent row. */
  readonly offsetRows: number;
}

const noCopy = () => undefined;

/** The demo release as a Work row: released, public, art and video. */
export const SHARE_MENU_PREVIEW_ASSET: LibraryReleaseAsset = {
  id: `demo-${FEATURE_DEMO_RELEASE.slug}`,
  title: FEATURE_DEMO_RELEASE.title,
  artist: FEATURE_DEMO_RELEASE.artist,
  artworkUrl: new URL(FEATURE_DEMO_RELEASE.coverSrc, BASE_URL).toString(),
  previewUrl: null,
  videoUrl: new URL(DEMO_VIDEO_PUBLIC_PATH, BASE_URL).toString(),
  waveformSeed: 0,
  smartLinkPath: `/${FEATURE_DEMO_RELEASE.handle}/${FEATURE_DEMO_RELEASE.slug}`,
  releaseDate: null,
  releaseType: 'single',
  status: 'released',
  approvalStatus: 'approved',
  profileVisibility: 'visible',
  trackCount: 1,
  providerCount: 0,
  providers: [],
  hasLyrics: false,
  hasArtwork: true,
  hasVideoLinks: true,
  assetKinds: ['artwork', 'video'],
  genres: [],
  spotifyPopularity: null,
  targetPlaylistCount: 0,
  isExplicit: false,
  label: null,
  upc: null,
  distributor: null,
  totalDurationMs: null,
};

/** Names the icon a share action carries; throws on one it cannot name. */
export function describeShareMenuIcon(
  icon: LibraryEntityAction['icon']
): ShareMenuPreviewIcon {
  if (isValidElement<{ platform?: unknown }>(icon)) {
    const { platform } = icon.props;
    if (typeof platform === 'string') return { kind: 'social', platform };
  }
  const component = (isValidElement(icon) ? icon.type : icon) as {
    readonly displayName?: string;
  } | null;
  if (component?.displayName) {
    return { kind: 'lucide', name: component.displayName };
  }
  throw new Error('Share menu row has an icon the page cannot name.');
}

function toRow(
  action: LibraryEntityAction,
  openId: string
): ShareMenuPreviewRow {
  return {
    label: action.label,
    icon: describeShareMenuIcon(action.icon),
    hasChildren: Boolean(action.children?.length),
    highlighted: action.id === openId,
  };
}

/** The three open columns of the Share menu along the preview path. */
export function getShareMenuPreview(): readonly ShareMenuPreviewColumn[] {
  const share = buildShareAction({
    asset: SHARE_MENU_PREVIEW_ASSET,
    copyText: noCopy,
  });
  if (!share) throw new Error('The demo release has nothing to share.');

  const columns: ShareMenuPreviewColumn[] = [];
  let parent: LibraryEntityAction = share;
  let offsetRows = 0;
  for (const [depth, openId] of SHARE_MENU_PREVIEW_PATH.entries()) {
    const children = parent.children ?? [];
    const visible =
      depth === 1
        ? children.slice(0, SHARE_MENU_PREVIEW_CHANNEL_ROWS)
        : children;
    const openIndex = visible.findIndex(action => action.id === openId);
    const open = visible[openIndex];
    if (!open) throw new Error(`Share menu has no visible ${openId}.`);
    columns.push({
      label: parent.label,
      rows: visible.map(action => toRow(action, openId)),
      offsetRows,
    });
    offsetRows += openIndex;
    parent = open;
  }
  return columns;
}
