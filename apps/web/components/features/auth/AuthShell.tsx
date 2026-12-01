// @coverage-via apps/web/tests/unit/auth/AuthShell.test.tsx
'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { AuthProviderButtonSlot } from '@/features/auth/AuthProviderButtons';
import { track } from '@/lib/analytics';
import { trackFunnelStep } from '@/lib/analytics/signup-funnel-client';
import {
  AUTH_OFFER_SHELL_CONTEXT,
  AUTH_OFFER_SHELL_EVENTS,
} from '@/lib/auth/auth-offer-optimization';
import {
  AUTH_TROUBLE_SIGNING_IN_LABEL,
  type AuthShellAccessKind,
  type AuthShellBackLink,
  type AuthShellIntent,
  type AuthShellMode,
  getAuthShellHeading,
  normalizeAuthClaimHandle,
  resolveAuthShellBackLink,
  resolveAuthShellIntent,
} from '@/lib/auth/auth-shell-intent';
import {
  persistAuthOfferFromSearchParams,
  readAuthOfferHandoff,
  resolveAuthOfferSummary,
} from '@/lib/auth/auth-shell-offer';
import {
  buildAuthRouteUrl,
  getDefaultSignUpFallbackRedirectUrl,
} from '@/lib/auth/build-auth-route-url';
import { isCentralAuthCallbackPath } from '@/lib/auth/central-auth-routing';
import { authClient } from '@/lib/auth/client';
import {
  getEnabledAuthOAuthProviders,
  type PrimaryAuthOAuthProvider,
} from '@/lib/auth/oauth-providers';
import {
  DESKTOP_RETURN_PARAM,
  sanitizeDesktopReturnRoute,
} from '@/lib/desktop/auth-return';
import {
  MOBILE_RETURN_PARAM,
  sanitizeMobileReturnRoute,
} from '@/lib/mobile/auth-return';
import { cn } from '@/lib/utils';
import { logger } from '@/lib/utils/logger';
import { preserveAuthTouchOwnership } from './constants';
import { EmailCodeAuthForm } from './EmailCodeAuthForm';
import { GoogleOneTap } from './GoogleOneTap';

export type { AuthShellAccessKind, AuthShellIntent, AuthShellMode };

const AUTH_LEGAL_FALLBACK_HREFS = {
  privacy: APP_ROUTES.LEGAL_PRIVACY,
  terms: APP_ROUTES.LEGAL_TERMS,
} as const;

function resolveLegalHref(value: string | undefined, fallback: string) {
  return value?.trim() ? value : fallback;
}

/**
 * Better Auth callback URL — Better Auth completes OAuth at
 * `/api/auth/callback/{provider}` server-side (plan decision 8). The SSO
 * callback pages/handler/routes are deleted; the `errorCallbackURL` is
 * mode-aware so a denied-at-Google lands back on the right auth page with
 * `?error=` for the `SignInOauthErrorBanner` to classify (audit row 19).
 */
function getCallbackUrl(mode: AuthShellMode): string {
  return mode === 'sign-up' ? APP_ROUTES.SIGNUP : APP_ROUTES.SIGNIN;
}

function getErrorCallbackUrl(
  mode: AuthShellMode,
  callbackURL: string,
  searchParams: { get(key: string): string | null }
): string {
  const base = getCallbackUrl(mode);
  const errorUrl = new URL(
    buildAuthRouteUrl(base, searchParams),
    'https://jov.ie'
  );
  const desktopReturn = sanitizeDesktopReturnRoute(
    searchParams.get(DESKTOP_RETURN_PARAM)
  );
  const mobileReturn = sanitizeMobileReturnRoute(
    searchParams.get(MOBILE_RETURN_PARAM)
  );
  if (desktopReturn)
    errorUrl.searchParams.set(DESKTOP_RETURN_PARAM, desktopReturn);
  if (mobileReturn)
    errorUrl.searchParams.set(MOBILE_RETURN_PARAM, mobileReturn);
  const callback = new URL(callbackURL, 'https://jov.ie');
  if (callback.pathname === '/auth/callback') {
    const state = callback.searchParams.get('state');
    if (state) errorUrl.searchParams.set('auth_state', state);
  }
  errorUrl.searchParams.set('error', 'oauth_failed');
  return errorUrl.pathname + errorUrl.search;
}

