'use client';

import { Button } from '@jovie/ui';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { AuthInput, FormError, OtpInput } from '@/features/auth/atoms';
import { useAuthSafe } from '@/hooks/useClerkSafe';
import { trackFunnelStep } from '@/lib/analytics/signup-funnel-client';
import {
  AUTH_EMAIL_CHANGE_LABEL,
  AUTH_EMAIL_EMPTY_ERROR,
  AUTH_EMAIL_INVALID_ERROR,
  AUTH_EMAIL_SEND_LABEL,
  AUTH_EMAIL_SENDING_LABEL,
  type AuthShellMode,
  isAuthEmailAddress,
} from '@/lib/auth/auth-shell-intent';
import { authClient } from '@/lib/auth/client';
import { AUTH_CLASSES } from '@/lib/auth/constants';
import {
  getSendErrorMessage,
  getVerifyErrorMessage,
  isInvalidOtp,
  isMaxAttemptsError,
  isSpentCodeError,
  reportUnmappedVerifyError,
} from '@/lib/auth/email-code-errors';
import { subscribeOnboardingAuthCta } from '@/lib/auth/onboarding-auth-cta-bridge';
import {
  isSameDocumentRedirect,
  startPostAuthHardNavigation,
} from '@/lib/auth/same-document-redirect';
import { logger } from '@/lib/utils/logger';
import { useSendCodeBotCheck } from './useSendCodeBotCheck';

/**
 * Email one-time-code auth flow for the canonical AuthShell (Clerk → Better
 * Auth migration, client-flip commit ⑦).
 *
 * Plan decision 8: `EmailCodeAuthForm` → `emailOtp.sendVerificationOtp` +
 * `signIn.emailOtp`. Email (`emailOtp`) auth is intentionally enabled
 * (founder decision, 2026-06). Password auth remains intentionally unsupported.
 *
 * Plan design rows 17-18:
 * - Row 17: Better Auth `signIn.emailOtp` auto-creates users by default. The
 *   cross-mode nudges ("No account found… create below") are intentionally
 *   retired — waitlist gates downstream; documented product-behavior change.
 * - Row 18: OTP lockout state + timer-gated resend + full code→copy table
 *   (INVALID_OTP, OTP_EXPIRED, MAX_ATTEMPTS lockout with "Request a new
 *   code", send-failure, rate-limited). `allowedAttempts: 5` is set on the
 *   server plugin (better-auth.ts); this form surfaces the lockout state.
 */

type EmailCodeStep = 'email' | 'code' | 'locked';

import type { SavePageAuth } from './save-page-auth';

interface EmailCodeAuthFormProps {
  readonly savePage?: SavePageAuth;
  readonly mode: AuthShellMode;
  readonly redirectUrl: string;
  readonly initialEmailAddress?: string;
  readonly onOtpStepChange?: (active: boolean) => void;
  readonly align?: 'left' | 'center';
  readonly acceptChatCta?: boolean;
}

// ============================================================================
// Resend cooldown (plan design row 18: timer-gated resend)
// ============================================================================
const RESEND_COOLDOWN_SECONDS = 30;
const SETUP_RESEND_LABEL = 'Send a new code';

