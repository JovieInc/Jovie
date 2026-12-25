/**
 * Share submenu for a library row: the assets the row actually has, each in its
 * latest form. Jovie pages open the channel → placement UTM picker; files copy
 * their own URL. Targets come from `resolveShareTargets`, placements from the
 * one UTM preset library.
 */

import {
  Copy,
  ImageIcon,
  Link2,
  type LucideIcon,
  RotateCw,
  Share2,
  Video,
} from 'lucide-react';
import { createElement, type ReactNode } from 'react';
import { artistCopyUrl } from '@/lib/library/artist-copy';
import { releaseItemLink } from '@/lib/library/item-link';
import {
  resolveShareTargets,
  type ShareTarget,
} from '@/lib/library/share-targets';
import {
  buildPlacementUrl,
  getUTMPlacementTree,
  type UTMChannel,
} from '@/lib/utm/placement-tree';
import { resolvePresetIcon } from '@/lib/utm/share-menu-items';
import type { LibraryReleaseAsset } from './library-data';
import type {
  LibraryEntityAction,
  LibraryEntityActionId,
} from './library-entity-actions';

/** Copies a value; `label` names it in the confirmation toast. */
type ShareCopyText = (value: string, label?: string) => void | Promise<void>;

function channelIcon(channel: UTMChannel): ReactNode {
  const firstPreset = channel.placements.at(0)?.preset;
  return firstPreset ? resolvePresetIcon(firstPreset) : createElement(Link2);
}

function shareLeaf(
  id: LibraryEntityActionId,
  label: string,
  icon: LucideIcon | ReactNode,
  onExecute: () => void | Promise<void>
): LibraryEntityAction {
  return {
    id,
    label,
    icon,
    authority: 'none',
    disabled: false,
    destructive: false,
    onExecute,
  };
}

const SHARE_TARGET_ICONS: Record<ShareTarget['kind'], LucideIcon> = {
  smart_link: Link2,
  share_page: Share2,
  artwork: ImageIcon,
  video: Video,
};

/**
 * One trackable target: copy it plain, or pick channel → placement for a
 * tracked link. Placements come from the one UTM preset library.
 */
function buildTrackedTargetAction({
  asset,
  target,
  copyText,
}: {
  readonly asset: LibraryReleaseAsset;
  readonly target: ShareTarget;
  readonly copyText: ShareCopyText;
}): LibraryEntityAction {
  const context = {
    baseUrl: target.url,
    releaseSlug: asset.share?.shareSlug ?? slugFromUrl(target.url) ?? asset.id,
    releaseTitle: asset.title,
    artistName: asset.artist,
    releaseDate: asset.releaseDate ?? undefined,
  };
  const channels = getUTMPlacementTree().map(
    (channel): LibraryEntityAction => ({
      id: `share:${target.kind}:${channel.id}`,
      label: channel.label,
      icon: channelIcon(channel),
      authority: 'none',
      disabled: false,
      destructive: false,
      children: channel.placements.map(placement =>
        shareLeaf(
          `share:${target.kind}:${channel.id}:${placement.id}`,
          placement.label,
          placement.id === channel.placements[0]?.id
            ? channelIcon(channel)
            : Link2,
          () =>
            copyText(
              buildPlacementUrl({ url: target.url, placement, context }),
              `${target.label} for ${channel.platform ? `${channel.label} ${placement.label}` : placement.label}`
            )
        )
      ),
    })
  );

  return {
    id: `share:${target.kind}`,
    label: target.label,
    icon: SHARE_TARGET_ICONS[target.kind],
    authority: 'none',
    disabled: false,
    destructive: false,
    children: [
      shareLeaf(`share:${target.kind}:copy`, 'Copy Link', Copy, async () =>
        copyText(await artistCopyUrl(asset), target.label)
      ),
      ...channels,
    ],
  };
}

function slugFromUrl(url: string): string | null {
  try {
    return new URL(url).pathname.split('/').findLast(Boolean) ?? null;
  } catch {
    return null;
  }
}

/**
 * Share: the assets this row actually has, each in its latest form. Jovie
 * pages open the channel → placement picker; files copy their own URL.
 */
export function buildShareAction({
  onShareFiles,
  asset,
  copyText,
}: {
  readonly onShareFiles?: () => void;
  readonly asset: LibraryReleaseAsset;
  readonly copyText: ShareCopyText;
}): LibraryEntityAction | null {
  const targets = resolveShareTargets(asset);
  if (!targets.length && !onShareFiles) return null;

  return {
    id: 'share',
    label: 'Share',
    icon: Share2,
    authority: 'none',
    disabled: false,
    destructive: false,
    children: [
      ...targets.map(target =>
        target.trackable
          ? buildTrackedTargetAction({ asset, target, copyText })
          : shareLeaf(
              `share:${target.kind}`,
              target.label,
              SHARE_TARGET_ICONS[target.kind],
              () => copyText(target.url, target.label)
            )
      ),
      ...(onShareFiles
        ? [shareLeaf('share:files', 'Share Files', Share2, onShareFiles)]
        : []),
    ],
  };
}

export function buildResetAction(
  asset: LibraryReleaseAsset,
  onExecute: () => void
): LibraryEntityAction | null {
  const link = releaseItemLink(asset);
  if (!link?.blocker || !link.copy) return null;
  return {
    id: 'reset-access',
    label: 'Reset Access',
    icon: RotateCw,
    authority: 'profile-owner',
    disabled: false,
    destructive: true,
    onExecute,
  };
}