function getNewUserCallbackUrl(): string {
  return APP_ROUTES.START;
}

interface AuthShellProps {
  /** Which auth flow to start. */
  readonly mode: AuthShellMode;
  /**
   * Where to navigate after a successful sign-in or sign-up. Defaults match
   * the post-auth routing used elsewhere in the app (dashboard for sign-in,
   * /start for sign-up).
   */
  readonly fallbackRedirectUrl?: string;
  /** Keep public landing surfaces from opening Google-owned prompt chrome. */
  readonly suppressOneTap?: boolean;
  /**
   * Override the link target for the opposite auth mode. Defaults to the
   * canonical `/signin` / `/support` route with the current search params
   * preserved so deep links survive the cross-link.
   */
  readonly oppositeModeUrl?: string;
  /**
   * Full auth pages live under `(auth)/layout.tsx`, while soft navigations to
   * `/signin` and `/signup` can be intercepted by the root `@auth` modal slot.
   * Use a hard same-origin auth navigation on the full pages so the modal slot
   * does not mount a second values provider over an existing one.
   */
  readonly forceOppositeModeHardNavigation?: boolean;
  /**
   * Marks the intercepted modal surface. AuthShell always renders only the
   * SSO start controls plus required sign-up legal terms; modal chrome lives
   * in AuthModalShell.
   */
  readonly compact?: boolean;
  /**
   * Legacy Clerk prebuilt component escape hatch. Kept so older callers remain
   * source-compatible; the SSO-only shell no longer mounts form fields.
   */
  readonly appearance?: Record<string, unknown>;
  /**
   * Email prefill for the email-code form (e.g. `?email=` deep links).
   */
  readonly initialValues?: { readonly emailAddress?: string };
  /** Claim handle for "Claim @handle" / "Reserve @handle". Falls back to `?handle=`. */
  readonly claimHandle?: string;
  /**
   * Product access bind (JOV-8052 / ONB-23). Waitlist decisions must not
   * title the shell as Claim. Default `claim` preserves existing callers.
   */
  readonly accessKind?: AuthShellAccessKind;
  /** Quiet unboxed back. Compact/modal callers own their own back. */
  readonly back?: AuthShellBackLink | null;
  /**
   * Public waitlist stamps the signed-out form as the email capture census
   * node. Other auth surfaces leave this unset.
   */
  readonly marketingCapture?: boolean;
}

/**
 * Canonical auth surface for Jovie (Clerk → Better Auth migration, client-flip
 * commit ⑦).
 *
 * Renders SSO (Google + Apple via Better Auth) plus the email one-time-code
 * flow and Google One Tap. Email (`emailOtp`) auth is intentionally enabled
 * (founder decision, 2026-06 — supersedes the SSO-only contract from
 * JOV-2446/JOV-2778). Password auth remains intentionally unsupported: the
 * shell owns all visible auth controls and never mounts a password field.
 *
 * Plan design row 22: the skeleton/`clerk.loaded` ready gate is DELETED —
 * the form is live at first paint. `data-auth-shell-ready` is set to `'true'`
 * immediately so E2E/layout-guard selectors keep working (contract pinned,
 * same commit). One Tap is gated on `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and
 * suppressed while the OTP step is active or a provider is pending (audit
 * row 20).
 */