export function EmailCodeAuthForm({
  mode,
  redirectUrl,
  initialEmailAddress,
  onOtpStepChange,
  align = 'center',
  acceptChatCta = false,
  savePage,
}: EmailCodeAuthFormProps) {
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuthSafe();
  const [step, setStep] = useState<EmailCodeStep>(
    savePage?.page.step === 'code' ? 'code' : 'email'
  );
  const [emailAddress, setEmailAddress] = useState(initialEmailAddress ?? '');
  const [code, setCode] = useState('');
  const [isPending, setIsPending] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const inSetup = Boolean(savePage);
  const emailInputRef = useCallback(
    (input: HTMLInputElement | null) => {
      if (!input) return;
      // Adopt pre-hydration input and focus during the tap that opened email.
      setEmailAddress(input.value);
      if (inSetup) input.focus({ preventScroll: true });
      setIsHydrated(true);
    },
    [inSetup]
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const { widget: botCheckWidget, takeHeaders: takeBotCheckHeaders } =
    useSendCodeBotCheck();

  useEffect(() => {
    onOtpStepChange?.(step !== 'email');
  }, [step, onOtpStepChange]);

  const cooling = resendCooldown > 0;
  useEffect(() => {
    if (!cooling) return;
    const timer = setInterval(
      () => setResendCooldown(left => Math.max(0, left - 1)),
      1000
    );
    return () => clearInterval(timer);
  }, [cooling]);
  const sentAt = savePage?.page.step === 'code' ? savePage.page.sent : null;
  useEffect(() => {
    if (sentAt)
      setResendCooldown(
        Math.max(
          0,
          RESEND_COOLDOWN_SECONDS - Math.floor((Date.now() - sentAt) / 1000)
        )
      );
  }, [sentAt]);
  const [attempt, retry] = useState(0);
  const sendCode = useCallback(
    async (overrideEmail?: string) => {
      const trimmedEmail = (overrideEmail ?? emailAddress).trim();
      if (isPending || (isAuthLoaded && isSignedIn)) {
        return;
      }
      if (!trimmedEmail) {
        setErrorMessage(AUTH_EMAIL_EMPTY_ERROR);
        return;
      }
      if (!isAuthEmailAddress(trimmedEmail)) {
        setErrorMessage(AUTH_EMAIL_INVALID_ERROR);
        return;
      }

      if (overrideEmail !== undefined) {
        setEmailAddress(trimmedEmail);
      }
      setIsPending(true);
      setErrorMessage(null);
      const isSignupFunnel = mode === 'sign-up';
      if (isSignupFunnel && (!savePage || savePage.start())) {
        trackFunnelStep({
          funnel: 'artist_signup',
          step: 'auth_start',
          surface: 'signup',
        });
      }

      try {
        // `emailOtp.sendVerificationOtp({ email })` triggers the server-side
        // `sendVerificationOTP` hook (better-auth.ts) which sends the 6-digit
        // code via Resend. In E2E test mode (`E2E_TEST_MODE=1`, test-email
        // pattern only) the server returns the deterministic `424242` and
        // nothing is sent.
        // Better Auth client calls resolve with `{ data, error }` instead of
        // throwing — an unchecked error here silently advances to the code
        // step with no OTP in flight.
        const { error: sendError } =
          await authClient.emailOtp.sendVerificationOtp({
            email: trimmedEmail,
            type: 'sign-in',
            fetchOptions: { headers: takeBotCheckHeaders() },
          });
        if (sendError) throw sendError;

        setCode('');
        savePage?.sent(trimmedEmail);
        setStep('code');
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
      } catch (error) {
        setErrorMessage(getSendErrorMessage(error));
        if (isSignupFunnel) {
          trackFunnelStep({
            funnel: 'artist_signup',
            step: 'auth_start',
            outcome: 'error',
            surface: 'signup',
            reason: 'otp_send_failed',
          });
        }
        logger.warn(
          'Email OTP send failed',
          {
            mode,
            error: error instanceof Error ? error.message : String(error),
          },
          'EmailCodeAuthForm'
        );
      } finally {
        setIsPending(false);
      }
    },
    [
      savePage,
      takeBotCheckHeaders,
      emailAddress,
      isAuthLoaded,
      isPending,
      isSignedIn,
      mode,
    ]
  );

  useEffect(() => {
    if (!acceptChatCta || step !== 'email') return;
    return subscribeOnboardingAuthCta(intent => {
      if (intent.kind === 'email') {
        void sendCode(intent.email);
        return true;
      }
      if (intent.kind === 'send-code') {
        void sendCode();
        return true;
      }
      return false;
    });
  }, [acceptChatCta, sendCode, step]);

  const verifyCode = useCallback(
    async (submittedCode: string) => {
      if (submittedCode.length < 6 || isPending) return;

      setIsPending(true);
      setErrorMessage(null);

      try {
        // `signIn.emailOtp({ email, otp })` verifies the code and finalizes
        // the session. Auto-creates the user if not existing (plan design
        // row 17 — waitlist gates downstream). On success the session cookie
        // is set and we hard-navigate to `redirectUrl` — unless we are already
        // there. A same-document assign remounts OnboardingSessionBoundary and
        // skips the anonymous→account freeze shell, so idle preparing copy
        // never paints on Keep→OTP (ONB-48 / JOV-14952). Stay put and let
        // the in-tab session update drive freeze + claim.
        // Better Auth client calls resolve with `{ data, error }` instead of
        // throwing — an unchecked error here navigates away signed-out, so a
        // wrong or rate-limited code looks like a successful signup.
        const { error: verifyError } = await authClient.signIn.emailOtp({
          email: emailAddress.trim(),
          otp: submittedCode,
        });
        if (verifyError) throw verifyError;
        savePage?.complete();

        // The guard yields to this mark, so the sign-in makes one navigation.
        if (!isSameDocumentRedirect(redirectUrl)) {
          startPostAuthHardNavigation(redirectUrl);
        }
      } catch (error) {
        if (isMaxAttemptsError(error)) {
          setStep('locked');
          setErrorMessage(null);
        } else {
          if (savePage && isInvalidOtp(error)) {
            setCode('');
            retry(n => n + 1);
            savePage.wrong(true);
            setIsPending(false);
            return;
          }
          if (isSpentCodeError(error)) setCode('');
          setErrorMessage(getVerifyErrorMessage(error));
          reportUnmappedVerifyError(error);
        }
        setIsPending(false);
      }
    },
    [emailAddress, isPending, redirectUrl, savePage]
  );

  const handleEmailSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void sendCode();
    },
    [sendCode]
  );

  const handleCodeSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void verifyCode(code);
    },
    [code, verifyCode]
  );

  const handleBackToEmail = useCallback(() => {
    setStep('email');
    setCode('');
    setErrorMessage(null);
    setResendCooldown(0);
  }, []);

  const handleResendCode = useCallback(() => {
    if (resendCooldown > 0 || isPending) return;
    void sendCode();
  }, [resendCooldown, isPending, sendCode]);

  const handleRequestNewCode = useCallback(() => {
    savePage?.openEmail();
    setStep('email');
    setCode('');
    setErrorMessage(null);
    setResendCooldown(0);
  }, [savePage]);

  if (step === 'locked') {
    return (
      <div
        data-auth-email-code-step='locked'
        className='flex flex-col gap-3'
        role='alert'
        aria-live='assertive'
      >
        <p
          className={`text-app text-primary-token ${align === 'left' ? 'text-left' : 'text-center'}`}
        >
          Too many incorrect attempts.
        </p>
        <p
          className={`text-app text-secondary-token ${align === 'left' ? 'text-left' : 'text-center'}`}
        >
          Request a new code to try again.
        </p>
        <Button
          type='button'
          className={AUTH_CLASSES.authEntryCta}
          static
          onClick={handleRequestNewCode}
        >
          Request A New Code
        </Button>
      </div>
    );
  }

  if (step === 'code') {
    return (
      <form
        data-auth-email-code-step='code'
        onSubmit={handleCodeSubmit}
        className='flex flex-col gap-3'
      >
        {botCheckWidget}
        {!savePage && (
          <p
            className={`text-app text-secondary-token ${align === 'left' ? 'text-left' : 'text-center'}`}
          >
            Enter the code sent to
            <span
              data-auth-email-address
              title={emailAddress.trim()}
              className='block max-w-full truncate whitespace-nowrap font-medium text-primary-token'
            >
              {emailAddress.trim()}
            </span>
          </p>
        )}
        <OtpInput
          size='hero'
          showProgressDots={!savePage}
          value={code}
          key={attempt}
          onChange={value => {
            setCode(value);
            if (value) savePage?.wrong(false);
          }}
          onComplete={verifyCode}
          disabled={isPending}
          error={Boolean(errorMessage)}
          errorId='auth-email-code-error'
        />
        <div className='min-h-8'>
          <FormError id='auth-email-code-error' message={errorMessage} />
        </div>
        {savePage ? (
          <Button
            type='button'
            variant='tertiary'
            disabled={isPending || resendCooldown > 0}
            onClick={handleResendCode}
          >
            {isPending ? 'Signing in…' : SETUP_RESEND_LABEL}
            {resendCooldown > 0 ? (
              <span className='sr-only'> available in {resendCooldown}s</span>
            ) : null}
          </Button>
        ) : (
          <>
            <Button
              type='submit'
              className={AUTH_CLASSES.authEntryCta}
              static
              disabled={isPending || code.length < 6}
            >
              {isPending ? 'Verifying…' : 'Verify Code'}
            </Button>
            <div
              className={`grid min-h-11 grid-cols-2 items-center justify-items-center gap-3 ${align === 'left' ? 'text-left' : 'text-center'}`}
            >
              <Button
                type='button'
                variant='tertiary'
                onClick={handleBackToEmail}
              >
                {AUTH_EMAIL_CHANGE_LABEL}
              </Button>
              {resendCooldown > 0 ? (
                <span
                  className='auth-quiet-target text-app font-medium text-tertiary-token'
                  aria-live='polite'
                >
                  Resend in {resendCooldown}s
                </span>
              ) : (
                <Button
                  type='button'
                  variant='tertiary'
                  onClick={handleResendCode}
                  disabled={isPending}
                  aria-label='Resend Verification Code'
                >
                  Resend Code
                </Button>
              )}
            </div>
          </>
        )}
      </form>
    );
  }

  return (
    <form
      data-auth-email-code-step='email'
      onSubmit={handleEmailSubmit}
      noValidate
      className='flex flex-col gap-3'
    >
      {botCheckWidget}
      <div className='flex flex-col gap-1.5'>
        <label
          htmlFor='auth-email'
          className='text-sm font-medium text-primary-token'
        >
          Email
        </label>
        <AuthInput
          ref={emailInputRef}
          id='auth-email'
          type='email'
          name='emailAddress'
          autoComplete='email'
          inputMode='email'
          placeholder='you@example.com' // ui-casing-allow: example email address, not a UI label
          aria-describedby={errorMessage ? 'auth-email-error' : undefined}
          value={emailAddress}
          error={Boolean(errorMessage)}
          disabled={isPending}
          onChange={event => {
            setEmailAddress(event.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
        />
        <div className='min-h-8'>
          <FormError id='auth-email-error' message={errorMessage} />
        </div>
      </div>
      <Button
        type='submit'
        className={AUTH_CLASSES.authEntryCta}
        static
        disabled={isPending || !isHydrated}
        aria-busy={isPending || undefined}
        // ONB-94: pinTranscriptToLatest clears this CTA above the Reply dock.
        data-onboarding-auth-primary-cta=''
      >
        {isPending
          ? AUTH_EMAIL_SENDING_LABEL
          : savePage
            ? 'Send Code'
            : AUTH_EMAIL_SEND_LABEL}
      </Button>
    </form>
  );
}
