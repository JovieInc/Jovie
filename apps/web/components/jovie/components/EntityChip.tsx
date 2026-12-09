'use client';

import { PlainButton } from '@jovie/ui';
import { X } from 'lucide-react';
import Image from 'next/image';
import { type CSSProperties, type MouseEvent, useState } from 'react';
import { ENTITY_KIND_LABEL, type EntityKind } from '@/lib/chat/tokens';
import {
  ENTITY_KIND_ACCENT_GROUP,
  ENTITY_KIND_ACCENT_VAR,
  ENTITY_KIND_ICON,
} from './entity-accent';

export interface EntityChipData {
  readonly kind: EntityKind;
  readonly id: string;
  readonly label: string;
  readonly thumbnail?: string;
}

/** Surface tone for the skill and attachment chips that share chip rows. */
export type EntityChipTone = 'onLight' | 'onDark';

interface EntityChipProps {
  readonly data: EntityChipData;
  /** `input` is the composer density (28px); `transcript` sits in a bubble (24px). */
  readonly variant?: 'input' | 'transcript';
  readonly state?: 'ready' | 'unavailable';
  /** Marks chip atomic for contenteditable: sets contentEditable="false" + data attributes so input handlers can detect it. */
  readonly isInputChip?: boolean;
  /** Receives the click so a keyboard removal (detail 0) can move focus on. */
  readonly onRemove?: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly removeLabel?: string;
}

/**
 * Non-interactive presentational chip primitive. Interaction (click, popover,
 * keyboard activation) is the wrapper's job — wrapping `EntityChip` in
 * `PopoverTrigger asChild` or another button is how the chip becomes
 * actionable. This split exists so the chip can be safely composed inside
 * triggers without creating nested interactive elements.
 *
 * Greys carry the chip and the label takes the surface's own ink, so it reads
 * in the composer and in either bubble, light or dark. The group accent shows
 * only as the kind glyph, a thin ring around the thumbnail and the hover edge.
 */
export function EntityChip({
  data,
  variant = 'input',
  state = 'ready',
  isInputChip = false,
  onRemove,
  removeLabel,
}: EntityChipProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const kindLabel = ENTITY_KIND_LABEL[data.kind];
  const group = ENTITY_KIND_ACCENT_GROUP[data.kind];
  const label = data.label.trim() || kindLabel;
  const KindIcon = ENTITY_KIND_ICON[data.kind];
  const showImage =
    state === 'ready' &&
    Boolean(data.thumbnail) &&
    group !== 'events' &&
    !imageFailed;
  const inputChipAttributes = isInputChip
    ? {
        contentEditable: false,
        'data-entity-chip': 'true',
        'data-entity-kind': data.kind,
        'data-entity-id': data.id,
        'data-entity-label': data.label,
      }
    : {};
  const accentStyle = {
    '--jovie-entity-accent':
      state === 'unavailable'
        ? 'var(--system-b-entity-neutral-accent)'
        : `var(${ENTITY_KIND_ACCENT_VAR[data.kind]})`,
  } as CSSProperties;

  return (
    <span
      {...inputChipAttributes}
      className='system-b-entity-chip'
      style={accentStyle}
      data-testid='entity-chip'
      data-entity-kind={data.kind}
      data-entity-group={group}
      data-entity-state={state}
      data-entity-variant={variant}
      title={`${kindLabel}: ${label}`}
    >
      <span aria-hidden className='system-b-entity-chip-media'>
        {showImage && data.thumbnail ? (
          <Image
            src={data.thumbnail}
            alt=''
            width={16}
            height={16}
            className='system-b-entity-chip-thumbnail'
            data-testid='entity-chip-thumbnail'
            onError={() => setImageFailed(true)}
          />
        ) : (
          <KindIcon
            className='size-3.5'
            strokeWidth={1.6}
            data-testid='entity-chip-kind-icon'
          />
        )}
      </span>
      <span className='system-b-entity-chip-label' dir='auto'>
        {label}
      </span>
      {onRemove ? (
        <PlainButton
          type='button'
          aria-label={removeLabel ?? `Remove ${label}`}
          onMouseDown={event => {
            event.preventDefault();
          }}
          onClick={event => {
            event.preventDefault();
            onRemove(event);
          }}
          className='system-b-entity-chip-remove'
        >
          <X aria-hidden className='size-3' />
        </PlainButton>
      ) : null}
    </span>
  );
}