export function AuthShell(props: Readonly<AuthShellProps>) {
  const {
    mode,
    fallbackRedirectUrl,
    suppressOneTap = false,
    oppositeModeUrl,
    forceOppositeModeHardNavigation = false,
    compact = false,
    claimHandle: claimHandleProp,
    accessKind = 'claim',
    back: backProp,
    marketingCapture = false,
  } = props;
  const searchParams = useSearchParams();
  // `useAuthSafe` can resolve a cached Better Auth session synchronously in
  // the browser while SSR has no session. Keep the first client render equal
  // to the server tree, then let the route-level entry guard own the signed-in
  // redirect after hydration. Never unmount this shell on a session — that
  // produced a blank black /signup card when a session appeared after browse
  // or hydration (JOV-6450).
  const [hasHydrated, setHasHydrated] = useState(false);
  const [pendingProvider, setPendingProvider] =
    useState<PrimaryAuthOAuthProvider | null>(null);
  const oauthAttemptRef = useRef(0);
  const [oauthError, setOauthError] = useState<string | null>(null);
  // OTP step state lifted from EmailCodeAuthForm so One Tap can be suppressed
  // while the code-entry/lockout step is active (plan design row 20).
  const [otpStepActive, setOtpStepActive] = useState(false);

  const isSignUp = mode === 'sign-up';
  const crossLinkUrl =
    oppositeModeUrl ??
    buildAuthRouteUrl(
      isSignUp ? APP_ROUTES.SIGNIN : APP_ROUTES.SUPPORT,
      searchParams
    );
  const defaultRedirect = isSignUp
    ? getDefaultSignUpFallbackRedirectUrl()
    : APP_ROUTES.DASHBOARD;
  const handoff = readAuthOfferHandoff(searchParams);
  const offerSummary = resolveAuthOfferSummary({ handoff });
  const trackOfferAuthStarted = useCallback(() => {
    const current = readAuthOfferHandoff(searchParams);
    if (!current) return;
    track(AUTH_OFFER_SHELL_EVENTS.AUTH_STARTED, {
      ...AUTH_OFFER_SHELL_CONTEXT,
      plan: current.plan,
      interval: current.interval,
      hasArtist: Boolean(current.artist),
    });
  }, [searchParams]);
  const handleOtpStepChange = useCallback(
    (active: boolean) => {
      if (active) trackOfferAuthStarted();
      setOtpStepActive(active);
    },
    [trackOfferAuthStarted]
  );
  // Return via a server auth entry; native/explicit callbacks keep precedence.
  const offerCallback =
    handoff &&
    !searchParams.get('auth_state') &&
    !searchParams.get('desktop_return') &&
    !searchParams.get('mobile_return') &&
    !(fallbackRedirectUrl && isCentralAuthCallbackPath(fallbackRedirectUrl))
      ? buildAuthRouteUrl(getCallbackUrl(mode), searchParams)
      : null;
  const resolvedRedirect =
    offerCallback ?? fallbackRedirectUrl ?? defaultRedirect;
  const enabledOAuthProviders = useMemo(
    () => getEnabledAuthOAuthProviders(),
    []
  );
  const claimHandle = useMemo(
    () =>
      normalizeAuthClaimHandle(claimHandleProp ?? searchParams.get('handle')),
    [claimHandleProp, searchParams]
  );
  const intent = resolveAuthShellIntent({ mode, claimHandle, accessKind });
  const back = compact
    ? null
    : (backProp ?? resolveAuthShellBackLink(searchParams));

  useEffect(() => {
    persistAuthOfferFromSearchParams(searchParams);
    setHasHydrated(true);
    const current = readAuthOfferHandoff(searchParams);
    const summary = resolveAuthOfferSummary({ handoff: current });
    if (!current || !summary) return;
    track(AUTH_OFFER_SHELL_EVENTS.EXPOSURE, {
      ...AUTH_OFFER_SHELL_CONTEXT,
      plan: current.plan,
      interval: current.interval,
      hasArtist: Boolean(current.artist),
    });
  }, [searchParams]);

  useEffect(() => {
    const restoreAuthActions = (event: PageTransitionEvent) => {
      if (event.persisted) {
        oauthAttemptRef.current += 1;
        setPendingProvider(null);
      }
    };

    globalThis.addEventListener('pageshow', restoreAuthActions);
    return () => globalThis.removeEventListener('pageshow', restoreAuthActions);
  }, []);

  const handleProviderSelect = useCallback(
    async (provider: PrimaryAuthOAuthProvider) => {
      // SSR HTML paints enabled-looking buttons before React attaches listeners.
      // Refuse pre-hydration starts so a fast click cannot become a silent no-op
      // (staging OAuth runtime proof / real users on slow first paint).
      if (!hasHydrated || pendingProvider) return;

      persistAuthOfferFromSearchParams(searchParams);
      trackOfferAuthStarted();
      const callbackURL =
        offerCallback ?? fallbackRedirectUrl ?? getCallbackUrl(mode);
      const errorCallbackURL = getErrorCallbackUrl(
        mode,
        callbackURL,
        searchParams
      );
      const newUserCallbackURL =
        offerCallback ?? fallbackRedirectUrl ?? getNewUserCallbackUrl();
      const attempt = ++oauthAttemptRef.current;

      setPendingProvider(provider);
      setOauthError(null);
      if (mode === 'sign-up') {
        trackFunnelStep({
          funnel: 'artist_signup',
          step: 'auth_start',
          surface: 'signup',
        });
      }

      try {
        // Better Auth `signIn.social({ provider, callbackURL, errorCallbackURL,
        // newUserCallbackURL })` initiates the OAuth redirect. The browser
        // navigates to the provider, then back to `/api/auth/callback/{provider}`
        // server-side, which sets the session cookie and redirects to
        // `callbackURL` (or `newUserCallbackURL` for new users). Plan
        // decision 8. Account linking is enabled for verified google↔apple
        // (server-side, in `socialProviders` config) — audit row 19.
        const result = await authClient.signIn.social({
          provider,
          callbackURL,
          errorCallbackURL,
          newUserCallbackURL,
        });
        // better-auth may resolve with `{ error }` instead of throwing. Surface
        // that the same way as a thrown failure so pending state never sticks
        // with no provider navigation (IdentityPageClient uses the same gate).
        if (result?.error) {
          throw new Error(
            typeof result.error.message === 'string' && result.error.message
              ? result.error.message
              : 'OAuth start failed'
          );
        }
      } catch (error) {
        if (oauthAttemptRef.current !== attempt) return;

        setOauthError(getAuthStartErrorMessage(mode));
        setPendingProvider(null);
        if (mode === 'sign-up') {
          trackFunnelStep({
            funnel: 'artist_signup',
            step: 'auth_start',
            outcome: 'error',
            surface: 'signup',
            reason: 'oauth_start_failed',
          });
        }
        logger.warn(
          'OAuth start failed',
          {
            provider,
            mode,
            error: error instanceof Error ? error.message : String(error),
          },
          'AuthShell'
        );
      }
    },
    [
      fallbackRedirectUrl,
      hasHydrated,
      mode,
      pendingProvider,
      offerCallback,
      searchParams,
      trackOfferAuthStarted,
    ]
  );

  const hasNoEnabledProviders = enabledOAuthProviders.length === 0;

  // If absolutely no OAuth providers are gated on, the email-code form is
  // still a valid auth path, so we only render the unavailable card when
  // zero providers AND no email form is possible. With zero providers we
  // skip the OAuth grid and lead with the email form.
  // Plan design row 21: the AuthUnavailableCard trigger is retired —
  // there is no Clerk config to be missing. A generic "no providers"
  // state still surfaces when the allowlist is empty.
  if (hasNoEnabledProviders) {
    return (
      <div
        data-auth-shell-mode={mode}
        data-auth-shell-intent={intent}
        data-auth-shell-compact={compact ? 'true' : undefined}
        data-auth-shell-ready='true'
        data-auth-shell-hydrated={hasHydrated ? 'true' : 'false'}
        data-auth-shell-providers='0'
        onTouchEndCapture={preserveAuthTouchOwnership}
        className='relative min-h-72'
      >
        <AuthOAuthStartSurface
          mode={mode}
          intent={intent}
          claimHandle={claimHandle}
          back={back}
          offerSummary={offerSummary}
          oppositeModeUrl={crossLinkUrl}
          forceHardNavigation={forceOppositeModeHardNavigation}
          providers={enabledOAuthProviders}
          pendingProvider={pendingProvider}
          interactive={hasHydrated}
          errorMessage={oauthError}
          onProviderSelect={handleProviderSelect}
          redirectUrl={resolvedRedirect}
          initialEmailAddress={props.initialValues?.emailAddress}
          onOtpStepChange={handleOtpStepChange}
          isPageSurface={!compact && !marketingCapture}
          compact={compact}
        />
      </div>
    );
  }

  return (
    <div
      data-auth-shell-mode={mode}
      onTouchEndCapture={preserveAuthTouchOwnership}
      data-auth-shell-intent={intent}
      data-auth-shell-compact={compact ? 'true' : undefined}
      data-auth-shell-ready='true'
      data-auth-shell-hydrated={hasHydrated ? 'true' : 'false'}
      data-testid={marketingCapture ? 'marketing-section-capture' : undefined}
      data-marketing-variant={marketingCapture ? 'email-only' : undefined}
      data-marketing-owner={
        marketingCapture
          ? 'apps/web/components/features/auth/AuthShell.tsx'
          : undefined
      }
      // ONB-70: compact (onboarding Keep→auth + intercepted modal) drops the
      // page-route min-height so phone CTAs can clear the peek/composer dock.
      className={cn('relative', compact ? 'min-h-72' : 'min-h-96')}
    >
      <GoogleOneTap
        mode={mode}
        suppress={
          suppressOneTap ||
          !hasHydrated ||
          pendingProvider !== null ||
          otpStepActive
        }
        callbackURL={offerCallback ?? fallbackRedirectUrl}
        inDialog={compact}
      />
      <AuthOAuthStartSurface
        mode={mode}
        intent={intent}
        claimHandle={claimHandle}
        back={back}
        offerSummary={offerSummary}
        oppositeModeUrl={crossLinkUrl}
        forceHardNavigation={forceOppositeModeHardNavigation}
        providers={enabledOAuthProviders}
        pendingProvider={pendingProvider}
        interactive={hasHydrated}
        errorMessage={oauthError}
        onProviderSelect={handleProviderSelect}
        redirectUrl={resolvedRedirect}
        initialEmailAddress={props.initialValues?.emailAddress}
        onOtpStepChange={handleOtpStepChange}
        isPageSurface={!compact && !marketingCapture}
        compact={compact}
      />
    </div>
  );
}

