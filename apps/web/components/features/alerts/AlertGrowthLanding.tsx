'use client';

import { Input, PlainButton } from '@jovie/ui';
import {
  QueryClient,
  QueryClientContext,
  QueryClientProvider,
} from '@tanstack/react-query';
import { ArrowLeft, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useContext, useMemo, useState } from 'react';
import { SubscriptionConfirmedBanner } from '@/features/profile/SubscriptionConfirmedBanner';
import { track } from '@/lib/analytics';
import { captureError } from '@/lib/error-tracking';
import { rememberSignup } from '@/lib/notifications/fan-confirmation-client';
import {
  SMS_CONSENT_TEXT,
  SMS_CONSENT_VERSION,
} from '@/lib/notifications/sms-consent-shared';
import {
  normalizeSubscriptionEmail,
  normalizeSubscriptionPhone,
} from '@/lib/notifications/validation';
import { useSubscribeNotificationsMutation } from '@/lib/queries/useNotificationStatusQuery';
import type { Artist } from '@/types/db';
import type { NotificationChannel } from '@/types/notifications';
import { buildUsPhoneE164, sanitizeSourceCode } from './alert-growth-inputs';

import {
  getInputValidationError,
  type SubmitState,
  US_COUNTRY_CODE,
  useAlertGrowthValidation,
} from './useAlertGrowthValidation';

interface AlertGrowthLandingProps {
  readonly artist: Artist;
  readonly smsEnabled?: boolean;
  /**
   * Optional explicit source-link code override (server-provided). When
   * omitted the component reads `?s=<code>` from the live URL via
   * `useSearchParams`, which lets the page render statically.
   */
  readonly sourceCode?: string;
  /**
   * In-page exit target. Defaults to the artist profile so visitors always
   * have a non-browser-chrome way out of the capture surface (JOV-3513).
   */
  readonly exitHref?: string;
}

// Public alerts, pending assets and unpublished releases can all render
// outside the app shell. Keep the fallback client local to this render tree.
export function AlertGrowthLanding(props: AlertGrowthLandingProps) {
  return useContext(QueryClientContext) ? (
    <AlertGrowthForm {...props} />
  ) : (
    <StandaloneAlertGrowthForm {...props} />
  );
}

function StandaloneAlertGrowthForm(props: AlertGrowthLandingProps) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <AlertGrowthForm {...props} />
    </QueryClientProvider>
  );
}

