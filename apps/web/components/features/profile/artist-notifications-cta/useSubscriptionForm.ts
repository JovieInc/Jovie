'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProfileNotifications } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import {
  COUNTRY_OPTIONS,
  type CountryOption,
} from '@/features/profile/notifications';
import { track } from '@/lib/analytics';
import type { FanOpenKind } from '@/lib/analytics/signup-funnel';
import { captureError } from '@/lib/error-tracking';
import type { ProfileAlertOptInVariant } from '@/lib/flags/contracts';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { getNotificationCaptureError } from '@/lib/notifications/capture-validation';
import {
  getNotificationSubscribeSuccessMessage,
  NOTIFICATION_COPY,
} from '@/lib/notifications/client';
import { rememberSignup } from '@/lib/notifications/fan-confirmation-client';
import {
  normalizeSubscriptionEmail,
  normalizeSubscriptionPhone,
} from '@/lib/notifications/validation';
import {
  useSubscribeNotificationsMutation,
  useVerifyEmailOtpMutation,
} from '@/lib/queries/useNotificationStatusQuery';
import type { Artist } from '@/types/db';
import type { NotificationChannel } from '@/types/notifications';
import {
  buildNotificationSourceContext,
  type NotificationSource,
  type NotificationSourceContext,
  resolveNotificationSource,
} from './types';
import { buildPhoneE164, getMaxNationalDigits } from './utils';

interface UseSubscriptionFormOptions {
  artist: Artist;
  openKind?: FanOpenKind;
  source?: NotificationSource;
  sourceContext?: NotificationSourceContext;
  experimentVariant?: ProfileAlertOptInVariant;
}

export type SubscriptionErrorOrigin =
  | 'blur'
  | 'submit'
  | 'verify'
  | 'resend'
  | null;

interface UseSubscriptionFormReturn {
  // State
  country: CountryOption;
  setCountry: (country: CountryOption) => void;
  phoneInput: string;
  emailInput: string;
  error: string | null;
  errorOrigin: SubscriptionErrorOrigin;
  otpCode: string;
  otpStep: 'input' | 'verify';
  isSubmitting: boolean;
  isCountryOpen: boolean;
  setIsCountryOpen: (open: boolean) => void;
  resendCooldownEnd: number;
  isResending: boolean;

  // Handlers
  handleChannelChange: (next: NotificationChannel) => void;
  handlePhoneChange: (value: string) => void;
  handleEmailChange: (value: string) => void;
  handleFieldBlur: () => void;
  handleOtpChange: (value: string) => void;
  handleSubscribe: () => Promise<
    'error' | 'pending_confirmation' | 'subscribed' | 'check_email'
  >;
  handleVerifyOtp: (overrideCode?: string) => Promise<'error' | 'subscribed'>;
  handleResendOtp: () => Promise<boolean>;
  handleKeyDown: React.KeyboardEventHandler<HTMLInputElement>;

  // From profile notifications context
  notificationsState: string;
  notificationsEnabled: boolean;
  channel: NotificationChannel;
  subscribedChannels: Partial<Record<NotificationChannel, boolean>>;
  openSubscription: () => void;
  registerInputFocus: (focusFn: (() => void) | null) => void;
  hydrationStatus: 'idle' | 'checking' | 'done';
  smsEnabled: boolean;
}

const OTP_RESEND_COOLDOWN_MS = 30_000;

const resolveInlineErrorMessage = (
  error: unknown,
  fallbackMessage: string
): string => {
  if (!(error instanceof Error) || !error.message.trim()) {
    return fallbackMessage;
  }

  return error.message === 'Server error' ? fallbackMessage : error.message;
};