function getAuthStartErrorMessage(mode: AuthShellMode): string {
  return mode === 'sign-up'
    ? 'Could not start sign-up. Please try again.'
    : 'Could not start sign-in. Please try again.';
}

function AuthQuietBackLink({ href, label }: Readonly<AuthShellBackLink>) {
  return (
    <Link
      href={href}
      data-auth-shell-back
      className='auth-quiet-target focus-ring-themed mb-2 self-start rounded-sm text-sm text-secondary-token underline-offset-2 transition-colors hover:text-primary-token hover:underline'
    >
      {label}
    </Link>
  );
}

function AuthShellIdentity({
  intent,
  claimHandle,
  back,
  align = 'center',
}: Readonly<{
  intent: AuthShellIntent;
  claimHandle?: string;
  back: AuthShellBackLink | null;
  /** Full-page shells read left-aligned and tight (Linear/Frame.io benchmark). */
  align?: 'left' | 'center';
}>) {
  return (
    <div
      data-auth-shell-identity
      className={cn(
        'mb-6 flex flex-col',
        align === 'left' ? 'items-start text-left' : 'items-center text-center'
      )}
    >
      {back ? <AuthQuietBackLink href={back.href} label={back.label} /> : null}
      {/* Pen oaz9c: the O-mark is off; the heading alone opens the column. */}
      <h1 className='max-w-full wrap-anywhere text-balance text-xl font-semibold leading-6 tracking-tight text-primary-token'>
        {getAuthShellHeading(intent, claimHandle)}
      </h1>
    </div>
  );
}

