'use client';

import { Button, CompositeField, HostDrawnInput, PlainButton } from '@jovie/ui';
import { ChevronDown, PencilLine } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AmountSelector } from '@/components/atoms/AmountSelector';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { SmartLinkProviderButton } from '@/features/release/SmartLinkProviderButton';
import {
  normalizeQuantity,
  USD_AMOUNT_CONTRACT,
} from '@/lib/presentation/quantity';
import { cn } from '@/lib/utils';
import { formatDollarAmount } from '@/lib/utils/format-number';

type PaySelectorPresentation = 'default' | 'drawer';

export interface PaymentMethodCapability {
  readonly id: 'apple-pay' | 'venmo';
  readonly label: string;
  readonly availability: 'eligible' | 'available' | 'unavailable';
}

interface PaySelectorProps {
  readonly amounts?: number[];
  readonly onContinue: (amount: number) => void;
  readonly isLoading?: boolean;
  readonly className?: string;
  readonly paymentLabel?: string;
  /**
   * A provider is only rendered when the caller has proven eligibility. The
   * public profile currently supplies Venmo as the truthful fallback.
   */
  readonly paymentMethod?: PaymentMethodCapability;
  readonly presentation?: PaySelectorPresentation;
  readonly primaryLabel?: string;
  readonly otherPaymentOptionsLabel?: string;
  readonly showOtherPaymentOptions?: boolean;
  readonly screenReaderDescription?: string;
}

function formatAmountForScreenReader(amount: number): string {
  return formatDollarAmount(amount);
}

function sanitizeCurrencyInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, '');
  const [whole = '', ...fractionParts] = cleaned.split('.');
  const fraction = fractionParts.join('').slice(0, 2);
  return fraction.length > 0 ? `${whole}.${fraction}` : whole;
}

function parseCustomAmount(value: string): number | null {
  if (value.trim().length === 0) {
    return null;
  }

  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return normalizeQuantity(parsed, USD_AMOUNT_CONTRACT);
}

