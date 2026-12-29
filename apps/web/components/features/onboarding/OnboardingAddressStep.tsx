'use client';

import { Button, CompositeField, HostDrawnInput } from '@jovie/ui';
import { useDebouncedValue } from '@tanstack/react-pacer';
import {
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { trackSetupOnce } from '@/lib/analytics/signup-funnel-client';
import { HANDLE_ACCEPT_COPY } from '@/lib/chat/onboarding-script/widget-events';
import { toHandleAvailabilityResult } from '@/lib/onboarding/handle-availability';
import { PACER_TIMING } from '@/lib/pacer/hooks/timing';
import { useHandleAvailabilityQuery } from '@/lib/queries/useHandleAvailabilityQuery';
import { OnboardingStepHeading } from './OnboardingStepFrame';
import { describeAddress, readTypedHandle } from './onboardingAddressStepTurn';
import { ONBOARDING_LOOKUP } from './onboardingChatTransport.request';

export const ADDRESS_STEP_TITLE = 'Pick your address';
/** A check still running after this long says so. */
export const ADDRESS_STEP_SLOW_AFTER_MS = 4000;
const ADDRESS_HOST = 'jov.ie/';
const ADDRESS_PLACEHOLDER = 'yourname';
/** A taken address offers this many free ones. */
const MAX_OFFERS = 2;

export interface OnboardingAddressStepProps {
  readonly handle: string;
  /** The server is still working out a first suggestion. */
  readonly loading?: boolean;
  /** Continue was pressed and the reply is on its way. */
  readonly saving?: boolean;
  /** A reply is still arriving, so an answer has to wait. */
  readonly disabled?: boolean;
  readonly onHandleChange: (handle: string) => void;
  readonly onConfirm: (handle: string) => void;
  /** A failed send, with its own retry. */
  readonly recovery?: ReactNode;
}

/**
 * Step 3 of /start (JOV-17962): the address is the whole page. It says whether
 * the address is free as they type, and Continue sends the same confirmation
 * the old handle card sent.
 */
export function OnboardingAddressStep({
  handle,
  loading = false,
  saving = false,
  disabled = false,
  onHandleChange,
  onConfirm,
  recovery,
}: OnboardingAddressStepProps) {
  const headingId = useId();
  const detailId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const [slow, setSlow] = useState(false);
  const [pressedFor, setPressedFor] = useState<string | null>(null);
  const [settledHandle] = useDebouncedValue(handle, {
    wait: PACER_TIMING.ONBOARDING_HANDLE_DEBOUNCE_MS,
  });

  const settled = settledHandle === handle;
  const query = useHandleAvailabilityQuery({
    lookupPolicy: ONBOARDING_LOOKUP,
    handle: settledHandle,
    enabled: settled && !loading && !saving,
  });
  const failed = query.isError && !query.isFetching;
  const availability = toHandleAvailabilityResult({
    handle,
    available: failed ? false : (query.data?.available ?? null),
    error: failed ? 'unreachable' : query.data?.error,
    // Only names the server checked are offered as free.
    suggestedAlternatives: query.data?.suggestedAlternatives ?? [],
    checking: !settled || query.isFetching,
  });
  const offers =
    availability.reason === 'taken'
      ? (availability.suggestedAlternatives ?? []).slice(0, MAX_OFFERS)
      : [];
  const waiting = loading || saving || availability.reason === 'checking';
  const canConfirm = availability.available && !waiting && !disabled;
  useEffect(() => {
    trackSetupOnce({ step: 'address_shown' });
  }, []);
  const locked = loading || saving || disabled;
  const refused =
    availability.handle !== '' &&
    ['taken', 'reserved', 'invalid_format'].includes(availability.reason);

  // The step is this one field, so typing works the moment it opens.
  useEffect(() => {
    if (loading) return;
    const field = fieldRef.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
  }, [loading]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), ADDRESS_STEP_SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [waiting]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canConfirm) onConfirm(availability.handle);
    else if (!locked && waiting) setPressedFor(handle);
    else {
      if (!locked && availability.reason === 'taken')
        trackSetupOnce({ step: 'address_shown', reason: 'address_taken' });
      fieldRef.current?.focus({ preventScroll: true });
    }
  };

  // Continue pressed mid-check goes through once that address proves free.
  useEffect(() => {
    if (pressedFor === null || (pressedFor === handle && waiting)) return;
    setPressedFor(null);
    if (pressedFor === handle && canConfirm) onConfirm(handle);
    else if (pressedFor === handle && availability.reason === 'taken')
      trackSetupOnce({ step: 'address_shown', reason: 'address_taken' });
  }, [availability.reason, canConfirm, handle, onConfirm, pressedFor, waiting]);

  const detail = loading
    ? `${slow ? 'Still finding' : 'Finding'} you an address`
    : saving
      ? `${slow ? 'Still saving' : 'Saving'} it for you`
      : describeAddress(availability, { slow, offers: offers.length });
  const shown = loading ? '' : handle;

  return (
    <form
      onSubmit={submit}
      aria-labelledby={headingId}
      aria-busy={waiting || undefined}
      className='relative flex w-full flex-col items-center px-4 pb-8 text-center'
      data-testid='onboarding-address-step'
      data-onboarding-step='address'
      data-address-state={
        loading ? 'loading' : saving ? 'saving' : availability.reason
      }
    >
      <OnboardingStepHeading
        id={headingId}
        detailId={detailId}
        title={ADDRESS_STEP_TITLE}
        detail={
          <span role='status' className='mx-auto block max-w-xl text-balance'>
            {detail}
          </span>
        }
      />

      <div className='system-b-onboarding-step-stage system-b-onboarding-address-stage'>
        <div
          dir='ltr'
          className='system-b-onboarding-address-field'
          style={
            {
              '--address-length': (shown || ADDRESS_PLACEHOLDER).length,
            } as CSSProperties
          }
        >
          <CompositeField shape='md'>
            <label className='flex min-w-0 cursor-text items-baseline'>
              <span aria-hidden='true' className='text-tertiary-token'>
                {ADDRESS_HOST}
              </span>
              <span
                className='system-b-onboarding-address-input'
                data-value={shown || ADDRESS_PLACEHOLDER}
              >
                <HostDrawnInput
                  ref={fieldRef}
                  aria-label='Your Address'
                  aria-describedby={detailId}
                  aria-invalid={refused || undefined}
                  value={shown}
                  onChange={event =>
                    onHandleChange(readTypedHandle(event.target.value))
                  }
                  readOnly={locked}
                  placeholder={loading ? '' : ADDRESS_PLACEHOLDER}
                  type='text'
                  inputMode='url'
                  enterKeyHint='go'
                  autoComplete='off'
                  autoCapitalize='none'
                  autoCorrect='off'
                  spellCheck={false}
                />
              </span>
            </label>
          </CompositeField>
        </div>

        <div className='system-b-onboarding-address-offers'>
          {offers.map(offer => (
            <Button
              key={offer}
              type='button'
              variant='secondary'
              size='sm'
              disabled={locked}
              onClick={() => {
                trackSetupOnce({
                  step: 'address_shown',
                  reason: 'address_taken',
                });
                onHandleChange(offer);
                fieldRef.current?.focus({ preventScroll: true });
              }}
              data-testid='onboarding-address-offer'
            >
              {offer}
            </Button>
          ))}
          {availability.reason === 'error' && !loading && !saving ? (
            <Button
              type='button'
              variant='secondary'
              size='sm'
              disabled={locked}
              onClick={() => void query.refetch()}
              data-testid='onboarding-address-retry'
            >
              Try Again
            </Button>
          ) : null}
        </div>
      </div>

      <Button
        type='submit'
        className='min-w-32'
        disabled={locked}
        data-testid='onboarding-confirm-handle'
      >
        {HANDLE_ACCEPT_COPY}
      </Button>
      {recovery ? (
        <div className='mt-6 w-full max-w-xl text-left'>{recovery}</div>
      ) : null}
    </form>
  );
}
