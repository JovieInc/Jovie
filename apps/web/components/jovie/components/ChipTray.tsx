'use client';

import { type MouseEvent, useRef } from 'react';
import { skillById } from '@/lib/commands/registry';
import { cn } from '@/lib/utils';
import type { TrayChip } from '../hooks/useChipTray';
import { EntityChip } from './EntityChip';
import { useEntityResolution } from './EntityResolutionProvider';
import { SkillChip } from './SkillChip';

interface ChipTrayProps {
  readonly chips: readonly TrayChip[];
  readonly onRemoveAt: (index: number) => void;
  readonly className?: string;
}

/**
 * Renders the input chip tray — skills as labeled pills, entity mentions as
 * EntityChip pills. Each chip has a small close button for explicit removal.
 * Backspace-on-empty-textarea removal is handled by the parent (ChatInput).
 *
 * A keyboard removal never drops focus to the page: it moves to the remove
 * button now at the same place, else the previous chip's, else the composer.
 */
export function ChipTray({ chips, onRemoveAt, className }: ChipTrayProps) {
  const trayRef = useRef<HTMLDivElement>(null);
  if (chips.length === 0) return null;

  const removeAt = (index: number, event: MouseEvent<HTMLButtonElement>) => {
    const fromKeyboard = event.detail === 0;
    const field = trayRef.current?.parentElement ?? null;
    onRemoveAt(index);
    if (!fromKeyboard) return;
    requestAnimationFrame(() => {
      const buttons = trayRef.current?.querySelectorAll('button') ?? [];
      const next = buttons[Math.min(index, buttons.length - 1)];
      if (next) next.focus();
      else field?.querySelector('textarea')?.focus();
    });
  };

  return (
    <div
      ref={trayRef}
      data-testid='chat-input-chip-tray'
      className={cn('contents', className)}
    >
      {chips.map((chip, i) => {
        if (chip.type === 'skill') {
          const label = skillById(chip.id)?.label ?? chip.id;
          return (
            <SkillChip
              key={chip.uid}
              label={label}
              onRemove={event => removeAt(i, event)}
            />
          );
        }
        return (
          <TrayEntityChip
            key={chip.uid}
            chip={chip}
            onRemove={event => removeAt(i, event)}
          />
        );
      })}
    </div>
  );
}

function TrayEntityChip({
  chip,
  onRemove,
}: {
  readonly chip: Extract<TrayChip, { type: 'entity' }>;
  readonly onRemove: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  // Outside an EntityResolutionProvider this returns nothing and the kind
  // glyph shows, so the draft chip matches the sent one when data exists.
  const { ref } = useEntityResolution(chip.kind, chip.id);
  return (
    <EntityChip
      data={{ ...chip, thumbnail: ref?.thumbnail }}
      variant='input'
      onRemove={onRemove}
    />
  );
}
