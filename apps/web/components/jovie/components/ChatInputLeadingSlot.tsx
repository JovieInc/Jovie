'use client';

import { SimpleTooltip } from '@jovie/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import {
  claimGesture,
  isEditableFocused,
  prefersReducedMotion,
} from '@/components/organisms/o-presence/floating-composer';
import { useOPresence } from '@/components/organisms/o-presence/OPresenceProvider';
import {
  usePageComposerId,
  usePageComposerReplyPending,
} from '@/components/organisms/o-presence/PageComposerHost';
import { cn } from '@/lib/utils';
import './ChatInputLeadingSlot.css';

/**
 * The O's anchor inside a page composer (state S3). The 28 px box is always
 * reserved while a page composer is mounted, so the O arriving or leaving
 * never moves the textarea; it shows the mark only while it owns it. Outside
 * a page composer (the floating plate, onboarding) it renders nothing.
 */
/** Breath is one cycle on the orbit token (2.6 s); this clears it if none ends. */
export const COMPOSER_O_BREATH_CAP_MS = 2600;

/**
 * Breath: one 1.00 to 1.03 to 1.00 swell on the composer's own mark, the
 * moment a reply becomes pending. Only the rising edge counts (a reply already
 * pending on mount never breathes), it spends the shared gesture budget, and
 * it ends by 2.6 s whether or not the animation reports back.
 */
function useBreath(pending: boolean, owned: boolean) {
  const [breathing, setBreathing] = useState(false);
  const wasPending = useRef(pending);
  useEffect(() => {
    const rose = pending && !wasPending.current;
    wasPending.current = pending;
    if (!rose || !owned) return;
    if (
      claimGesture({
        kind: 'breath',
        origin: 'event',
        now: Date.now(),
        editableFocused: isEditableFocused(),
        reducedMotion: prefersReducedMotion(),
      })
    )
      setBreathing(true);
  }, [pending, owned]);
  useEffect(() => {
    if (!breathing) return;
    const timer = setTimeout(
      () => setBreathing(false),
      COMPOSER_O_BREATH_CAP_MS
    );
    return () => clearTimeout(timer);
  }, [breathing]);
  return [breathing, () => setBreathing(false)] as const;
}

type AnchorProps = { readonly children?: ReactNode };
export function ComposerOAnchor({ children }: AnchorProps) {
  const replyPending = usePageComposerReplyPending();
  const hostId = usePageComposerId();
  const { state, pageComposerId } = useOPresence();
  const owned =
    hostId !== null && state.id === 'S3' && pageComposerId === hostId;
  const [breathing, endBreath] = useBreath(replyPending, owned);
  if (hostId === null) return children ?? null;
  const visible = Boolean(children) || owned;
  const logo = (
    <BrandLogo size={28} tone='muted' variant='jovie' rounded aria-hidden />
  );
  const glyph = visible ? (
    <span
      data-o-glyph=''
      data-breathing={breathing ? 'true' : undefined}
      onAnimationEnd={event => {
        if (event.animationName === 'chat-input-o-breath') endBreath();
      }}
      className='chat-input-o-glyph'
    >
      {children ?? logo}
    </span>
  ) : null;
  if (children)
    return (
      <span aria-hidden data-o-anchor='composer' data-o-host={hostId}>
        {glyph}
      </span>
    );
  return (
    <span className='flex size-8 shrink-0 items-center justify-center'>
      <SimpleTooltip content='Jovie'>
        {/* Decorative for assistive tech, so it must never be a focus stop:
          SimpleTooltip would otherwise make this aria-hidden span tabbable. */}
        <span
          aria-hidden='true'
          tabIndex={-1}
          data-o-anchor='composer'
          data-o-host={hostId}
          data-o-vacant={owned ? undefined : 'true'}
          className={cn(
            'flex size-7 shrink-0 items-center justify-center',
            !owned && 'invisible'
          )}
        >
          {glyph}
        </span>
      </SimpleTooltip>
    </span>
  );
}

interface ChatInputLeadingSlotProps {
  /** `pill`: the hero pill with attach. `field`: leads the field's toolbar. */
  readonly placement: 'pill' | 'field';
  readonly attach?: ReactNode;
}

/** What leads the chat input's row: the standalone mark or the single attachment control. */
export function ChatInputLeadingSlot({
  placement,
  attach = null,
}: ChatInputLeadingSlotProps) {
  return placement === 'pill' && attach ? attach : <ComposerOAnchor />;
}
