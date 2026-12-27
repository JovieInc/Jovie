'use client';

import { Button } from '@jovie/ui';
import { type ReactNode, useState } from 'react';

import { cn } from '@/lib/utils';
import {
  CHAT_EMPTY_HEADING,
  CHAT_EMPTY_ROTATE_SAMPLES,
  type ChatEmptyRotateSample,
  DESKTOP_CONTENT_GRID_ANCHOR,
  takeNextEmptyChatSample,
} from '../chat-empty-starters';
import { CHAT_CONTENT_SHELL_CLASSNAME } from '../chat-layout';

import { ChatEmptyStateGreeting } from './ChatEmptyStateGreeting';
import { ChatFollowUps } from './ChatFollowUps';

const starters = CHAT_EMPTY_ROTATE_SAMPLES.slice(0, 3).map(({ prompt }) => ({
  label: prompt,
  prompt,
}));

const WELCOME_STACK_CLASSNAME =
  'flex min-h-40 w-full shrink-0 flex-col items-center justify-center gap-5 text-center';

export function ChatEmptyStateSamplePreview({
  sample,
}: {
  readonly sample: ChatEmptyRotateSample;
}) {
  return (
    <div
      className='flex w-full max-w-md flex-col gap-2'
      data-sample-id={sample.id}
      data-sample-prompt={sample.prompt}
      data-testid='chat-empty-state-sample'
    >
      <div className='system-b-chat-message-row justify-end'>
        <div
          className='system-b-chat-user-bubble'
          data-bubble-shape='pill'
          data-testid='chat-empty-state-sample-user'
        >
          <div className='system-b-chat-user-text'>{sample.prompt}</div>
        </div>
      </div>
      <div className='system-b-chat-message-row justify-start'>
        <div
          className='system-b-chat-message-reply'
          data-testid='chat-empty-state-sample-reply'
        >
          {sample.reply}
        </div>
      </div>
    </div>
  );
}

/**
 * Role-neutral New Chat entry: locked `Just ask` heading plus one rotating
 * executable sample conversation. Layout-stable: heading + sample always
 * render inside reserved space so rotation and load cannot move the composer.
 */
export function ChatEmptyStateWelcome({
  onSelectSample,
}: {
  readonly onSelectSample?: (prompt: string) => void;
}) {
  const [sample] = useState(() => takeNextEmptyChatSample());

  return (
    <div
      className={WELCOME_STACK_CLASSNAME}
      data-testid='chat-empty-state-welcome'
    >
      <h2
        className='relative z-10 shrink-0 text-2xl font-semibold text-primary-token'
        data-testid='chat-empty-state-greeting'
      >
        {CHAT_EMPTY_HEADING}
      </h2>
      {onSelectSample ? (
        <Button
          type='button'
          variant='ghost'
          className='h-auto min-h-0 w-full max-w-md justify-start rounded-2xl p-1 text-left font-normal shadow-none before:hidden hover:bg-transparent hover:text-inherit active:bg-transparent [&>span]:flex [&>span]:w-full [&>span]:flex-col'
          data-testid='chat-empty-state-sample-button'
          onClick={() => onSelectSample(sample.prompt)}
        >
          <span className='sr-only'>Ask </span>
          <div className='w-full'>
            <ChatEmptyStateSamplePreview sample={sample} />
          </div>
        </Button>
      ) : (
        <ChatEmptyStateSamplePreview sample={sample} />
      )}
    </div>
  );
}

/**
 * Empty-chat scaffold.
 *
 * - Welcome (no `above`): Just ask + sample conversation + composer.
 * - Task/scaffold (`above`): cards sit above the composer and scroll when needed; the composer
 *   (and any quick-action rail passed as children) docks to the bottom of the
 *   usable area so the first card is never clipped by mid-viewport absolute
 *   positioning and chips stay reachable without overlapping the dock.
 * - Docked welcome (`showDockedWelcome`, no `above`): the heading and sample
 *   render centered inside the scroll region while the composer keeps its
 *   bottom-docked geometry, so transient affordances can come and go without
 *   moving the composer.
 */
