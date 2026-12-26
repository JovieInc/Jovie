'use client';

import { Button } from '@jovie/ui';
import { Expand } from 'lucide-react';
import dynamic from 'next/dynamic';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { MediaCanvasItem } from '@/components/organisms/media-canvas/MediaCanvasViewer';
import type { WorkFileEntry } from '@/lib/library/work-files';
import { cn } from '@/lib/utils';
import type { LibraryReleaseAsset } from './library-data';
import {
  buildLibraryMediaViewerItems,
  type LibraryViewerMediaKind,
  libraryAssetViewerTarget,
} from './library-media-viewer-items';

const MediaCanvasViewer = dynamic(
  () =>
    import('@/components/organisms/media-canvas/MediaCanvasViewer').then(
      mod => mod.MediaCanvasViewer
    ),
  { ssr: false }
);

type OpenLibraryMedia = (
  asset: LibraryReleaseAsset,
  kind?: LibraryViewerMediaKind
) => void;

const LibraryMediaViewerContext = createContext<OpenLibraryMedia | null>(null);

/** Makes `open` reachable from the inspector, which renders in the shell rail. */
export const LibraryMediaViewerScope = LibraryMediaViewerContext.Provider;

interface ViewerSession {
  readonly items: readonly MediaCanvasItem[];
  readonly index: number;
}

/**
 * Owns the Work page's full-canvas viewer. `open` snapshots the viewable
 * media of the visible set, so ←/→ step through what the grid or table shows
 * and a refresh behind the viewer never shifts the open item.
 */
export function useLibraryMediaViewer(assets: readonly LibraryReleaseAsset[]) {
  const [session, setSession] = useState<ViewerSession | null>(null);
  const items = useMemo(() => buildLibraryMediaViewerItems(assets), [assets]);

  const open = useCallback<OpenLibraryMedia>(
    (asset, kind) => {
      const target = libraryAssetViewerTarget(asset, kind);
      if (!target) return;
      const index = items.findIndex(item => item.src === target.src);
      setSession(
        index === -1 ? { items: [target], index: 0 } : { items, index }
      );
    },
    [items]
  );

  const onIndexChange = useCallback(
    (index: number) =>
      setSession(current => (current ? { ...current, index } : current)),
    []
  );
  const onClose = useCallback(() => setSession(null), []);

  // The modal viewer owns Escape. Claiming it in the capture phase keeps the
  // inspector's and the surface's document listeners from also closing the
  // inspector behind it; clearing the session closes the dialog.
  const isOpen = session !== null;
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setSession(null);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen]);

  const dialog = session ? (
    <MediaCanvasViewer
      items={session.items}
      index={session.index}
      onIndexChange={onIndexChange}
      onClose={onClose}
    />
  ) : null;

  return { open, dialog };
}

function openLabel(kind: LibraryViewerMediaKind): string {
  return kind === 'video' ? 'Open video' : 'Open artwork';
}

/**
 * The inspector header thumbnail. With viewable media it is a button that
 * opens the viewer; otherwise it stays a plain frame.
 */
export function LibraryMediaOpenButton({
  asset,
  className,
  tabIndex,
  children,
}: {
  readonly asset: LibraryReleaseAsset;
  readonly className?: string;
  readonly tabIndex?: number;
  readonly children: ReactNode;
}) {
  const open = useContext(LibraryMediaViewerContext);
  const target = open ? libraryAssetViewerTarget(asset) : null;
  if (!open || !target) return <div className={className}>{children}</div>;

  return (
    <button
      type='button'
      onClick={() => open(asset)}
      aria-label={openLabel(target.kind)}
      tabIndex={tabIndex}
      data-testid='library-open-media'
      className={cn(
        'block cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55',
        className
      )}
    >
      {children}
    </button>
  );
}

const FILE_VIEWER_KINDS: Partial<
  Record<WorkFileEntry['kind'], LibraryViewerMediaKind>
> = {
  artwork: 'image',
  video: 'video',
};

/** Files-tab row action for an artwork or direct video file. */
export function LibraryFileViewerAction({
  asset,
  file,
  disabled,
  tabIndex,
}: {
  readonly asset: LibraryReleaseAsset;
  readonly file: WorkFileEntry;
  readonly disabled?: boolean;
  readonly tabIndex?: number;
}) {
  const open = useContext(LibraryMediaViewerContext);
  const kind = FILE_VIEWER_KINDS[file.kind];
  if (!open || !kind || !libraryAssetViewerTarget(asset, kind)) return null;

  return (
    <Button
      variant='ghost'
      size='icon-sm'
      type='button'
      onClick={() => open(asset, kind)}
      disabled={disabled}
      tabIndex={tabIndex}
      aria-label={openLabel(kind)}
      data-testid={`library-open-${file.id}`}
    >
      <Expand className='h-3 w-3' strokeWidth={2.25} aria-hidden='true' />
    </Button>
  );
}
