'use client';

import { PlainButton } from '@jovie/ui';
import dynamic from 'next/dynamic';
import { useCallback, useMemo, useState } from 'react';
import type { MediaCanvasItem } from '@/components/organisms/media-canvas/MediaCanvasViewer';
import { fileDisplayName } from '@/lib/chat/file-display-name';
import { cn } from '@/lib/utils';
import { fileKindIcon } from './file-kind-icons';

// The canvas only loads once someone opens a video, so transcripts with no
// video never pay for it.
const MediaCanvasViewer = dynamic(
  () =>
    import('@/components/organisms/media-canvas/MediaCanvasViewer').then(
      mod => mod.MediaCanvasViewer
    ),
  { ssr: false }
);

interface VideoAttachmentChipProps {
  readonly url: string;
  readonly name?: string;
  readonly tone?: 'onLight' | 'onDark';
}

/**
 * Chip for a video attachment in the chat transcript. Same shape as the
 * image and file chips; pressing it plays the video in the canonical media
 * canvas (one playback owner, shared with the shell audio dock) instead of
 * sending the user off to a raw storage link.
 */
export function VideoAttachmentChip({
  url,
  name,
  tone = 'onLight',
}: VideoAttachmentChipProps) {
  const [index, setIndex] = useState<number | null>(null);
  const derived = fileDisplayName(url, name?.trim() || null);
  const label = derived === 'File' ? 'Video' : derived;
  const items = useMemo<readonly MediaCanvasItem[]>(
    () => [{ kind: 'video', src: url, alt: label, label }],
    [url, label]
  );
  const close = useCallback(() => setIndex(null), []);

  return (
    <>
      <PlainButton
        type='button'
        aria-haspopup='dialog'
        aria-label={`Play video: ${label}`}
        onClick={() => setIndex(0)}
        className='system-b-image-attachment-trigger'
        data-testid='video-attachment-chip-trigger'
      >
        <span
          className={cn(
            'system-b-image-attachment-chip',
            tone === 'onLight'
              ? 'system-b-image-attachment-chip-light'
              : 'system-b-image-attachment-chip-dark'
          )}
          data-testid='video-attachment-chip'
        >
          <span
            className='system-b-file-attachment-icon'
            aria-hidden
            data-kind='video'
          >
            {fileKindIcon('video', 'h-3.5 w-3.5')}
          </span>
          <span className='system-b-image-attachment-label'>{label}</span>
        </span>
      </PlainButton>
      {index === null ? null : (
        <MediaCanvasViewer
          items={items}
          index={index}
          onIndexChange={setIndex}
          onClose={close}
        />
      )}
    </>
  );
}
