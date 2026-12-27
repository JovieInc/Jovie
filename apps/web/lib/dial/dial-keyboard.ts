import type { DialEngine } from './dial-engine';
import { PAGE_STEP, TYPEAHEAD_RESET_MS } from './dial-layout';

export interface DialTypeahead {
  text: string;
  at: number;
}

/**
 * The slot a key press moves the dial to, or `null` when the key is not the
 * dial's. Arrows and paging step from the slot the dial is heading for, so on
 * a wrapping wheel Down from the last item lands on the first.
 */
export function dialKeySlot(
  key: string,
  time: number,
  engine: DialEngine,
  labels: readonly string[],
  wrap: boolean,
  typeahead: DialTypeahead
): number | null {
  const count = labels.length;
  const page = wrap ? Math.min(PAGE_STEP, count - 1) : PAGE_STEP;
  switch (key) {
    case 'ArrowDown':
      return engine.targetSlot + 1;
    case 'ArrowUp':
      return engine.targetSlot - 1;
    case 'PageDown':
      return engine.targetSlot + page;
    case 'PageUp':
      return engine.targetSlot - page;
    case 'Home':
      return engine.slotFor(0);
    case 'End':
      return engine.slotFor(count - 1);
    default:
      return typeaheadSlot(key, time, engine, labels, typeahead);
  }
}

function typeaheadSlot(
  key: string,
  time: number,
  engine: DialEngine,
  labels: readonly string[],
  typeahead: DialTypeahead
): number | null {
  if (key.length !== 1 || key === ' ') return null;
  typeahead.text =
    time - typeahead.at > TYPEAHEAD_RESET_MS
      ? key.toLowerCase()
      : typeahead.text + key.toLowerCase();
  typeahead.at = time;
  const from = engine.targetIndex + (typeahead.text.length === 1 ? 1 : 0);
  for (let step = 0; step < labels.length; step++) {
    const index = (from + step) % labels.length;
    if (labels[index]?.toLowerCase().startsWith(typeahead.text)) {
      return engine.slotFor(index);
    }
  }
  return null;
}
