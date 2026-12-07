'use client';

// @coverage-via apps/web/tests/unit/library/LibrarySurface.test.tsx
import { Button } from '@jovie/ui';
import { FileText, Music2, Pause, Play, Video } from 'lucide-react';
import { createContext, type MouseEvent, useContext } from 'react';
import { LibraryMediaThumbnail } from '@/app/app/(shell)/library/LibraryMediaThumbnail';
import {
  getLibraryItemKind,
  hasVerifiedLibraryAudioPreview,
  type LibraryReleaseAsset,
} from '@/app/app/(shell)/library/library-data';
import { cn } from '@/lib/utils';

export type LibraryPreviewToggle = (
  asset: LibraryReleaseAsset,
  event?: MouseEvent<HTMLElement>
) => void;

export const LibraryPreviewContext = createContext<{
  readonly playingPreviewId: string | null;
  readonly onTogglePreview: LibraryPreviewToggle;
} | null>(null);

export function LibraryTableMediaCell({
  asset,
  className,
}: {
  readonly asset: LibraryReleaseAsset;
  readonly className: string;
}) {
  const preview = useContext(LibraryPreviewContext);
  const kind = getLibraryItemKind(asset);
  const frame = cn('grid shrink-0 place-items-center', className);
  if (preview && hasVerifiedLibraryAudioPreview(asset)) {
    const isPlaying = preview.playingPreviewId === asset.id;
    const Glyph = isPlaying ? Pause : Play;
    return (
      <span className={frame}>
        <Button
          type='button'
          variant='frosted-outline'
          size='icon-xs'
          aria-label={`${isPlaying ? 'Pause' : 'Play'} Preview for ${asset.title}`}
          data-testid={`library-preview-row-${asset.id}`}
          onClick={event => {
            event.stopPropagation();
            preview.onTogglePreview(asset, event);
          }}
          onKeyDown={event => event.stopPropagation()}
        >
          <Glyph aria-hidden='true' className='size-3' />
        </Button>
      </span>
    );
  }

  if (
    kind === 'document' ||
    kind === 'video' ||
    (kind === 'release' && preview)
  ) {
    const Glyph =
      kind === 'document' ? FileText : kind === 'video' ? Video : Music2;
    const label =
      kind === 'document'
        ? 'Document'
        : kind === 'video'
          ? 'Video'
          : 'No audio preview';

    return (
      <span className={frame}>
        <Glyph aria-hidden='true' className='size-4 text-secondary-token' />
        <span className='sr-only'>{label}</span>
      </span>
    );
  }

  return (
    <LibraryMediaThumbnail asset={asset} size='row' className={className} />
  );
}
