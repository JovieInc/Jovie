'use client';

import { CompositeField, HostDrawnInput, PlainButton, Switch } from '@jovie/ui';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  Mail,
  MessageCircle,
  Music2,
  Send,
  Shirt,
  X,
} from 'lucide-react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { APP_ROUTES } from '@/constants/routes';
import { OtpInput } from '@/features/auth/atoms/otp-input';
import {
  type CountryOption,
  CountrySelector,
} from '@/features/profile/notifications';
import { useModalFocusBoundary } from '@/lib/a11y/modal-focus-boundary';
import { DESIGN_TOKENS } from '@/lib/design/generated/design-tokens';
import { PROFILE_Z } from '@/lib/profile/z-index-constants';
import { cn } from '@/lib/utils';
import type { NotificationContentType } from '@/types/notifications';
import { BirthdayInput } from './BirthdayInput';
import { useConsentCardYield } from './consent-card-yield';
import { INLINE_FLOW } from './inline-flow-layout';

export type ProfileMobileNotificationsFlowStep =
  | 'email'
  | 'capture_success'
  | 'otp'
  | 'name'
  | 'birthday'
  | 'preferences'
  | 'done';

interface ProfileMobileNotificationsFlowProps {
  readonly open: boolean;
  readonly presentation?: 'inline' | 'overlay' | 'modal';
  readonly portalContainer?: HTMLElement | null;
  readonly artistName: string;
  readonly channel?: 'email' | 'sms';
  readonly country: CountryOption;
  readonly step: ProfileMobileNotificationsFlowStep;
  readonly accentHex?: string | null;
  readonly emailInput: string;
  readonly phoneInput: string;
  readonly successContactEcho?: string | null;
  readonly otpCode: string;
  readonly nameInput: string;
  readonly birthdayInput: string;
  readonly error: string | null;
  readonly isSubmitting: boolean;
  readonly isNameSaving: boolean;
  readonly isBirthdaySaving: boolean;
  readonly isPreferencesSaving: boolean;
  readonly birthdayHintShown: boolean;
  readonly resendCooldownEnd: number;
  readonly isResending: boolean;
  readonly isCountryOpen: boolean;
  readonly contentPrefs: Record<NotificationContentType, boolean>;
  readonly canEditPreferences?: boolean;
  readonly canGoBackFromPreferences?: boolean;
  readonly artistEmailOptIn?: boolean;
  readonly artistEmailReady?: boolean;
  readonly showArtistEmailSection?: boolean;
  /** Content types this artist has. Defaults to new music only. */
  readonly availableContent?: readonly PromisedContent[];
  readonly onClose: () => void;
  readonly onBack: () => void;
  readonly onChannelChange: (channel: 'email' | 'sms') => void;
  readonly onCountryOpenChange: (open: boolean) => void;
  readonly onCountrySelect: (country: CountryOption) => void;
  readonly onEmailChange: (value: string) => void;
  readonly onPhoneChange: (value: string) => void;
  readonly onEmailSubmit: () => void;
  readonly onDismissCapture?: () => void;
  readonly onOtpChange: (value: string) => void;
  readonly onOtpComplete: (value: string) => void;
  readonly onOtpSubmit: () => void;
  readonly onResendOtp: () => void;
  readonly onNameChange: (value: string) => void;
  readonly onNameSubmit: () => void;
  readonly onBirthdayChange: (value: string) => void;
  readonly onBirthdaySubmit: (overrideDigits?: string) => void;
  readonly onTogglePref: (key: NotificationContentType) => void;
  readonly onArtistEmailToggle?: (value: boolean) => void;
  readonly onPreferencesSubmit: () => void;
}

/**
 * Consent wording (audience permission model). Jovie is the sender and sends
 * only verified events. Sharing with the artist is a separate, optional
 * choice made after subscribing, never implied here.
 */
export const CAPTURE_CONSENT_COPY: Record<'email' | 'sms', string> = {
  email:
    'By continuing, you agree to get emails from Jovie about this artist. Unsubscribe anytime.',
  sms: 'By continuing, you agree to get recurring automated texts from Jovie about this artist at this number. Consent is not a condition of purchase. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to cancel.',
};

type PromisedContent = Extract<
  NotificationContentType,
  'newMusic' | 'tourDates' | 'merch'