function AuthOAuthStartSurface({
  mode,
  intent,
  claimHandle,
  back,
  offerSummary,
  oppositeModeUrl,
  forceHardNavigation,
  providers,
  pendingProvider,
  interactive,
  errorMessage,
  onProviderSelect,
  redirectUrl,
  initialEmailAddress,
  onOtpStepChange,
  isPageSurface = false,
  compact = false,
}: Readonly<{
  mode: AuthShellMode;
  intent: AuthShellIntent;
  claimHandle?: string;
  back: AuthShellBackLink | null;
  offerSummary: ReturnType<typeof resolveAuthOfferSummary>;
  oppositeModeUrl: string;
  forceHardNavigation: boolean;
  providers: readonly PrimaryAuthOAuthProvider[];
  pendingProvider: PrimaryAuthOAuthProvider | null;
  /**
   * False until the client hydrates React event handlers. Keeps OAuth buttons
   * disabled on SSR/first paint so a click cannot be a silent no-op.
   */
  interactive: boolean;
  errorMessage: string | null;
  onProviderSelect: (provider: PrimaryAuthOAuthProvider) => void;
  redirectUrl: string;
  initialEmailAddress?: string;
  onOtpStepChange?: (active: boolean) => void;
  /**
   * Full-page routes render one hairline-bordered focal card with tight
   * left-aligned type. Intercepted modals and the marketing email capture
   * keep their centered overlay presentation.
   */
  isPageSurface?: boolean;
  /**
   * ONB-70: onboarding Keep→auth (and intercepted modal) tighten the email
   * stack so Google/Apple/Send clear the sticky peek + composer on phone.
   */
  compact?: boolean;
}>) {
  const hasProviders = providers.length > 0;
  const providersBusy = !interactive || Boolean(pendingProvider);
  // Pen oaz9c (Route /signin, auth column): one centered 360 column on the
  // canvas, no card, on the page and in the dialog alike.
  const align = 'center';

  return (
    <div data-auth-sso-surface>
      <div
        data-auth-surface-card
        data-auth-surface={isPageSurface ? 'page' : 'overlay'}
      >
        <AuthShellIdentity
          intent={intent}
          claimHandle={claimHandle}
          back={back}
          align={align}
        />
        {offerSummary ? (
          <div
            data-auth-offer-summary
            className={cn('mb-4 text-center text-secondary-token')}
          >
            <p>{offerSummary.title}</p>
            {offerSummary.detail ? <p>{offerSummary.detail}</p> : null}
          </div>
        ) : null}

        {hasProviders ? (
          <fieldset
            data-auth-provider-slots
            className='grid grid-cols-1 gap-1'
            aria-busy={providersBusy ? 'true' : undefined}
          >
            <legend className='sr-only'>Social sign-in options</legend>
            {providers.map(provider => (
              <AuthProviderButtonSlot
                key={provider}
                provider={provider}
                disabled={!interactive || Boolean(pendingProvider)}
                pending={interactive && pendingProvider === provider}
                onClick={() => onProviderSelect(provider)}
              />
            ))}
          </fieldset>
        ) : null}

        <div data-auth-email-form-slot className={compact ? 'mt-3' : 'mt-6'}>
          {hasProviders ? <AuthMethodDivider dense={compact} /> : null}
          <EmailCodeAuthForm
            mode={mode}
            redirectUrl={redirectUrl}
            initialEmailAddress={initialEmailAddress}
            onOtpStepChange={onOtpStepChange}
            align={align}
          />
        </div>

        <div
          data-auth-oauth-error-slot
          className={cn('mt-3 min-h-5 text-center')}
          aria-live='polite'
        >
          {errorMessage ? (
            <p
              className='text-caption font-caption text-destructive'
              role='alert'
            >
              {errorMessage}
            </p>
          ) : null}
        </div>

        <AuthModeSwitchLink
          mode={mode}
          oppositeModeUrl={oppositeModeUrl}
          forceHardNavigation={forceHardNavigation}
          align={align}
        />
      </div>

      <AuthLegalText mode={mode} />
    </div>
  );
}

