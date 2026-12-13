'use client';

import { Badge } from '@jovie/ui';
import type { ReactNode } from 'react';
import { InlineEditRow } from '@/components/shell/InlineEditRow';
import {
  TRACK_TAG_FIELDS,
  TRACK_TAG_LABELS,
  TRACK_TAG_SOURCES,
  type TrackTagField,
} from '@/lib/discography/track-tags';
import { cn } from '@/lib/utils';
import { formatDuration } from '@/lib/utils/formatDuration';

import type { TrackTagEditor } from './useTrackTagEditor';

type TrackMetaSummaryVariant = 'compact' | 'drawer';

export interface TrackMetaSummaryProps {
  readonly title: string;
  readonly trackNumber: number;
  readonly discNumber: number;
  readonly durationMs: number | null;
  readonly isrc?: string | null;
  readonly isExplicit?: boolean;
  readonly artwork?: ReactNode;
  readonly variant?: TrackMetaSummaryVariant;
  readonly className?: string;
  readonly showIsrc?: boolean;
  readonly editor?: TrackTagEditor;
}

const VARIANT_STYLES: Record<
  TrackMetaSummaryVariant,
  {
    container: string;
    number: string;
    title: string;
    meta: string;
  }
> = {
  compact: {
    container: 'space-y-1',
    number: 'text-2xs',
    title: 'text-xs',
    meta: 'text-2xs',
  },
  drawer: {
    container: 'space-y-1.5',
    number: 'text-3xs',
    title: 'text-sm tracking-tight',
    meta: 'text-3xs',
  },
};

export function TrackMetaSummary({
  title,
  trackNumber,
  discNumber,
  durationMs,
  isrc,
  isExplicit = false,
  artwork,
  variant = 'compact',
  className,
  showIsrc = true,
  editor,
}: TrackMetaSummaryProps) {
  const styles = VARIANT_STYLES[variant];
  const trackLabel =
    discNumber > 1 ? `${discNumber}-${trackNumber}` : String(trackNumber);

  return (
    <div
      className={cn(
        artwork ? 'flex items-start gap-3' : styles.container,
        className
      )}
    >
      <div className={cn('min-w-0 flex-1', styles.container)}>
        <div className='flex items-center gap-2'>
          <span
            className={cn('tabular-nums text-tertiary-token', styles.number)}
          >
            {trackLabel}.
          </span>
          {editor ? (
            <dl className='m-0 min-w-0 flex-1'>
              <TrackTagEditRow
                editor={editor}
                field='title'
                fallback={title}
                hideLabel
              />
            </dl>
          ) : (
            <h3
              className={cn(
                'min-w-0 truncate font-semibold text-primary-token',
                styles.title
              )}
            >
              {title}
            </h3>
          )}
          {isExplicit && !editor ? (
            <Badge
              variant='secondary'
              size='sm'
              tone='neutral'
              className='shrink-0'
            >
              E
            </Badge>
          ) : null}
        </div>

        {durationMs != null || (isrc && showIsrc) ? (
          <div
            className={cn(
              'flex items-center gap-2 text-secondary-token',
              styles.meta
            )}
          >
            {durationMs != null && (
              <span className='tabular-nums'>{formatDuration(durationMs)}</span>
            )}
            {isrc && showIsrc ? (
              <span className='font-mono text-3xs tracking-wider text-tertiary-token'>
                {isrc}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {artwork ?? null}
      {editor && <TrackTagRows editor={editor} isExplicit={isExplicit} />}
    </div>
  );
}

export function TrackTagEditRow({
  editor,
  field,
  fallback = '',
  hideLabel,
}: {
  readonly editor: TrackTagEditor;
  readonly field: TrackTagField;
  readonly fallback?: string;
  readonly hideLabel?: boolean;
}) {
  const tag = editor.tags[field];
  let value = fallback;
  if (tag) {
    if (Array.isArray(tag.value)) value = tag.value.join(', ');
    else if (typeof tag.value === 'boolean') value = tag.value ? 'Yes' : 'No';
    else value = tag.value == null ? '' : String(tag.value);
  }

  return (
    <InlineEditRow
      label={TRACK_TAG_LABELS[field]}
      value={value}
      hideLabel={hideLabel}
      valueTone={
        field === 'bpm' ? 'tabular' : field === 'key' ? 'mono' : 'default'
      }
      sourceLabel={tag ? TRACK_TAG_SOURCES[tag.source] : undefined}
      onCommit={draft => editor.commit(field, draft)}
    />
  );
}

export function TrackTagRows({
  editor,
  isExplicit,
}: {
  readonly editor: TrackTagEditor;
  readonly isExplicit: boolean;
}) {
  return (
    <dl className='m-0 flex flex-col'>
      {TRACK_TAG_FIELDS.filter(field => field !== 'title').map(field => (
        <TrackTagEditRow
          key={field}
          field={field}
          editor={editor}
          fallback={
            field === 'explicit' ? (isExplicit ? 'Yes' : 'No') : undefined
          }
        />
      ))}
    </dl>
  );
}
