'use client';

import {
  ExternalLink,
  ImageIcon,
  Link2,
  MessageCircle,
  Pencil,
  RefreshCw,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { canOfferPresencePhotoSync } from '@/lib/profile-surfaces/presence-photo-sync';
import type { ConnectionPrimaryAction } from '@/lib/profile-surfaces/workspace';
import type { ProfileWorkspaceRow } from './data';

export interface BuildConnectionActionsCallbacks {
  readonly onAskJovie?: (row: ProfileWorkspaceRow) => void;
  readonly onOpen: (row: ProfileWorkspaceRow) => void;
  readonly onPrimaryAction: (row: ProfileWorkspaceRow) => void;
  readonly onRemoveLink?: (row: ProfileWorkspaceRow) => void;

  readonly onEditProfile?: (row: ProfileWorkspaceRow) => void;
  /** Present only when the row has a fixable issue (never a dead end). */
  readonly onFix?: (row: ProfileWorkspaceRow) => void;
  /** Confirmed rows only: opens the Fix photo rail ready to Apply. */
  readonly onFixPhoto?: (row: ProfileWorkspaceRow) => void;
}

/**
 * Canonical action registry for a Presence workspace entity.
 *
 * The returned items feed the row context menu, row ellipsis menu, and right
 * rail overflow menu so those entry points cannot drift independently.
 */
export function buildConnectionActions(
  row: ProfileWorkspaceRow,
  primaryAction: ConnectionPrimaryAction,
  callbacks: BuildConnectionActionsCallbacks
): ContextMenuItemType[] {
  const items: ContextMenuItemType[] = [];
  if (row.url) {
    items.push(
      {
        id: 'open-connection',
        label: 'Open Profile',
        icon: <ExternalLink />,
        onClick: () => callbacks.onOpen(row),
      },
      {
        id: 'copy-link',
        label: 'Copy Link',
        icon: <Link2 />,
        onClick: () => {
          void navigator.clipboard.writeText(
            new URL(row.url, globalThis.location.origin).href
          );
        },
      }
    );
  }
  if (
    row.rowType === 'surface' &&
    row.kind === 'jovie' &&
    callbacks.onEditProfile
  ) {
    const { onEditProfile } = callbacks;
    items.push({
      id: 'edit-profile',
      label: 'Edit Profile',
      icon: <Pencil className='h-3.5 w-3.5' aria-hidden />,
      onClick: () => onEditProfile(row),
    });
  }

  if (primaryAction === 'reconnect') {
    items.push({
      id: 'connection-reconnect',
      label: 'Reconnect',
      icon: <RefreshCw />,
      onClick: () => callbacks.onPrimaryAction(row),
    });
  } else if (callbacks.onFix) {
    const { onFix } = callbacks;
    items.push({
      id: 'connection-fix',
      label: 'Fix With Jovie',
      icon: <Wrench className='h-3.5 w-3.5' aria-hidden />,
      onClick: () => onFix(row),
    });
  }

  if (callbacks.onFixPhoto && canOfferPresencePhotoSync(row)) {
    const { onFixPhoto } = callbacks;
    items.push({
      id: 'connection-fix-photo',
      label: 'Fix Photo',
      icon: <ImageIcon className='h-3.5 w-3.5' aria-hidden />,
      onClick: () => onFixPhoto(row),
    });
  }

  const { onAskJovie } = callbacks;
  if (onAskJovie && row.rowType === 'surface')
    items.push({
      id: 'ask-jovie',
      label: 'Ask Jovie To Review Profile',
      icon: <MessageCircle />,
      onClick: () => onAskJovie(row),
    });
  if (
    row.rowType === 'surface' &&
    row.kind !== 'jovie' &&
    !row.id.startsWith('preview:') &&
    row.removalTarget &&
    callbacks.onRemoveLink
  ) {
    const { onRemoveLink } = callbacks;
    items.push(
      { type: 'separator' },
      {
        id: 'remove-profile-link',
        label: 'Remove From Profile…',
        icon: <Trash2 className='h-3.5 w-3.5' aria-hidden />,
        destructive: true,
        onClick: () => onRemoveLink(row),
      }
    );
  }
  return items.map(item =>
    'onClick' in item ? { ...item, kind: 'profile' } : item
  );
}

export function kindLabel(row: ProfileWorkspaceRow): string {
  const labels = {
    jovie: 'Jovie',
    website: 'Website',
    social: 'Social',
    dsp: 'DSP',
    authority: 'Source',
    connector: 'Connector',
  } as const;
  return labels[row.kind];
}
