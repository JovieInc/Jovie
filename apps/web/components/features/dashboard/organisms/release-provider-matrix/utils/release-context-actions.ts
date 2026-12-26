import type { ContextMenuItemType } from '@/components/organisms/table';
import type { ReleaseViewModel } from '@/lib/discography/types';

interface GetReleaseContextMenuItemsOptions {
  handlers: import('../../releases/useReleaseMenu').ReleaseMenuHandlers;
  release: ReleaseViewModel;
  onEdit: (release: ReleaseViewModel) => void;
  onCopy: (path: string, label: string, testId: string) => Promise<string>;
  onDelete?: (releaseId: string) => void;
  canGenerateAlbumArt?: boolean;
  onGenerateAlbumArt?: (release: ReleaseViewModel) => void;
  onGeneratePitch?: (release: ReleaseViewModel) => void;
  artistName?: string | null;
  isSmartLinkLocked?: (releaseId: string) => boolean;
  getSmartLinkLockReason?: (releaseId: string) => 'scheduled' | 'cap' | null;
  onChangeStatus?: (
    release: ReleaseViewModel,
    status: ReleaseViewModel['status']
  ) => void;
}

/**
 * Build context menu items for a release row.
 * Shared between desktop context menu and mobile swipe actions.
 *
 * Delegates to the canonical `buildReleaseActions` builder.
 */
export async function getReleaseContextMenuItems({
  handlers,
  release,
  onEdit,
  onCopy,
  onDelete,
  canGenerateAlbumArt,
  onGenerateAlbumArt,
  onGeneratePitch,
  artistName,
  isSmartLinkLocked,
  getSmartLinkLockReason,
  onChangeStatus,
}: GetReleaseContextMenuItemsOptions): Promise<ContextMenuItemType[]> {
  const { buildReleaseActions } = await import(
    '@/features/dashboard/organisms/releases/release-actions'
  );

  return buildReleaseActions({
    handlers,
    release,
    onEdit,
    onCopy,
    onDelete,
    canGenerateAlbumArt,
    onGenerateAlbumArt,
    onGeneratePitch,
    artistName,
    isSmartLinkLocked,
    getSmartLinkLockReason,
    onChangeStatus,
  });
}