>;

const PROMISE_LABEL: Record<PromisedContent, string> = {
  newMusic: 'new music',
  tourDates: 'shows',
  merch: 'merch',
};

/** Heading matches the Get updates action; body promises only what exists. */
export function describeUpdatePromise(
  artistName: string,
  available: readonly PromisedContent[]
): { readonly title: string; readonly body: string } {
  const types = available.length > 0 ? available : (['newMusic'] as const);
  if (types.length === 1 && types[0] === 'newMusic') {
    return { title: 'Get updates', body: `New music from ${artistName}.` };
  }
  const labels = types.map(type => PROMISE_LABEL[type]);
  const list =
    labels.length > 1
      ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
      : labels[0];
  return { title: 'Get updates', body: `${artistName}: ${list}.` };
}

const PREFERENCE_META: Record<
  Extract<NotificationContentType, 'newMusic' | 'tourDates' | 'merch'>,
  {
    readonly label: string;
    readonly icon: typeof Music2;
  }
> = {
  newMusic: {
    label: 'New Music',
    icon: Music2,
  },
  tourDates: {
    label: 'Events',
    icon: CalendarDays,
  },
  merch: {
    label: 'Merch',
    icon: Shirt,
  },
};

const DEFAULT_AVAILABLE_CONTENT = ['newMusic'] as const;

function formatCountdown(endTime: number) {
  const remainingMs = endTime - Date.now();
  if (remainingMs <= 0) {
    return 'Resend code';
  }

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  return `Resend in ${remainingSeconds}s`;
}

export function ScreenShell({
  title,
  body,
  children,
  footer,
  /**
   * `compact` vertically centers the title + field + CTA as one balanced group
   * instead of stretching the field region and pinning the footer to the bottom.
   * Used for short single-field steps so the field and CTA
   * read as one unit with no dead vertical space (JOV-3555).
   */
  compact = false,
}: Readonly<{
  title: string;
  body?: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  compact?: boolean;
}>) {
  if (compact) {
    return (
      <div className='flex flex-1 flex-col justify-center'>
        <div className='space-y-5'>
          <div className='space-y-2'>
            <h2 className='text-xl font-semibold leading-[1.08] tracking-normal dark:text-on-media'>
              {title}
            </h2>
            {body ? (
              <p className='max-w-96 text-sm leading-5 text-on-media/60'>
                {body}
              </p>
            ) : null}
          </div>
          <div>{children}</div>
          <div>{footer}</div>
        </div>
      </div>
    );
  }

  return (
    <div className='flex flex-1 flex-col'>
      <div className='space-y-2 pb-6 pt-2'>
        <h2 className='text-xl font-semibold leading-[1.08] tracking-normal dark:text-on-media'>
          {title}
        </h2>
        {body ? (
          <p className='max-w-96 text-sm leading-5 text-on-media/60'>{body}</p>
        ) : null}
      </div>
      <div className='flex-1'>{children}</div>
      <div className='pt-6'>{footer}</div>
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  disabled,
}: Readonly<{
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}>) {
  const handledPointerActivationRef = useRef(false);

  const activate = () => {
    if (disabled) return;
    onClick();
  };

  return (
    <PlainButton
      onPointerDown={event => {
        if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) {
          return;
        }
        handledPointerActivationRef.current = true;
        activate();
      }}
      onClick={() => {
        if (handledPointerActivationRef.current) {
          handledPointerActivationRef.current = false;
          return;
        }
        activate();
      }}
      disabled={disabled}
      className='inline-flex h-12 w-full items-center justify-center rounded-3xl bg-on-media/14 px-5 text-sm font-semibold tracking-tight text-(--color-text-tooltip) transition-colors duration-subtle hover:bg-on-media/18 disabled:cursor-not-allowed disabled:opacity-60'
    >
      {children}
    </PlainButton>
  );
}

function SecondaryTextButton({
  children,
  onClick,
  disabled = false,
}: Readonly<{
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}>) {
  return (
    <PlainButton
      onClick={onClick}
      disabled={disabled}
      className='inline-flex h-10 w-full items-center justify-center rounded-3xl px-5 text-app font-medium tracking-[-0.005em] text-on-media/60 transition-colors duration-subtle hover:text-on-media/76 disabled:cursor-not-allowed disabled:opacity-60'
    >
      {children}
    </PlainButton>
  );
}

