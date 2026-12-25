// @coverage-via apps/web/tests/unit/profile/inline-notifications-cta.test.tsx
'use client';

import { Button } from '@jovie/ui';
import { Bell, CheckCircle2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProfileNotifications } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { useUserSafe } from '@/hooks/useClerkSafe';
import { track } from '@/lib/analytics';
import { DEMO_PROFILE_ID } from '@/lib/demo-personas';
import type { ProfileAlertOptInVariant } from '@/lib/flags/contracts';
import { readArtistEmailReadyFromSettings } from '@/lib/notifications/artist-email';
import { normalizeSubscriptionEmail } from '@/lib/notifications/validation';
import {
  getCaptureDismissalStatus,
  handleCaptureDismissalResponse,
} from '@/lib/profile/capture-dismissal-client';
import { readProfileAccentTheme } from '@/lib/profile/profile-theme';
import {
  useCreateSmsIntentMutation,
  useSmsIntentStatusQuery,
} from '@/lib/queries/useCreateSmsIntentMutation';
import {
  useUpdateContentPreferencesMutation,
  useUpdateSubscriberBirthdayMutation,
  useUpdateSubscriberNameMutation,
} from '@/lib/queries/useNotificationStatusQuery';
import type { Artist } from '@/types/db';
import type { NotificationContentType } from '@/types/notifications';
import { InlineNotificationsFlowSkeleton } from './InlineNotificationsFlowSkeleton';
import {
  ProfileMobileNotificationsFlow,
  type ProfileMobileNotificationsFlowStep,
} from './ProfileMobileNotificationsFlow';
import { noFontSynthesisStyle } from './shared';
import {
  buildNotificationSourceContext,
  type NotificationSource,
  type NotificationSourceContext,
  resolveNotificationSource,
} from './types';
import { useSubscriptionForm } from './useSubscriptionForm';
import { maskCapturedContact } from './utils';

type FlowOrigin = 'manage' | 'subscribe';

export interface ProfileInlineNotificationsCTAProps {
  readonly artist: Artist;
  /** Content types this artist has. Defaults to new music only. */
  readonly availableContent?: ReadonlyArray<'newMusic' | 'tourDates' | 'merch'>;
  readonly onManageNotifications?: () => void;
  readonly onRegisterReveal?: (reveal: () => void) => void;
  readonly variant?: 'default' | 'hero' | 'button' | 'link';
  readonly presentation?: 'overlay' | 'inline' | 'modal' | 'drawer';
  /** Flow wording; `join-list` makes no promise of a later email. */
  readonly flowCopy?: 'updates' | 'join-list';
  readonly portalContainer?: HTMLElement | null;
  readonly autoOpen?: boolean;
  readonly hideTrigger?: boolean;
  readonly onFlowClosed?: () => void;
  /**
   * Fires whenever the overlay/modal flow opens or closes so host chrome
   * (e.g. the profile surface back button) can yield to the flow's own
   * navigation. Inline presentations never report open.
   */
  readonly onFlowOpenChange?: (open: boolean) => void;
  readonly onSubscriptionActivated?: () => void;
  readonly source?: NotificationSource;
  readonly sourceContext?: NotificationSourceContext;
  readonly triggerLabel?: string;
  /** Optional trigger className override (e.g. the 36px empty-state CTA). */
  readonly triggerClassName?: string;
  readonly experimentVariant?: ProfileAlertOptInVariant;
}

const DEFAULT_ALERT_PREFS: Record<NotificationContentType, boolean> = {
  newMusic: true,
  tourDates: true,
  merch: true,
  general: true,
};

function birthdayDigitsToStorage(digits: string): string {
  const mm = digits.slice(0, 2);
  const dd = digits.slice(2, 4);
  const yyyy = digits.slice(4, 8);
  return `${yyyy}-${mm}-${dd}`;
}

