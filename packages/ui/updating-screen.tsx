'use client';

import type { ReactNode } from 'react';
import { ProgressBar } from './atoms/progress';
import { JovieO } from './brand/JovieO';
import { cn } from './lib/utils';

export interface UpdatingScreenProps {
  /** Pass a heading element for dialog semantics; strings render as an h1. */
  readonly title: ReactNode;
  readonly description: ReactNode;
  readonly progressLabel: string;
  /** Real updater progress only. Omit when the total is unknown. */
  readonly progress?: number;
  /** 'available' offers an update before any download, so nothing moves. */
  readonly state?: 'available' | 'updating' | 'ready' | 'error';
  /** Measured transfer size, speed, or a truthful phase label. */
  readonly details?: ReactNode;
  /** Exact build ID as hover text on the mark, so it stays out of the headline. */
  readonly markTitle?: string | null;
  /** Extra content above the actions, such as release notes. */
  readonly children?: ReactNode;
  /** Native updater actions or a manual-download fallback, owned by the caller. */
  readonly actions?: ReactNode;
  readonly layout?: 'page' | 'embedded';
  readonly className?: string;
}

// Only the progress line moves while downloading; the O stays still.
const MARK_STATE = {
  available: 'idle',
  updating: 'idle',
  ready: 'success',
  error: 'error',
} as const;

/**
 * Shared update presentation, not an updater: callers own lifecycle and actions.
 * Composed like the Mac boot splash: one muted 32px O, one hairline progress
 * line and one quiet readout. Only the line moves while a download runs.
 */
export function UpdatingScreen({
  title,
  description,
  progressLabel,
  progress,
  state = 'updating',
  details,
  markTitle,
  children,
  actions,
  layout = 'page',
  className,
}: UpdatingScreenProps) {
  const percent =
    typeof progress === 'number' && Number.isFinite(progress)
      ? Math.min(100, Math.max(0, progress))
      : undefined;
  const updating = state === 'updating';
  const markState = MARK_STATE[state];
  const percentLabel =
    updating && percent !== undefined ? `${Math.round(percent)}%` : null;

  return (
    <div
      data-slot='updating-screen'
      data-state={state}
      className={cn(
        'flex w-full flex-col items-center justify-center text-center text-primary-token',
        layout === 'page'
          ? 'min-h-svh bg-surface-0 px-6 py-16'
          : 'px-2 pt-4 pb-2',
        className
      )}
    >
      <div className='flex w-full max-w-sm flex-col items-center gap-4'>
        <span
          aria-hidden='true'
          data-slot='updating-screen-mark'
          title={markTitle ?? undefined}
          className='inline-flex size-8 items-center justify-center text-secondary-token opacity-35'
        >
          <JovieO size={32} state={markState} />
        </span>

        <div
          role='status'
          aria-live='polite'
          aria-atomic='true'
          className='flex w-full flex-col items-center gap-1.5'
        >
          {typeof title === 'string' ? (
            <h1 className='text-base font-semibold tracking-tight text-balance'>
              {title}
            </h1>
          ) : (
            title
          )}
          {typeof description === 'string' ? (
            <p className='max-w-xs text-app leading-relaxed text-secondary-token text-pretty'>
              {description}
            </p>
          ) : (
            description
          )}
        </div>

        {updating ? (
          <div className='flex w-full flex-col items-center gap-2 pt-1'>
            <ProgressBar
              value={percent}
              aria-label={progressLabel}
              className='w-32'
              trackClassName='h-px rounded-none bg-(--color-border-strong)'
              fillClassName='rounded-none bg-(--color-text-secondary-token)'
            />
            <div className='flex min-h-4 flex-wrap items-center justify-center gap-x-1.5 text-2xs tabular-nums text-tertiary-token'>
              {percentLabel ? <span>{percentLabel}</span> : null}
              {percentLabel && details ? (
                <span aria-hidden='true'>·</span>
              ) : null}
              {details}
            </div>
          </div>
        ) : null}

        {children}

        <div className='flex min-h-9 w-full flex-wrap items-center justify-center gap-2.5 pt-2'>
          {actions}
        </div>
      </div>
    </div>
  );
}
