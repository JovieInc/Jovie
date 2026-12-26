'use client';

import { Button, PlainButton } from '@jovie/ui';
import { RefreshCw, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ChatError } from '@/components/jovie/types';
import { APP_ROUTES } from '@/constants/routes';
import { formatTimeRemaining } from '@/lib/utils/date-formatting';

import { REQUEST_EXHAUSTED } from './onboardingChatTransport.request';

interface OnboardingMessageRecoveryRowProps {
  readonly chatError: ChatError;
  readonly handleRetry: () => void;
  readonly isBusy: boolean;
  readonly isSubmitted: boolean;
}

export function OnboardingMessageRecoveryRow({
  chatError,
  handleRetry,
  isBusy,
  isSubmitted,
}: OnboardingMessageRecoveryRowProps) {
  // `retryAfter` is a DURATION (seconds) captured when the request failed.
  // Convert it to an absolute deadline once per error so re-renders count down
  // toward a fixed point instead of re-adding the duration to the current time
  // (PR #18095 review follow-up). The deadline lives in state, set by an
  // effect keyed on the error, so render never reads a ref.
  const retryAfterKey =
    chatError.retryAfter != null
      ? `${chatError.type}:${chatError.requestId ?? ''}:${chatError.retryAfter}`
      : null;
  const [deadlineState, setDeadlineState] = useState<{
    readonly key: string;
    readonly at: number | null;
  } | null>(null);
  useEffect(() => {
    if (retryAfterKey === null || chatError.retryAfter == null) {
      setDeadlineState(null);
      return;
    }
    const delay = chatError.retryAfter * 1000;
    const expire = () => setDeadlineState({ key: retryAfterKey, at: null });
    if (delay <= 0) {
      expire();
      return;
    }

    setDeadlineState({ key: retryAfterKey, at: Date.now() + delay });
    const timer = setTimeout(expire, delay);
    return () => clearTimeout(timer);
  }, [retryAfterKey, chatError.retryAfter]);
  const retryAfterDeadline =
    deadlineState !== null && deadlineState.key === retryAfterKey
      ? deadlineState.at
      : null;

  const canRetry =
    Boolean(chatError.failedMessage) &&
    (retryAfterKey === null ||
      (deadlineState?.key === retryAfterKey && deadlineState.at === null));
  const isRateLimited = chatError.type === 'rate_limit';
  const waitLabel =
    retryAfterDeadline !== null
      ? formatTimeRemaining(retryAfterDeadline)
      : null;

  if (
    chatError.errorCode === REQUEST_EXHAUSTED ||
    chatError.errorCode === 'ONBOARDING_STEP_LIMITED'
  ) {
    return (
      <div
        role='alert'
        data-testid='onboarding-message-recovery'
        className='flex flex-col items-center gap-3 text-center'
      >
        <p className='text-app text-secondary-token'>
          We couldn’t save your choice
        </p>
        <Button
          type='button'
          onClick={handleRetry}
          disabled={isBusy || isSubmitted}
        >
          Try Again
        </Button>
      </div>
    );
  }

  return (
    <div
      className='mb-2 flex w-full items-start gap-3 border-y border-subtle px-1 py-3 text-xs leading-5'
      data-testid='onboarding-message-recovery'
      role='alert'
      aria-live='assertive'
      aria-atomic='true'
    >
      <WifiOff
        className='mt-0.5 size-4 shrink-0 text-tertiary-token'
        aria-hidden='true'
      />
      <div className='min-w-0 flex-1'>
        <p className='text-app font-medium text-primary-token'>
          Message paused
        </p>
        <p className='text-secondary-token'>{chatError.message}</p>
        {waitLabel ? (
          <p className='text-secondary-token'>Try again in {waitLabel}.</p>
        ) : null}
        <div className='flex flex-wrap items-center gap-3'>
          {canRetry ? (
            <PlainButton
              onClick={handleRetry}
              disabled={isBusy || isSubmitted}
              className='mt-1.5 inline-flex items-center gap-1.5 text-2xs font-medium text-secondary-token underline-offset-4 transition-colors duration-fast hover:text-primary-token hover:underline focus-visible:text-primary-token focus-visible:underline focus-visible:outline-none disabled:opacity-50'
            >
              <RefreshCw className='size-3.5' aria-hidden='true' />
              Retry message
            </PlainButton>
          ) : null}
          {isRateLimited ? (
            <Link
              href={APP_ROUTES.SIGNUP}
              className='mt-1.5 inline-flex items-center text-2xs font-medium text-secondary-token underline-offset-4 transition-colors duration-fast hover:text-primary-token hover:underline focus-visible:text-primary-token focus-visible:underline focus-visible:outline-none'
            >
              Create a free account to keep going
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