export function PaySelector({
  amounts = [5, 10, 20],
  onContinue,
  isLoading = false,
  className = '',
  paymentLabel,
  paymentMethod,
  presentation = 'default',
  primaryLabel = 'Continue',
  otherPaymentOptionsLabel = 'Other payment methods',
  showOtherPaymentOptions = false,
  screenReaderDescription,
}: PaySelectorProps) {
  const defaultIdx = Math.floor(Math.max(0, amounts.length - 1) / 2);
  const [selectedIdx, setSelectedIdx] = useState<number>(defaultIdx);
  const [customMode, setCustomMode] = useState(false);
  const [customAmount, setCustomAmount] = useState(
    String(amounts[defaultIdx] ?? 0)
  );
  const [showOtherOptions, setShowOtherOptions] = useState(
    presentation === 'drawer' && showOtherPaymentOptions
  );
  const statusRef = useRef<HTMLDivElement>(null);
  const customInputRef = useRef<HTMLInputElement>(null);

  const selectedAmount = useMemo(() => {
    if (!customMode) {
      return amounts[selectedIdx] ?? amounts[defaultIdx] ?? 0;
    }

    return parseCustomAmount(customAmount) ?? 0;
  }, [amounts, customAmount, customMode, defaultIdx, selectedIdx]);

  const canContinue = selectedAmount > 0;
  const resolvedMethod =
    paymentMethod ??
    (paymentLabel === 'Venmo'
      ? {
          id: 'venmo' as const,
          label: paymentLabel,
          availability: 'available' as const,
        }
      : undefined);
  const isMethodAvailable = resolvedMethod?.availability !== 'unavailable';
  const paymentActionLabel = resolvedMethod
    ? `Pay ${formatAmountForScreenReader(selectedAmount)} with ${resolvedMethod.label}`
    : `${primaryLabel} with ${formatAmountForScreenReader(selectedAmount)}`;

  const handleContinue = useCallback(() => {
    if (!canContinue) {
      return;
    }

    onContinue(selectedAmount);
  }, [canContinue, onContinue, selectedAmount]);

  const handleAmountSelect = useCallback(
    (idx: number) => {
      setSelectedIdx(idx);
      setCustomMode(false);
      const nextAmount = amounts[idx] ?? amounts[defaultIdx] ?? 0;
      setCustomAmount(String(nextAmount));
    },
    [amounts, defaultIdx]
  );

  const handleCustomToggle = useCallback(() => {
    setCustomMode(current => !current);
    setCustomAmount(currentAmount => {
      if (currentAmount.trim().length > 0) {
        return currentAmount;
      }

      return String(amounts[selectedIdx] ?? amounts[defaultIdx] ?? 0);
    });
  }, [amounts, defaultIdx, selectedIdx]);

  useEffect(() => {
    if (customMode) {
      customInputRef.current?.focus();
      customInputRef.current?.select();
    }
  }, [customMode]);

  useEffect(() => {
    if (statusRef.current) {
      statusRef.current.textContent = `${formatAmountForScreenReader(
        selectedAmount
      )} selected`;
    }
  }, [selectedAmount]);

  if (presentation === 'drawer') {
    return (
      <div
        className={cn('w-full space-y-4.5', className)}
        data-presentation='drawer'
        data-test='pay-selector'
      >
        <h3 id='pay-selector-heading' className='sr-only'>
          Select Amount
        </h3>
        {screenReaderDescription ? (
          <p className='sr-only'>{screenReaderDescription}</p>
        ) : null}

        <div className='sr-only' aria-live='polite' ref={statusRef}></div>

        <div className='space-y-4'>
          <div
            className='min-h-32 w-full'
            data-testid='pay-selector-amount-slot'
          >
            <div className='min-h-12'>
              {customMode ? (
                <div className='flex min-h-12 items-center'>
                  <label className='w-full'>
                    <span className='sr-only'>Custom Amount</span>
                    {/* CompositeField owns the pill frame and its
                        radius-following focus ring, so focus wraps the "$"
                        prefix and the amount together, never a square ring on
                        the bare input. Type and colour live on the wrapper;
                        the HostDrawnInput inherits them. */}
                    <div className='text-mid font-semibold tracking-[-0.03em] text-primary-token'>
                      <CompositeField
                        shape='pill'
                        size='md'
                        surface='field'
                        className='w-full'
                      >
                        <span
                          className='font-medium tracking-[-0.04em] text-tertiary-token'
                          aria-hidden='true'
                        >
                          $
                        </span>
                        <HostDrawnInput
                          ref={customInputRef}
                          type='text'
                          inputMode='decimal'
                          value={customAmount}
                          onChange={event => {
                            setCustomAmount(
                              sanitizeCurrencyInput(event.currentTarget.value)
                            );
                          }}
                          placeholder='0.00'
                          className='min-w-0 flex-1 self-stretch'
                          aria-label='Custom Amount'
                        />
                      </CompositeField>
                    </div>
                  </label>
                </div>
              ) : (
                <fieldset
                  className='m-0 grid grid-cols-3 gap-2 border-0 p-0'
                  aria-label='Amount Options'
                >
                  {amounts.map((amount, idx) => {
                    const isSelected = idx === selectedIdx;
                    return (
                      <AmountSelector
                        key={amount}
                        amount={amount}
                        isSelected={isSelected}
                        onClick={handleAmountSelect}
                        index={idx}
                        className={
                          isSelected
                            ? undefined
                            : 'border-subtle bg-surface-1 hover:border-default hover:bg-surface-2'
                        }
                        ariaLabel={`Select ${formatAmountForScreenReader(amount)} payment amount`}
                      />
                    );
                  })}
                </fieldset>
              )}
            </div>
          </div>

          <SmartLinkProviderButton
            label={
              isLoading
                ? `Opening ${resolvedMethod?.label ?? 'payment'}…`
                : paymentActionLabel
            }
            ariaLabel={
              isLoading
                ? `Opening ${resolvedMethod?.label ?? 'payment'}… ${paymentActionLabel}`
                : paymentActionLabel
            }
            primary
            onClick={handleContinue}
            disabled={isLoading || !canContinue || !isMethodAvailable}
            icon={
              resolvedMethod?.id === 'venmo' ? (
                <SocialIcon
                  platform='venmo'
                  size={20}
                  className='shrink-0'
                  aria-hidden
                />
              ) : null
            }
          />

          <PlainButton
            type='button'
            onClick={handleCustomToggle}
            className='relative inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full border border-subtle bg-surface-1 px-4 text-app font-medium tracking-[-0.015em] text-secondary-token transition-[border-color,background-color,color] duration-subtle hover:border-default hover:bg-surface-2 hover:text-primary-token'
            aria-pressed={customMode}
            aria-controls='pay-selector-heading'
          >
            <span>Custom Amount</span>
            <PencilLine className='h-3.5 w-3.5' aria-hidden='true' />
          </PlainButton>

          {showOtherPaymentOptions && paymentLabel ? (
            <div className='space-y-3.5'>
              <PlainButton
                type='button'
                onClick={() => setShowOtherOptions(open => !open)}
                className='relative flex h-auto min-h-7 w-full items-center gap-3.5 rounded-full text-app font-medium tracking-[-0.015em] text-tertiary-token transition-colors duration-subtle hover:bg-transparent hover:text-primary-token'
                aria-expanded={showOtherOptions}
              >
                <span className='h-px flex-1 bg-subtle' />
                <span>{otherPaymentOptionsLabel}</span>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 shrink-0 transition-transform duration-subtle',
                    showOtherOptions && 'rotate-180'
                  )}
                  aria-hidden='true'
                />
                <span className='h-px flex-1 bg-subtle' />
              </PlainButton>

              <div
                className={cn(
                  'overflow-hidden transition-[max-height,opacity] duration-subtle',
                  showOtherOptions
                    ? 'max-h-24 opacity-100'
                    : 'max-h-0 opacity-0'
                )}
              >
                {showOtherOptions ? (
                  <PlainButton
                    type='button'
                    onClick={handleContinue}
                    disabled={isLoading || !canContinue}
                    className='relative flex h-12 w-full items-center justify-center gap-3 rounded-full border border-subtle bg-surface-1 px-5 text-sm font-medium tracking-[-0.015em] text-primary-token transition-[border-color,background-color,opacity] duration-subtle hover:border-default hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50'
                    aria-label={`Continue with ${paymentLabel} for ${formatAmountForScreenReader(selectedAmount)}`}
                  >
                    {paymentLabel === 'Venmo' ? (
                      <SocialIcon
                        platform='venmo'
                        size={20}
                        className='shrink-0'
                        aria-hidden
                      />
                    ) : null}
                    <span>{`Continue with ${paymentLabel}`}</span>
                  </PlainButton>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  let continueLabel = `Continue with ${formatAmountForScreenReader(
    selectedAmount
  )}`;
  if (isLoading) {
    continueLabel = 'Processing...';
  } else if (resolvedMethod) {
    continueLabel = paymentActionLabel;
  }

  return (
    <div className={`space-y-5 ${className}`} data-test='pay-selector'>
      <h3 id='pay-selector-heading' className='sr-only'>
        Select Amount
      </h3>
      {screenReaderDescription ? (
        <p className='sr-only'>{screenReaderDescription}</p>
      ) : null}

      <div className='sr-only' aria-live='polite' ref={statusRef}></div>

      <p className='text-app font-semibold tracking-[-0.015em] text-secondary-token'>
        Choose Amount
      </p>

      <fieldset
        className='grid grid-cols-3 gap-3 border-0 p-0 m-0'
        aria-label='Amount Options'
      >
        {amounts.map((amount, idx) => (
          <AmountSelector
            key={amount}
            amount={amount}
            isSelected={idx === selectedIdx}
            onClick={handleAmountSelect}
            index={idx}
          />
        ))}
      </fieldset>

      <Button
        type='button'
        variant='primary'
        size='md'
        onClick={handleContinue}
        className='mt-4 w-full'
        disabled={isLoading || !canContinue || !isMethodAvailable}
        aria-label={continueLabel}
      >
        {resolvedMethod?.id === 'venmo' ? (
          <SocialIcon
            platform='venmo'
            size={20}
            className='shrink-0'
            aria-hidden
          />
        ) : null}
        {continueLabel}
      </Button>
    </div>
  );
}
