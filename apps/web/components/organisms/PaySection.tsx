'use client';
// @coverage-via apps/web/tests/unit/organisms/TipSection.test.tsx

import { Input, PlainButton } from '@jovie/ui';
import { useEffect, useRef, useState } from 'react';
import { toast } from '@/components/feedback';
import {
  buildVenmoPaymentUrl,
  isAllowedVenmoUrl,
} from '@/features/profile/utils/venmo';
import { track } from '@/lib/analytics';
import { captureError } from '@/lib/error-tracking';
import { cn } from '@/lib/utils';
import { formatDollarAmount } from '@/lib/utils/format-number';

const amountClass =
  'flex h-11 min-w-0 items-center justify-center rounded-full bg-on-media/[0.075] text-base font-semibold text-(--profile-amount-fg,var(--color-text-secondary-token)) aria-pressed:bg-on-media/[0.22] aria-pressed:text-primary-token';
const payButton =
  'flex h-12 w-full items-center justify-center gap-1 rounded-full text-base font-semibold disabled:opacity-50';
const primary =
  'bg-(--profile-pearl-primary-bg) text-(--profile-pearl-primary-fg)';

function ApplePayLogo({ className }: { readonly className?: string }) {
  return (
    <svg
      className={className}
      viewBox='0 0 40 40'
      fill='currentColor'
      aria-hidden='true'
    >
      <path d='M30.927 4.18C29.187 6.166 26.507 7.71 23.827 7.468c-.33-2.615 .952-5.396 2.527-7.139C28.094-1.663 30.97-.2 33.32.042c.28 2.697-.79 5.354-2.394 7.137ZM33.287 8.073c-3.716-.222-6.884 2.113-8.65 2.113-1.8 0-4.518-1.99-7.448-1.941-3.832.058-7.38 2.229-9.346 5.66-4.004 6.864-1.024 17.042 2.83 22.636 1.91 2.764 4.154 5.85 7.134 5.74 2.864-.116 3.938-1.85 7.398-1.85 3.436 0 4.42 1.85 7.432 1.793 3.088-.05 5.018-2.78 6.928-5.56 2.148-3.172 3.022-6.247 3.072-6.412-.066-.033-5.908-2.28-5.958-9.013-.05-5.636 4.6-8.35 4.814-8.497-2.63-3.877-6.72-4.308-8.206-4.416v-.253Z' />
    </svg>
  );
}

interface PaySectionProps {
  readonly handle: string;
  readonly amounts?: number[];
  readonly venmoLink?: string;
  readonly venmoUsername?: string | null;
  readonly onStripePayment?: (amount: number) => Promise<void>;
  readonly onVenmoPayment?: (url: string) => void;
  readonly className?: string;
}

