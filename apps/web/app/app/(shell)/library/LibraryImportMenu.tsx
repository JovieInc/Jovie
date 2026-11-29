'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@jovie/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { TOOLBAR_MENU_CONTENT_CLASS } from '@/components/molecules/menus/ToolbarMenuPrimitives';
import {
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  PAGE_TOOLBAR_ICON_CLASS,
} from '@/components/organisms/table';
import { APP_ROUTES } from '@/constants/routes';

/**
 * Work's single Add menu: provider imports plus the YouTube Ledger, so the
 * toolbar carries one Add control instead of a row of provider links.
 */
export function LibraryImportMenu({
  canSyncSpotify,
  isSyncingSpotify,
  onSyncSpotify,
  youtubeConnected,
  isImportingYouTube,
  youtubeImportDisabled = false,
  onImportYouTube,
}: {
  readonly canSyncSpotify: boolean;
  readonly isSyncingSpotify: boolean;
  readonly onSyncSpotify: () => void;
  readonly youtubeConnected: boolean;
  readonly isImportingYouTube: boolean;
  readonly youtubeImportDisabled?: boolean;
  readonly onImportYouTube?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          size='sm'
          disabled={isImportingYouTube || isSyncingSpotify}
        >
          <Plus className={PAGE_TOOLBAR_ICON_CLASS} aria-hidden='true' />
          {isImportingYouTube ? 'Importing…' : 'Add'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='end'
        side='bottom'
        sideOffset={6}
        aria-label='Add Or Import'
        className={TOOLBAR_MENU_CONTENT_CLASS}
      >
        {onImportYouTube ? (
          <DropdownMenuItem
            disabled={youtubeImportDisabled}
            onSelect={() => onImportYouTube()}
          >
            {youtubeConnected ? 'Import YouTube' : 'Connect YouTube'}
          </DropdownMenuItem>
        ) : null}
        {canSyncSpotify ? (
          <DropdownMenuItem
            onSelect={() => onSyncSpotify()}
            disabled={isSyncingSpotify}
          >
            {isSyncingSpotify ? 'Syncing…' : 'Sync from Spotify'}
          </DropdownMenuItem>
        ) : null}
        {onImportYouTube || canSyncSpotify ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem asChild>
          {/* Viewport prefetch of this dynamic route is two RSC requests on
              every Work visit and pushes the shell persistence budget over
              its cap. */}
          <Link href={APP_ROUTES.YOUTUBE_REVIVAL} prefetch={false}>
            YouTube Ledger
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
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
