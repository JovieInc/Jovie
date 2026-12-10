'use client';

import { Button } from '@jovie/ui/atoms/button';
import { CompositeField } from '@jovie/ui/atoms/composite-field';
import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, useState } from 'react';
import { HandleStatusIcon } from '@/components/features/home/claim-handle/HandleStatusIcon';
import { useHandleValidation } from '@/components/features/home/claim-handle/useHandleValidation';
import { InputAuraFrame } from '@/components/features/home/InputAuraFrame';
import { APP_ROUTES } from '@/constants/routes';
import {
  buildHomepageClaimEntryHref,
  isHomepageDisplayNamePrior,
} from '@/data/homepageClaimEntry';
import { cn } from '@/lib/utils';

interface ProductClaimHandleFormProps {
  readonly domain: string;
  readonly placeholder: string;
  readonly submitLabel: string;
  readonly surface?: 'page' | 'field';
  readonly inputId?: string;
  readonly testIdPrefix?: string;
  readonly submitTestId?: string;
}

export function ProductClaimHandleForm({
  domain,
  placeholder,
  submitLabel,
  surface = 'page',
  inputId = 'product-handle-input',
  testIdPrefix = 'product',
  submitTestId = `${testIdPrefix}-claim-cta`,
}: ProductClaimHandleFormProps) {
  const statusId = `${inputId}-status`;
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [handle, setHandle] = useState('');
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const { handleError, checkingAvail, available, availError } =
    useHandleValidation(handle);

  useLayoutEffect(() => {
    // Retain edits accepted by the native SSR input before client handlers attach.
    // Capture before passive validation updates can render the empty initial draft.
    const earlyDraft = inputRef.current?.value;
    if (earlyDraft) setHandle(earlyDraft.toLowerCase());
  }, []);

  const displayNamePrior = isHomepageDisplayNamePrior(handle);
  // Format errors still show, but display-name priors remain claimable: they
  // route to Spotify search instead of locking `handle=`.
  const unavailable = Boolean(
    (!displayNamePrior && handleError) || availError || available === false
  );
  const statusVisible = Boolean(handle || formSubmitted);
  const statusText = displayNamePrior
    ? 'We’ll look that name up on Spotify after you continue.'
    : handleError
      ? handleError
      : checkingAvail
        ? 'Checking availability…'
        : availError
          ? availError
          : available === false
            ? 'Handle already taken'
            : available === true
              ? `@${handle} is available. Select Claim to continue.`
              : 'Use lowercase letters, numbers, or hyphens (3–24 chars).';

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormSubmitted(true);

    const raw = handle.trim();
    // Display names (spaces / invalid handle chars) become a Spotify-search
    // prior — never `handle=Taylor+Swift` (JOV-10127 entry hygiene).
    if (raw && isHomepageDisplayNamePrior(raw)) {
      setNavigating(true);
      router.push(buildHomepageClaimEntryHref(raw));
      return;
    }

    const normalizedHandle = raw.toLowerCase();
    if (!normalizedHandle || handleError) {
      inputRef.current?.focus();
      return;
    }

    setNavigating(true);
    router.push(buildHomepageClaimEntryHref(normalizedHandle));
  }

  return (
    <form
      data-testid={`${testIdPrefix}-claim-form`}
      action={APP_ROUTES.START}
      method='get'
      onSubmit={handleSubmit}
      className='w-full'
      noValidate
      aria-busy={checkingAvail || navigating}
    >
      <InputAuraFrame treatment='editorial' className='rounded-full'>
        <CompositeField
          shape='pill'
          size='md'
          surface={surface}
          className='w-full'
        >
          <label htmlFor={inputId} className='sr-only'>
            Choose Your Handle
          </label>
          <div className='flex min-w-0 flex-1 items-center'>
            <span className='shrink-0 select-none text-base text-secondary-token'>
              {domain}
            </span>
            <input
              ref={inputRef}
              id={inputId}
              name='handle'
              type='text'
              value={handle}
              onChange={event => setHandle(event.target.value.toLowerCase())}
              placeholder={placeholder}
              autoCapitalize='none'
              autoCorrect='off'
              autoComplete='off'
              aria-label='Choose Your Handle'
              aria-invalid={unavailable ? 'true' : undefined}
              aria-describedby={statusId}
              className={cn(
                // The enclosing CompositeField owns the focus ring (pill-shaped,
                // :focus-within); the input must not paint its own.
                'product-claim-card__handle-input min-w-0 flex-1 bg-transparent text-base text-primary-token',
                unavailable && 'text-error'
              )}
            />
          </div>
          <HandleStatusIcon
            showChecking={checkingAvail}
            handle={handle}
            available={available}
            handleError={handleError}
            unavailable={unavailable}
          />
          <Button
            type='submit'
            size='marketing'
            variant='primary'
            // Design-noise: never grey-disable for field validity; validate on submit.
            disabled={navigating}
            data-testid={submitTestId}
            data-primary-action='true'
            aria-busy={checkingAvail || navigating}
            className='shrink-0'
          >
            {submitLabel}
          </Button>
        </CompositeField>
      </InputAuraFrame>
      <p
        id={statusId}
        data-testid={`${testIdPrefix}-handle-status`}
        className={cn(
          'min-h-5 px-1 pt-2 text-xs text-secondary-token',
          unavailable && 'text-error',
          available === true && !unavailable && 'text-success'
        )}
        aria-live='polite'
        role={formSubmitted && handleError ? 'alert' : undefined}
        aria-hidden={statusVisible ? undefined : 'true'}
      >
        {statusVisible ? statusText : '\u00A0'}
      </p>
    </form>
  );
}
