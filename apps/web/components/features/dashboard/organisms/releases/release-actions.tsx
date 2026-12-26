import type { ReactNode } from 'react';
import { buildLibraryReleaseAssets } from '@/app/app/(shell)/library/library-data';
import {
  buildLibraryEntityActions,
  libraryEntityActionsToContextMenuItems,
} from '@/app/app/(shell)/library/library-entity-actions';
import { toast } from '@/components/feedback';
import type { ContextMenuItemType } from '@/components/organisms/table';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { requestReleaseCopy } from '@/lib/library/artist-copy';
import { resolveItemLink } from '@/lib/library/item-link';
import { trackWorkMenu, type WorkSurface } from '@/lib/library/work-menu';
import type { ReleaseMenuHandlers } from './useReleaseMenu';

// Only the clipboard receives the result. Keep it out of menu props,
// analytics, and clipboard fallbacks that put text into the DOM.
export async function copyReleaseLink(release: ReleaseViewModel) {
  const { profileId, id: releaseId, title, smartLinkPath: path } = release;
  const url =
    profileId === 'demo-profile' || profileId === 'demo-founder-profile'
      ? resolveItemLink(path)?.plain
      : await requestReleaseCopy({ profileId, releaseId, title, path });
  if (!url) throw new Error('Link unavailable');
  await navigator.clipboard.writeText(url);
}

export async function copyReleaseFromMenu(release: ReleaseViewModel) {
  try {
    await copyReleaseLink(release);
    toast.success(`${release.title} smart link copied`, {
      id: `smart-link-copy-${release.id}`,
    });
  } catch {
    toast.error('Unable to copy link');
  }
}

export interface BuildReleaseActionsOptions {
  readonly release: ReleaseViewModel;
  readonly handlers?: ReleaseMenuHandlers;
  readonly surface?: WorkSurface;
  readonly onEdit?: (release: ReleaseViewModel) => void;
  readonly onCopy?: (
    path: string,
    label: string,
    testId: string
  ) => Promise<string | void>;
  readonly artistName?: string | null;
  /** Smart link lock check (Pro feature gating) */
  readonly isSmartLinkLocked?: (releaseId: string) => boolean;
  readonly getSmartLinkLockReason?: (
    releaseId: string
  ) => 'scheduled' | 'cap' | null;
  /** Delete handler — when provided, a delete action is included */
  readonly onDelete?: (releaseId: string) => void;
  /** QR code handler — when provided, a QR code copy action is included */
  readonly onCopyQrCode?: () => void;
  /** Custom icon for QR code action (lucide-react QrCode is not in the Icon atom) */
  readonly qrCodeIcon?: ReactNode;
  readonly canGenerateAlbumArt?: boolean;
  readonly onGenerateAlbumArt?: (release: ReleaseViewModel) => void;
  readonly onGeneratePitch?: (release: ReleaseViewModel) => void;
  /** Status change handler — when provided, an inline status submenu is included */
  readonly onChangeStatus?: (
    release: ReleaseViewModel,
    status: ReleaseViewModel['status']
  ) => void;
}

/** Shared row + detail-rail capabilities. Both surfaces must receive one set. */
export type ReleaseActionCapabilities = Pick<
  BuildReleaseActionsOptions,
  'onDelete' | 'onChangeStatus' | 'isSmartLinkLocked' | 'getSmartLinkLockReason'
>;

/** Adapt the matrix model to the same list used by the Library. */
export function buildReleaseActions({
  release,
  artistName,
  handlers,
  surface = 'row',
  isSmartLinkLocked,
}: BuildReleaseActionsOptions): ContextMenuItemType[] {
  const [asset] = buildLibraryReleaseAssets(
    [release],
    undefined,
    undefined,
    artistName ?? undefined
  );
  const actions = buildLibraryEntityActions({
    asset,
    profileId: handlers ? release.profileId : null,
    locked:
      isSmartLinkLocked?.(release.id) ||
      (release.isPublicLink === false && release.status === 'scheduled'),
    onCopyRelease: () => copyReleaseFromMenu(release),
    isPreviewPlaying: handlers?.playingId === release.id,
    isApprovalSaving: false,
    ...handlers,
    profileVisibility: handlers
      ? {
          value: asset.profileVisibility,
          isSaving: false,
          onChange: handlers.changeAccess,
        }
      : undefined,
    lifecycle: handlers
      ? {
          value: asset.lifecycleStatus ?? 'active',
          isSaving: false,
          onChange: handlers.changeLifecycle,
        }
      : undefined,
  });
  return trackWorkMenu(
    libraryEntityActionsToContextMenuItems(actions),
    'release',
    surface
  );
}
