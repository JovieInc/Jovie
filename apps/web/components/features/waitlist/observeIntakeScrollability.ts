import type { Dispatch, SetStateAction } from 'react';

interface IntakeScrollability {
  conversation: boolean;
  context: boolean;
}

// Only overflowing regions need a keyboard stop. Observe content as well as
// the viewport so answers, font loading and window resizing stay in sync.
export function observeIntakeScrollability(
  regions: readonly [HTMLElement | null, HTMLElement | null],
  setScrollable: Dispatch<SetStateAction<IntakeScrollability>>
) {
  const measure = () => {
    const [conversation = false, context = false] = regions.map(node =>
      Boolean(node && node.scrollHeight > node.clientHeight + 1)
    );
    setScrollable(previous =>
      previous.conversation === conversation && previous.context === context
        ? previous
        : { conversation, context }
    );
  };
  const observer = new ResizeObserver(measure);
  for (const node of regions) {
    if (!node) continue;
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
  }
  measure();
  return () => observer.disconnect();
}