function AlertGrowthForm({
  artist,
  smsEnabled = false,
  sourceCode: sourceCodeProp,
  exitHref,
}: AlertGrowthLandingProps) {
  const [selectedChannel, setChannel] = useState<NotificationChannel>('sms');
  const channel = smsEnabled ? selectedChannel : 'email';
  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);
  const [submitState, setSubmitState] = useState<SubmitState>({ kind: 'idle' });

  const subscribeMutation = useSubscribeNotificationsMutation();
  const {
    phoneInputId,
    emailInputId,
    consentId,
    errorId,
    phoneInputRef,
    emailInputRef,
    isFieldInvalid,
    descriptionIds,
  } = useAlertGrowthValidation(submitState, channel);

  // Read the URL client-side to keep the parent static; explicit sourceCode wins.
  const searchParams = useSearchParams();
  const queryCode = searchParams?.get('s') ?? undefined;
  const sourceCode = sanitizeSourceCode(sourceCodeProp ?? queryCode);

  const source = useMemo(
    () => (sourceCode ? `alerts-landing:${sourceCode}` : 'alerts-landing'),
    [sourceCode]
  );

  const artistName = artist.name?.trim() || artist.handle;
  const profileHref =
    exitHref ?? `/${encodeURIComponent(artist.handle.trim().toLowerCase())}`;

  const handleChannelChange = useCallback((next: NotificationChannel) => {
    setChannel(next);
    setSubmitState({ kind: 'idle' });
  }, []);

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      // Bail on every non-input state — pending in-flight, OR already
      // verified/pending-confirmation (don't double-submit on tap-spam).
      if (submitState.kind !== 'idle' && submitState.kind !== 'error') {
        return;
      }

      const isSms = channel === 'sms';
      const builtPhone = isSms ? buildUsPhoneE164(phoneInput) : null;
      const phoneE164 =
        builtPhone !== null ? normalizeSubscriptionPhone(builtPhone) : null;
      const email = isSms ? null : normalizeSubscriptionEmail(emailInput);

      const validationError = getInputValidationError(isSms, phoneE164, email);
      if (validationError) {
        setSubmitState({
          kind: 'error',
          message: validationError,
          invalidChannel: channel,
        });
        return;
      }

      setSubmitState({ kind: 'pending' });
      track('alerts_landing_subscribe_attempt', {
        channel,
        source,
        handle: artist.handle,
        has_source_code: Boolean(sourceCode),
      });

      try {
        const submit = () =>
          subscribeMutation.mutateAsync({
            artistId: artist.id,
            channel,
            phone: phoneE164 ?? undefined,
            email: email ?? undefined,
            countryCode: isSms ? US_COUNTRY_CODE : undefined,
            source,
          });
        const response = await submit();

        track('alerts_landing_subscribe_success', {
          channel,
          source,
          handle: artist.handle,
          pending_confirmation: response.pendingConfirmation ?? false,
        });

        if (
          channel === 'email' &&
          response.pendingConfirmation &&
          response.requiresOtp === false
        ) {
          rememberSignup(
            artist.id,
            response,
            submit,
            undefined,
            email ?? undefined
          );
          setSubmitState({ kind: 'idle' });
        } else if (response.pendingConfirmation) {
          setSubmitState({ kind: 'pending_confirmation', channel });
        } else {
          setSubmitState({ kind: 'subscribed', channel });
        }
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Something went wrong. Please try again.';
        setSubmitState({ kind: 'error', message });

        void captureError('Alert landing subscribe failed', err, {
          artistId: artist.id,
          artistHandle: artist.handle,
          channel,
          source,
        });
      }
    },
    [
      artist.handle,
      artist.id,
      channel,
      emailInput,
      phoneInput,
      source,
      sourceCode,
      submitState.kind,
      subscribeMutation,
    ]
  );

  const isPending = submitState.kind === 'pending';
  const isDone =
    submitState.kind === 'pending_confirmation' ||
    submitState.kind === 'subscribed';

  return (
    <main className='min-h-dvh bg-(--app-shell-content-surface) text-primary-token'>
      <div className='mx-auto flex min-h-dvh max-w-108 flex-col px-5 py-6 sm:py-10'>
        <div className='mb-4 flex items-center justify-between gap-3'>
          <Link
            href={profileHref}
            className='inline-flex h-10 items-center gap-1.5 rounded-full px-1 text-sm font-medium text-secondary-token transition-colors duration-subtle hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
            data-testid='alerts-landing-back'
            aria-label={`Back To ${artistName}`}
          >
            <ArrowLeft className='h-4 w-4' aria-hidden='true' />
            <span>Back</span>
          </Link>
          <Link
            href={profileHref}
            className='inline-flex h-10 w-10 items-center justify-center rounded-full text-secondary-token transition-colors duration-subtle hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
            data-testid='alerts-landing-close'
            aria-label='Close Alerts Capture'
          >
            <X className='h-4 w-4' aria-hidden='true' />
          </Link>
        </div>

        <header className='mb-6'>
          <p className='text-secondary-token text-app'>{APP_LABEL}</p>
          <h1 className='mt-2 text-2xl font-semibold leading-[1.08] tracking-normal'>
            Join The List.
          </h1>
          <p className='text-secondary-token mt-3 max-w-[28rem] text-sm leading-5'>
            Sign up by {smsEnabled ? 'text or email' : 'email'} to join{' '}
            <span className='text-primary-token'>{artistName}</span>&apos;s
            list.
          </p>
        </header>

        <SubscriptionConfirmedBanner
          artistId={artist.id}
          onVisible={setShowReceipt}
        />
        {showReceipt ? null : isDone ? (
          <SubscribedState
            channel={
              submitState.kind === 'pending_confirmation' ||
              submitState.kind === 'subscribed'
                ? submitState.channel
                : channel
            }
            pending={submitState.kind === 'pending_confirmation'}
            sentTo={channel === 'sms' ? phoneInput : emailInput}
            onChange={() => setSubmitState({ kind: 'idle' })}
          />
        ) : (
          <form onSubmit={handleSubmit} className='space-y-5' noValidate>
            {smsEnabled ? (
              <fieldset className='flex gap-2 border-0 p-0 m-0'>
                <legend className='sr-only'>Choose a channel</legend>
                <ChannelToggle
                  pressed={channel === 'sms'}
                  disabled={isPending}
                  label='Text Me'
                  onSelect={() => handleChannelChange('sms')}
                />
                <ChannelToggle
                  pressed={channel === 'email'}
                  disabled={isPending}
                  label='Email Me'
                  onSelect={() => handleChannelChange('email')}
                />
              </fieldset>
            ) : null}

            <div className='space-y-2'>
              {channel === 'sms' ? (
                <>
                  <label htmlFor={phoneInputId} className='sr-only'>
                    Mobile number
                  </label>
                  <Input
                    id={phoneInputId}
                    ref={phoneInputRef}
                    name='phone'
                    type='tel'
                    inputMode='tel'
                    autoComplete='tel-national'
                    placeholder='(555) 555-1234'
                    spellCheck={false}
                    aria-invalid={isFieldInvalid || undefined}
                    aria-describedby={descriptionIds}
                    value={phoneInput}
                    onChange={e => {
                      setPhoneInput(e.target.value);
                      if (isFieldInvalid) setSubmitState({ kind: 'idle' });
                    }}
                    disabled={isPending}
                  />
                </>
              ) : (
                <>
                  <label htmlFor={emailInputId} className='sr-only'>
                    Email address
                  </label>
                  <Input
                    id={emailInputId}
                    ref={emailInputRef}
                    name='email'
                    type='email'
                    inputMode='email'
                    autoComplete='email'
                    // eslint-disable-next-line @jovie/canonical-ui-label-casing
                    placeholder='you@example.com'
                    spellCheck={false}
                    aria-invalid={isFieldInvalid || undefined}
                    aria-describedby={descriptionIds}
                    value={emailInput}
                    onChange={e => {
                      setEmailInput(e.target.value);
                      if (isFieldInvalid) setSubmitState({ kind: 'idle' });
                    }}
                    disabled={isPending}
                  />
                </>
              )}
            </div>

            <PlainButton
              type='submit'
              disabled={isPending}
              className='h-12 w-full rounded-(--profile-action-radius) border border-(--linear-btn-primary-border) bg-btn-primary px-4 text-sm font-semibold text-btn-primary-foreground shadow-button-inset transition-colors duration-subtle hover:border-(--linear-btn-primary-hover) hover:bg-btn-primary-hover disabled:opacity-60'
            >
              {isPending ? 'Sending…' : 'Get alerts'}
            </PlainButton>

            {submitState.kind === 'error' ? (
              <p
                id={errorId}
                role='alert'
                className='text-error-token text-sm'
                data-testid='alerts-landing-error'
              >
                {submitState.message}
              </p>
            ) : null}

            <p
              id={consentId}
              className='text-secondary-token text-xs leading-relaxed'
              data-consent-version={
                channel === 'sms' ? SMS_CONSENT_VERSION : undefined
              }
            >
              {channel === 'sms' ? (
                SMS_CONSENT_TEXT
              ) : (
                <>
                  By subscribing, you agree to receive release emails from{' '}
                  {artistName} via Jovie. Unsubscribe anytime from any email.
                </>
              )}
            </p>
          </form>
        )}

        <div className='mt-6 text-center'>
          <Link
            href={profileHref}
            className='text-secondary-token text-sm underline-offset-4 transition-colors duration-subtle hover:text-primary-token hover:underline'
            data-testid='alerts-landing-maybe-later'
          >
            Maybe Later
          </Link>
        </div>

        <footer className='text-secondary-token mt-auto pt-10 text-xs'>
          Powered by{' '}
          <Link href='/' className='text-primary-token underline'>
            Jovie
          </Link>
        </footer>
      </div>
    </main>
  );
}

