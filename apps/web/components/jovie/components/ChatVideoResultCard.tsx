'use client';

import { Button } from '@jovie/ui';
import { useRef, useState } from 'react';

export interface ChatVideoResultAction {
  readonly id: string;
  readonly label: string;
  readonly onSelect: () => void;
}

export interface ChatVideoResultCardProps {
  readonly title: string;
  /** Real video URL returned by the chat tool result. */
  readonly src: string;
  readonly posterUrl?: string;
  readonly durationSec: number;
  /** Aspect label shown in the meta line (the frame itself is always 2.40:1). */
  readonly aspectLabel?: string;
  /** Next-action buttons under the player (e.g. Approve, Regenerate). */
  readonly actions?: readonly ChatVideoResultAction[];
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Inline generated-video result: a 2.40:1 player with a scrubber, the
 * title/duration/aspect meta line and next-action buttons underneath. Render
 * it only for a real video result: it never stands in for generation.
 */
export function ChatVideoResultCard({
  title,
  src,
  posterUrl,
  durationSec,
  aspectLabel = '2.40:1',
  actions = [],
}: ChatVideoResultCardProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const max = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;

  return (
    <figure
      data-testid='chat-video-result'
      className='w-full max-w-xl space-y-2'
    >
      <div
        className='w-full overflow-hidden rounded-lg border border-subtle bg-surface-0'
        style={{ aspectRatio: '2.4 / 1' }}
      >
        {/* biome-ignore lint/a11y/useMediaCaption: generated clips carry no spoken track */}
        <video
          ref={videoRef}
          src={src}
          poster={posterUrl}
          preload='metadata'
          playsInline
          controls={false}
          className='h-full w-full object-cover'
          onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
        />
      </div>
      <input
        type='range'
        aria-label={`Scrub ${title}`}
        min={0}
        max={max}
        step={0.1}
        value={Math.min(time, max)}
        disabled={max === 0}
        onChange={event => {
          const next = Number(event.target.value);
          setTime(next);
          if (videoRef.current) videoRef.current.currentTime = next;
        }}
        className='w-full'
      />
      <figcaption className='flex items-baseline justify-between gap-3 text-xs'>
        <span className='truncate font-medium text-primary-token'>{title}</span>
        <span className='shrink-0 tabular-nums text-tertiary-token'>
          {formatDuration(durationSec)} · {aspectLabel}
        </span>
      </figcaption>
      {actions.length > 0 ? (
        <div className='flex flex-wrap gap-2'>
          {actions.map(action => (
            <Button
              key={action.id}
              type='button'
              variant='outline'
              size='sm'
              onClick={action.onSelect}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}
    </figure>
  );
}
