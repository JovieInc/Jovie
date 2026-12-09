'use client';

import {
  Button,
  CompositeField,
  HostDrawnInput,
  Spinner as LoadingSpinner,
  PlainButton,
} from '@jovie/ui';
import { ArrowRight, Check } from 'lucide-react';
import type { FormEvent, RefObject } from 'react';
import { AUTH_SURFACE } from '@/lib/auth/constants';

interface HandleValidationState {
  readonly available: boolean;
  readonly checking: boolean;
  readonly error: string | null;
  readonly clientValid: boolean;
  readonly suggestions: readonly string[];
}

interface OnboardingHandleStepProps {
  readonly title: string;
  readonly headingAs?: 'h1' | 'p';
  readonly prompt?: string;
  readonly handleInput: string;
  readonly isHydrated: boolean;
  readonly isReservedHandle?: boolean;
  readonly handleValidation: HandleValidationState;
  readonly stateError: string | null;
  readonly isSubmitting: boolean;
  readonly isTransitioning: boolean;
  readonly ctaDisabledReason: string | null;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onHandleChange: (value: string) => void;
  readonly onSubmit: (e?: FormEvent) => void;
  readonly onSuggestionClick?: (value: string) => void;
  readonly isPendingSubmit?: boolean;
  readonly autoSubmitClaimed?: boolean;
}

function SubmitButtonIcon({
  isLoading,
  checking,
  autoSubmitClaimed,
}: Readonly<{
  isLoading: boolean;
  checking: boolean;
  autoSubmitClaimed: boolean;
}>) {
  if (isLoading || checking) {
    return <LoadingSpinner size='sm' tone='inverse' />;
  }
  if (autoSubmitClaimed) {
    return (
      <Check
        aria-hidden='true'
        className='size-4 animate-in zoom-in duration-cinematic'
      />
    );
  }
  return <ArrowRight aria-hidden='true' className='size-4' />;
}

export function OnboardingHandleStep({
  title,
  headingAs: Heading = 'h1',
  prompt,
  handleInput,
  isHydrated,
  isReservedHandle = false,
  handleValidation,
  stateError,
  isSubmitting,
  isTransitioning,
  ctaDisabledReason,
  inputRef,
  onHandleChange,
  onSubmit,
  onSuggestionClick,
  isPendingSubmit = false,
  autoSubmitClaimed = false,
}: OnboardingHandleStepProps) {
  const disabledReasonId = 'handle-step-disabled-reason';
  const isLoading =
    isSubmitting || (isPendingSubmit && handleValidation.checking);
  const hasError = Boolean(stateError || handleValidation.error);

  // The CTA never greys out on field validity: an empty or unclaimed handle is
  // caught on submit, so the button stays live and the reason is announced.
  const isBusy = isTransitioning || isLoading;
  const handleFormSubmit = (event: FormEvent) => {
    if (ctaDisabledReason) {
      event.preventDefault();
      return;
    }
    onSubmit(event);
  };

  return (
    <div className='mx-auto flex w-full max-w-2xl flex-col gap-6'>
      <div className='space-y-3'>
        <Heading className='text-3xl font-semibold tracking-[-0.04em] text-primary-token sm:text-[2.7rem]'>
          {title}
        </Heading>
        {prompt ? (
          <p className='max-w-xl text-sm leading-6 text-secondary-token sm:text-mid'>
            {prompt}
          </p>
        ) : null}
      </div>

      <form onSubmit={handleFormSubmit} className='space-y-4'>
        <fieldset disabled={!isHydrated} className='min-w-0 space-y-4'>
          {/* Inline input with claim button. CompositeField owns the focus
              ring so it wraps the prefix, the input and the button as one
              pill, never a square ring on the bare input. */}
          <CompositeField shape='pill' size='md' surface='field'>
            {/* Prefix and handle share one group with no gap so the URL
                reads as one string (jov.ie/tim, not "jov.ie/ tim"). */}
            <div className='flex min-w-0 flex-1 items-center text-mid font-semibold tracking-tighter text-primary-token'>
              <span className='text-mid font-semibold whitespace-nowrap text-secondary-token'>
                jov.ie/
              </span>
              <HostDrawnInput
                id='handle-input'
                ref={inputRef}
                name='username'
                aria-label='Claim Your Handle'
                type='text'
                value={handleInput}
                onChange={e =>
                  onHandleChange(
                    e.target.value
                      .toLowerCase()
                      .replaceAll(/\s+/g, '')
                      .replace(/^@+/, '')
                  )
                }
                placeholder='yourname' // ui-casing-allow: literal example placeholder
                autoComplete='username'
                autoCapitalize='none'
                autoCorrect='off'
                spellCheck={false}
                aria-invalid={hasError ? 'true' : undefined}
                className='min-w-0 flex-1'
              />
            </div>
            <Button
              data-testid='onboarding-handle-submit'
              aria-label='Continue'
              type='submit'
              variant='primary'
              size='icon-lg'
              disabled={isBusy}
              aria-describedby={
                ctaDisabledReason ? disabledReasonId : undefined
              }
              className='shrink-0'
            >
              <SubmitButtonIcon
                isLoading={isLoading}
                checking={handleValidation.checking}
                autoSubmitClaimed={autoSubmitClaimed}
              />
            </Button>
          </CompositeField>

          {/* Validation feedback + suggestions — tight under input */}
          <output
            data-testid='onboarding-handle-validation-status'
            className='min-h-5 flex flex-col items-start gap-2'
            aria-live='polite'
          >
            {autoSubmitClaimed && handleInput ? (
              <span className='text-success text-app animate-in fade-in slide-in-from-top-1 duration-cinematic'>
                jov.ie/{handleInput} is yours.
              </span>
            ) : null}
            {!(autoSubmitClaimed && handleInput) &&
            (stateError ||
              (hasError && handleInput && !handleValidation.checking)) ? (
              <span
                data-testid='handle-unavailable'
                className='text-error text-app animate-in fade-in slide-in-from-top-1 duration-cinematic'
              >
                {stateError || handleValidation.error}
              </span>
            ) : null}
            {handleValidation.suggestions.length > 0 && (
              <div className='flex flex-wrap items-center gap-2'>
                <span className='text-xs text-tertiary-token'>Try:</span>
                {handleValidation.suggestions.map(suggestion => (
                  <PlainButton
                    key={suggestion}
                    onClick={() =>
                      onSuggestionClick
                        ? onSuggestionClick(suggestion)
                        : onHandleChange(suggestion)
                    }
                    className={AUTH_SURFACE.pillOption}
                  >
                    jov.ie/{suggestion}
                  </PlainButton>
                ))}
              </div>
            )}
          </output>
        </fieldset>
      </form>
      <span id={disabledReasonId} className='sr-only' aria-live='polite'>
        {ctaDisabledReason ?? ''}
      </span>
    </div>
  );
}