function ChannelToggle({
  pressed,
  disabled,
  label,
  onSelect,
}: {
  readonly pressed: boolean;
  readonly disabled: boolean;
  readonly label: string;
  readonly onSelect: () => void;
}) {
  return (
    <PlainButton
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onSelect}
      className={
        pressed
          ? 'border-default bg-surface-1 text-primary-token flex-1 rounded-(--profile-action-radius) border px-4 py-3 text-app font-semibold disabled:opacity-60'
          : 'border-subtle bg-surface-0 text-secondary-token flex-1 rounded-(--profile-action-radius) border px-4 py-3 text-app font-semibold disabled:opacity-60'
      }
    >
      {label}
    </PlainButton>
  );
}

function SubscribedState({
  channel,
  pending,
  sentTo,
  onChange,
}: {
  readonly channel: NotificationChannel;
  readonly pending: boolean;
  readonly sentTo: string;
  readonly onChange: () => void;
}) {
  if (pending) {
    return (
      <div
        /* design: message */
        role='status'
        className='bg-surface-1 border-subtle rounded-(--profile-card-radius) border p-5'
        data-testid='alerts-landing-pending'
      >
        <h2 className='text-primary-token text-base font-semibold tracking-normal'>
          Check Your {channel === 'sms' ? 'Phone' : 'Inbox'}.
        </h2>
        <p className='text-secondary-token mt-2 text-sm'>
          {channel === 'sms'
            ? `We sent a text to ${sentTo.trim()}. Reply YES to turn on alerts.`
            : `Open the link we sent to ${sentTo.trim()} to turn on alerts.`}
        </p>
        <PlainButton
          type='button'
          onClick={onChange}
          className='mt-1 min-h-11 text-sm text-secondary-token transition-colors duration-subtle hover:text-primary-token'
        >
          {channel === 'sms' ? 'Wrong number' : 'Wrong address'}? Change it
        </PlainButton>
      </div>
    );
  }

  return (
    <div
      role='status'
      className='bg-surface-1 border-subtle rounded-(--profile-card-radius) border p-5'
      data-testid='alerts-landing-success'
    >
      <h2 className='text-primary-token text-base font-semibold tracking-normal'>
        You&apos;re On The List.
      </h2>
      <p className='text-secondary-token mt-2 text-sm'>
        {channel === 'sms'
          ? 'Text back "stop" to opt out anytime.'
          : 'Unsubscribe anytime from any email.'}
      </p>
    </div>
  );
}

const APP_LABEL = 'Jovie Alerts';