function AuthMethodDivider({ dense = false }: Readonly<{ dense?: boolean }>) {
  return (
    <div
      data-auth-method-divider
      className={cn(
        'flex items-center gap-3',
        // ONB-70: dense=compact Keep→auth / modal — reclaim 12px so Send
        // clears the onboarding peek + composer dock on phone.
        dense ? 'mb-3' : 'mb-6'
      )}
    >
      <span
        className='h-px flex-1 bg-(--linear-border-subtle)'
        aria-hidden='true'
      />
      <span className='text-2xs font-medium text-tertiary-token'>
        or use email
      </span>
      <span
        className='h-px flex-1 bg-(--linear-border-subtle)'
        aria-hidden='true'
      />
    </div>
  );
}

function AuthModeSwitchLink({
  mode,
  oppositeModeUrl,
  forceHardNavigation,
  align = 'center',
}: Readonly<{
  mode: AuthShellMode;
  oppositeModeUrl: string;
  forceHardNavigation: boolean;
  align?: 'left' | 'center';
}>) {
  const isSignUp = mode === 'sign-up';
  const className =
    'auth-quiet-target focus-ring-themed rounded-sm text-app font-medium text-primary-token transition-opacity hover:opacity-80';
  const troubleHref = APP_ROUTES.SUPPORT;

  return (
    <div
      data-auth-mode-switch
      className={cn(
        'mt-1 flex flex-col text-app text-secondary-token',
        align === 'left' ? 'items-start text-left' : 'items-center text-center'
      )}
    >
      {isSignUp ? (
        <span>
          Have an account?{' '}
          {forceHardNavigation ? (
            <a href={oppositeModeUrl} className={className}>
              Sign in
            </a>
          ) : (
            <Link href={oppositeModeUrl} className={className}>
              Sign in
            </Link>
          )}
        </span>
      ) : null}
      {forceHardNavigation ? (
        <a href={troubleHref} className={className}>
          {AUTH_TROUBLE_SIGNING_IN_LABEL}
        </a>
      ) : (
        <Link href={troubleHref} className={className}>
          {AUTH_TROUBLE_SIGNING_IN_LABEL}
        </Link>
      )}
    </div>
  );
}

