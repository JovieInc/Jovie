'use client';

import { CompositeField, HostDrawnInput, Switch } from '@jovie/ui';
import { Check, ChevronLeft, Mail, MessageCircle, Send, X } from 'lucide-react';
import {
  type CSSProperties,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { APP_ROUTES } from '@/constants/routes';
import { OtpInput } from '@/features/auth/atoms/otp-input';
import {
  type CountryOption,
  CountrySelector,
} from '@/features/profile/notifications';
import { ProfileDrawerShell } from '@/features/profile/ProfileDrawerShell';
import { useModalFocusBoundary } from '@/lib/a11y/modal-focus-boundary';
import { PROFILE_Z } from '@/lib/profile/z-index-constants';
import {
  useCreateSmsIntentMutation,
  useSmsIntentStatusQuery,
} from '@/lib/queries/useCreateSmsIntentMutation';
import { cn } from '@/lib/utils';
import type { NotificationContentType } from '@/types/notifications';
import { BirthdayInput } from './BirthdayInput';
import { useConsentCardYield } from './consent-card-yield';
import { INLINE_FLOW } from './inline-flow-layout';
import {
  CAPTURE_CONSENT_COPY,
  describeStepHeading,
  formatCountdown,
  PREFERENCE_META,
  type ProfileMobileNotificationsFlowStep,
  type PromisedContent,
} from './notifications-flow-copy';

export {
  CAPTURE_CONSENT_COPY,
  describeJoinList,
  describeUpdatePromise,
  type ProfileMobileNotificationsFlowStep,
} from './notifications-flow-copy';

interface ProfileMobileNotificationsFlowProps {
  readonly open: boolean;
  readonly presentation?: 'inline' | 'overlay' | 'modal' | 'drawer';
  /** `join-list` says only that the fan joins the list (no later email). */
  readonly copy?: 'updates' | 'join-list';
  readonly portalContainer?: HTMLElement | null;
  readonly artistName: string;
  readonly channel?: 'email' | 'sms';
  readonly smsEnabled?: boolean;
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
  readonly phoneSharing?: PhoneSharing;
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

const DEFAULT_AVAILABLE_CONTENT = ['newMusic'] as const;

/** True when a surrounding drawer header already shows the step heading. */
const HeadingInShellContext = createContext(false);

export function ScreenShell({
  title,
  body,
  children,
  footer,
  /** Centres title, field and CTA as one group on short steps (JOV-3555). */
  compact = false,
}: Readonly<{
  title: string;
  body?: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  compact?: boolean;
}>) {
  const headingInShell = useContext(HeadingInShellContext);
  if (headingInShell) {
    return (
      <div className='flex flex-1 flex-col'>
        <div className='space-y-5'>
          <div>{children}</div>
          <div>{footer}</div>
        </div>
      </div>
    );
  }

  if (compact) {
    return (
      <div className='flex flex-1 flex-col justify-center'>
        <div className='space-y-5'>
          <div className='space-y-2'>
            <h2 className='text-xl font-semibold leading-[1.08] tracking-normal dark:text-white'>
              {title}
            </h2>
            {body ? (
              <p className='max-w-96 text-sm leading-5 text-white/60'>{body}</p>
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
        <h2 className='text-xl font-semibold leading-[1.08] tracking-normal dark:text-white'>
          {title}
        </h2>
        {body ? (
          <p className='max-w-96 text-sm leading-5 text-white/60'>{body}</p>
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
    <button
      type='button'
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
      className='inline-flex h-12 w-full items-center justify-center rounded-3xl bg-white/14 px-5 text-sm font-semibold tracking-tight text-(--color-text-tooltip) transition-colors duration-subtle hover:bg-white/18 disabled:cursor-not-allowed disabled:opacity-60'
    >
      {children}
    </button>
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
    <button
      type='button'
      onClick={onClick}
      disabled={disabled}
      className='inline-flex h-10 w-full items-center justify-center rounded-3xl px-5 text-app font-medium tracking-[-0.005em] text-white/60 transition-colors duration-subtle hover:text-white/76 disabled:cursor-not-allowed disabled:opacity-60'
    >
      {children}
    </button>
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
      <span className='text-app font-medium tracking-tight text-white/60'>
        {label}
      </span>
      <input
        data-testid={testId}
        type={type}
        inputMode={inputMode}
        value={value}
        autoComplete={autoComplete}
        placeholder={placeholder}
        onChange={event => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        disabled={disabled}
        className='h-12 w-full touch-manipulation rounded-3xl border border-white/10 bg-white/[0.03] px-4 text-base font-medium tracking-[-0.005em] dark:text-white placeholder:text-(--profile-aeo-muted) focus:border-white/18 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60'
      />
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
      <button
        type='button'
        onClick={onSubmit}
        disabled={isSubmitting}
        className='inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-white text-sm font-semibold text-black transition-opacity duration-subtle hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-55 dark:bg-white dark:text-black'
      >
        <Send className='size-4' aria-hidden='true' />
        Submit
      </button>
    </div>
  );
}

export function ProfileMobileNotificationsFlow({
  open,
  presentation = 'overlay',
  copy = 'updates',
  portalContainer,
  artistName,
  channel = 'email',
  smsEnabled = false,
  country,
  step,
  accentHex = '#8b5cf6',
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
  phoneSharing,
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
  const isDrawer = presentation === 'drawer';
  useModalFocusBoundary(
    dialogRef,
    open && presentation !== 'inline' && !isDrawer
  );

  useEffect(() => setMounted(true), []);

  useConsentCardYield(open);

  useEffect(() => {
    if (!open) {
      return;
    }

    // Inline flows live in-layout; they must not hijack body scroll. The
    // drawer's own sheet locks scroll while it is open.
    if (presentation === 'inline' || presentation === 'drawer') {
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
    const resetViewportScroll = () => {
      window.scrollTo(0, 0);
      for (const viewport of profileViewports) {
        viewport.scrollTop = 0;
        viewport.scrollLeft = 0;
      }
    };

    resetViewportScroll();
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = '0';
    document.body.style.width = '100%';
    document.documentElement.style.overflow = 'hidden';

    const handleViewportScroll = () => {
      requestAnimationFrame(resetViewportScroll);
    };

    for (const viewport of profileViewports) {
      viewport.addEventListener('scroll', handleViewportScroll, {
        passive: true,
      });
    }
    document.addEventListener('focusin', resetViewportScroll);

    return () => {
      for (const viewport of profileViewports) {
        viewport.removeEventListener('scroll', handleViewportScroll);
      }
      document.removeEventListener('focusin', resetViewportScroll);
      document.body.style.overflow = originalOverflow;
      document.body.style.position = originalPosition;
      document.body.style.top = originalTop;
      document.body.style.width = originalWidth;
      document.documentElement.style.overflow = originalHtmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [open, presentation]);

  useEffect(() => {
    // The drawer's focus boundary owns Escape and closes through onClose.
    if (!open || presentation === 'drawer') {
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
  }, [onClose, open, presentation]);

  // Inline needs no mount gate (no portal); an empty frame shifts the page.
  // The drawer stays mounted while closed so its sheet can animate out.
  if (!isDrawer && (!open || (!mounted && presentation !== 'inline'))) {
    return null;
  }

  const stepHeading = describeStepHeading({
    step,
    copy,
    artistName,
    availableContent,
    channel,
    successContactEcho,
  });

  const screen = (() => {
    if (step === 'email') {
      const isSms = smsEnabled && channel === 'sms';
      const fieldValue = isSms ? phoneInput : emailInput;
      return (
        <ScreenShell
          compact
          title={stepHeading.title}
          body={stepHeading.body}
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
              {smsEnabled || onDismissCapture ? (
                <div className='flex items-center justify-between gap-3'>
                  {smsEnabled ? (
                    <button
                      type='button'
                      onClick={() => onChannelChange(isSms ? 'email' : 'sms')}
                      disabled={isSubmitting}
                      className='inline-flex h-11 items-center gap-1.5 rounded-full text-xs font-semibold text-white/62 transition-colors duration-subtle hover:text-white disabled:cursor-not-allowed disabled:opacity-50'
                    >
                      {isSms ? (
                        <Mail className='size-3.5' />
                      ) : (
                        <MessageCircle className='size-3.5' />
                      )}
                      {isSms ? 'Switch to email' : 'Switch to SMS'}
                    </button>
                  ) : null}
                  {onDismissCapture ? (
                    <button
                      type='button'
                      onClick={onDismissCapture}
                      disabled={isSubmitting}
                      className='inline-flex h-11 items-center rounded-full text-xs font-semibold text-white/60 transition-colors duration-subtle hover:text-white/70 disabled:cursor-not-allowed disabled:opacity-50'
                    >
                      Not now
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          }
        >
          <InlineCaptureField
            channel={isSms ? 'sms' : 'email'}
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
          title={stepHeading.title}
          body={stepHeading.body}
          footer={
            <p className='min-h-10 text-sm text-white/60'>
              Setting up your preferences...
            </p>
          }
        >
          <div className='flex min-h-28 items-center justify-center'>
            <div
              className='flex h-20 w-20 items-center justify-center rounded-full border border-white/10 bg-white/[0.045] shadow-[0_20px_44px_rgba(0,0,0,0.28)]'
              style={
                {
                  boxShadow: `0 20px 44px rgba(0,0,0,0.28), inset 0 0 0 1px color-mix(in srgb, var(--mobile-flow-accent) 33.333%, transparent)`,
                } as CSSProperties
              }
            >
              <Check className='h-9 w-9 dark:text-white' />
            </div>
          </div>
        </ScreenShell>
      );
    }

    if (step === 'otp') {
      return (
        <ScreenShell
          title={stepHeading.title}
          body={stepHeading.body}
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
          <div className='rounded-3xl border border-white/10 bg-white/[0.03] p-4'>
            <OtpInput
              value={otpCode}
              onChange={onOtpChange}
              onComplete={onOtpComplete}
              autoFocus={step === 'otp'}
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
          title={stepHeading.title}
          body={stepHeading.body}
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
          title={stepHeading.title}
          body={stepHeading.body}
          footer={
            <div className='space-y-3'>
              {birthdayHintShown ? (
                <p className='text-sm text-white/60'>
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
            autoFocus
          />
        </ScreenShell>
      );
    }

    if (step === 'preferences') {
      return (
        <ScreenShell
          title={stepHeading.title}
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
                className='text-app font-semibold tracking-tight text-white/60'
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
                        <span className='inline-flex h-8 w-8 items-center justify-center text-white/68'>
                          <Icon className='size-4.5' />
                        </span>
                        <span className='text-mid font-medium tracking-[-0.015em] text-white/88'>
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

            {phoneSharing && (
              <PhoneShareSwitch
                artistName={artistName}
                phoneSharing={phoneSharing}
              />
            )}
            {showArtistEmailSection ? (
              <>
                <div className='h-px bg-white/8' />
                <div className='space-y-3'>
                  <p className='text-app font-semibold tracking-tight text-white/60'>
                    Optional
                  </p>

                  <div className='flex items-center justify-between gap-4 py-2'>
                    <div className='flex items-center gap-3'>
                      <span className='inline-flex h-8 w-8 items-center justify-center text-white/68'>
                        <Mail className='size-4.5' />
                      </span>
                      <div>
                        <p className='text-mid font-medium tracking-[-0.015em] text-white/88'>
                          Share My Email With {artistName}
                        </p>
                        <p className='text-xs leading-4 text-white/60'>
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
        title={stepHeading.title}
        body={stepHeading.body}
        footer={
          <PrimaryButton onClick={onClose}>Back to Profile</PrimaryButton>
        }
      >
        <div className='flex h-full items-center justify-center'>
          <div
            className='flex h-24 w-24 items-center justify-center rounded-full border border-white/10 bg-white/[0.045] shadow-[0_20px_44px_rgba(0,0,0,0.28)]'
            style={
              {
                boxShadow: `0 20px 44px rgba(0,0,0,0.28), inset 0 0 0 1px color-mix(in srgb, var(--mobile-flow-accent) 33.333%, transparent)`,
              } as CSSProperties
            }
          >
            <Check className='h-10 w-10 dark:text-white' />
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
        <div className='absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.055),transparent_42%)]' />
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
            <button
              type='button'
              onClick={onBack}
              className='inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-white/78 transition-colors duration-subtle hover:bg-white/[0.08]'
              aria-label={isRootPreferencesStep ? 'Close' : 'Back'}
            >
              <ChevronLeft className='h-5 w-5' />
            </button>
          ) : (
            <span className='h-10 w-10' aria-hidden='true' />
          )}

          {showCloseButton ? (
            <button
              type='button'
              onClick={onClose}
              className='inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-white/78 transition-colors duration-subtle hover:bg-white/[0.08]'
              aria-label='Close'
            >
              <X className='size-4.5' />
            </button>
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

  const contentStyle = {
    '--mobile-flow-accent': accentHex,
  } as CSSProperties;

  if (isDrawer) {
    return (
      <ProfileDrawerShell
        open={open}
        onOpenChange={nextOpen => {
          if (!nextOpen) onClose();
        }}
        title={stepHeading.title}
        subtitle={stepHeading.body}
        navigationLevel={
          showBackButton && !isRootPreferencesStep ? 'secondary' : 'root'
        }
        onBack={onBack}
        floating
        dataTestId='profile-mobile-notifications-drawer'
      >
        <HeadingInShellContext.Provider value>
          <div
            className='dark:text-white'
            data-testid='profile-mobile-notifications-flow'
            data-shell-variant='floating-drawer'
            style={contentStyle}
          >
            <div
              key={step}
              className={INLINE_FLOW.step}
              data-testid={`profile-mobile-notifications-step-${step}`}
            >
              {screen}
            </div>
          </div>
        </HeadingInShellContext.Provider>
      </ProfileDrawerShell>
    );
  }

  const overlayRootClassName =
    portalContainer === undefined
      ? `pointer-events-auto fixed inset-0 ${PROFILE_Z.FULLSCREEN_FLOW}`
      : `pointer-events-auto absolute inset-0 ${PROFILE_Z.FULLSCREEN_FLOW}`;

  const content =
    presentation === 'overlay' ? (
      <div
        ref={dialogRef}
        className={cn(
          overlayRootClassName,
          'bg-[color:var(--profile-stage-bg)] dark:text-white'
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
          'flex items-center justify-center bg-black/52 px-4 py-6 dark:text-white backdrop-blur-sm'
        )}
        data-testid='profile-mobile-notifications-flow'
        role='dialog'
        aria-modal='true'
        aria-label={`Get Updates from ${artistName}`}
        tabIndex={-1}
        style={contentStyle}
      >
        <div className='relative flex h-[min(760px,calc(100dvh-48px))] w-full max-w-110 flex-col overflow-hidden rounded-(--profile-card-radius) border border-white/10 bg-[color:var(--profile-stage-bg)] shadow-[0_34px_96px_rgba(0,0,0,0.48)] min-[1180px]:max-w-160'>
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

interface PhoneSharing {
  readonly checked: boolean;
  readonly artistId: string;
  readonly toggle: (value: boolean) => void;
  readonly pending: boolean;
  readonly onVerified: (intentId: string) => void;
}

function PhoneShareSwitch({
  artistName,
  phoneSharing,
}: {
  readonly artistName: string;
  readonly phoneSharing: PhoneSharing;
}) {
  const join = useCreateSmsIntentMutation();
  const intentId = join.data?.intent_id;
  const verification = useSmsIntentStatusQuery({
    intentId: intentId ?? null,
    enabled: phoneSharing.pending && Boolean(join.data?.sms_href),
  });
  const { pending, onVerified } = phoneSharing;
  const status = verification.data?.status;
  useEffect(() => {
    if (pending && intentId && status === 'confirmed') onVerified(intentId);
  }, [pending, intentId, status, onVerified]);
  const failed =
    join.isError ||
    verification.isError ||
    status === 'expired' ||
    status === 'blocked' ||
    status === 'unknown' ||
    Boolean(join.data && !join.data.sms_href);
  return (
    <div className='space-y-3'>
      <div className='flex items-center justify-between gap-4 py-2'>
        <div>
          <p className='text-mid font-medium'>
            Share My Number With {artistName}
          </p>
          <p className='text-xs leading-4 text-secondary-token'>
            They can see it, text or call you directly.
          </p>
        </div>
        <Switch
          aria-label={`Share my number with ${artistName}`}
          checked={phoneSharing.checked}
          onCheckedChange={checked => {
            phoneSharing.toggle(checked);
            if (checked) join.mutate({ artistId: phoneSharing.artistId });
          }}
        />
      </div>
      {phoneSharing.pending && (
        <p role='status' className='text-sm'>
          {failed ? (
            'Could not verify your number. Turn sharing off and try again.'
          ) : join.data?.sms_href ? (
            <a className='underline' href={join.data?.sms_href}>
              Send the JOIN text from your number to confirm it, then return
              here to save.
            </a>
          ) : (
            'Preparing verification…'
          )}
        </p>
      )}
    </div>
  );
}
