'use client';

import { Button, PlainButton, SimpleTooltip } from '@jovie/ui';
import { ArrowUp, Loader2, Mic, MicOff, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useRef } from 'react';
import { cn } from '@/lib/utils';
import {
  CHAT_COMPOSER_ATTACH_ARIA_LABEL,
  CHAT_COMPOSER_SEND_ARIA_LABEL,
  CHAT_COMPOSER_STOP_ARIA_LABEL,
} from '../chat-composer-copy';
import { ComposerOAnchor } from './ChatInputLeadingSlot';
import { TRANSITION_FAST } from './chat-motion';

/**
 * Toolbar primitives for the morphing chat composer.
 *
 * Three pieces, exposed independently so the surface can place them itself:
 *   - <ComposerAttachButton>: leading + button → shared composer command palette.
 *   - <ComposerMicButton>: trailing push-to-talk mic control.
 *   - <ComposerSendButton>: trailing primary send / stop.
 *
 * Pulled out of ChatInput to keep that file focused on layout + state.
 */

function getButtonIcon(showStop: boolean): {
  key: string;
  icon: React.ReactNode;
} {
  if (showStop) {
    return {
      key: 'stop',
      icon: <span className='block h-3 w-3 rounded-sm bg-current' />,
    };
  }
  return {
    key: 'send',
    icon: <ArrowUp className='h-4 w-4' strokeWidth={2.35} />,
  };
}

export interface ComposerSendButtonProps {
  readonly canSend: boolean;
  readonly canInterruptAndSend?: boolean;
  readonly isStreaming: boolean;
  readonly reducedMotion: boolean | null;
  readonly onMouseDown: (event: React.MouseEvent<HTMLButtonElement>) => void;
  readonly onSend?: () => void;
  readonly onInterruptAndSend?: () => void;
  readonly onStop?: () => void;
}

export function ComposerSendButton({
  canSend,
  canInterruptAndSend = false,
  isStreaming,
  reducedMotion,
  onMouseDown,
  onSend,
  onInterruptAndSend,
  onStop,
}: ComposerSendButtonProps) {
  const showStop = isStreaming && Boolean(onStop) && !canInterruptAndSend;
  const { key, icon } = getButtonIcon(showStop);
  const motionInit = reducedMotion ? undefined : { scale: 0.5, opacity: 0 };
  const isInteractive = showStop || canSend || canInterruptAndSend;

  const actionLabel = canInterruptAndSend
    ? 'Interrupt and send'
    : showStop
      ? CHAT_COMPOSER_STOP_ARIA_LABEL
      : CHAT_COMPOSER_SEND_ARIA_LABEL;
  // When empty, keep the same accessible name (tests + AT) but clarify the
  // disabled reason in the hover tooltip — disabled buttons need a span wrapper
  // so the tooltip trigger can still receive pointer events.
  const tooltipContent =
    showStop || canSend ? actionLabel : 'Type a message to send';

  return (
    <SimpleTooltip content={tooltipContent}>
      {/* SimpleTooltip makes its trigger focusable by default. The wrapper is
          only a pointer target for the disabled-state tooltip, so keep it out
          of the tab order; the named button inside is the stop. */}
      <span
        tabIndex={-1}
        className={cn(
          'inline-flex shrink-0',
          !isInteractive && 'cursor-not-allowed'
        )}
      >
        <PlainButton
          type='button'
          onMouseDown={onMouseDown}
          onClick={
            showStop
              ? onStop
              : canInterruptAndSend
                ? onInterruptAndSend
                : onSend
          }
          disabled={!showStop && !canSend && !canInterruptAndSend}
          className={cn(
            // 36px face, 44px hit target (JOV-4411): enlarge the pointer area
            // via a pseudo-element, never the visible control.
            'system-b-chat-composer-primary-action relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
            'before:absolute before:left-1/2 before:top-1/2 before:h-11 before:w-11 before:-translate-x-1/2 before:-translate-y-1/2',
            !isInteractive && 'cursor-not-allowed'
          )}
          aria-label={actionLabel}
        >
          <AnimatePresence mode='wait' initial={false}>
            <motion.span
              key={key}
              initial={motionInit}
              animate={{ scale: 1, opacity: 1 }}
              exit={motionInit}
              transition={TRANSITION_FAST}
              className='flex items-center justify-center'
            >
              {icon}
            </motion.span>
          </AnimatePresence>
        </PlainButton>
      </span>
    </SimpleTooltip>
  );
}

