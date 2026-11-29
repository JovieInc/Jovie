'use client';

import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { useOPresence } from '@/components/organisms/o-presence/OPresenceProvider';
import { usePageComposerId } from '@/components/organisms/o-presence/PageComposerHost';
import './ChatInputLeadingSlot.css';

/**
 * The O's anchor inside a page composer (state S3). The 28 px box is always
 * reserved while a page composer is mounted, so the O arriving or leaving
 * never moves the textarea; it shows the mark only while it owns it. Outside
 * a page composer (the floating plate, onboarding) it renders nothing.
 */
function ComposerOAnchor() {
  const hostId = usePageComposerId();
  const { state, pageComposerId } = useOPresence();
  if (hostId === null) return null;
  const owned = state.id === 'S3' && pageComposerId === hostId;
  return (
    <span
      aria-hidden='true'
      data-o-anchor='composer'
      data-o-host={hostId}
      data-o-vacant={owned ? undefined : 'true'}
      className='flex size-7 shrink-0 items-center justify-center'
    >
      {owned ? (
        <span data-o-glyph='' className='chat-input-o-glyph'>
          <BrandLogo
            size='chrome'
            tone='auto'
            variant='jovie'
            rounded
            aria-hidden
          />
        </span>
      ) : null}
    </span>
  );
}

interface ChatInputLeadingSlotProps {
  /** `pill`: the hero pill, with its attach button. `field`: leads the field row. */
  readonly placement: 'pill' | 'field';
  readonly attach?: ReactNode;
}

/** What leads the chat input's row: the O's anchor, then the pill's attach button. */
export function ChatInputLeadingSlot({
  placement,
  attach = null,
}: ChatInputLeadingSlotProps) {
  return (
    <>
      <ComposerOAnchor />
      {placement === 'pill' ? attach : null}
    </>
  );
}
