'use client';

import type { ReactNode } from 'react';

/** What leads the chat input's hero pill: today only the attach button. */
export function ChatInputLeadingSlot({
  placement,
  attach = null,
}: {
  readonly placement: 'pill' | 'field';
  readonly attach?: ReactNode;
}) {
  return placement === 'pill' ? attach : null;
}
