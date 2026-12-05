'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import { PAGE_TOOLBAR_ACTION_BUTTON_CLASS } from '@/components/organisms/table';
import type { PageToolbarAddOption } from '@/components/organisms/table/molecules/PageToolbarSlots';
import { APP_ROUTES } from '@/constants/routes';

export interface LibraryAddOptionsInput {
  readonly canSyncSpotify: boolean;
  readonly isSyncingSpotify: boolean;
  readonly onSyncSpotify: () => void;
  readonly youtubeConnected: boolean;
  readonly isImportingYouTube: boolean;
  readonly youtubeImportDisabled?: boolean;
  readonly onImportYouTube?: () => void;
  readonly onOpenLedger: () => void;
}

/**
 * Work's single Add menu: provider imports plus the YouTube Ledger, so the
 * toolbar carries one Add control instead of a row of provider links. Every
 * option waits while an import or sync is running.
 */
export function buildLibraryAddOptions({
  canSyncSpotify,
  isSyncingSpotify,
  onSyncSpotify,
  youtubeConnected,
  isImportingYouTube,
  youtubeImportDisabled = false,
  onImportYouTube,
  onOpenLedger,
}: LibraryAddOptionsInput): PageToolbarAddOption[] {
  const busy = isImportingYouTube || isSyncingSpotify;
  const options: PageToolbarAddOption[] = [];
  if (onImportYouTube) {
    options.push({
      id: 'youtube',
      label: youtubeConnected ? 'Import YouTube' : 'Connect YouTube',
      disabled: busy || youtubeImportDisabled,
      onSelect: onImportYouTube,
    });
  }
  if (canSyncSpotify) {
    options.push({
      id: 'spotify',
      label: isSyncingSpotify ? 'Syncing…' : 'Sync from Spotify',
      disabled: busy,
      onSelect: onSyncSpotify,
    });
  }
  options.push({
    id: 'youtube-ledger',
    label: 'YouTube Ledger',
    onSelect: onOpenLedger,
  });
  return options;
}

/** Standalone ledger link for the empty Work state, which has no Add menu. */
export function YouTubeLedgerLink() {
  return (
    <Button
      asChild
      variant='ghost'
      size='sm'
      className={PAGE_TOOLBAR_ACTION_BUTTON_CLASS}
    >
      {/* Viewport prefetch of this dynamic route is two RSC requests on every
          Work visit and pushes the shell persistence budget over its cap. */}
      <Link href={APP_ROUTES.YOUTUBE_REVIVAL} prefetch={false}>
        YouTube Ledger
      </Link>
    </Button>
  );
}