const MAX_BIRTHDAY_AGE_YEARS = 120;
const CAPTURE_SUCCESS_HOLD_MS = 1200;

function isValidBirthdayDigits(digits: string): boolean {
  if (digits.length !== 8) {
    return false;
  }

  const month = Number.parseInt(digits.slice(0, 2), 10);
  const day = Number.parseInt(digits.slice(2, 4), 10);
  const year = Number.parseInt(digits.slice(4, 8), 10);

  if (
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    !Number.isFinite(year)
  ) {
    return false;
  }

  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (year < 1) return false;

  // Construct a UTC date and verify each component round-trips so that
  // impossible dates like Feb 30 or month 13 are rejected.
  const utcMillis = Date.UTC(year, month - 1, day);
  if (Number.isNaN(utcMillis)) return false;

  const constructed = new Date(utcMillis);
  if (
    constructed.getUTCFullYear() !== year ||
    constructed.getUTCMonth() !== month - 1 ||
    constructed.getUTCDate() !== day
  ) {
    return false;
  }

  const now = Date.now();
  if (utcMillis > now) return false;

  const oldestAllowed = Date.UTC(
    new Date(now).getUTCFullYear() - MAX_BIRTHDAY_AGE_YEARS,
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate()
  );
  if (utcMillis < oldestAllowed) return false;

  return true;
}