export function ChatEmptyStateComposerRegion({
  above,
  firstChat,
  children,
  fullBleed = false,
  hideWelcomeHeader = false,
  stableDocked = false,
  showDockedWelcome = false,
  alignAbove = 'bottom',
  onSelectSample,
}: {
  readonly above?: ReactNode;
  readonly firstChat?: {
    readonly firstName: string | null;
    readonly onSelect: (prompt: string) => void;
  };
  readonly children: ReactNode;
  /** Let editorial content use the canvas while callers keep the composer constrained. */
  readonly fullBleed?: boolean;
  readonly hideWelcomeHeader?: boolean;
  /** Keep composer geometry docked when transient empty-state affordances hide. */
  readonly stableDocked?: boolean;
  /**
   * In the docked layout with no `above` content, fill the scroll region with
   * the centered welcome (Just ask + sample) instead of blank space.
   */
  readonly showDockedWelcome?: boolean;
  /**
   * Where `above` sits inside the docked scroll region.
   *
   * - `bottom`: flush with the composer; a full-bleed `above` also fills the
   *   region height so editorial content (a briefing) can own the canvas.
   * - `composer`: intrinsic height, pinned just above the docked composer, so
   *   short content (the Home greeting) cannot float in the empty canvas
   *   (MDF-020). Never fills the region.
   * - `center`: centered in the region.
   * - `top`: anchored under the shell header so growth cannot move earlier
   *   turns.
   * - `fill`: exactly the height left above the composer from `lg` and
   *   stacked below `lg` (Ovie Home never scrolls).
   */
  readonly alignAbove?: 'bottom' | 'composer' | 'center' | 'top' | 'fill';
  readonly onSelectSample?: (prompt: string) => void;
}) {
  const showWelcomeHeader = !above && !hideWelcomeHeader;
  const welcome = <ChatEmptyStateWelcome onSelectSample={onSelectSample} />;

  if (above || stableDocked) {
    const ownsTopSpacing = Boolean(stableDocked && !above);
    return (
      <div
        className={cn(
          fullBleed ? 'w-full' : CHAT_CONTENT_SHELL_CLASSNAME,
          'relative flex min-h-full flex-col px-1',
          ownsTopSpacing
            ? 'pt-0 pb-3 max-lg:pb-2 sm:pb-4 lg:pb-5'
            : 'py-4 sm:py-5'
        )}
        data-grid-anchor={DESKTOP_CONTENT_GRID_ANCHOR}
        data-testid='chat-empty-state-composer-region'
        data-layout='docked'
        data-empty-chat-region='true'
        data-top-spacing-owner={ownsTopSpacing ? 'none' : undefined}
      >
        {/* Intrinsic-height inner stack keeps short suggestions near the composer. */}
        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-1 pb-3',
            alignAbove === 'fill' && 'lg:overflow-hidden'
          )}
          data-testid='chat-empty-state-above-scroll'
        >
          {above ? (
            <div
              className={cn(
                'flex shrink-0 flex-col',
                alignAbove === 'center'
                  ? 'my-auto'
                  : alignAbove === 'top'
                    ? 'mt-0'
                    : alignAbove === 'fill'
                      ? 'lg:min-h-0 lg:flex-1 lg:shrink'
                      : 'mt-auto',
                fullBleed && alignAbove === 'bottom' && 'min-h-full'
              )}
              data-empty-chat-suggestions='true'
            >
              {above}
            </div>
          ) : showDockedWelcome && !hideWelcomeHeader ? (
            <div className='flex min-h-full flex-col items-center justify-center text-center'>
              {welcome}
            </div>
          ) : (
            <div className='h-full' aria-hidden='true' />
          )}
        </div>
        {/* Bottom-docked composer + quick-action chips (passed as children) */}
        <div
          className='relative z-10 w-full shrink-0 pt-2'
          data-testid='chat-empty-state-centered-composer'
          data-dock='bottom'
          data-grid-anchor={DESKTOP_CONTENT_GRID_ANCHOR}
        >
          {children}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        fullBleed ? 'w-full' : CHAT_CONTENT_SHELL_CLASSNAME,
        'chat-stagger relative flex min-h-full flex-col items-center justify-center px-1 py-8'
      )}
      data-grid-anchor={DESKTOP_CONTENT_GRID_ANCHOR}
      data-testid='chat-empty-state-composer-region'
      data-layout='centered'
    >
      {firstChat ? (
        <div className='mb-5 w-full'>
          <ChatEmptyStateGreeting firstName={firstChat.firstName} />
        </div>
      ) : null}
      {showWelcomeHeader ? welcome : null}
      <div
        className={`relative z-10 w-full${showWelcomeHeader ? ' mt-6' : ''}`}
        data-testid='chat-empty-state-centered-composer'
        data-grid-anchor={DESKTOP_CONTENT_GRID_ANCHOR}
      >
        {children}
      </div>
      {firstChat ? (
        <div className='mt-3 w-full'>
          <ChatFollowUps items={starters} onSelect={firstChat.onSelect} />
        </div>
      ) : null}
    </div>
  );
}
