import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  authState,
  providerEnabledState,
  oneTapConfiguredState,
  oneTapMock,
  searchParamsState,
  signInSocialMock,
  sendOtpMock,
  trackMock,
} = vi.hoisted(() => ({
  authState: {
    isLoaded: true,
    isSignedIn: false,
  },
  providerEnabledState: {
    google: true,
    apple: true,
  },
  oneTapConfiguredState: { value: false },
  oneTapMock: vi.fn(),
  searchParamsState: { value: '' },
  signInSocialMock: vi.fn(),
  sendOtpMock: vi.fn(),
  trackMock: vi.fn(),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({
    isLoaded: authState.isLoaded,
    isSignedIn: authState.isSignedIn,
  }),
}));

vi.mock('@/lib/auth/client', () => ({
  authClient: {
    signIn: {
      social: signInSocialMock,
      emailOtp: vi.fn(),
    },
    emailOtp: {
      sendVerificationOtp: sendOtpMock,
    },
    oneTap: oneTapMock,
  },
  isGoogleOneTapConfigured: () => oneTapConfiguredState.value,
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(searchParamsState.value),
}));

vi.mock('@/lib/analytics', () => ({
  track: trackMock,
}));

const trackFunnelStep = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/signup-funnel-client', () => ({ trackFunnelStep }));

vi.mock('@/lib/auth/oauth-providers', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/auth/oauth-providers')
  >('@/lib/auth/oauth-providers');
  return {
    ...actual,
    isOAuthProviderEnabled: (
      provider: keyof typeof providerEnabledState | string
    ) =>
      provider in providerEnabledState
        ? providerEnabledState[provider as keyof typeof providerEnabledState]
        : false,
    getEnabledAuthOAuthProviders: () =>
      actual.AUTH_OAUTH_PROVIDER_ORDER.filter(
        provider => providerEnabledState[provider]
      ),
  };
});

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { AuthShell } from '@/components/features/auth/AuthShell';
import { APP_ROUTES } from '@/constants/routes';
import {
  AUTH_OFFER_SHELL_EVENTS,
  AUTH_OFFER_SHELL_VARIANT_ID,
} from '@/lib/auth/auth-offer-optimization';
import { clearPlanIntent, getPlanIntentRecord } from '@/lib/auth/plan-intent';

