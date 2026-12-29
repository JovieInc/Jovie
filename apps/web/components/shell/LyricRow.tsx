'use client';

import { CompositeField, HostDrawnInput, PlainButton } from '@jovie/ui';
import { GripVertical } from 'lucide-react';
import React from 'react';
import { formatTime } from '@/lib/format-time';
import { cn } from '@/lib/utils';
import type { LyricLine } from './LyricsView.types';

// Ion-accent pill-chip + tinted bg used for selected/focused rows in edit mode.
// Mirrors the shell-v1 SELECTED_ROW_CLASSES vocabulary so the row treatment
// reads consistently across views.
const SELECTED_ROW_CLASSES = [
  'data-[selected]:bg-accent/[0.06]',
  'data-[focused]:bg-accent/[0.04]',
  'before:absolute before:left-0.5 before:top-1/2 before:-translate-y-1/2',
  'before:h-3.5 before:w-1 before:rounded-full before:bg-accent/0',
  'data-[focused]:before:bg-accent/85',
  'data-[selected]:before:bg-accent/85',
  'before:transition-colors before:duration-subtle before:ease-subtle',
].join(' ');

/**
 * LyricRow — single line in the lyrics list.
 *
 * Display mode: a full-width seek button styled like a centered lyric. Big
 * for the active line, soft-faded otherwise.
 *
 * Edit mode: grip + time-stamp button + inline editable text. The input's
 * focus event drives the row's `onFocus`; no row-level click handler.
 *
 * Pure presentational — caller owns line state, focus, edit mode.
 *
 * Memoized for shell handoff rot 9 (high-churn over real timed LyricLine
 * data from prod tracks). DS subtle motion + canonical focus rings applied
 * to interactive controls.
 */
export const LyricRow = React.memo(function LyricRow({
  line,
  index,
  isActive,
  isFocused,
  editing,
  onFocus,
  onSeek,
  onStamp,
  onChangeText,
  interactive = true,
}: {
  readonly line: LyricLine;
  readonly index: number;
  readonly isActive: boolean;
  readonly isFocused: boolean;
  readonly editing: boolean;
  readonly onFocus: () => void;
  readonly onSeek: () => void;
  readonly onStamp: () => void;
  readonly onChangeText: (text: string) => void;
  readonly interactive?: boolean;
}) {
  if (!editing) {
    if (!interactive) {
      return (
        <li className='text-center text-xl leading-snug font-display text-secondary-token'>
          {line.text}
        </li>
      );
    }

    // Display mode — the entire row is a seek button. Native <button>
    // gives proper keyboard + Enter/Space + focus ring for free.
    return (
      <li>
        <PlainButton
          type='button'
          onClick={onSeek}
          aria-label={
            line.text.trim() ? undefined : `Seek to line ${index + 1}`
          }
          data-focused={isFocused && !isActive ? '' : undefined}
          className={cn(
            'group/lyric block w-full text-center cursor-pointer select-none bg-transparent border-0 p-0',
            'transition-[color,opacity,transform] duration-subtle ease-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55',
            isActive
              ? 'text-primary-token text-3xl leading-tight font-display opacity-100'
              : // No opacity fade and no tertiary token on the resting
                // line: both drop below WCAG AA contrast (axe
                // color-contrast). Secondary at full opacity carries the
                // inactive read; hover still brightens.
                'text-secondary-token text-xl leading-snug font-display'
          )}
        >
          {line.text}
        </PlainButton>
      </li>
    );
  }

  // Edit mode — input owns focus; row has no click handler. Clicking the
  // input naturally focuses it, which calls onFocus. The row content is one
  // CompositeField, so keyboard focus on the text rings the whole line (grip,
  // stamp and text) and follows the row's radius; the stamp button keeps its
  // own ring. Type and text colour sit on the row and the input inherits them;
  // the margins keep the row's 12px rhythm over the frame's own gap.
  return (
    <li
      data-focused={isFocused && !isActive ? '' : undefined}
      data-selected={isActive ? '' : undefined}
      className={cn(
        'group/lyricedit relative rounded-lg py-1 text-mid font-display transition-colors duration-subtle ease-subtle',
        isActive ? 'text-primary-token' : 'text-secondary-token',
        !isFocused && !isActive && 'hover:bg-surface-1/40',
        SELECTED_ROW_CLASSES
      )}
    >
      <CompositeField shape='md' size='sm' surface='none' className='w-full'>
        <span
          aria-hidden='true'
          className='me-1.5 shrink-0 text-tertiary-token/70 hover:text-secondary-token cursor-grab active:cursor-grabbing transition-colors duration-subtle ease-subtle'
          title={`Drag to reorder line ${index + 1}`}
        >
          <GripVertical className='h-3.5 w-3.5' strokeWidth={2.25} />
        </span>
        <PlainButton
          type='button'
          onClick={onStamp}
          className={cn(
            'me-1.5 shrink-0 h-6 px-1.5 rounded text-3xs tabular-nums font-caption transition-colors duration-subtle ease-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55',
            isActive
              ? 'bg-accent/15 text-accent border border-accent/30'
              : 'text-tertiary-token bg-surface-1 border border-(--app-shell-border) hover:text-primary-token hover:border-accent/40'
          )}
          title='Stamp this line to the current playhead'
        >
          {formatTime(line.startSec)}
        </PlainButton>
        <HostDrawnInput
          type='text'
          value={line.text}
          onChange={e => onChangeText(e.target.value)}
          onFocus={onFocus}
          className='min-w-0 flex-1'
          placeholder='Lyric line'
          aria-label={`Lyric line ${index + 1}`}
        />
      </CompositeField>
    </li>
  );
});
