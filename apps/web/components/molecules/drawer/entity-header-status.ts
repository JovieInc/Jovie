import type { ComponentType } from 'react';

// Shared vocabulary for the entity header status glyph and event stamps.
// Types and class maps only: the rendering stays in EntityHeader.tsx so the
// rail header keeps one component owner.

export type EntityHeaderStatusTone =
  | 'neutral'
  | 'positive'
  | 'warning'
  | 'danger';

export interface EntityHeaderStatusGlyphProps {
  /** Icon component only — the state name is never rendered as visible text. */
  readonly icon: ComponentType<{
    readonly className?: string;
    readonly 'aria-hidden'?: boolean;
  }>;
  /** State name — surfaced via tooltip (hover) and aria-label (assistive tech). */
  readonly label: string;
  readonly tone?: EntityHeaderStatusTone;
  readonly className?: string;
}

export const STATUS_GLYPH_TONE_CLASSNAME: Record<
  EntityHeaderStatusTone,
  string
> = {
  neutral: 'text-tertiary-token',
  positive: 'text-success',
  warning: 'text-warning',
  danger: 'text-error',
};

export function eventDateStamp(value?: string | null) {
  if (!value) return null;
  const date = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value
  );
  if (Number.isNaN(date.getTime())) return null;
  return {
    month: date
      .toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
      .toUpperCase(),
    day: date.toLocaleString('en-US', { day: 'numeric', timeZone: 'UTC' }),
  };
}
