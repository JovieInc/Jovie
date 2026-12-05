'use client';

// List body for ShellReleasesView (empty states + rows), split out to keep
// both files under the size cap.

import type { RefObject } from 'react';
import { Icon } from '@/components/atoms/Icon';
import { DrawerButton } from '@/components/molecules/drawer';
import {
  type ContextMenuItemType,
  type convertContextMenuItems,
  TableContextMenu,
} from '@/components/organisms/table';
import type { FilterPill } from '@/components/shell/pill-search.types';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { cn } from '@/lib/utils';
import type { SmartLinkLockReason } from '../smart-link-gating';
import {
  ShellReleaseRow,
  type ShellReleaseSyncStatus,
} from './ShellReleaseRow';

interface ReleasesListContentProps {
  readonly showEmptyState: boolean;
  readonly showConnectedEmptyState: boolean;
  readonly visibleReleases: readonly ReleaseViewModel[];
  readonly selectedReleaseId: string | null;
  readonly pills: readonly FilterPill[];
  readonly canCreateManualReleases: boolean;
  readonly isSyncing: boolean;
  readonly actionMenusByReleaseId: Map<
    string,
    ReturnType<typeof convertContextMenuItems>
  >;
  readonly contextMenuItemsByReleaseId: Map<string, ContextMenuItemType[]>;
  readonly isSmartLinkLocked: (id: string) => boolean;
  readonly getSmartLinkLockReason: (id: string) => SmartLinkLockReason | null;
  readonly getSyncStatus: (id: string) => ShellReleaseSyncStatus;
  readonly onConnectSpotify: () => void;
  readonly onNewRelease: () => void;
  readonly onSync: () => void;
  readonly onSelect: (release: ReleaseViewModel) => void;
  readonly onClearFilters: () => void;
  /** Hero capture: rows only hover-select; every other row control is inert. */
  readonly staticCapture?: boolean;
  /** Ref forwarded to the listbox element for keyboard-nav focus scoping. */
  readonly listboxRef?: RefObject<HTMLUListElement | null>;
}

export function ReleasesListContent({
  showEmptyState,
  showConnectedEmptyState,
  visibleReleases,
  selectedReleaseId,
  pills,
  canCreateManualReleases,
  isSyncing,
  actionMenusByReleaseId,
  contextMenuItemsByReleaseId,
  isSmartLinkLocked,
  getSmartLinkLockReason,
  getSyncStatus,
  onConnectSpotify,
  onNewRelease,
  onSync,
  onSelect,
  onClearFilters,
  staticCapture = false,
  listboxRef,
}: ReleasesListContentProps) {
  if (showEmptyState) {
    return (
      <div className='py-12 grid place-items-center text-center'>
        <div className='max-w-sm'>
          {/* Real heading: the e2e state resolution and axe gates resolve the
              disconnected state by its 'Connect Spotify' heading, matching
              the h3 the connected empty state already renders. */}
          <h3 className='text-app font-caption text-primary-token text-balance'>
            Connect Spotify To Get Started
          </h3>
          <p className='mt-1 text-xs text-tertiary-token leading-normal'>
            Sync your catalog from Spotify or add a release manually to start
            generating smart links.
          </p>
          <div className='mt-3 flex flex-wrap items-center justify-center gap-2'>
            <DrawerButton
              tone='primary'
              onClick={onConnectSpotify}
              data-testid='shell-releases-connect-spotify'
            >
              <Icon name='RefreshCw' className='h-4 w-4' aria-hidden='true' />
              Connect Spotify
            </DrawerButton>
            {canCreateManualReleases && (
              <DrawerButton
                onClick={onNewRelease}
                data-testid='shell-releases-create-empty'
              >
                <Icon name='Plus' className='h-4 w-4' aria-hidden='true' />
                Add manually
              </DrawerButton>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (showConnectedEmptyState) {
    return (
      <div className='py-12 grid place-items-center text-center'>
        <div
          className='max-w-sm'
          data-testid='shell-releases-empty-state-connected'
        >
          <h3 className='text-app font-caption text-primary-token'>
            No Releases Yet
          </h3>
          <p className='mt-0.5 max-w-sm text-xs leading-[17px] text-secondary-token'>
            {canCreateManualReleases
              ? 'Sync from Spotify or create one manually to start generating smart links.'
              : 'Sync from Spotify to start generating smart links.'}
          </p>
          <div className='mt-3 flex flex-wrap items-center justify-center gap-2.5'>
            <DrawerButton
              tone='primary'
              disabled={isSyncing}
              onClick={onSync}
              data-testid='shell-releases-sync-empty-state'
            >
              <Icon
                name={isSyncing ? 'Loader2' : 'RefreshCw'}
                className={cn(
                  'h-4 w-4',
                  isSyncing && 'animate-spin motion-reduce:animate-none'
                )}
                aria-hidden='true'
              />
              {isSyncing ? 'Syncing...' : 'Sync from Spotify'}
            </DrawerButton>
            {canCreateManualReleases && (
              <DrawerButton
                onClick={onNewRelease}
                data-testid='shell-releases-create-connected-empty'
              >
                <Icon name='Plus' className='h-4 w-4' aria-hidden='true' />
                Add manually
              </DrawerButton>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (visibleReleases.length === 0) {
    return (
      <div className='py-12 grid place-items-center text-center'>
        <div>
          <div className='text-app font-caption text-secondary-token'>
            No releases match your filters
          </div>
          {pills.length > 0 ? (
            <button
              type='button'
              onClick={onClearFilters}
              className='mt-2 text-2xs text-cyan-400 hover:text-cyan-300 transition-colors duration-subtle ease-subtle'
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <ul
      ref={listboxRef}
      // Native `ul` (implicit role=list) + native `li` rows: each row owns
      // real interactive controls, which an ARIA `option` cannot contain
      // (axe nested-interactive). Every row IS the li host: axe's `list`
      // rule requires ul children to carry listitem semantics (suppressed
      // wrappers are rejected like a div), and no wrapper element keeps
      // the listitem role set singular for the shell's keyboard navigation
      // and role queries. The Radix context-menu trigger's global
      // aria-haspopup on the row's implicit listitem is legal aria.
      aria-label='Releases'
      // `@container` lets rows decide which meta columns fit from the list's
      // own width (the right rail narrows it) instead of the viewport.
      className={cn('@container', 'py-1.5 space-y-px')}
    >
      {visibleReleases.map(r => (
        <TableContextMenu
          key={r.id}
          items={
            staticCapture ? undefined : contextMenuItemsByReleaseId.get(r.id)
          }
        >
          {/* The row IS the li host: Radix ContextMenu.Trigger asChild
              injects its ref/onContextMenu/global aria onto the row's own
              host element (React 19 passes refs through function-component
              props), so the ul's direct children are exactly the rows. */}
          <ShellReleaseRow
            release={r}
            isSelected={r.id === selectedReleaseId}
            onSelect={() => onSelect(r)}
            actionMenuItems={
              staticCapture ? undefined : actionMenusByReleaseId.get(r.id)
            }
            staticCapture={staticCapture}
            smartLinkLockReason={
              isSmartLinkLocked(r.id) ? getSmartLinkLockReason(r.id) : null
            }
            syncStatus={getSyncStatus(r.id)}
          />
        </TableContextMenu>
      ))}
    </ul>
  );
}
