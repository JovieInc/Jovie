'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ChatInput } from '@/components/jovie/components/ChatInput';
import { CardFailureBar, useCardFailure } from '../CardFailureProvider';
import { floatingComposerHref, shouldCompactOnPlay } from './floating-composer';
import { useOFloatingDraft, useOPresence } from './OPresenceProvider';
import './OFloatingComposer.css';

export const O_FLOATING_COMPOSER_TEST_ID = 'o-floating-composer';

/** How long the close animation runs, read from the plate's own style. */
function leaveMs(plate: HTMLElement | null): number {
  if (!plate) return 0;
  const raw = getComputedStyle(plate).animationDuration;
  const seconds = Number.parseFloat(raw);
  if (!Number.isFinite(seconds)) return 0;
  return (raw.endsWith('ms') ? seconds : seconds * 1000) + 50;
}

/**
 * S4: the floating composer at the sidebar foot. It is the chat input and
 * nothing else (no transcript, reply or panel); sending hands the message to
 * the main chat page. It is loaded lazily on the first open, so idle shells
 * never ship the chat input.
 */
export default function OFloatingComposer({
  chatHref,
  placeholder,
}: {
  readonly chatHref: string;
  readonly placeholder: string;
}) {
  const failed = useCardFailure();
  const { floating, nowPlaying } = useOPresence();
  const [draft, setDraft] = useOFloatingDraft();
  const router = useRouter();
  const plateRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const { open, available, close } = floating;
  const [leaving, setLeaving] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  const audioActive = nowPlaying !== null;
  const wasAudioActive = useRef(audioActive);

  // Close: the plate leaves by scale and opacity, then unmounts. A page
  // composer taking over (not available) leaves at once, with no closing plate.
  if (open !== prevOpen) {
    setPrevOpen(open);
    setLeaving(!open && available);
  } else if (leaving && (open || !available)) {
    setLeaving(false);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(
      () => setLeaving(false),
      leaveMs(plateRef.current)
    );
    return () => clearTimeout(timer);
  }, [leaving]);

  // Open: focus moves into the textarea.
  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  // Play starts: an open, empty, unfocused plate compacts into the O. A draft
  // or a focused caret stays exactly where it is; only the mark leaves.
  useEffect(() => {
    const started = audioActive && !wasAudioActive.current;
    wasAudioActive.current = audioActive;
    if (!started || !open) return;
    const focusInside = Boolean(
      plateRef.current?.contains(document.activeElement)
    );
    if (shouldCompactOnPlay({ draft: draftRef.current, focusInside })) close();
  }, [audioActive, open, close]);

  // Escape closes the composer and returns focus to the O. The slash menu owns
  // Escape while it is open. A native listener keeps the plate a plain div.
  const mounted = open || leaving;
  useEffect(() => {
    const plate = plateRef.current;
    if (!plate || !mounted) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      if (plate.querySelector('[role="listbox"]')) return;
      event.stopPropagation();
      close();
      document
        .querySelector('[data-sidebar-o-presence]')
        ?.querySelector<HTMLElement>('[data-sidebar-o-button]')
        ?.focus({ preventScroll: true });
    };
    plate.addEventListener('keydown', onKeyDown);
    return () => plate.removeEventListener('keydown', onKeyDown);
  }, [mounted, close]);

  // One composer at a time: a page composer takes over at once.
  if (!available || (!open && !leaving)) return null;

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    close();
    router.push(floatingComposerHref(chatHref, text));
  };

  return (
    <div
      ref={plateRef}
      id={floating.plateId}
      data-testid={O_FLOATING_COMPOSER_TEST_ID}
      data-o-floating-composer=''
      data-state={open ? 'open' : 'closing'}
      inert={open ? undefined : true}
      className='o-floating-plate absolute inset-x-(--app-shell-sidebar-inset) bottom-full z-popover mb-1 min-w-72'
    >
      <div className='o-floating-plate-content'>
        {failed ? (
          <CardFailureBar />
        ) : (
          <ChatInput
            ref={inputRef}
            variant='compact'
            value={draft}
            onChange={setDraft}
            onSubmit={event => {
              event?.preventDefault?.();
              send();
            }}
            isLoading={false}
            isSubmitting={false}
            placeholder={placeholder}
          />
        )}
      </div>
    </div>
  );
}
