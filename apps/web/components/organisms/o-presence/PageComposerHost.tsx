'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useId,
} from 'react';
import { useRegisterPageComposer } from './OPresenceProvider';

/** Set inside a page composer: the id its anchor matches against the store. */
const PageComposerIdContext = createContext<string | null>(null);

export function usePageComposerId(): string | null {
  return useContext(PageComposerIdContext);
}

/** True from the moment a message is sent until its reply lands (Breath). */
const PageComposerReplyPendingContext = createContext(false);

export function usePageComposerReplyPending(): boolean {
  return useContext(PageComposerReplyPendingContext);
}

/**
 * Marks its children as the page's own composer (Jovie chat, Ovie Home). While
 * mounted it is the real "a page composer exists" signal: the O leads it (S3),
 * the floating composer stands down. It adds no DOM box of its own, so the
 * composer's layout and ancestry are unchanged; focus finds the textarea
 * through the anchor the chat input renders.
 */
export function PageComposerHost({
  children,
  replyPending = false,
}: {
  readonly children: ReactNode;
  /** A message was sent and its reply is pending: the O breathes once. */
  readonly replyPending?: boolean;
}) {
  const id = useId();
  const focus = useCallback(() => {
    for (const anchor of document.querySelectorAll<HTMLElement>(
      '[data-o-anchor]'
    )) {
      if (anchor.dataset.oHost !== id) continue;
      anchor
        .closest('form')
        ?.querySelector('textarea')
        ?.focus({ preventScroll: true });
    }
  }, [id]);
  useRegisterPageComposer(id, focus);
  return (
    <PageComposerIdContext.Provider value={id}>
      <PageComposerReplyPendingContext.Provider value={replyPending}>
        {children}
      </PageComposerReplyPendingContext.Provider>
    </PageComposerIdContext.Provider>
  );
}