export function PaySection({
  handle,
  amounts = [5, 10, 20],
  venmoLink,
  venmoUsername,
  onStripePayment,
  onVenmoPayment,
  className,
}: PaySectionProps) {
  const [loading, setLoading] = useState<number | null>(null);
  const [applePay, setApplePay] = useState(false);
  const [selectedAmountIndex, setSelectedAmountIndex] = useState(
    Math.floor(Math.max(0, amounts.length - 1) / 2)
  );
  const [customMode, setCustomMode] = useState(false);
  const [customAmount, setCustomAmount] = useState('');
  const customInputRef = useRef<HTMLInputElement>(null);
  const validCustomAmount =
    /^\d{1,3}(\.\d{1,2})?$/.test(customAmount) &&
    Number(customAmount) >= 1 &&
    Number(customAmount) <= 500;
  const selectedAmount = customMode
    ? validCustomAmount
      ? Number(customAmount)
      : 0
    : (amounts[selectedAmountIndex] ?? amounts[0] ?? 0);

  useEffect(() => {
    if (!onStripePayment) return;
    const session = (
      globalThis as typeof globalThis & {
        ApplePaySession?: { canMakePayments(): boolean };
      }
    ).ApplePaySession;
    try {
      setApplePay(session?.canMakePayments() === true);
    } catch {
      setApplePay(false);
    }
  }, [onStripePayment]);

  useEffect(() => {
    if (customMode) customInputRef.current?.focus();
  }, [customMode]);

  const handleStripePayment = async (amount: number) => {
    if (!onStripePayment) return;

    // @ts-expect-error - joviePixel is set by JoviePixel component
    if (globalThis.joviePixel?.track) {
      // @ts-expect-error - joviePixel is set by JoviePixel component
      globalThis.joviePixel.track('tip_intent', {
        tipAmount: amount,
        tipMethod: 'stripe',
      });
    }

    setLoading(amount);
    try {
      await onStripePayment(amount);
    } catch (error) {
      captureError('Tip payment failed', error, {
        handle,
        amount,
        paymentMethod: 'stripe',
      });
      toast.error('Payment failed. Please try again.', { duration: 7000 });
    } finally {
      setLoading(null);
    }
  };

  const handleVenmoPayment = (amount: number) => {
    if (!venmoLink) return;
    const paymentUrl = buildVenmoPaymentUrl(venmoLink, amount);
    if (!paymentUrl) {
      track('tip_handoff_failed', {
        reason: 'invalid_venmo_url',
        handle,
        venmoLink,
      });
      toast.error('Payment link is not valid.');
      return;
    }

    const target = new URL(paymentUrl);
    target.searchParams.set('utm_amount', String(amount));
    target.searchParams.set('utm_username', venmoUsername ?? '');
    const url = target.href;

    // @ts-expect-error - joviePixel is set by JoviePixel component
    if (globalThis.joviePixel?.track) {
      // @ts-expect-error - joviePixel is set by JoviePixel component
      globalThis.joviePixel.track('venmo_link_click', {
        tipAmount: amount,
        tipMethod: 'venmo',
      });
    }

    onVenmoPayment?.(url);
    const win = globalThis.open(url, '_blank', 'noopener,noreferrer');
    if (!win) {
      track('tip_handoff_failed', {
        reason: 'popup_blocked',
        handle,
        amount,
      });
      toast.error(
        'Venmo could not be opened. Please allow pop-ups and try again.'
      );
    }
  };

  const hasVenmo = Boolean(venmoLink && isAllowedVenmoUrl(venmoLink));
  if (!hasVenmo && !onStripePayment) {
    return (
      <div className={cn('text-center space-y-4', className)}>
        <p className='text-sm text-secondary-token'>
          Payments are not available for this artist yet.
        </p>
      </div>
    );
  }

  const disabled = selectedAmount <= 0 || loading !== null;
  const actionLabel =
    selectedAmount > 0
      ? `Pay ${formatDollarAmount(selectedAmount)}`
      : 'Enter an amount';

  return (
    <div className={cn('w-full', className)}>
      <fieldset
        className={cn(
          'm-0 grid min-w-0 gap-2 border-0 p-0',
          amounts.length > 3 ? 'grid-cols-4' : 'auto-cols-fr grid-flow-col'
        )}
        aria-label='Amount Options'
      >
        {amounts.map((amount, index) => (
          <PlainButton
            key={amount}
            className={amountClass}
            type='button'
            aria-pressed={!customMode && index === selectedAmountIndex}
            aria-label={`Select ${formatDollarAmount(amount)} payment amount`}
            onClick={() => {
              setCustomMode(false);
              setSelectedAmountIndex(index);
            }}
          >
            {formatDollarAmount(amount)}
          </PlainButton>
        ))}
        {customMode ? (
          <Input
            inputSize='lg'
            ref={customInputRef}
            type='text'
            inputMode='decimal'
            aria-label='Custom Amount'
            value={customAmount}
            onChange={event => setCustomAmount(event.currentTarget.value)}
            className='min-w-0 text-center'
            placeholder='$'
          />
        ) : (
          <PlainButton
            type='button'
            className={amountClass}
            aria-label='Other'
            onClick={() => setCustomMode(true)}
          >
            Other
          </PlainButton>
        )}
      </fieldset>
      {customMode && !validCustomAmount ? (
        <p className='mt-1 text-center text-xs text-secondary-token'>
          Enter an amount from $1 to $500.
        </p>
      ) : null}
      <div className='mt-4 flex flex-col gap-2'>
        {onStripePayment ? (
          <PlainButton
            type='button'
            className={cn(payButton, primary)}
            disabled={disabled}
            onClick={() => void handleStripePayment(selectedAmount)}
          >
            {applePay ? <ApplePayLogo className='size-5' /> : null}
            {actionLabel}
          </PlainButton>
        ) : null}
        {hasVenmo ? (
          <PlainButton
            type='button'
            className={cn(
              payButton,
              onStripePayment ? 'bg-on-media/10 text-primary-token' : primary
            )}
            disabled={disabled}
            onClick={() => handleVenmoPayment(selectedAmount)}
          >
            {selectedAmount > 0 ? `${actionLabel} with Venmo` : actionLabel}
          </PlainButton>
        ) : null}
      </div>
    </div>
  );
}