function LabeledInput({
  label,
  value,
  placeholder,
  type = 'text',
  inputMode = 'text',
  autoComplete,
  onChange,
  onKeyDown,
  disabled = false,
  testId,
}: Readonly<{
  label: string;
  value: string;
  placeholder: string;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: string;
  onChange: (value: string) => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  disabled?: boolean;
  testId?: string;
}>) {
  return (
    <label className='block space-y-2'>
      <span className='text-app font-medium tracking-tight text-on-media/60'>
        {label}
      </span>
      <CompositeField shape='pill' size='md' surface='field' className='w-full'>
        <HostDrawnInput
          data-testid={testId}
          type={type}
          inputMode={inputMode}
          value={value}
          autoComplete={autoComplete}
          placeholder={placeholder}
          onChange={event => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={disabled}
          className='min-w-0 flex-1'
        />
      </CompositeField>
    </label>
  );
}

function InlineCaptureField({
  channel,
  country,
  isCountryOpen,
  value,
  placeholder,
  isSubmitting,
  onCountryOpenChange,
  onCountrySelect,
  onValueChange,
  onSubmit,
}: Readonly<{
  channel: 'email' | 'sms';
  country: CountryOption;
  isCountryOpen: boolean;
  value: string;
  placeholder: string;
  isSubmitting: boolean;
  onCountryOpenChange: (open: boolean) => void;
  onCountrySelect: (country: CountryOption) => void;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
}>) {
  return (
    <div className='space-y-3'>
      <div className='text-base font-medium tracking-[-0.005em] text-primary-token'>
        <CompositeField shape='pill' size='md' surface='field'>
          {channel === 'sms' ? (
            <CountrySelector
              country={country}
              isOpen={isCountryOpen}
              onOpenChange={onCountryOpenChange}
              onSelect={onCountrySelect}
            />
          ) : (
            <Mail className='size-4.5 shrink-0 text-tertiary-token' />
          )}
          <HostDrawnInput
            data-testid='mobile-email-input'
            type={channel === 'sms' ? 'tel' : 'email'}
            inputMode={channel === 'sms' ? 'tel' : 'email'}
            autoComplete={channel === 'sms' ? 'tel' : 'email'}
            value={value}
            placeholder={placeholder}
            onChange={event => onValueChange(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                onSubmit();
              }
            }}
            disabled={isSubmitting}
            aria-label={channel === 'sms' ? 'Phone Number' : 'Email Address'}
            className='min-w-0 flex-1'
          />
        </CompositeField>
      </div>
      <PlainButton
        onClick={onSubmit}
        disabled={isSubmitting}
        className='inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-on-media text-sm font-semibold text-ink-on-media transition-opacity duration-subtle hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-55 dark:bg-on-media dark:text-ink-on-media'
      >
        <Send className='size-4' aria-hidden='true' />
        Submit
      </PlainButton>
    </div>
  );
}