export function useSubscriptionForm({
  artist,
  source: sourceProp,
  openKind,
  sourceContext,
  experimentVariant,
}: UseSubscriptionFormOptions): UseSubscriptionFormReturn {
  const source = resolveNotificationSource(sourceProp, sourceContext);
  const analyticsBase = useMemo(
    () =>
      buildNotificationSourceContext(artist, {
        artistId: sourceContext?.artistId,
        profileId: sourceContext?.profileId,
        profileSlug: sourceContext?.profileSlug,
        currentTab: sourceContext?.currentTab ?? 'home',
        ctaLocation: source,
        intent: sourceContext?.intent ?? 'general_alerts',
        releaseId: sourceContext?.releaseId,
        eventId: sourceContext?.eventId,
      }),
    [
      artist,
      source,
      sourceContext?.artistId,
      sourceContext?.currentTab,
      sourceContext?.eventId,
      sourceContext?.intent,
      sourceContext?.profileId,
      sourceContext?.profileSlug,
      sourceContext?.releaseId,
    ]
  );
  const {
    state: notificationsState,
    setState: setNotificationsState,
    hydrationStatus,
    notificationsEnabled,
    channel,
    setChannel,
    subscribedChannels,
    setSubscribedChannels,
    setSubscriptionDetails,
    openSubscription,
    registerInputFocus,
    smsEnabled,
  } = useProfileNotifications();

  const [country, setCountry] = useState<CountryOption>(COUNTRY_OPTIONS[0]);
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [emailInput, setEmailInput] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [errorOrigin, setErrorOrigin] = useState<SubscriptionErrorOrigin>(null);
  const [otpCode, setOtpCode] = useState<string>('');
  const [otpStep, setOtpStep] = useState<'input' | 'verify'>('input');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isCountryOpen, setIsCountryOpen] = useState<boolean>(false);
  const [resendCooldownEnd, setResendCooldownEnd] = useState<number>(0);
  const [isResending, setIsResending] = useState<boolean>(false);
  const otpClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { success: showSuccess } = useNotifications();
  const subscribeMutation = useSubscribeNotificationsMutation();
  const verifyEmailOtpMutation = useVerifyEmailOtpMutation();

  const clearError = useCallback(() => {
    setError(null);
    setErrorOrigin(null);
  }, []);

  const updateError = useCallback(
    (message: string | null, origin: SubscriptionErrorOrigin) => {
      setError(message);
      setErrorOrigin(message ? origin : null);
    },
    []
  );

  const handleChannelChange = useCallback(
    (next: NotificationChannel) => {
      if (isSubmitting) return;
      setChannel(next);
      clearError();
      setOtpStep('input');
      setOtpCode('');
      setResendCooldownEnd(0);
      if (next === 'email') {
        setPhoneInput('');
      } else {
        setEmailInput('');
      }
    },
    [clearError, isSubmitting, setChannel]
  );

  const handlePhoneChange = useCallback(
    (value: string) => {
      const digitsOnly = value.replaceAll(/[^\d]/g, '');
      const maxNationalDigits = getMaxNationalDigits(country.dialCode);
      setPhoneInput(digitsOnly.slice(0, maxNationalDigits));
      if (error) clearError();
    },
    [clearError, country.dialCode, error]
  );

  const handleEmailChange = useCallback(
    (value: string) => {
      setEmailInput(value);
      if (otpStep !== 'input') setOtpStep('input');
      if (otpCode) setOtpCode('');
      setResendCooldownEnd(0);
      if (error) clearError();
    },
    [clearError, error, otpCode, otpStep]
  );

  const validateCurrent = useCallback(
    (origin: 'blur' | 'submit'): boolean => {
      if (channel === 'sms') {
        const digitsOnly = phoneInput.replaceAll(/[^\d]/g, '');

        if (!digitsOnly) {
          updateError('Phone number is required', origin);
          return false;
        }

        const maxNationalDigits = getMaxNationalDigits(country.dialCode);

        if (digitsOnly.length > maxNationalDigits) {
          updateError('Phone number is too long', origin);
          return false;
        }

        const normalizedPhone = normalizeSubscriptionPhone(
          buildPhoneE164(phoneInput, country.dialCode)
        );
        const sharedError = getNotificationCaptureError({
          channel: 'sms',
          value:
            normalizedPhone ?? buildPhoneE164(phoneInput, country.dialCode),
          country_code: country.code,
        });
        if (sharedError) {
          updateError(sharedError, origin);
          return false;
        }

        clearError();
        return true;
      }

      const trimmedEmail = emailInput.trim();
      const sharedError = getNotificationCaptureError({
        channel: 'email',
        value: trimmedEmail,
      });
      if (sharedError) {
        updateError(sharedError, origin);
        return false;
      }

      clearError();
      return true;
    },
    [
      channel,
      clearError,
      country.code,
      country.dialCode,
      emailInput,
      phoneInput,
      updateError,
    ]
  );

  const handleFieldBlur = useCallback(() => {
    if (channel === 'sms' && !phoneInput.trim()) {
      clearError();
      return;
    }

    if (channel === 'email' && !emailInput.trim()) {
      clearError();
      return;
    }

    validateCurrent('blur');
  }, [channel, clearError, phoneInput, emailInput, validateCurrent]);

  const handleConfirmSubscription = useCallback(async (): Promise<
    'error' | 'pending_confirmation' | 'subscribed' | 'check_email'
  > => {
    if (isSubmitting) return 'error';

    setIsSubmitting(true);
    clearError();

    try {
      const trimmedEmail =
        channel === 'email'
          ? (normalizeSubscriptionEmail(emailInput) ?? undefined)
          : undefined;
      const phoneE164 =
        channel === 'sms'
          ? (normalizeSubscriptionPhone(
              buildPhoneE164(phoneInput, country.dialCode)
            ) ?? undefined)
          : undefined;

      if (channel === 'email' && !trimmedEmail) {
        throw new Error('Please enter a valid email address');
      }

      if (channel === 'sms' && !phoneE164) {
        throw new Error('Please enter a valid phone number');
      }

      const payload = {
        artistId: artist.id,
        channel,
        email: channel === 'email' ? trimmedEmail : undefined,
        phone: channel === 'sms' ? phoneE164 : undefined,
        countryCode: channel === 'sms' ? country.code : undefined,
        source,
        sourceContext: analyticsBase,
        openKind,
      };
      const submit = () => subscribeMutation.mutateAsync(payload);
      const response = await submit();

      track('notifications_subscribe_success', {
        ...analyticsBase,
        channel,
        source,
        alert_opt_in_variant: experimentVariant,
        pending_confirmation: response.pendingConfirmation ?? false,
      });

      if (response.pendingConfirmation) {
        // Double opt-in: show pending confirmation state
        setNotificationsState('pending_confirmation');
        if (channel === 'email' && response.requiresOtp === false) {
          rememberSignup(artist.id, response, submit);
          return 'check_email';
        }
        setOtpStep('verify');
        setResendCooldownEnd(Date.now() + OTP_RESEND_COOLDOWN_MS);
        showSuccess('Enter the 6-digit code we sent to your email.');
        return 'pending_confirmation';
      } else {
        // Single opt-in: immediate success
        setSubscribedChannels(prev => ({ ...prev, [channel]: true }));

        setSubscriptionDetails(prev => ({
          ...prev,
          [channel]:
            channel === 'sms' ? (phoneE164 ?? '') : (trimmedEmail ?? ''),
        }));

        setNotificationsState('success');
        showSuccess(getNotificationSubscribeSuccessMessage(channel));
        return 'subscribed';
      }
    } catch (err) {
      updateError(
        resolveInlineErrorMessage(err, NOTIFICATION_COPY.errors.subscribe),
        'submit'
      );

      // Track error in Sentry for monitoring
      void captureError('Notification subscription failed', err, {
        artistId: artist.id,
        artistHandle: artist.handle,
        channel,
        source,
      });

      track('notifications_subscribe_error', {
        ...analyticsBase,
        error_type: 'submission_error',
        channel,
        source,
        alert_opt_in_variant: experimentVariant,
      });
      return 'error';
    } finally {
      setIsSubmitting(false);
    }
  }, [
    artist.handle,
    artist.id,
    analyticsBase,
    channel,
    clearError,
    country.code,
    country.dialCode,
    emailInput,
    experimentVariant,
    openKind,
    isSubmitting,
    phoneInput,
    source,
    subscribeMutation,
    setNotificationsState,
    setSubscribedChannels,
    setSubscriptionDetails,
    showSuccess,
    updateError,
  ]);

  const handleOtpChange = useCallback(
    (value: string) => {
      // Cancel any pending auto-clear timer so fresh input isn't wiped
      if (otpClearTimerRef.current) {
        clearTimeout(otpClearTimerRef.current);
        otpClearTimerRef.current = null;
      }
      setOtpCode(value.replaceAll(/[^\d]/g, '').slice(0, 6));
      if (error) clearError();
    },
    [clearError, error]
  );

  const handleVerifyOtp = useCallback(
    async (overrideCode?: string) => {
      if (isSubmitting) return 'error' as const;
      const verificationCode = (overrideCode ?? otpCode)
        .replaceAll(/[^\d]/g, '')
        .slice(0, 6);

      if (verificationCode.length !== 6) {
        updateError('Enter the 6-digit code from your email', 'verify');
        return 'error' as const;
      }

      setIsSubmitting(true);
      clearError();

      try {
        const normalizedEmail = normalizeSubscriptionEmail(emailInput);
        if (!normalizedEmail)
          throw new Error('Please enter a valid email address');

        await verifyEmailOtpMutation.mutateAsync({
          artistId: artist.id,
          email: normalizedEmail,
          otpCode: verificationCode,
        });

        setSubscribedChannels(prev => ({ ...prev, email: true }));
        setSubscriptionDetails(prev => ({ ...prev, email: normalizedEmail }));
        setNotificationsState('success');
        showSuccess("You're all set. We'll keep you in the loop.");

        // Canary: record source intent at OTP verification time so we can
        // attribute confirmed subscriptions back to the originating profile page
        // (JOV-2360). The source was already stored server-side at subscribe
        // time, but this client event lets us measure completion rate per source.
        track('otp_verified', {
          ...analyticsBase,
          source,
          channel: 'email',
          alert_opt_in_variant: experimentVariant,
        });

        return 'subscribed' as const;
      } catch (err) {
        updateError(
          resolveInlineErrorMessage(err, NOTIFICATION_COPY.errors.generic),
          'verify'
        );

        track('otp_verify_error', {
          ...analyticsBase,
          source,
          channel: 'email',
          alert_opt_in_variant: experimentVariant,
        });

        return 'error' as const;
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      analyticsBase,
      artist.id,
      clearError,
      emailInput,
      experimentVariant,
      isSubmitting,
      otpCode,
      setNotificationsState,
      setSubscribedChannels,
      setSubscriptionDetails,
      showSuccess,
      source,
      updateError,
      verifyEmailOtpMutation,
    ]
  );

  const handleResendOtp = useCallback(async () => {
    if (isResending || Date.now() < resendCooldownEnd) {
      return false;
    }

    setIsResending(true);
    clearError();

    track('otp_resend_attempt', {
      ...analyticsBase,
      source,
      alert_opt_in_variant: experimentVariant,
    });

    const result = await handleConfirmSubscription();

    if (result !== 'error') {
      track('otp_resend_success', {
        ...analyticsBase,
        source,
        alert_opt_in_variant: experimentVariant,
      });

      setOtpCode('');
      setResendCooldownEnd(Date.now() + OTP_RESEND_COOLDOWN_MS);
    } else {
      updateError('Failed to resend code. Please try again.', 'resend');
    }

    setIsResending(false);
    return result !== 'error';
  }, [
    analyticsBase,
    clearError,
    experimentVariant,
    handleConfirmSubscription,
    isResending,
    resendCooldownEnd,
    source,
    updateError,
  ]);

  // Clean up OTP auto-clear timer on unmount
  useEffect(() => {
    return () => {
      if (otpClearTimerRef.current) clearTimeout(otpClearTimerRef.current);
    };
  }, []);

  const handleSubscribe = useCallback(async () => {
    if (isSubmitting) return 'error' as const;

    // Track button click intent (before validation)
    track('subscribe_click', {
      ...analyticsBase,
      channel,
      source,
      alert_opt_in_variant: experimentVariant,
    });
    track('alert_signup_submit', {
      ...analyticsBase,
      channel,
      source,
      alert_opt_in_variant: experimentVariant,
    });

    if (!validateCurrent('submit')) {
      track('notifications_subscribe_error', {
        ...analyticsBase,
        error_type: 'validation_error',
        channel,
        source,
        alert_opt_in_variant: experimentVariant,
      });
      return 'error' as const;
    }

    track('notifications_subscribe_attempt', {
      ...analyticsBase,
      channel,
      source,
      alert_opt_in_variant: experimentVariant,
    });

    return await handleConfirmSubscription();
  }, [
    analyticsBase,
    channel,
    experimentVariant,
    handleConfirmSubscription,
    isSubmitting,
    source,
    validateCurrent,
  ]);

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> =
    useCallback(
      event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          otpStep === 'verify' ? handleVerifyOtp() : handleSubscribe();
        }
      },
      [handleSubscribe, handleVerifyOtp, otpStep]
    );

  return {
    country,
    setCountry,
    phoneInput,
    emailInput,
    error,
    errorOrigin,
    otpCode,
    otpStep,
    isSubmitting,
    isCountryOpen,
    setIsCountryOpen,
    resendCooldownEnd,
    isResending,
    handleChannelChange,
    handlePhoneChange,
    handleEmailChange,
    handleFieldBlur,
    handleOtpChange,
    handleSubscribe,
    handleVerifyOtp,
    handleResendOtp,
    handleKeyDown,
    notificationsState,
    notificationsEnabled,
    channel,
    subscribedChannels,
    openSubscription,
    registerInputFocus,
    hydrationStatus,
    smsEnabled,
  };
}