export function ProfileInlineNotificationsCTA({
  artist,
  availableContent,
  onManageNotifications,
  onRegisterReveal,
  variant = 'default',
  presentation = 'overlay',
  flowCopy,
  portalContainer,
  autoOpen = false,
  hideTrigger = false,
  onFlowClosed,
  onFlowOpenChange,
  onSubscriptionActivated,
  source,
  sourceContext,
  triggerLabel: triggerLabelProp,
  triggerClassName: triggerClassNameProp,
  experimentVariant,
}: ProfileInlineNotificationsCTAProps) {
  const openKind =
    presentation === 'inline' ? 'inline' : autoOpen ? 'automatic' : 'sheet';
  const {
    contentPreferences,
    artistEmail,
    artistPhoneOptedIn,
    subscriptionDetails,
  } = useProfileNotifications();
  const {
    emailInput,
    error,
    otpCode,
    isSubmitting,
    resendCooldownEnd,
    isResending,
    handleChannelChange,
    handleEmailChange,
    handlePhoneChange,
    handleOtpChange,
    handleSubscribe,
    handleVerifyOtp,
    handleResendOtp,
    notificationsState,
    notificationsEnabled,
    subscribedChannels,
    openSubscription,
    hydrationStatus,
    phoneInput,
    country,
    setCountry,
    isCountryOpen,
    setIsCountryOpen,
    smsEnabled,
    channel,
  } = useSubscriptionForm({
    artist,
    openKind,
    source,
    sourceContext,
    experimentVariant,
  });
  const { user } = useUserSafe();
  const nameMutation = useUpdateSubscriberNameMutation();
  const birthdayMutation = useUpdateSubscriberBirthdayMutation();
  const prefsMutation = useUpdateContentPreferencesMutation();
  const hasSubscriptions = Boolean(
    subscribedChannels.email || subscribedChannels.sms
  );
  const isSubscribed = notificationsState === 'success' && hasSubscriptions;
  const [isFlowOpen, setIsFlowOpen] = useState(
    presentation === 'inline' || autoOpen
  );
  const [step, setStep] = useState<ProfileMobileNotificationsFlowStep>(
    isSubscribed ? 'preferences' : 'email'
  );
  const [flowOrigin, setFlowOrigin] = useState<FlowOrigin>(
    isSubscribed ? 'manage' : 'subscribe'
  );
  const [nameInput, setNameInput] = useState('');
  const [birthdayInput, setBirthdayInput] = useState('');
  const [birthdayHintShown, setBirthdayHintShown] = useState(false);
  const [successContactEcho, setSuccessContactEcho] = useState<string | null>(
    null
  );
  const [captureSuppressedArtistId, setCaptureSuppressedArtistId] = useState<
    string | null
  >(null);
  const captureSuppressed = captureSuppressedArtistId === artist.id;
  const locallyDismissedArtistIdRef = useRef<string | null>(null);
  const [alertPrefs, setAlertPrefs] = useState<
    Record<NotificationContentType, boolean>
  >(() => {
    // Seed from server preferences when the user is already subscribed at mount,
    // so all three entry points (inline CTA, notifications drawer, subscribe
    // drawer) start from the same canonical state rather than DEFAULT_ALERT_PREFS.
    if (isSubscribed && contentPreferences) {
      return { ...DEFAULT_ALERT_PREFS, ...contentPreferences };
    }
    return DEFAULT_ALERT_PREFS;
  });
  const [artistEmailOptIn, setArtistEmailOptIn] = useState(() =>
    isSubscribed ? (artistEmail?.optedIn ?? false) : false
  );
  const [phoneShare, setPhoneShare] = useState<boolean>();
  const join = useCreateSmsIntentMutation();
  const intentId = phoneShare ? join.data?.intent_id : undefined;
  const verification = useSmsIntentStatusQuery({
    intentId: intentId ?? null,
    enabled: Boolean(intentId && isFlowOpen && step === 'preferences'),
  });
  const verifying = phoneShare && verification.data?.status !== 'confirmed';
  const [canEditPreferences, setCanEditPreferences] = useState(isSubscribed);
  const subscribedEmailRef = useRef('');
  const hasAutoOpenedRef = useRef(false);
  const activatedInCurrentFlowRef = useRef(false);
  const otpVerificationInFlightRef = useRef(false);
  const captureSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const previousOtpLengthRef = useRef(otpCode.length);
  const pendingCompletedOtpRef = useRef<string | null>(null);
  const autoSubmittedOtpRef = useRef<string | null>(null);

  const isInline = presentation === 'inline';
  const artistEmailReady = readArtistEmailReadyFromSettings(artist.settings);
  const accentHex =
    readProfileAccentTheme(artist.theme)?.primaryHex ?? 'var(--color-accent)';
  const hasEmailContact = Boolean(
    subscriptionDetails.email || emailInput.trim()
  );
  const isSmsOnlyManageFlow = Boolean(
    subscribedChannels.sms &&
      !subscribedChannels.email &&
      subscriptionDetails.sms &&
      !hasEmailContact
  );
  const showSms =
    flowOrigin === 'subscribe'
      ? channel === 'sms' && smsEnabled
      : isSmsOnlyManageFlow;
  const flowChannel = showSms ? 'sms' : 'email';
  const showArtistEmailSection = flowChannel === 'email';
  const primaryUserEmail = user?.primaryEmailAddress?.emailAddress ?? '';
  const resolvedSource = resolveNotificationSource(source, sourceContext);
  const analyticsBase = useMemo(
    () =>
      buildNotificationSourceContext(artist, {
        artistId: sourceContext?.artistId,
        profileId: sourceContext?.profileId,
        profileSlug: sourceContext?.profileSlug,
        currentTab: sourceContext?.currentTab ?? 'home',
        ctaLocation: resolvedSource,
        intent: sourceContext?.intent ?? 'general_alerts',
        releaseId: sourceContext?.releaseId,
        eventId: sourceContext?.eventId,
      }),
    [
      artist,
      resolvedSource,
      sourceContext?.artistId,
      sourceContext?.currentTab,
      sourceContext?.eventId,
      sourceContext?.intent,
      sourceContext?.profileId,
      sourceContext?.profileSlug,
      sourceContext?.releaseId,
    ]
  );

  const markSubscriptionActivated = useCallback(() => {
    activatedInCurrentFlowRef.current = true;
    setAlertPrefs(DEFAULT_ALERT_PREFS);
    onSubscriptionActivated?.();
  }, [onSubscriptionActivated]);

  useEffect(() => {
    return () => {
      if (captureSuccessTimerRef.current) {
        clearTimeout(captureSuccessTimerRef.current);
      }
    };
  }, []);

  const syncPreferencesFromStatus = useCallback(() => {
    setPhoneShare(undefined);
    if (isSubscribed) {
      setAlertPrefs({
        ...DEFAULT_ALERT_PREFS,
        ...contentPreferences,
      });
      setArtistEmailOptIn(artistEmail?.optedIn ?? false);
      return;
    }

    setAlertPrefs(DEFAULT_ALERT_PREFS);
    setArtistEmailOptIn(false);
  }, [artistEmail?.optedIn, contentPreferences, isSubscribed]);

  const openFlow = useCallback(() => {
    handleChannelChange('email');
    openSubscription();
    syncPreferencesFromStatus();

    if (isSubscribed) {
      if (onManageNotifications) {
        onManageNotifications();
        return;
      }
      setFlowOrigin('manage');
      setCanEditPreferences(true);
      setStep('preferences');
    } else {
      if (!emailInput && primaryUserEmail) {
        handleEmailChange(primaryUserEmail);
      }
      setFlowOrigin('subscribe');
      setCanEditPreferences(false);
      setStep('email');
    }

    setIsFlowOpen(true);
    track('alert_cta_click', {
      ...analyticsBase,
      open_kind: openKind,
      source: resolvedSource,
      alert_opt_in_variant: experimentVariant,
      flow_origin: isSubscribed ? 'manage' : 'subscribe',
    });
    track('alert_signup_start', {
      ...analyticsBase,
      source: resolvedSource,
      alert_opt_in_variant: experimentVariant,
      flow_origin: isSubscribed ? 'manage' : 'subscribe',
    });
    track('subscribe_step_reveal', {
      handle: artist.handle,
      source: resolvedSource,
      alert_opt_in_variant: experimentVariant,
    });
  }, [
    analyticsBase,
    artist.handle,
    emailInput,
    experimentVariant,
    handleChannelChange,
    handleEmailChange,
    isSubscribed,
    onManageNotifications,
    openKind,
    openSubscription,
    primaryUserEmail,
    resolvedSource,
    syncPreferencesFromStatus,
  ]);

  useEffect(() => {
    onRegisterReveal?.(openFlow);
  }, [onRegisterReveal, openFlow]);

  useEffect(() => {
    onFlowOpenChange?.(!isInline && isFlowOpen);
  }, [isFlowOpen, isInline, onFlowOpenChange]);

  useEffect(() => {
    if (isSubscribed) {
      locallyDismissedArtistIdRef.current = null;
      setCaptureSuppressedArtistId(null);
      return;
    }

    if (locallyDismissedArtistIdRef.current === artist.id) {
      setCaptureSuppressedArtistId(artist.id);
      return;
    }

    let isActive = true;
    void getCaptureDismissalStatus(artist.id).then(data => {
      if (isActive && locallyDismissedArtistIdRef.current !== artist.id) {
        setCaptureSuppressedArtistId(data?.suppressed ? artist.id : null);
      }
    });

    return () => {
      isActive = false;
    };
  }, [artist.id, isSubscribed]);

  useEffect(() => {
    if (!isFlowOpen) return;
    if (step !== 'email' || emailInput) return;

    if (primaryUserEmail) {
      handleEmailChange(primaryUserEmail);
    }
  }, [emailInput, handleEmailChange, isFlowOpen, primaryUserEmail, step]);

  useEffect(() => {
    if (!isFlowOpen) return;
    syncPreferencesFromStatus();
  }, [isFlowOpen, syncPreferencesFromStatus]);

  useEffect(() => {
    if (!(autoOpen || isInline) || hasAutoOpenedRef.current) return;
    hasAutoOpenedRef.current = true;
    openFlow();
  }, [autoOpen, isInline, openFlow]);

  useEffect(() => {
    if (
      !(isInline || autoOpen) ||
      !isFlowOpen ||
      !isSubscribed ||
      activatedInCurrentFlowRef.current ||
      (flowOrigin === 'subscribe' &&
        (step === 'otp' ||
          step === 'name' ||
          step === 'birthday' ||
          step === 'done'))
    ) {
      return;
    }

    // Sync server preferences before transitioning to manage mode so that the
    // preferences step shows the actual saved values, not DEFAULT_ALERT_PREFS.
    syncPreferencesFromStatus();
    setFlowOrigin('manage');
    setCanEditPreferences(true);
    setStep('preferences');
  }, [
    autoOpen,
    flowOrigin,
    isFlowOpen,
    isInline,
    isSubscribed,
    step,
    syncPreferencesFromStatus,
  ]);

  const activeEmail = useMemo(
    () =>
      normalizeSubscriptionEmail(subscriptionDetails.email ?? emailInput) ??
      subscribedEmailRef.current,
    [emailInput, subscriptionDetails.email]
  );

  const handleClose = useCallback(() => {
    if (isInline) {
      if (onFlowClosed) {
        onFlowClosed();
        return;
      }

      setFlowOrigin(isSubscribed ? 'manage' : 'subscribe');
      setCanEditPreferences(isSubscribed);
      setStep(isSubscribed ? 'preferences' : 'email');
      return;
    }
    setIsFlowOpen(false);
    setBirthdayHintShown(false);
    setCanEditPreferences(isSubscribed);
    setFlowOrigin(isSubscribed ? 'manage' : 'subscribe');
    setStep(isSubscribed ? 'preferences' : 'email');
    onFlowClosed?.();
  }, [isInline, isSubscribed, onFlowClosed]);

  const handleBack = useCallback(() => {
    switch (step) {
      case 'email':
        handleClose();
        return;
      case 'capture_success':
        return;
      case 'otp':
        setStep('email');
        return;
      case 'name':
        setStep('otp');
        return;
      case 'birthday':
        setStep('name');
        return;
      case 'preferences':
        if (flowOrigin === 'manage' || !canEditPreferences) {
          handleClose();
          return;
        }
        setStep('birthday');
        return;
      case 'done':
        handleClose();
    }
  }, [canEditPreferences, flowOrigin, handleClose, step]);

  const handleEmailSubmit = useCallback(async () => {
    const result = await handleSubscribe();
    if (result === 'check_email') {
      handleClose();
      return;
    }
    if (result === 'pending_confirmation') {
      setStep('otp');
      return;
    }

    if (result === 'subscribed') {
      const captureChannel = channel === 'sms' ? 'sms' : 'email';
      const contactValue =
        captureChannel === 'sms'
          ? phoneInput
          : (normalizeSubscriptionEmail(emailInput) ??
            subscriptionDetails.email ??
            emailInput);
      subscribedEmailRef.current =
        normalizeSubscriptionEmail(emailInput) ??
        subscriptionDetails.email ??
        '';
      markSubscriptionActivated();
      setSuccessContactEcho(maskCapturedContact(contactValue, captureChannel));
      setStep('capture_success');
      if (captureSuccessTimerRef.current) {
        clearTimeout(captureSuccessTimerRef.current);
      }
      // No mailbox proof on this path (returning verified email, or SMS), so
      // no signup-session cookie exists and the name/birthday save would be
      // refused. Only the OTP-verified path continues to those steps.
      captureSuccessTimerRef.current = setTimeout(() => {
        handleClose();
      }, CAPTURE_SUCCESS_HOLD_MS);
    }
  }, [
    channel,
    emailInput,
    handleClose,
    handleSubscribe,
    markSubscriptionActivated,
    phoneInput,
    subscriptionDetails.email,
  ]);

  const handleDismissCapture = useCallback(() => {
    // Honor the visitor's intent immediately. Persistence is best-effort so a
    // rate limit or transient network failure can never trap the consent flow.
    locallyDismissedArtistIdRef.current = artist.id;
    setCaptureSuppressedArtistId(artist.id);
    handleClose();
    // Demo previews have no backing artist row — skip the production
    // dismissal write, which would reject with 400 (JOV-4932).
    if (artist.id === DEMO_PROFILE_ID) return;
    void fetch('/api/profile/capture-dismissal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        artist_id: artist.id,
        source: resolvedSource,
      }),
    })
      .then(response => handleCaptureDismissalResponse(artist.id, response))
      .catch(() => {
        // Suppression remains in memory for this session.
      });
  }, [artist.id, handleClose, resolvedSource]);

  const handleOtpSubmit = useCallback(async () => {
    if (otpVerificationInFlightRef.current) return;
    otpVerificationInFlightRef.current = true;

    const result = await handleVerifyOtp().finally(() => {
      otpVerificationInFlightRef.current = false;
    });
    if (result !== 'subscribed') return;

    subscribedEmailRef.current =
      normalizeSubscriptionEmail(emailInput) ?? subscriptionDetails.email ?? '';
    markSubscriptionActivated();
    setStep('name');
  }, [
    emailInput,
    handleVerifyOtp,
    markSubscriptionActivated,
    subscriptionDetails.email,
  ]);

  const handleOtpComplete = useCallback(
    async (value: string) => {
      handleOtpChange(value);
      if (value.length !== 6) return;
      if (otpVerificationInFlightRef.current) return;
      otpVerificationInFlightRef.current = true;

      const result = await handleVerifyOtp(value).finally(() => {
        otpVerificationInFlightRef.current = false;
      });
      if (result !== 'subscribed') return;

      subscribedEmailRef.current =
        normalizeSubscriptionEmail(emailInput) ??
        subscriptionDetails.email ??
        '';
      markSubscriptionActivated();
      setStep('name');
    },
    [
      emailInput,
      handleOtpChange,
      handleVerifyOtp,
      markSubscriptionActivated,
      subscriptionDetails.email,
    ]
  );

  useEffect(() => {
    const previousOtpLength = previousOtpLengthRef.current;
    previousOtpLengthRef.current = otpCode.length;

    if (step !== 'otp') {
      pendingCompletedOtpRef.current = null;
      return;
    }

    if (otpCode.length < 6) {
      pendingCompletedOtpRef.current = null;
      autoSubmittedOtpRef.current = null;
      return;
    }

    if (previousOtpLength < 6) {
      pendingCompletedOtpRef.current = otpCode;
    }

    if (pendingCompletedOtpRef.current !== otpCode) {
      return;
    }

    if (autoSubmittedOtpRef.current === otpCode) {
      return;
    }

    if (isSubmitting || otpVerificationInFlightRef.current) {
      return;
    }

    pendingCompletedOtpRef.current = null;
    autoSubmittedOtpRef.current = otpCode;
    handleOtpSubmit().catch(() => {});
  }, [handleOtpSubmit, isSubmitting, otpCode, step]);

  const handleNameSubmit = useCallback(() => {
    const trimmed = nameInput.trim();
    setStep('birthday');

    if (!trimmed || !activeEmail) {
      return;
    }

    nameMutation
      .mutateAsync({
        artistId: artist.id,
        email: activeEmail,
        name: trimmed,
      })
      .catch(() => {});
  }, [activeEmail, artist.id, nameInput, nameMutation]);

  const handleBirthdaySubmit = useCallback(
    (overrideDigits?: string) => {
      const digits = (overrideDigits ?? birthdayInput).replaceAll(/[^\d]/g, '');

      if (digits.length < 8) {
        if (!birthdayHintShown) {
          setBirthdayHintShown(true);
          return;
        }
        setCanEditPreferences(true);
        setStep('done');
        return;
      }

      if (!isValidBirthdayDigits(digits)) {
        // Real birthday validation: rejects impossible dates (Feb 30, month 13),
        // future dates, and dates more than 120 years in the past.
        setBirthdayHintShown(true);
        return;
      }

      if (activeEmail) {
        setCanEditPreferences(true);
        setStep('done');

        birthdayMutation
          .mutateAsync({
            artistId: artist.id,
            email: activeEmail,
            birthday: birthdayDigitsToStorage(digits),
          })
          .catch(() => {});
        return;
      }

      setCanEditPreferences(true);
      setStep('done');
    },
    [activeEmail, artist.id, birthdayHintShown, birthdayInput, birthdayMutation]
  );

  const handleTogglePref = useCallback(
    (key: NotificationContentType) => {
      setAlertPrefs(prev => ({ ...prev, [key]: !prev[key] }));

      if (canEditPreferences) {
        return;
      }

      setFlowOrigin('subscribe');
      setStep('email');
    },
    [canEditPreferences]
  );

  const handleArtistEmailToggle = useCallback(
    (value: boolean) => {
      setArtistEmailOptIn(value);

      if (canEditPreferences) {
        return;
      }

      setFlowOrigin('subscribe');
      setStep('email');
    },
    [canEditPreferences]
  );

  const [prefsError, setPrefsError] = useState<string | null>(null);

  const handlePreferencesSubmit = useCallback(async () => {
    if (!canEditPreferences) {
      setFlowOrigin('subscribe');
      setStep('email');
      return;
    }

    const email = activeEmail;
    const phone = subscriptionDetails.sms;

    if (email || phone) {
      try {
        await prefsMutation.mutateAsync({
          artistId: artist.id,
          email: email || undefined,
          phone: phone || undefined,
          preferences: {
            newMusic: alertPrefs.newMusic,
            tourDates: alertPrefs.tourDates,
            merch: alertPrefs.merch,
          },
          artistPhoneOptIn: phone ? phoneShare : undefined,
          smsIntentId: intentId,
          artistEmailOptIn:
            showArtistEmailSection && email ? artistEmailOptIn : undefined,
        });
      } catch {
        // A failed save must not look saved (turning sharing off especially).
        setPrefsError('We could not save your choices. Try again.');
        return;
      }
    }
    setPrefsError(null);

    const selectedAlertToggles = Object.entries(alertPrefs)
      .filter(([, enabled]) => enabled)
      .map(([key]) => key);

    track('alert_signup_complete', {
      ...analyticsBase,
      source: resolvedSource,
      alert_opt_in_variant: experimentVariant,
      selected_alert_toggles: selectedAlertToggles,
      artist_email_opt_in:
        showArtistEmailSection && Boolean(activeEmail)
          ? artistEmailOptIn
          : false,
      signup_completion_result: 'success',
    });

    setStep('done');
  }, [
    activeEmail,
    alertPrefs,
    analyticsBase,
    artist.id,
    artistEmailOptIn,
    phoneShare,
    intentId,
    canEditPreferences,
    experimentVariant,
    prefsMutation,
    resolvedSource,
    showArtistEmailSection,
    subscriptionDetails.sms,
  ]);

  useEffect(() => {
    if (step !== 'done' || flowOrigin !== 'subscribe') return;

    const closeTimer = window.setTimeout(handleClose, 1400);
    return () => window.clearTimeout(closeTimer);
  }, [flowOrigin, handleClose, step]);

  if (!notificationsEnabled) {
    return null;
  }

  if (hydrationStatus === 'checking') {
    if (isInline) {
      return <InlineNotificationsFlowSkeleton />;
    }
    return null;
  }

  if (!isSubscribed && captureSuppressed) {
    return null;
  }

  const triggerLabel = isSubscribed
    ? 'Manage alerts'
    : (triggerLabelProp ?? 'Get alerts');
  const TriggerIcon = isSubscribed ? CheckCircle2 : Bell;
  const trigger =
    isInline || hideTrigger ? null : (
      <Button
        type='button'
        size='marketing'
        aria-haspopup={
          isSubscribed && onManageNotifications ? undefined : 'dialog'
        }
        onClick={openFlow}
        className={
          triggerClassNameProp ??
          (variant === 'hero' ? undefined : 'w-full shrink-0')
        }
        style={noFontSynthesisStyle}
        data-testid='profile-inline-notifications-trigger'
      >
        <span
          className={
            variant === 'link'
              ? 'inline-flex items-center'
              : 'inline-flex items-center gap-2'
          }
        >
          <TriggerIcon className='size-4.5 shrink-0' aria-hidden='true' />
          <span className='min-w-0 text-wrap'>{triggerLabel}</span>
        </span>
      </Button>
    );

  return (
    <>
      {trigger}
      <ProfileMobileNotificationsFlow
        open={isInline || isFlowOpen}
        presentation={isInline ? 'inline' : presentation}
        copy={flowCopy}
        artistName={artist.name}
        channel={flowChannel}
        smsEnabled={smsEnabled}
        country={country}
        step={step}
        accentHex={accentHex}
        portalContainer={portalContainer}
        emailInput={emailInput}
        phoneInput={phoneInput}
        successContactEcho={successContactEcho}
        otpCode={otpCode}
        nameInput={nameInput}
        birthdayInput={birthdayInput}
        error={error ?? prefsError}
        isSubmitting={isSubmitting}
        isNameSaving={nameMutation.isPending}
        isBirthdaySaving={birthdayMutation.isPending}
        isPreferencesSaving={prefsMutation.isPending || Boolean(verifying)}
        phoneSharing={
          canEditPreferences && subscriptionDetails.sms
            ? {
                checked: phoneShare ?? artistPhoneOptedIn ?? false,
                toggle: checked => {
                  setPhoneShare(checked);
                  if (checked) join.mutate({ artistId: artist.id });
                },
                pending: Boolean(verifying),
                failed:
                  join.isError ||
                  verification.isError ||
                  verification.data?.status === 'expired' ||
                  Boolean(join.data && !join.data.sms_href),
                href: join.data?.sms_href,
              }
            : undefined
        }
        birthdayHintShown={birthdayHintShown}
        resendCooldownEnd={resendCooldownEnd}
        isResending={isResending}
        isCountryOpen={isCountryOpen}
        contentPrefs={alertPrefs}
        canEditPreferences={canEditPreferences}
        canGoBackFromPreferences={
          step !== 'preferences' ||
          (flowOrigin === 'subscribe' && canEditPreferences)
        }
        artistEmailOptIn={artistEmailOptIn}
        artistEmailReady={artistEmailReady}
        showArtistEmailSection={showArtistEmailSection}
        availableContent={availableContent}
        onClose={handleClose}
        onBack={handleBack}
        onChannelChange={handleChannelChange}
        onCountryOpenChange={setIsCountryOpen}
        onCountrySelect={setCountry}
        onEmailChange={handleEmailChange}
        onPhoneChange={handlePhoneChange}
        onEmailSubmit={handleEmailSubmit}
        onDismissCapture={handleDismissCapture}
        onOtpChange={handleOtpChange}
        onOtpComplete={handleOtpComplete}
        onOtpSubmit={handleOtpSubmit}
        onResendOtp={() => {
          void handleResendOtp();
        }}
        onNameChange={setNameInput}
        onNameSubmit={handleNameSubmit}
        onBirthdayChange={value => {
          setBirthdayInput(value);
          if (birthdayHintShown) {
            setBirthdayHintShown(false);
          }
        }}
        onBirthdaySubmit={handleBirthdaySubmit}
        onTogglePref={handleTogglePref}
        onArtistEmailToggle={handleArtistEmailToggle}
        onPreferencesSubmit={handlePreferencesSubmit}
      />
    </>
  );
}