describe('AuthShell — Better Auth SSO + email-code contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearPlanIntent();
    authState.isLoaded = true;
    authState.isSignedIn = false;
    providerEnabledState.google = true;
    providerEnabledState.apple = true;
    oneTapConfiguredState.value = false;
    searchParamsState.value = '';
    signInSocialMock.mockResolvedValue(undefined);
    sendOtpMock.mockResolvedValue({ data: {} });
    oneTapMock.mockResolvedValue(undefined);
    trackMock.mockReset();
  });

  it('preserves offer and artist across provider success, cancellation and auth cross-links', async () => {
    searchParamsState.value =
      'plan=pro&interval=monthly&artist=Tim%20White&handle=timwhite';
    render(<AuthShell mode='sign-up' />);
    expect(
      screen.getByText('Start 14-day Artist Presence trial')
    ).toBeInTheDocument();
    expect(screen.getByText(/\$12\/month/)).toBeInTheDocument();
    expect(screen.getByText(/No credit card/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')
    ).toContain('artist_name=Tim+White');
    await userEvent.click(
      await screen.findByRole('button', { name: /google/i })
    );
    const call = signInSocialMock.mock.calls[0][0];
    for (const key of [
      'callbackURL',
      'newUserCallbackURL',
      'errorCallbackURL',
    ]) {
      const url = new URL(call[key], 'https://n');
      expect(url.searchParams.get('plan')).toBe('pro');
      expect(url.searchParams.get('interval')).toBe('month');
      expect(url.searchParams.get('artist_name')).toBe('Tim White');
      expect(url.searchParams.get('handle')).toBe('timwhite');
    }
    expect(getPlanIntentRecord()).toEqual({
      plan: 'pro',
      interval: 'month',
      artist: 'Tim White',
    });
    expect(trackMock).toHaveBeenCalledWith(
      AUTH_OFFER_SHELL_EVENTS.EXPOSURE,
      expect.objectContaining({
        variantIdentity: AUTH_OFFER_SHELL_VARIANT_ID,
        plan: 'pro',
        interval: 'month',
        hasArtist: true,
      })
    );
    expect(trackMock).toHaveBeenCalledWith(
      AUTH_OFFER_SHELL_EVENTS.AUTH_STARTED,
      expect.objectContaining({
        variantIdentity: AUTH_OFFER_SHELL_VARIANT_ID,
        plan: 'pro',
        hasArtist: true,
      })
    );
    expect(trackMock.mock.calls.flat().join(' ')).not.toMatch(/Tim White/);
  });

  it.each(['desktop_return', 'mobile_return'])(
    'retains %s on provider cancellation with the offer',
    async returnKey => {
      searchParamsState.value = `plan=pro&artist=Tim&${returnKey}=%2Fapp%2Fsettings`;
      render(
        <AuthShell
          mode='sign-in'
          fallbackRedirectUrl='/auth/callback?state=native_state_123456'
        />
      );
      await userEvent.click(
        await screen.findByRole('button', { name: /google/i })
      );
      const url = new URL(
        signInSocialMock.mock.calls[0][0].errorCallbackURL,
        'https://n'
      );
      expect(url.searchParams.get(returnKey)).toBe('/app/settings');
      expect(url.searchParams.get('artist_name')).toBe('Tim');
      expect(url.searchParams.get('auth_state')).toBe('native_state_123456');
    }
  );

  it('resolves subscriber state after provider auth even for an explicit checkout return', async () => {
    searchParamsState.value = 'plan=pro&redirect_url=%2Fonboarding%2Fcheckout';
    render(
      <AuthShell mode='sign-in' fallbackRedirectUrl='/onboarding/checkout' />
    );
    await userEvent.click(
      await screen.findByRole('button', { name: /google/i })
    );
    expect(signInSocialMock.mock.calls[0][0].callbackURL).toBe(
      '/signin?redirect_url=%2Fonboarding%2Fcheckout&plan=pro'
    );
  });

  it('does not sell stale annual or Max offers in the auth shell', () => {
    searchParamsState.value = 'plan=pro&interval=annual';
    const { rerender } = render(<AuthShell mode='sign-up' />);
    expect(screen.getByText('Choose an available plan')).toBeInTheDocument();
    expect(screen.queryByText(/\$12\/month/)).not.toBeInTheDocument();
    searchParamsState.value = 'plan=max';
    rerender(<AuthShell mode='sign-up' />);
    expect(screen.getByText('Contact sales')).toBeInTheDocument();
    expect(screen.queryByText(/trial/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/14 days|14-day/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/no card/i)).not.toBeInTheDocument();
  });

  it('is ready at first paint without a Clerk-loaded gate', () => {
    const { container } = render(<AuthShell mode='sign-in' />);
    expect(
      container.querySelector('[data-auth-shell-ready="true"]')
    ).not.toBeNull();
  });

  it('renders the full-page shell as the Pen oaz9c column: no card, centered identity', () => {
    const { container } = render(<AuthShell mode='sign-in' />);
    const card = container.querySelector('[data-auth-surface-card]');
    expect(card).not.toBeNull();
    expect(card).not.toHaveClass('bg-surface-1');
    expect(card).not.toHaveClass('border');
    const identity = container.querySelector('[data-auth-shell-identity]');
    expect(identity).toHaveClass('items-center');
    expect(identity).toHaveClass('text-center');
    expect(container.querySelector('[aria-label="Go to homepage"]')).toBeNull();
    const divider = container.querySelector('[data-auth-method-divider]');
    expect(divider?.textContent).toContain('or use email');
    expect(divider?.textContent).toBe('or use email');
  });

  it('renders the page-surface headline at the Pen oaz9c scale', () => {
    const { container } = render(<AuthShell mode='sign-in' />);
    const heading = container.querySelector(
      '[data-auth-shell-identity] h1'
    ) as HTMLElement | null;
    expect(heading).not.toBeNull();
    expect(heading?.textContent).toBe('Log in to Jovie');
    expect(heading?.className).toContain('text-xl');
    expect(heading?.className).toContain('font-semibold');
    expect(heading?.className).toContain('tracking-tight');
  });

  it('keeps intercepted modal and marketing captures centered without the card', () => {
    const { container } = render(<AuthShell mode='sign-in' compact />);
    const modalCard = container.querySelector('[data-auth-surface-card]');
    expect(modalCard).not.toBeNull();
    expect(modalCard).not.toHaveClass('bg-surface-1');
    expect(container.querySelector('[data-auth-shell-identity]')).toHaveClass(
      'items-center'
    );
  });

  it('tightens compact email stack so onboarding Keep→auth clears the dock (ONB-70)', () => {
    const { container: compactContainer } = render(
      <AuthShell mode='sign-up' compact />
    );
    const compactEmail = compactContainer.querySelector(
      '[data-auth-email-form-slot]'
    );
    const compactDivider = compactContainer.querySelector(
      '[data-auth-method-divider]'
    );
    const compactShell = compactContainer.querySelector(
      '[data-auth-shell-compact="true"]'
    );
    expect(compactEmail).toHaveClass('mt-3');
    expect(compactEmail).not.toHaveClass('mt-6');
    expect(compactDivider).toHaveClass('mb-3');
    expect(compactDivider).not.toHaveClass('mb-6');
    expect(compactShell).toHaveClass('min-h-72');
    expect(compactShell).not.toHaveClass('min-h-96');

    const { container: pageContainer } = render(<AuthShell mode='sign-up' />);
    const pageEmail = pageContainer.querySelector(
      '[data-auth-email-form-slot]'
    );
    const pageDivider = pageContainer.querySelector(
      '[data-auth-method-divider]'
    );
    expect(pageEmail).toHaveClass('mt-6');
    expect(pageDivider).toHaveClass('mb-6');
  });

  it('keeps OAuth buttons disabled until client hydration attaches handlers', async () => {
    const serverMarkup = renderToStaticMarkup(<AuthShell mode='sign-in' />);
    expect(serverMarkup).toContain('data-auth-shell-hydrated="false"');
    // SSR emits `disabled=""` before the provider slot attribute.
    expect(serverMarkup).toMatch(
      /disabled=""[^>]*data-auth-provider-slot="google"/
    );

    const { container } = render(<AuthShell mode='sign-in' />);
    await waitFor(() => {
      expect(
        container.querySelector('[data-auth-shell-hydrated="true"]')
      ).not.toBeNull();
    });
    expect(
      await screen.findByRole('button', { name: /google/i })
    ).toBeEnabled();
  });

  it('does not call the proxy-backed One Tap route when the plugin is unconfigured', async () => {
    render(<AuthShell mode='sign-up' />);
    await waitFor(() => {
      expect(oneTapMock).not.toHaveBeenCalled();
    });
  });

  it('calls One Tap only when its client id configured the plugin', async () => {
    oneTapConfiguredState.value = true;
    render(<AuthShell mode='sign-up' />);

    await waitFor(() => {
      expect(oneTapMock).toHaveBeenCalledWith({
        callbackURL: '/signup',
        context: 'signup',
      });
    });
  });

  it('does not call One Tap in managed account-less browser audits', async () => {
    document.documentElement.dataset.e2eMode = '1';

    try {
      oneTapConfiguredState.value = true;
      render(<AuthShell mode='sign-up' />);

      await waitFor(() => {
        expect(oneTapMock).not.toHaveBeenCalled();
      });
    } finally {
      delete document.documentElement.dataset.e2eMode;
    }
  });

  it('suppresses One Tap on public auth landing surfaces', async () => {
    oneTapConfiguredState.value = true;
    render(<AuthShell mode='sign-up' suppressOneTap />);

    await waitFor(() => {
      expect(oneTapMock).not.toHaveBeenCalled();
    });
  });

  it('keeps the standard Google OAuth button available when One Tap declines', async () => {
    oneTapConfiguredState.value = true;
    oneTapMock.mockRejectedValueOnce(new Error('Google One Tap unavailable'));

    render(<AuthShell mode='sign-in' />);

    await waitFor(() => {
      expect(oneTapMock).toHaveBeenCalledWith({
        callbackURL: '/signin',
        context: 'signin',
      });
    });

    const google = await screen.findByRole('button', { name: /google/i });
    await waitFor(() => expect(google).toBeEnabled());
    expect(google).toBeVisible();
  });

  it('starts Google sign-in through Better Auth social with mode-aware callbacks', async () => {
    const user = userEvent.setup();
    render(<AuthShell mode='sign-in' />);

    const google = await screen.findByRole('button', { name: /google/i });
    await waitFor(() => expect(google).toBeEnabled());
    await user.click(google);

    await waitFor(() => {
      expect(signInSocialMock).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'google',
          callbackURL: '/signin',
          errorCallbackURL: '/signin?error=oauth_failed',
          newUserCallbackURL: '/start',
        })
      );
    });
  });

  it('preserves central native auth state through One Tap success', async () => {
    oneTapConfiguredState.value = true;
    const centralCallback = '/auth/callback?state=state_1234567890';
    render(<AuthShell mode='sign-in' fallbackRedirectUrl={centralCallback} />);

    await waitFor(() => {
      expect(oneTapMock).toHaveBeenCalledWith({
        callbackURL: centralCallback,
        context: 'signin',
      });
    });
  });

  it('preserves central native auth state through OAuth success, error, and new-user callbacks', async () => {
    const user = userEvent.setup();
    const centralCallback = '/auth/callback?state=state_1234567890';
    render(<AuthShell mode='sign-in' fallbackRedirectUrl={centralCallback} />);

    const google = await screen.findByRole('button', { name: /google/i });
    await waitFor(() => expect(google).toBeEnabled());
    await user.click(google);

    await waitFor(() => {
      expect(signInSocialMock).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'google',
          callbackURL: centralCallback,
          errorCallbackURL:
            '/signin?auth_state=state_1234567890&error=oauth_failed',
          newUserCallbackURL: centralCallback,
        })
      );
    });
  });

  it('starts Apple sign-up through Better Auth social with sign-up callbacks', async () => {
    const user = userEvent.setup();
    render(<AuthShell mode='sign-up' />);

    const apple = await screen.findByRole('button', { name: /apple/i });
    await waitFor(() => expect(apple).toBeEnabled());
    await user.click(apple);

    await waitFor(() => {
      expect(signInSocialMock).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'apple',
          callbackURL: '/signup',
          errorCallbackURL: '/signup?error=oauth_failed',
        })
      );
    });
  });

  it('records signup auth_start and its failure, never for sign-in', async () => {
    const user = userEvent.setup();
    signInSocialMock.mockResolvedValueOnce({
      error: { message: 'provider unavailable' },
    });
    const { unmount } = render(<AuthShell mode='sign-up' />);
    const apple = await screen.findByRole('button', { name: /apple/i });
    await waitFor(() => expect(apple).toBeEnabled());
    await user.click(apple);

    await waitFor(() => expect(trackFunnelStep).toHaveBeenCalledTimes(2));
    expect(trackFunnelStep).toHaveBeenNthCalledWith(1, {
      funnel: 'artist_signup',
      step: 'auth_start',
      surface: 'signup',
    });
    expect(trackFunnelStep).toHaveBeenNthCalledWith(2, {
      funnel: 'artist_signup',
      step: 'auth_start',
      outcome: 'error',
      surface: 'signup',
      reason: 'oauth_start_failed',
    });
    unmount();
    trackFunnelStep.mockClear();

    render(<AuthShell mode='sign-in' />);
    const google = await screen.findByRole('button', { name: /google/i });
    await waitFor(() => expect(google).toBeEnabled());
    await user.click(google);
    await waitFor(() => expect(signInSocialMock).toHaveBeenCalled());
    expect(trackFunnelStep).not.toHaveBeenCalled();
  });

  it('surfaces Better Auth social soft-errors instead of leaving the button pending', async () => {
    const user = userEvent.setup();
    signInSocialMock.mockResolvedValueOnce({
      error: { message: 'provider unavailable' },
    });
    render(<AuthShell mode='sign-in' />);

    const google = await screen.findByRole('button', { name: /google/i });
    await waitFor(() => expect(google).toBeEnabled());
    await user.click(google);

    expect(await screen.findByText(/could not start sign-in/i)).toBeVisible();
    await waitFor(() => expect(google).toBeEnabled());
  });

  it('restores every sign-in action when OAuth cancellation returns from browser history', async () => {
    const user = userEvent.setup();
    let rejectFirstAttempt: (reason?: unknown) => void = () => {};
    signInSocialMock
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          rejectFirstAttempt = reject;
        })
      )
      .mockReturnValueOnce(new Promise(() => {}));
    render(<AuthShell mode='sign-in' />);

    const google = await screen.findByRole('button', { name: /google/i });
    const apple = await screen.findByRole('button', { name: /apple/i });
    await waitFor(() => expect(google).toBeEnabled());
    await user.click(google);

    expect(google).toBeDisabled();
    expect(apple).toBeDisabled();

    const pageShow = new Event('pageshow');
    Object.defineProperty(pageShow, 'persisted', { value: true });
    globalThis.dispatchEvent(pageShow);

    await waitFor(() => expect(google).toBeEnabled());
    expect(apple).toBeEnabled();

    await user.click(apple);
    expect(google).toBeDisabled();
    expect(apple).toBeDisabled();

    rejectFirstAttempt(new Error('cancelled attempt settled late'));

    await waitFor(() => expect(apple).toBeDisabled());
    expect(google).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('preserves legal navigation and focus while a claim provider fails', async () => {
    const handle = 'a'.repeat(30);
    searchParamsState.value = `handle=${handle}&redirect_url=%2Fstart`;
    let rejectAttempt!: (error: Error) => void;
    signInSocialMock.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectAttempt = reject;
      })
    );
    const user = userEvent.setup();
    render(<AuthShell mode='sign-up' />);
    const terms = screen.getByRole('link', { name: 'Terms of Service' });
    const privacy = screen.getByRole('link', { name: 'Privacy Policy' });
    const signIn = screen.getByRole('link', { name: /^Sign in$/ });
    const google = await screen.findByRole('button', { name: /google/i });
    await user.click(google);
    expect(google).toBeDisabled();
    expect(terms).toHaveAttribute('href', APP_ROUTES.LEGAL_TERMS);
    expect(privacy).toHaveAttribute('href', APP_ROUTES.LEGAL_PRIVACY);
    expect(signIn).toHaveAttribute(
      'href',
      `/signin?handle=${handle}&redirect_url=%2Fstart`
    );
    terms.focus();
    expect(terms).toHaveFocus();
    await act(async () => {
      rejectAttempt(new Error('provider cancelled'));
    });
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toBe(terms);
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toBe(privacy);
    expect(screen.getByRole('link', { name: /^Sign in$/ })).toBe(signIn);
    expect(terms).toHaveFocus();
    expect(google).toBeEnabled();
    expect(signInSocialMock).toHaveBeenCalledTimes(1);
    expect(sendOtpMock).not.toHaveBeenCalled();
  });

  it('renders login, continue, and claim headings on the shared shell', () => {
    const { rerender } = render(<AuthShell mode='sign-in' />);
    expect(
      screen.getByRole('heading', { name: 'Log in to Jovie' })
    ).toBeInTheDocument();
    expect(screen.getByText('or use email')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Trouble signing in?' })
    ).toHaveAttribute('href', APP_ROUTES.SUPPORT);

    rerender(<AuthShell mode='sign-up' />);
    expect(
      screen.getByRole('heading', { name: 'Continue to Jovie' })
    ).toBeInTheDocument();

    searchParamsState.value =
      'handle=Motion&redirect_url=%2Fstart%3Fhandle%3Dmotion';
    rerender(<AuthShell mode='sign-up' />);
    expect(
      screen.getByRole('heading', { name: 'Claim @motion' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to @motion' })
    ).toHaveAttribute('href', '/motion?claim=1');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/signin?handle=motion&redirect_url=%2Fstart%3Fhandle%3Dmotion'
    );
  });

  it('keeps Trouble signing in on support when oppositeModeUrl is a signup return', () => {
    render(
      <AuthShell
        mode='sign-in'
        oppositeModeUrl='/signup?desktop_return=%2Fapp%2Fsettings'
      />
    );

    expect(
      screen.getByRole('link', { name: 'Trouble signing in?' })
    ).toHaveAttribute('href', APP_ROUTES.SUPPORT);
  });

  it('keeps the signed-in first render deterministic and does not blank after hydration', async () => {
    authState.isSignedIn = true;

    const serverMarkup = renderToStaticMarkup(<AuthShell mode='sign-in' />);
    expect(serverMarkup).toContain('data-auth-shell-ready="true"');
    expect(serverMarkup).toContain('Send sign-in code');

    render(<AuthShell mode='sign-up' />);
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /send sign-in code/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /google/i })).toBeInTheDocument();
  });

  it('stamps the waitlist email capture without marking other auth surfaces', () => {
    const { rerender } = render(<AuthShell mode='sign-up' />);
    expect(screen.queryByTestId('marketing-section-capture')).toBeNull();

    rerender(<AuthShell mode='sign-up' marketingCapture />);
    expect(screen.getByTestId('marketing-section-capture')).toHaveAttribute(
      'data-marketing-variant',
      'email-only'
    );
    expect(screen.getByTestId('marketing-section-capture')).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/components/features/auth/AuthShell.tsx'
    );
  });
});
