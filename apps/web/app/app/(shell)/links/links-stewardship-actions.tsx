'use client';

import { ExternalLink, Link2, QrCode } from 'lucide-react';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { RELEASE_CTAS } from '@/lib/creator/segment-registry';
import {
  downloadWorkQr,
  trackWorkMenu,
  type WorkSurface,
} from '@/lib/library/work-menu';
import {
  buildPlacementUrl,
  getUTMPlacementTree,
} from '@/lib/utm/placement-tree';
import { resolvePresetIcon } from '@/lib/utm/share-menu-items';
import { defaultCopyText } from '../library/library-browser-actions';
import type { LinkRow } from './links-model';
import { buildLinksUtmContext, isAudienceSourceLinkRow } from './links-tracked';

const ICON_LINK = <Link2 className='h-3.5 w-3.5' aria-hidden='true' />;
const ICON_OPEN = <ExternalLink className='h-3.5 w-3.5' aria-hidden='true' />;

export interface BuildLinksStewardshipActionsCallbacks {
  /** Clean Jovie URL without minting campaign UTMs. */
  readonly onCopyLink: (row: LinkRow) => void;
  readonly onOpenEntity?: (row: LinkRow) => void;
}

/**
 * Canonical Links stewardship action registry.
 *
 * Same contract as profiles `buildConnectionActions` / library entity actions:
 * one builder feeds the row context menu, ellipsis overflow, and right-rail
 * menu so those entry points cannot drift.
 */
export function buildLinksStewardshipActions(
  row: LinkRow,
  callbacks: BuildLinksStewardshipActionsCallbacks,
  surface: WorkSurface = 'row'
): ContextMenuItemType[] {
  const items: ContextMenuItemType[] = [
    {
      id: 'copy-link',
      label: 'Copy Link',
      icon: ICON_LINK,
      onClick: () => callbacks.onCopyLink(row),
    },
    {
      id: 'download-qr',
      label: 'Download QR Code',
      icon: <QrCode />,
      onClick: () => void downloadWorkQr(row.jovieUrl),
    },
    {
      id: 'open-page',
      label: 'Open Page',
      icon: ICON_OPEN,
      onClick: () =>
        globalThis.open(row.jovieUrl, '_blank', 'noopener,noreferrer'),
    },
  ];

  if (!isAudienceSourceLinkRow(row)) {
    const channels = getUTMPlacementTree();
    const places = channels.map(channel => ({
      id: channel.id,
      label: channel.label,
      items: channel.placements.map(place => ({
        id: 'utm-share-' + place.id,
        label: place.label,
        icon: resolvePresetIcon(place.preset),
        onClick: () =>
          defaultCopyText(
            buildPlacementUrl({
              url: row.jovieUrl,
              placement: place,
              context: buildLinksUtmContext(row),
            }),
            'tracked link'
          ),
      })),
    }));
    const quick =
      places
        .find(channel => channel.id === 'platform:instagram')
        ?.items.filter(item =>
          [
            'utm-share-instagram-story',
            'utm-share-instagram-bio',
            'utm-share-instagram-reel',
          ].includes(item.id)
        ) ?? [];
    items.splice(1, 0, {
      id: 'utm-share-submenu',
      label: 'Copy Link For',
      icon: ICON_LINK,
      items: [
        ...quick,
        { id: 'more-places', label: 'More Places', items: places },
      ],
    });
  }
  if (row.type === 'Release' && row.entityHref && callbacks.onOpenEntity) {
    const { onOpenEntity } = callbacks;
    items.push({
      id: 'open-entity',
      label: RELEASE_CTAS.open.text,
      icon: ICON_OPEN,
      onClick: () => onOpenEntity(row),
    });
  }

  return trackWorkMenu(items, 'link', surface);
}