export function ProfileMobileNotificationsFlow({
  open,
  presentation = 'overlay',
  portalContainer,
  artistName,
  channel = 'email',
  country,
  step,
  accentHex = DESIGN_TOKENS.accent.dark.purple,
  emailInput,
  phoneInput,
  successContactEcho = null,
  otpCode,
  nameInput,
  birthdayInput,
  error,
  isSubmitting,
  isNameSaving,
  isBirthdaySaving,
  isPreferencesSaving,
  birthdayHintShown,
  resendCooldownEnd,
  isResending,
  isCountryOpen,
  contentPrefs,
  canEditPreferences = false,
  canGoBackFromPreferences = false,
  artistEmailOptIn = false,
  showArtistEmailSection = false,
  availableContent = DEFAULT_AVAILABLE_CONTENT,
  onClose,
  onBack,
  onChannelChange,
  onCountryOpenChange,
  onCountrySelect,
  onEmailChange,
  onPhoneChange,
  onEmailSubmit,
  onDismissCapture,
  onOtpChange,
  onOtpComplete,
  onOtpSubmit,
  onResendOtp,
  onNameChange,
  onNameSubmit,
  onBirthdayChange,
  onBirthdaySubmit,
  onTogglePref,
  onArtistEmailToggle,
  onPreferencesSubmit,
}: Readonly<ProfileMobileNotificationsFlowProps>) {
  const [mounted, setMounted] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const isResendCooldownActive = resendCooldownEnd > Date.now();
  useModalFocusBoundary(dialogRef, open && presentation !== 'inline');

  useEffect(() => setMounted(true), []);

  useConsentCardYield(open);

  useEffect(() => {
    if (!open) {
      return;
    }

    // Inline flows live in-layout; they must not hijack body scroll.
    if (presentation === 'inline') {
      return;
    }

    const scrollY = window.scrollY;
    const originalOverflow = document.body.style.overflow;
    const originalPosition = document.body.style.position;
    const originalTop = document.body.style.top;
    const originalWidth = document.body.style.width;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    const profileViewports = Array.from(
      document.querySelectorAll<HTMLElement>('.profile-viewport')
    );
    const pinViewportScroll = () => {
      window.scrollTo(0, 0);
      for (const viewport of profileViewports) {
        viewport.scrollTop = 0;
        viewport.scrollLeft = 0;
      }
    };

    pinViewportScroll();
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = '0';
    document.body.style.width = '100%';
    document.documentElement.style.overflow = 'hidden';

    const handleViewportScroll = () => {
      requestAnimationFrame(pinViewportScroll);
    };

    for (const viewport of profileViewports) {
      viewport.addEventListener('scroll', handleViewportScroll, {
        passive: true,
      });
    }
    document.addEventListener('focusin', pinViewportScroll);

    return () => {
      for (const viewport of profileViewports) {
        viewport.removeEventListener('scroll', handleViewportScroll);
      }
      document.removeEventListener('focusin', pinViewportScroll);
      document.body.style.overflow = originalOverflow;
      document.body.style.position = originalPosition;
      document.body.style.top = originalTop;
      document.body.style.width = originalWidth;
      document.documentElement.style.overflow = originalHtmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [open, presentation]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('keydown', handleEscape);
    };
  }, [onClose, open]);

  // Inline needs no mount gate (no portal); an empty frame shifts the page.
  if (!open || (!mounted && presentation !== 'inline')) return null;

  const updatePromise = describeUpdatePromise(artistName, availableContent);

  const screen = (() => {
    if (step === 'email') {
      const isSms = channel === 'sms';
      const fieldValue = isSms ? phoneInput : emailInput;
      return (
        <ScreenShell
          compact
          title={updatePromise.title}
          body={updatePromise.body}
          footer={
            <div className='space-y-2'>
              {error ? (
                <p className='text-sm text-error' role='alert'>
                  {error}
                </p>
              ) : null}
              <p className='text-xs leading-4 text-tertiary-token'>
                {CAPTURE_CONSENT_COPY[isSms ? 'sms' : 'email']}{' '}
                {isSms ? (
                  <>
                    <a className='underline' href={APP_ROUTES.LEGAL_TERMS}>
                      Terms
                    </a>
                    {' · '}
                  </>
                ) : null}
                <a className='underline' href={APP_ROUTES.LEGAL_PRIVACY}>
                  Privacy
                </a>
              </p>
              <div className='flex items-center justify-between gap-3'>
                <PlainButton
                  onClick={() => onChannelChange(isSms ? 'email' : 'sms')}
                  disabled={isSubmitting}
                  className='inline-flex h-11 items-center gap-1.5 rounded-full text-xs font-semibold text-on-media/62 transition-colors duration-subtle hover:text-on-media disabled:cursor-not-allowed disabled:opacity-50'
                >
                  {isSms ? (
                    <Mail className='size-3.5' />
                  ) : (
                    <MessageCircle className='size-3.5' />
                  )}
                  {isSms ? 'Switch to email' : 'Switch to SMS'}
                </PlainButton>
                {onDismissCapture ? (
                  <PlainButton
                    onClick={onDismissCapture}
                    disabled={isSubmitting}
                    className='inline-flex h-11 items-center rounded-full text-xs font-semibold text-on-media/60 transition-colors duration-subtle hover:text-on-media/70 disabled:cursor-not-allowed disabled:opacity-50'
                  >
                    Not now
                  </PlainButton>
                ) : null}
              </div>
            </div>
          }
        >
          <InlineCaptureField
            channel={channel}
            country={country}
            isCountryOpen={isCountryOpen}
            value={fieldValue}
            placeholder={isSms ? '555 123 4567' : 'you@email.com'}
            isSubmitting={isSubmitting}
            onCountryOpenChange={onCountryOpenChange}
            onCountrySelect={onCountrySelect}
            onValueChange={isSms ? onPhoneChange : onEmailChange}
            onSubmit={onEmailSubmit}
          />
        </ScreenShell>
      );
    }

    if (step === 'capture_success') {
      return (
        <ScreenShell
          compact
          title='You’re on the list'
          body={
            successContactEcho
              ? `Updates are on for ${successContactEcho}.`
              : `${artistName} updates are on.`
          }
          footer={
            <p className='min-h-10 text-sm text-on-media/60'>
              Setting up your preferences...
            </p>
          }
        >
          <div className='flex min-h-28 items-center justify-center'>
            <div
              className='flex h-20 w-20 items-center justify-center rounded-full border border-on-media/10 bg-on-media/[0.045] shadow-[0_20px_44px_color-mix(in_srgb,var(--color-ink-on-media)_28%,transparent)]'
              style={
                {
                  boxShadow: `0 20px 44px color-mix(in srgb, var(--color-ink-on-media) 28%, transparent), inset 0 0 0 1px color-mix(in srgb, var(--mobile-flow-accent) 33.333%, transparent)`,
                } as CSSProperties
              }
            >
              <Check className='h-9 w-9 dark:text-on-media' />
            </div>
          </div>
        </ScreenShell>
      );
    }

    if (step === 'otp') {
      return (
        <ScreenShell
          title='Enter the code'
          body={`Confirm your ${channel === 'sms' ? 'phone' : 'email'}.`}
          footer={
            <div className='space-y-3'>
              {error ? (
                <p className='text-sm text-error' role='alert'>
                  {error}
                </p>
              ) : null}
              <PrimaryButton
                onClick={onOtpSubmit}
                disabled={otpCode.length !== 6 || isSubmitting}
              >
                Verify
              </PrimaryButton>
              <SecondaryTextButton
                onClick={onResendOtp}
                disabled={isResending || isResendCooldownActive}
              >
                {isResending
                  ? 'Sending...'
                  : formatCountdown(resendCooldownEnd)}
              </SecondaryTextButton>
            </div>
          }
        >
          <div className='rounded-3xl border border-on-media/10 bg-on-media/[0.03] p-4'>
            <OtpInput
              value={otpCode}
              onChange={onOtpChange}
              onComplete={onOtpComplete}
              aria-label='Enter Verification Code'
              disabled={isSubmitting}
              error={Boolean(error)}
              size='compact'
              showProgressDots={false}
            />
          </div>
        </ScreenShell>
      );
    }

    if (step === 'name') {
      return (
        <ScreenShell
          title='First Name'
          body='Optional. Personalizes updates.'
          footer={
            <PrimaryButton onClick={onNameSubmit} disabled={isNameSaving}>
              Continue
            </PrimaryButton>
          }
        >
          <LabeledInput
            label='First Name'
            value={nameInput}
            placeholder='Alex'
            autoComplete='given-name'
            onChange={onNameChange}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                onNameSubmit();
              }
            }}
            disabled={isNameSaving}
            testId='mobile-name-input'
          />
        </ScreenShell>
      );
    }

    if (step === 'birthday') {
      return (
        <ScreenShell
          title='Birthday'
          body='Optional. It stays private.'
          footer={
            <div className='space-y-3'>
              {birthdayHintShown ? (
                <p className='text-sm text-on-media/60'>
                  Enter a full date to save it.
                </p>
              ) : null}
              <PrimaryButton
                onClick={() => onBirthdaySubmit()}
                disabled={isBirthdaySaving}
              >
                Continue
              </PrimaryButton>
            </div>
          }
        >
          {/*
            Segmented BirthdayInput (not native/Radix selects): avoids OS listbox
            overflow on desktop and reuses the existing on-system MM/DD/YYYY primitive
            (GH-13389). Testids live on each digit group for keyboard + e2e parity.
          */}
          <BirthdayInput
            value={birthdayInput}
            onChange={onBirthdayChange}
            onSubmit={() => onBirthdaySubmit()}
            disabled={isBirthdaySaving}
            error={birthdayHintShown}
          />
        </ScreenShell>
      );
    }

    if (step === 'preferences') {
      return (
        <ScreenShell
          title='Alerts'
          footer={
            canEditPreferences ? (
              <div className='space-y-3'>
                {error ? (
                  <p className='text-sm text-error' role='alert'>
                    {error}
                  </p>
                ) : null}
                <PrimaryButton
                  onClick={onPreferencesSubmit}
                  disabled={isPreferencesSaving}
                >
                  Save & Finish
                </PrimaryButton>
              </div>
            ) : null
          }
        >
          <div className='space-y-6'>
            <div className='space-y-3'>
              <p
                className='text-app font-semibold tracking-tight text-on-media/60'
                data-testid='profile-mobile-notifications-sent-from'
              >
                Sent from Jovie
              </p>

              {(availableContent as readonly NotificationContentType[]).map(
                key => {
                  const meta =
                    PREFERENCE_META[key as keyof typeof PREFERENCE_META];
                  const enabled = Boolean(contentPrefs[key]);
                  const Icon = meta.icon;

                  return (
                    <div
                      key={key}
                      className='flex items-center justify-between gap-4 py-2'
                    >
                      <div className='flex items-center gap-3'>
                        <span className='inline-flex h-8 w-8 items-center justify-center text-on-media/68'>
                          <Icon className='size-4.5' />
                        </span>
                        <span className='text-mid font-medium tracking-[-0.015em] text-on-media/88'>
                          {meta.label}
                        </span>
                      </div>
                      <Switch
                        checked={enabled}
                        onCheckedChange={() => onTogglePref(key)}
                        aria-label={meta.label}
                      />
                    </div>
                  );
                }
              )}
            </div>

            {showArtistEmailSection ? (
              <>
                <div className='h-px bg-on-media/8' />
                <div className='space-y-3'>
                  <p className='text-app font-semibold tracking-tight text-on-media/60'>
                    Optional
                  </p>

                  <div className='flex items-center justify-between gap-4 py-2'>
                    <div className='flex items-center gap-3'>
                      <span className='inline-flex h-8 w-8 items-center justify-center text-on-media/68'>
                        <Mail className='size-4.5' />
                      </span>
                      <div>
                        <p className='text-mid font-medium tracking-[-0.015em] text-on-media/88'>
                          Share My Email With {artistName}
                        </p>
                        <p className='text-xs leading-4 text-on-media/60'>
                          They can see it, email you directly, and use it in
                          their own tools, including ads. Off unless you turn it
                          on. You can turn it off anytime.
                        </p>
                      </div>
                    </div>
                    <Switch
                      checked={artistEmailOptIn}
                      onCheckedChange={checked =>
                        onArtistEmailToggle?.(checked)
                      }
                      aria-label={`Share my email with ${artistName}`}
                    />
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </ScreenShell>
      );
    }

    return (
      <ScreenShell
        title='Alerts On'
        body={`${artistName} alerts are on.`}
        footer={
          <PrimaryButton onClick={onClose}>Back to Profile</PrimaryButton>
        }
      >
        <div className='flex h-full items-center justify-center'>
          <div
            className='flex h-24 w-24 items-center justify-center rounded-full border border-on-media/10 bg-on-media/[0.045] shadow-[0_20px_44px_color-mix(in_srgb,var(--color-ink-on-media)_28%,transparent)]'
            style={
              {
                boxShadow: `0 20px 44px color-mix(in srgb, var(--color-ink-on-media) 28%, transparent), inset 0 0 0 1px color-mix(in srgb, var(--mobile-flow-accent) 33.333%, transparent)`,
              } as CSSProperties
            }
          >
            <Check className='h-10 w-10 dark:text-on-media' />
          </div>
        </div>
      </ScreenShell>
    );
  })();

  const isRootPreferencesStep =
    step === 'preferences' && !canGoBackFromPreferences;
  const isFirstStep = step === 'email';
  const showBackButton =
    step !== 'done' &&
    !isFirstStep &&
    (!isRootPreferencesStep || presentation !== 'inline');
  const showCloseButton = presentation === 'modal';

  const contentBody = (
    <>
      {presentation === 'inline' ? null : (
        <div className='absolute inset-0 bg-[radial-gradient(circle_at_top,color-mix(in_srgb,var(--color-on-media)_5.5%,transparent),transparent_42%)]' />
      )}

      <div
        className={cn(
          INLINE_FLOW.body,
          presentation === 'overlay'
            ? 'h-full pb-[max(env(safe-area-inset-bottom),28px)] pt-[max(env(safe-area-inset-top),18px)]'
            : INLINE_FLOW.inset,
          presentation === 'modal' && 'min-[1180px]:max-w-130'
        )}
      >
        <header className={INLINE_FLOW.topBar}>
          {showBackButton ? (
            <PlainButton
              onClick={onBack}
              className='inline-flex h-10 w-10 items-center justify-center rounded-full border border-on-media/10 bg-on-media/[0.04] text-on-media/78 transition-colors duration-subtle hover:bg-on-media/[0.08]'
              aria-label={isRootPreferencesStep ? 'Close' : 'Back'}
            >
              <ChevronLeft className='h-5 w-5' />
            </PlainButton>
          ) : (
            <span className='h-10 w-10' aria-hidden='true' />
          )}

          {showCloseButton ? (
            <PlainButton
              onClick={onClose}
              className='inline-flex h-10 w-10 items-center justify-center rounded-full border border-on-media/10 bg-on-media/[0.04] text-on-media/78 transition-colors duration-subtle hover:bg-on-media/[0.08]'
              aria-label='Close'
            >
              <X className='size-4.5' />
            </PlainButton>
          ) : (
            <span className='h-10 w-10' aria-hidden='true' />
          )}
        </header>

        <div
          key={step}
          className={INLINE_FLOW.step}
          data-testid={`profile-mobile-notifications-step-${step}`}
        >
          {screen}
        </div>
      </div>
    </>
  );

  const overlayRootClassName =
    portalContainer === undefined
      ? `pointer-events-auto fixed inset-0 ${PROFILE_Z.FULLSCREEN_FLOW}`
      : `pointer-events-auto absolute inset-0 ${PROFILE_Z.FULLSCREEN_FLOW}`;
  const contentStyle = {
    '--mobile-flow-accent': accentHex,
  } as CSSProperties;

  const content =
    presentation === 'overlay' ? (
      <div
        ref={dialogRef}
        className={cn(
          overlayRootClassName,
          'bg-[color:var(--profile-stage-bg)] dark:text-on-media'
        )}
        data-testid='profile-mobile-notifications-flow'
        role='dialog'
        aria-modal='true'
        aria-label={`Get Updates from ${artistName}`}
        tabIndex={-1}
        style={contentStyle}
      >
        {contentBody}
      </div>
    ) : presentation === 'modal' ? (
      <div
        ref={dialogRef}
        className={cn(
          overlayRootClassName,
          'flex items-center justify-center bg-ink-on-media/52 px-4 py-6 dark:text-on-media backdrop-blur-sm'
        )}
        data-testid='profile-mobile-notifications-flow'
        role='dialog'
        aria-modal='true'
        aria-label={`Get Updates from ${artistName}`}
        tabIndex={-1}
        style={contentStyle}
      >
        <div className='relative flex h-[min(760px,calc(100dvh-48px))] w-full max-w-110 flex-col overflow-hidden rounded-(--profile-card-radius) border border-on-media/10 bg-[color:var(--profile-stage-bg)] shadow-[0_34px_96px_color-mix(in_srgb,var(--color-ink-on-media)_48%,transparent)] min-[1180px]:max-w-160'>
          {contentBody}
        </div>
      </div>
    ) : (
      // Inline: transparent so the sheet sits on the page's own surface,
      // with no rounded seam against a mismatched background token.
      <div
        className={INLINE_FLOW.root}
        data-testid='profile-mobile-notifications-flow'
        data-shell-variant='inline-full-height'
        style={contentStyle}
      >
        {contentBody}
      </div>
    );

  if (presentation === 'inline') {
    return content;
  }

  if (portalContainer === null) {
    return null;
  }

  return createPortal(content, portalContainer ?? document.body);
}
