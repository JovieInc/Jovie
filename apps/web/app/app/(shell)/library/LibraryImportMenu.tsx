'use client';

import type { PageToolbarAddOption } from '@/components/organisms/table/molecules/PageToolbarSlots';

export interface LibraryAddOptionsInput {
  readonly canSyncSpotify: boolean;
  readonly isSyncingSpotify: boolean;
  readonly onSyncSpotify: () => void;
  readonly youtubeConnected: boolean;
  readonly isImportingYouTube: boolean;
  readonly youtubeImportDisabled?: boolean;
  readonly onImportYouTube?: () => void;
}

export function buildLibraryAddOptions({
  canSyncSpotify,
  isSyncingSpotify,
  onSyncSpotify,
  youtubeConnected,
  isImportingYouTube,
  youtubeImportDisabled = false,
  onImportYouTube,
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
  return options;
}
