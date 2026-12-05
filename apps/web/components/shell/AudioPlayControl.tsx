'use client';

import { Button } from '@jovie/ui/atoms/button';
import { Pause } from 'lucide-react';
import { PlayIcon } from '@/components/atoms/PlayIcon';
import { cn } from '@/lib/utils';

const PLAY_CONTROL_SIZE = {
  bar: 'icon-md',
  compact: 'icon',
  persistent: 'icon-sm',
} as const;

export function AudioPlayButton({
  isPlaying,
  isLoading = false,
  onClick,
  label,
  size = 'compact',
  className,
  handoffAnchor = false,
}: {
  readonly isPlaying: boolean;
  readonly isLoading?: boolean;
  readonly onClick: () => void;
  readonly label?: string;
  readonly size?: 'bar' | 'compact' | 'persistent';
  readonly className?: string;
  /** Marks the full player's play button as the O handoff's landing spot. */
  readonly handoffAnchor?: boolean;
}) {
  let accessibleLabel = 'Play';
  if (label != null) accessibleLabel = label;
  else if (isLoading) accessibleLabel = 'Loading track';
  else if (isPlaying) accessibleLabel = 'Pause';
  const isPersistent = size === 'persistent';

  return (
    <Button
      type='button'
      onClick={onClick}
      loading={isLoading}
      variant={isPersistent ? 'ghost' : 'primary'}
      size={PLAY_CONTROL_SIZE[size]}
      className={cn(
        !isPersistent && 'bg-btn-primary text-btn-primary-foreground',
        isPersistent &&
          'border-subtle bg-surface-0 text-secondary-token hover:border-default hover:bg-surface-1 hover:text-primary-token',
        className
      )}
      aria-label={accessibleLabel}
      data-o-handoff-anchor={handoffAnchor ? 'full' : undefined}
    >
      {isPlaying ? (
        <Pause className='h-3.5 w-3.5' strokeWidth={2.5} fill='currentColor' />
      ) : (
        <PlayIcon size={14} strokeWidth={2.5} fill='currentColor' />
      )}
    </Button>
  );
}