export interface ComposerAttachButtonProps {
  readonly isFileProcessing: boolean;
  readonly plusMenuOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onMouseDown: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

export function ComposerAttachButton({
  isFileProcessing,
  plusMenuOpen,
  onOpenChange,
  onMouseDown,
}: ComposerAttachButtonProps) {
  const isProcessing = isFileProcessing;

  return (
    <SimpleTooltip content='Add files, skills or references'>
      <Button
        type='button'
        variant='ghost'
        size='icon'
        onMouseDown={onMouseDown}
        onClick={() => onOpenChange(!plusMenuOpen)}
        disabled={isProcessing}
        className={cn(
          'composer-add h-9 w-9 shrink-0 rounded-full border border-transparent bg-transparent text-tertiary-token hover:border-subtle hover:bg-surface-1 hover:text-primary-token',
          plusMenuOpen && 'border-subtle bg-surface-1 text-primary-token',
          'disabled:cursor-not-allowed disabled:opacity-50'
        )}
        aria-label={CHAT_COMPOSER_ATTACH_ARIA_LABEL}
        aria-haspopup='listbox'
        aria-expanded={plusMenuOpen}
      >
        {isProcessing ? (
          <Loader2 className='h-4 w-4 animate-spin' strokeWidth={2.25} />
        ) : (
          <ComposerOAnchor
            icon={
              <Plus
                aria-hidden
                className='composer-plus h-4 w-4'
                strokeWidth={2.25}
              />
            }
          />
        )}
      </Button>
    </SimpleTooltip>
  );
}

export interface ComposerMicButtonProps {
  readonly buttonRef?: React.Ref<HTMLButtonElement>;
  readonly isListening: boolean;
  readonly isSupported: boolean;
  /**
   * When dictation is unavailable but the OS offers its own (Electron
   * desktop), the mic stays pressable and shows this guidance on press.
   */
  readonly unavailableHint?: string | null;
  readonly onPreserveFocus: (
    event: React.MouseEvent<HTMLButtonElement>
  ) => void;
  readonly onPushStart: () => void;
  readonly onPushEnd: () => void;
  readonly onToggle: () => void;
  readonly onUnavailable?: () => void;
}

export function ComposerMicButton({
  buttonRef,
  isListening,
  isSupported,
  unavailableHint = null,
  onPreserveFocus,
  onPushStart,
  onPushEnd,
  onToggle,
  onUnavailable,
}: ComposerMicButtonProps) {
  const suppressClickToggleRef = useRef(false);
  const hasHint = !isSupported && Boolean(unavailableHint);

  const label = isSupported
    ? isListening
      ? 'Release to stop dictation'
      : 'Hold to dictate'
    : 'Show how to dictate';

  const tooltip = isSupported
    ? isListening
      ? 'Release to stop dictation'
      : 'Hold to dictate · press to toggle'
    : (unavailableHint ?? '');

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      onPreserveFocus(event);
      if (!isSupported) return;
      suppressClickToggleRef.current = false;
      if (typeof event.currentTarget.setPointerCapture === 'function') {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      onPushStart();
    },
    [isSupported, onPreserveFocus, onPushStart]
  );

  const handlePointerEnd = useCallback(() => {
    if (!isSupported) return;
    suppressClickToggleRef.current = true;
    onPushEnd();
  }, [isSupported, onPushEnd]);

  const handleClick = useCallback(() => {
    if (!isSupported) {
      if (hasHint) onUnavailable?.();
      return;
    }
    if (suppressClickToggleRef.current) {
      suppressClickToggleRef.current = false;
      return;
    }
    onToggle();
  }, [hasHint, isSupported, onToggle, onUnavailable]);

  // No speech API and no system dictation to point at: the mic has no
  // working path in this runtime, so it is not rendered (JOV-INV-046).
  if (!isSupported && !hasHint) return null;

  return (
    <SimpleTooltip content={tooltip}>
      <Button
        ref={buttonRef}
        type='button'
        variant='ghost'
        size='icon'
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={isListening ? handlePointerEnd : undefined}
        onClick={handleClick}
        data-testid='dictation-toggle'
        data-active={isListening ? 'true' : undefined}
        className={cn(
          'h-9 w-9 shrink-0 touch-none select-none border border-transparent bg-surface-0 hover:border-subtle hover:bg-surface-1 hover:text-primary-token',
          !isSupported
            ? 'text-tertiary-token'
            : !isListening && 'text-tertiary-token',
          isListening && 'border-default bg-surface-2 text-primary-token',
          'disabled:cursor-not-allowed disabled:opacity-50'
        )}
        aria-label={label}
        aria-pressed={isListening}
      >
        {isListening ? (
          <MicOff className='h-4 w-4' strokeWidth={2.25} />
        ) : (
          <Mic className='h-4 w-4' strokeWidth={2.25} />
        )}
      </Button>
    </SimpleTooltip>
  );
}
