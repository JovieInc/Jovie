'use client';

import { useLayoutEffect, useState } from 'react';
import { SINGLE_LINE_MEASURED_HEIGHT } from './useTextareaAutosize';

interface HeroPillLayoutInput {
  readonly isHero: boolean;
  readonly value: string;
  readonly hasChips: boolean;
  /** Height the autosize mirror measured for the draft at the field's width. */
  readonly measuredHeight: number;
  readonly isRootPickerOpen: boolean;
  /** Re-reads the field width and remeasures; runs when the layout flips. */
  readonly remeasure: () => void;
}

/**
 * Whether the hero composer renders as the single-row pill.
 *
 * The pill holds from the first keystroke until the draft needs a second line
 * (swapping to the two-row card on the first character moved the text 38px).
 * Once the card opens it stays until the draft is cleared: the card field is
 * wider, so a width-only rule would flip back and forth at the wrap point.
 * Pill and card give the field different widths, so the flip remeasures in
 * the same commit and never paints a frame at the old width's height.
 */
export function useHeroPillLayout({
  isHero,
  value,
  hasChips,
  measuredHeight,
  isRootPickerOpen,
  remeasure,
}: HeroPillLayoutInput): boolean {
  const hasDraft = value.length > 0 || hasChips;
  const needsCard = hasChips || measuredHeight > SINGLE_LINE_MEASURED_HEIGHT;
  const [cardHeld, setCardHeld] = useState(false);
  useLayoutEffect(() => {
    if (!hasDraft) setCardHeld(false);
    else if (needsCard) setCardHeld(true);
  }, [hasDraft, needsCard]);

  let pill = false;
  if (isHero) {
    const onlyRootSlashQuery =
      isRootPickerOpen && value.trim().startsWith('/') && !hasChips;
    pill = onlyRootSlashQuery || !(needsCard || (cardHeld && hasDraft));
  }

  useLayoutEffect(() => {
    remeasure();
  }, [pill, remeasure]);
  return pill;
}