function AuthLegalText({ mode }: Readonly<{ mode: AuthShellMode }>) {
  const termsHref = resolveLegalHref(
    APP_ROUTES.LEGAL_TERMS,
    AUTH_LEGAL_FALLBACK_HREFS.terms
  );
  const privacyHref = resolveLegalHref(
    APP_ROUTES.LEGAL_PRIVACY,
    AUTH_LEGAL_FALLBACK_HREFS.privacy
  );

  return (
    <p
      data-auth-legal-copy
      className='mx-auto mt-6 max-w-sm text-center text-2xs leading-normal text-tertiary-token'
    >
      <span data-auth-legal-prefix className='block'>
        By {mode === 'sign-up' ? 'signing up' : 'continuing'}, you agree to our
      </span>{' '}
      <span data-auth-legal-links className='block'>
        <Link
          href={termsHref}
          className='focus-ring-themed whitespace-nowrap rounded-md py-0.5 text-primary-token transition-opacity hover:opacity-80'
        >
          Terms of Service
        </Link>{' '}
        and{' '}
        <Link
          href={privacyHref}
          className='focus-ring-themed whitespace-nowrap rounded-md py-0.5 text-primary-token transition-opacity hover:opacity-80'
        >
          Privacy Policy
        </Link>
        .
      </span>
    </p>
  );
}
