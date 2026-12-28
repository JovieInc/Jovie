import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchOnboardingAuthCta } from '@/lib/auth/onboarding-auth-cta-bridge';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { setupAuth } from './email-code-send.fixture';

// State and accessibility coverage for each AuthShell surface. The full
// callback and analytics contract lives in tests/unit/auth/AuthShell.test.tsx.
const {
  providerEnabledState,
  searchParamsState,
  signInSocialMock,
  sendOtpMock,
} = vi.hoisted(() => ({
  providerEnabledState: { google: true, apple: true },
  searchParamsState: { value: '' },
  signInSocialMock: vi.fn(),
  sendOtpMock: vi.fn(),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isLoaded: true, isSignedIn: false }),
}));

vi.mock('@/lib/auth/client', () => ({
  authClient: {
    signIn: { social: signInSocialMock, emailOtp: vi.fn() },
    emailOtp: { sendVerificationOtp: sendOtpMock },
    oneTap: vi.fn(),
  },
  isGoogleOneTapConfigured: () => false,
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(searchParamsState.value),
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/analytics/signup-funnel-client', () => ({
  trackFunnelStep: vi.fn(),
}));

vi.mock('@/lib/auth/oauth-providers', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/auth/oauth-providers')
  >('@/lib/auth/oauth-providers');
  return {
    ...actual,
    getEnabledAuthOAuthProviders: () =>
      actual.AUTH_OAUTH_PROVIDER_ORDER.filter(
        provider => providerEnabledState[provider]
      ),
  };
});

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { AuthShell } from './AuthShell';

async function findEnabledGoogleButton() {
  const button = await screen.findByRole('button', {
    name: 'Continue with Google',
  });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
}

