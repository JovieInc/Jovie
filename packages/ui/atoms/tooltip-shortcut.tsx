'use client';

import * as React from 'react';

import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

export interface TooltipShortcutProps {
  /**
   * The label text to display in the tooltip
   */
  readonly label: string;
  /**
   * Which side of the trigger to show the tooltip
   * @default 'top'
   */
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  /**
   * Declares the shape contract for the tooltip content. Toolbar labels are
   * compact by definition; explanatory labels should opt into `rich`.
   */
  readonly contentVariant?: 'compact' | 'rich';
  /** Opens the tooltip on first render, primarily for previews and tours. */
  readonly defaultOpen?: boolean;
  /**
   * The trigger element (button, link, etc.)
   */
  readonly children: React.ReactElement;
}

/** Tooltip wrapper that shows a compact label only (no shortcut keycaps). */
export function TooltipShortcut({
  label,
  side = 'top',
  contentVariant = 'compact',
  defaultOpen,
  children,
}: TooltipShortcutProps) {
  const visibleLabel = label.trim() || 'More information';

  return (
    <Tooltip defaultOpen={defaultOpen}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent contentVariant={contentVariant} side={side}>
        <span
          data-testid='tooltip-label'
          className={contentVariant === 'rich' ? 'min-w-0' : undefined}
        >
          {visibleLabel}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