describe('AuthShell states', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    providerEnabledState.google = true;
    providerEnabledState.apple = true;
    searchParamsState.value = '';
    signInSocialMock.mockResolvedValue(undefined);
    sendOtpMock.mockResolvedValue({ data: {} });
  });

  it('keeps consent on Save without a reserve heading', () => {
    render(
      <AuthShell
        mode='sign-up'
        compact
        fallbackRedirectUrl='/start'
        accessKind='waitlist'
        claimHandle='noravale'
        savePage={setupAuth({ step: 'save' })}
      />
    );
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getAllByRole('button')[0]).toBeEnabled();
    expect(screen.getByText(/By signing up, you agree to our/)).toBeVisible();
    expect(screen.getAllByRole('link').map(a => a.textContent)).toEqual([
      'Terms of Service',
      'Privacy Policy',
    ]);
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual([
      'Continue with Google',
      'Continue with Apple',
      'Continue with email',
    ]);
  });

  it('drops the entry handle and keeps the onboarding return on sign-in links', () => {
    searchParamsState.value = 'plan=pro&handle=homepage';
    render(<AuthShell mode='sign-up' compact fallbackRedirectUrl='/start' />);

    expect(
      screen.queryByRole('heading', { name: 'Claim @homepage' })
    ).toBeNull();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/signin?redirect_url=%2Fstart'
    );
  });

  it('renders the sign-up surface with providers, email, legal copy and the sign-in cross-link', async () => {
    const { container } = render(
      <AuthShell mode='sign-up' suppressOneTap oppositeModeUrl='/signin' />
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Continue to Jovie' })
    ).toBeInTheDocument();
    await findEnabledGoogleButton();
    expect(
      screen.getByRole('button', { name: 'Continue with Apple' })
    ).toBeEnabled();
    expect(
      screen.getByRole('group', { name: 'Social sign-in options' })
    ).not.toHaveAttribute('aria-busy');
    expect(
      screen.getByRole('button', { name: 'Continue with email' })
    ).toBeInTheDocument();
    expect(screen.queryByText('or use email')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/signin'
    );
    expect(
      screen.getByRole('link', { name: 'Terms of Service' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders the sign-in surface without the sign-up cross-link', async () => {
    const { container } = render(<AuthShell mode='sign-in' suppressOneTap />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Log in to Jovie' })
    ).toBeInTheDocument();
    await findEnabledGoogleButton();
    expect(
      screen.queryByRole('link', { name: 'Sign in' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Trouble signing in?' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('holds every provider busy while one provider start is in flight', async () => {
    const user = userEvent.setup();
    signInSocialMock.mockReturnValue(new Promise(() => undefined));
    const { container } = render(<AuthShell mode='sign-up' suppressOneTap />);

    await user.click(await findEnabledGoogleButton());

    expect(
      screen.getByRole('group', { name: 'Social sign-in options' })
    ).toHaveAttribute('aria-busy', 'true');
    expect(
      screen.getByRole('button', { name: 'Continue with Google loading' })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Continue with Apple' })
    ).toBeDisabled();
    expect(signInSocialMock).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('announces a failed provider start and re-enables the providers', async () => {
    const user = userEvent.setup();
    signInSocialMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { container } = render(<AuthShell mode='sign-up' suppressOneTap />);

    await user.click(await findEnabledGoogleButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not start sign-up. Please try again.'
    );
    expect(
      screen.getByRole('button', { name: 'Continue with Google' })
    ).toBeEnabled();
    await expectNoA11yViolations(container);
  });

  it('treats a resolved Better Auth error the same as a thrown failure', async () => {
    const user = userEvent.setup();
    signInSocialMock.mockResolvedValue({
      error: { message: 'Provider unavailable', status: 503 },
    });
    render(<AuthShell mode='sign-in' suppressOneTap />);

    await user.click(await findEnabledGoogleButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not start sign-in. Please try again.'
    );
  });

  it('leads with the email form when no provider is enabled', async () => {
    providerEnabledState.google = false;
    providerEnabledState.apple = false;
    const { container } = render(<AuthShell mode='sign-in' suppressOneTap />);

    expect(
      container.querySelector('[data-auth-shell-providers="0"]')
    ).not.toBeNull();
    expect(
      screen.queryByRole('group', { name: 'Social sign-in options' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('or use email')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows an offer recap without a price line for a sales-led plan', async () => {
    searchParamsState.value = 'plan=max';
    const { container } = render(<AuthShell mode='sign-up' suppressOneTap />);

    const recap = container.querySelector('[data-auth-offer-summary]');
    expect(recap).toHaveTextContent('Contact sales');
    expect(recap?.querySelectorAll('p')).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it('has no axe violations for a long claim handle in a right-to-left page', async () => {
    const handle = 'a'.repeat(30);
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <AuthShell
          mode='sign-up'
          suppressOneTap
          claimHandle={handle}
          initialValues={{
            emailAddress: 'booking.and.management.team@example-records.com',
          }}
        />
      </div>
    );

    expect(
      screen.getByRole('heading', { level: 1, name: `Claim @${handle}` })
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue(
      'booking.and.management.team@example-records.com'
    );
    await expectNoA11yViolations(container);
  });

  it('titles waitlist access as Reserve @handle (ONB-23)', async () => {
    const { container } = render(
      <AuthShell
        mode='sign-up'
        suppressOneTap
        claimHandle='motion'
        accessKind='waitlist'
      />
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Reserve @motion' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: 'Claim @motion' })
    ).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('marks compact Keep→auth as overlay surface with shorter min-height (ONB-70)', () => {
    const { container: compactContainer } = render(
      <AuthShell mode='sign-up' compact suppressOneTap />
    );
    expect(
      compactContainer.querySelector('[data-auth-surface="overlay"]')
    ).not.toBeNull();
    expect(
      compactContainer.querySelector('[data-auth-shell-compact="true"]')
    ).toHaveClass('min-h-72');
    expect(
      compactContainer.querySelector('[data-auth-shell-compact="true"]')
    ).toHaveClass('auth-shell-compact-enter');

    const { container: pageContainer } = render(
      <AuthShell mode='sign-up' suppressOneTap />
    );
    expect(
      pageContainer.querySelector('[data-auth-surface="page"]')
    ).not.toBeNull();
    expect(
      pageContainer.querySelector('[data-auth-shell-compact="true"]')
    ).toBeNull();

    // theme.css owns page vs overlay email-stack densify (size budget).
    // ONB-94: overlay identity + tighter stack so Send clears Reply dock.
    const theme = readFileSync(join(process.cwd(), 'styles/theme.css'), 'utf8');
    expect(theme).toMatch(
      /\[data-auth-surface=["']overlay["']\] \[data-auth-email-form-slot\]/
    );
    expect(theme).toMatch(
      /\[data-auth-surface=["']overlay["']\] \[data-auth-method-divider\]/
    );
    expect(theme).toMatch(
      /\[data-auth-surface=["']overlay["']\] \[data-auth-shell-identity\]/
    );
    expect(theme).toMatch(/auth-shell-compact-enter/);
  });

  it('left-aligns compact overlay with transcript; page stays centered', async () => {
    const { container: compactContainer } = render(
      <AuthShell
        mode='sign-up'
        compact
        suppressOneTap
        claimHandle='motion'
        accessKind='waitlist'
      />
    );
    const compactIdentity = compactContainer.querySelector(
      '[data-auth-shell-identity]'
    );
    expect(compactIdentity).toHaveClass('items-start');
    expect(compactIdentity).toHaveClass('text-left');
    expect(compactIdentity).toHaveClass('mb-4');
    expect(
      compactContainer.querySelector('[data-auth-shell-identity] h1')
    ).toHaveClass('text-2xl');
    expect(
      compactContainer.querySelector('[data-auth-provider-slots]')
    ).toHaveClass('gap-2');
    expect(
      compactContainer.querySelector('[data-auth-mode-switch]')
    ).toHaveClass('mt-3');
    expect(
      compactContainer.querySelector('[data-auth-legal-copy]')
    ).toHaveClass('text-left');
    expect(
      compactContainer.querySelector('[data-auth-legal-copy]')
    ).toHaveClass('mt-4');

    const { container: pageContainer } = render(
      <AuthShell mode='sign-up' suppressOneTap claimHandle='motion' />
    );
    const pageIdentity = pageContainer.querySelector(
      '[data-auth-shell-identity]'
    );
    expect(pageIdentity).toHaveClass('items-center');
    expect(pageIdentity).toHaveClass('text-center');
    expect(pageIdentity).toHaveClass('mb-6');
    expect(
      pageContainer.querySelector('[data-auth-shell-identity] h1')
    ).toHaveClass('text-xl');
    expect(
      pageContainer.querySelector('[data-auth-provider-slots]')
    ).toHaveClass('gap-1');

    const { container: marketingContainer } = render(
      <AuthShell mode='sign-up' marketingCapture suppressOneTap />
    );
    expect(
      marketingContainer.querySelector('[data-auth-shell-identity]')
    ).toHaveClass('items-center');
  });

  it('honors chat continue-with-google via compact CTA bridge (ONB-74)', async () => {
    render(<AuthShell mode='sign-up' compact suppressOneTap />);
    await findEnabledGoogleButton();

    expect(
      dispatchOnboardingAuthCta({ kind: 'oauth', provider: 'google' })
    ).toBe(true);

    await waitFor(() => {
      expect(signInSocialMock).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'google' })
      );
    });
  });

  it('fills email and sends OTP from chat email CTA on compact shell (ONB-74)', async () => {
    render(<AuthShell mode='sign-up' compact suppressOneTap />);
    await findEnabledGoogleButton();

    expect(
      dispatchOnboardingAuthCta({
        kind: 'email',
        email: 'user@example.com',
      })
    ).toBe(true);

    await waitFor(() => {
      expect(sendOtpMock).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'user@example.com' })
      );
    });
    // Successful send advances to the OTP step (same as Submit on Email).
    expect(
      await screen.findByRole('button', { name: 'Change email' })
    ).toBeInTheDocument();
  });

  it('honors chat send-code / sign-in / trouble CTAs on compact shell (ONB-76)', async () => {
    render(
      <AuthShell
        mode='sign-up'
        compact
        suppressOneTap
        oppositeModeUrl='/signin'
      />
    );
    await findEnabledGoogleButton();

    expect(dispatchOnboardingAuthCta({ kind: 'send-code' })).toBe(true);
    expect(
      await screen.findByText('Enter your email address.')
    ).toBeInTheDocument();

    const signIn = screen.getByRole('link', { name: 'Sign in' });
    expect(signIn).toHaveAttribute('data-auth-cta', 'sign-in');
    expect(signIn).toHaveAttribute('href', '/signin');
    expect(dispatchOnboardingAuthCta({ kind: 'sign-in' })).toBe(true);

    const trouble = screen.getByRole('link', { name: /Trouble signing in/i });
    expect(trouble).toHaveAttribute('data-auth-cta', 'trouble');
    expect(dispatchOnboardingAuthCta({ kind: 'trouble' })).toBe(true);
  });

  it('opens email as its own step with one field, one button and a way back', async () => {
    const user = userEvent.setup();
    render(<AuthShell mode='sign-in' suppressOneTap />);

    const emailMethod = await screen.findByRole('button', {
      name: 'Continue with email',
    });
    await waitFor(() => expect(emailMethod).toBeEnabled());
    await user.click(emailMethod);

    expect(
      screen.queryByRole('group', { name: 'Social sign-in options' })
    ).toBeNull();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveFocus();
    expect(
      screen.getByRole('button', { name: 'Send sign-in code' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Log in to Jovie' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Continue with email' })
    ).toHaveFocus();
    expect(sendOtpMock).not.toHaveBeenCalled();
  });

  // The second is Back from the code step, which used to empty it (JOV-18361).
  it.each([
    { initialValues: { emailAddress: 'artist@example.com' } },
    { savePage: setupAuth({ step: 'email', email: 'artist@example.com' }) },
  ])('opens the email step with the email already there', props => {
    render(<AuthShell mode='sign-in' suppressOneTap {...props} />);
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveValue(
      'artist@example.com'
    );
  });

  it('keeps the sign-up footer prompt and link on one 12px size and the legal copy at 12px', () => {
    const { container } = render(
      <AuthShell mode='sign-up' oppositeModeUrl='/signin' />
    );
    const modeSwitch = container.querySelector('[data-auth-mode-switch]');
    const prompt = container.querySelector('[data-auth-mode-switch-prompt]');
    const signIn = screen.getByRole('link', { name: 'Sign in' });
    expect(modeSwitch).toHaveClass('text-app');
    expect(prompt).toHaveClass('text-app', 'items-baseline');
    expect(signIn).toHaveClass('text-app');
    expect(container.querySelector('[data-auth-legal-copy]')).toHaveClass(
      'text-2xs'
    );
  });
});
