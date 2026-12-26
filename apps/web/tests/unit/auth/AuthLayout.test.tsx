import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let keyboardVisible = false;

vi.mock('@clerk/nextjs', () => ({
  SignOutButton: ({ children }: { readonly children: ReactNode }) => children,
}));

vi.mock('@jovie/ui', () => ({
  PlainButton: 'button',
  Button: ({ children }: { readonly children: ReactNode }) => (
    <button type='button'>{children}</button>
  ),
  IconButton: ({
    children,
    ariaLabel,
    'aria-label': ariaLabelProp,
  }: {
    readonly children: ReactNode;
    readonly ariaLabel?: string;
    readonly 'aria-label'?: string;
  }) => (
    <button type='button' aria-label={ariaLabel ?? ariaLabelProp}>
      {children}
    </button>
  ),
  DropdownMenu: ({ children }: { readonly children: ReactNode }) => children,
  DropdownMenuContent: ({ children }: { readonly children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuItem: ({ children }: { readonly children: ReactNode }) => (
    <button type='button'>{children}</button>
  ),
  DropdownMenuTrigger: ({
    children,
  }: {
    readonly children: ReactNode;
    readonly asChild?: boolean;
  }) => children,
}));

vi.mock('@/components/atoms/BrandLogo', () => ({
  BrandLogo: () => <svg aria-hidden='true' data-testid='brand-logo' />,
}));

vi.mock('@/hooks/useMobileKeyboard', () => ({
  useMobileKeyboard: () => ({ isKeyboardVisible: keyboardVisible }),
}));

vi.mock('@/components/providers/AuthClientProviders', () => ({
  AuthClientProviders: ({ children }: { readonly children: ReactNode }) =>
    children,
}));

vi.mock('@/components/providers/ResolvedClientProviders', () => ({
  ResolvedClientProviders: ({ children }: { readonly children: ReactNode }) =>
    children,
}));

vi.mock('@/lib/flags/client', () => ({
  AppFlagProvider: ({ children }: { readonly children: ReactNode }) => children,
}));

vi.mock('@/lib/flags/server', () => ({
  getAppFlagsSnapshot: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/components/molecules/LoadingSkeleton', () => ({
  AuthFormSkeleton: () => <div>Loading auth form</div>,
  LoadingSkeleton: () => <div aria-hidden='true' />,
}));

import AuthRouteLayout from '@/app/(auth)/layout';
import ErrorPageLoading from '@/app/error/user-creation-failed/loading';
import UserCreationFailedPage from '@/app/error/user-creation-failed/page';
import OnboardingCheckoutLoading from '@/app/onboarding/checkout/loading';

const resolveWaitlistUser = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/gate', async () => ({
  ...(await vi.importActual('@/lib/auth/canonical-user-state')),
  resolveUserState: resolveWaitlistUser,
  getWaitlistAccess: async () => ({ entryId: 'entry', status: 'waitlisted' }),
  getWaitlistReservedHandle: async () => 'miravale',
}));
vi.mock('@/lib/waitlist/public-signup-gate', () => ({
  isPublicSignupClosed: () => true,
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: async () => true,
}));
vi.mock('@/lib/waitlist/held-admission', () => ({
  readReturnOptions: async () => ({
    recheckAdmission: false,
    placesOpenAt: null,
  }),
}));
vi.mock('@/lib/waitlist/redeem', () => ({
  redeemWaitlistInviteToken: vi.fn(),
}));
vi.mock('@/lib/waitlist/invite-funnel', () => ({
  recordInviteOpened: vi.fn(),
  recordInviteRedeemed: vi.fn(),
}));
vi.mock('@/lib/onboarding/rate-limit', () => ({
  enforceOnboardingRateLimit: vi.fn(),
  getOnboardingRateLimitMessage: vi.fn(),
}));
vi.mock('@/lib/errors/capture', () => ({ captureErrorInSentry: vi.fn() }));

import WaitlistError from '@/app/waitlist/error';
import WaitlistInvitePage from '@/app/waitlist/invite/page';
import WaitlistRouteLayout from '@/app/waitlist/layout';
import WaitlistPage from '@/app/waitlist/page';
import { AuthLayout } from '@/components/features/auth/AuthLayout';

describe('AuthLayout', () => {
  beforeEach(() => {
    keyboardVisible = false;
  });

  it('provides a focusable form container without owning the route landmark', () => {
    const { container } = render(
      <AuthLayout formTitle='Sign In'>
        <div>Auth form body</div>
      </AuthLayout>
    );

    expect(screen.getByRole('link', { name: 'Skip to form' })).toHaveAttribute(
      'href',
      '#auth-form'
    );
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
    expect(container.querySelector('#auth-form')).toHaveAttribute(
      'tabIndex',
      '-1'
    );
  });

  it('keeps one main landmark in the actual auth route composition', async () => {
    render(
      await AuthRouteLayout({
        children: (
          <AuthLayout formTitle='Sign In'>
            <div>Auth form body</div>
          </AuthLayout>
        ),
      })
    );

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main')).toHaveTextContent('Auth form body');
  });

  it.each([
    ['held', /Your address is saved/],
    ['invite', /Invite link missing/],
    ['error', /couldn.t load this page/],
    ['auth error', /temporarily unavailable/],
    ['public landing', /Join the waitlist/],
  ] as const)(
    'keeps one main landmark in the standalone waitlist route: %s',
    async (route, copy) => {
      resolveWaitlistUser.mockResolvedValue({
        state: route === 'held' ? 'WAITLIST_PENDING' : 'UNAUTHENTICATED',
        context: { email: route === 'held' ? 'artist@example.com' : null },
      });
      let children: ReactNode;
      if (route === 'invite') {
        children = await WaitlistInvitePage({
          searchParams: Promise.resolve({}),
        });
      } else if (route === 'error' || route === 'auth error') {
        children = (
          <WaitlistError
            error={
              new Error(route === 'error' ? 'page failed' : 'Clerk unavailable')
            }
            reset={vi.fn()}
          />
        );
      } else {
        children = await WaitlistPage();
      }
      render(await WaitlistRouteLayout({ children }));
      expect(screen.getAllByRole('main')).toHaveLength(1);
      expect(screen.getByRole('main')).toHaveTextContent(copy);
    }
  );

  it('keeps one main landmark on account-creation recovery', () => {
    render(<UserCreationFailedPage />);

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main')).toHaveTextContent(
      "Your account isn't ready"
    );
    expect(screen.getByText('Nothing you typed is lost')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Try Again' })).toHaveAttribute(
      'href',
      '/app'
    );
    expect(screen.getByRole('link', { name: 'Get Help' })).toHaveAttribute(
      'href',
      'mailto:support@jov.ie'
    );
    expect(screen.getByRole('main')).not.toHaveTextContent(
      /USER_CREATION_FAILED|error code/i
    );
  });

  it('keeps one main landmark while standalone account recovery loads', () => {
    render(<ErrorPageLoading />);

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main')).toHaveTextContent('Loading auth form');
  });

  it('keeps one main landmark while the upgrade page loads (JOV-17982)', () => {
    render(<OnboardingCheckoutLoading />);

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
  });

  it('keeps the homepage logo link available when the split rail is shown', async () => {
    render(
      <AuthLayout formTitle='Sign In' layoutVariant='split'>
        <div>Auth form body</div>
      </AuthLayout>
    );

    expect(screen.getByLabelText('Go to homepage')).toHaveAttribute(
      'href',
      '/'
    );
    expect(screen.getByLabelText('Go to homepage')).toHaveClass(
      'auth-quiet-target'
    );
  });

  it('keeps the footer prompt opt-in through the auth shell contract', async () => {
    render(
      <AuthLayout
        formTitle='Sign In'
        footerPrompt='Need an account?'
        footerLinkText='Join now'
        footerLinkHref='/signup'
        showFooterPrompt
      >
        <div>Auth form body</div>
      </AuthLayout>
    );

    expect(screen.getByText('Need an account?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Join now' })).toHaveAttribute(
      'href',
      '/signup'
    );
  });

  it('renders the logout menu trigger only when enabled', async () => {
    const { rerender } = render(
      <AuthLayout formTitle='Sign In'>
        <div>Auth form body</div>
      </AuthLayout>
    );

    expect(
      screen.queryByRole('button', { name: 'Open menu' })
    ).not.toBeInTheDocument();

    rerender(
      <AuthLayout formTitle='Sign In' showLogoutButton>
        <div>Auth form body</div>
      </AuthLayout>
    );

    expect(
      screen.getByRole('button', { name: 'Open menu' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
  });

  it('keeps the split auth rail mounted when the split layout variant is used', async () => {
    render(
      <AuthLayout formTitle='Sign In' layoutVariant='split'>
        <div>Auth form body</div>
      </AuthLayout>
    );

    expect(document.querySelector('.auth-showcase-panel')).not.toBeNull();
    expect(
      document.querySelector('[data-auth-editorial-card="desktop-only"]')
    ).not.toBeNull();
    expect(document.querySelector('[data-auth-shell]')).toHaveAttribute(
      'data-auth-shell-kind',
      'desktop-split-route'
    );
    expect(document.querySelector('.auth-desktop-only')).not.toBeNull();
  });

  it('keeps legal disclosure in document flow so it cannot overlay Need help', async () => {
    const { container } = render(
      <AuthLayout formTitle='Sign In' layoutVariant='split'>
        <p data-auth-legal-copy>Legal disclosure</p>
      </AuthLayout>
    );

    expect(container.innerHTML).not.toContain(
      'lg:[&_[data-auth-legal-copy]]:absolute'
    );
    expect(screen.getByText('Legal disclosure')).toBeInTheDocument();
  });

  it('keeps splash-B chrome free of film grain and editorial cards', async () => {
    const { container } = render(
      <AuthLayout formTitle='Sign In' chrome='splash-b'>
        <div>Auth form body</div>
      </AuthLayout>
    );

    expect(
      container.querySelector('[data-auth-chrome="splash-b"]')
    ).not.toBeNull();
    expect(container.querySelector('.auth-shell-grain')).toBeNull();
    expect(container.querySelector('.auth-showcase-panel')).toBeNull();
    expect(screen.getByLabelText('Go to homepage')).toBeInTheDocument();
  });

  it('paints the Pen gradient backdrop behind the stack auth column only', () => {
    const { container, rerender } = render(
      <AuthLayout formTitle='Sign In' layoutVariant='stack'>
        <div>Auth form body</div>
      </AuthLayout>
    );
    const backdrop = container.querySelector('[data-auth-backdrop]');
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
    expect(backdrop).toHaveClass('pointer-events-none', 'fixed', '-z-10');

    rerender(
      <AuthLayout formTitle='Sign In' chrome='splash-b'>
        <div>Auth form body</div>
      </AuthLayout>
    );
    expect(container.querySelector('[data-auth-backdrop]')).toBeNull();
  });

  it('keeps default stack placement distinct from centered stack placement', async () => {
    const { container, rerender } = render(
      <AuthLayout formTitle='Sign In' layoutVariant='stack'>
        <div>Auth form body</div>
      </AuthLayout>
    );

    const defaultColumn = container.querySelector('[data-auth-form-column]');
    expect(defaultColumn).not.toBeNull();
    expect(defaultColumn).toHaveClass('justify-start');
    expect(defaultColumn).toHaveClass('auth-form-stack-offset');
    expect(defaultColumn).not.toHaveClass('justify-center');
    expect(container.querySelector('[data-auth-shell]')).not.toHaveAttribute(
      'data-auth-keyboard-visible'
    );

    rerender(
      <AuthLayout
        formTitle='Sign In'
        layoutVariant='stack'
        contentPlacement='center'
      >
        <div>Auth form body</div>
      </AuthLayout>
    );

    const centeredColumn = container.querySelector('[data-auth-form-column]');
    expect(centeredColumn).not.toBeNull();
    expect(centeredColumn).toHaveClass('justify-center');
  });

  it('reserves the splash-B logo slot while the mobile keyboard is visible', async () => {
    keyboardVisible = true;
    const { container } = render(
      <AuthLayout formTitle='Sign In' chrome='splash-b'>
        <div>Auth form body</div>
      </AuthLayout>
    );

    const slot = container.querySelector('[data-auth-splash-logo-slot]');
    expect(slot).not.toBeNull();
    expect(slot).toHaveClass('min-h-11');
    const logoLink = container.querySelector('[data-auth-splash-logo-slot] a');
    expect(logoLink).not.toBeNull();
    expect(logoLink).toHaveAttribute('aria-hidden', 'true');
    expect(logoLink).toHaveAttribute('tabIndex', '-1');
    expect(logoLink).toHaveClass('opacity-0');
  });

  it('marks the shell when the mobile keyboard is visible', async () => {
    keyboardVisible = true;
    const { container } = render(
      <AuthLayout formTitle='Sign In'>
        <div>Auth form body</div>
      </AuthLayout>
    );

    expect(container.querySelector('[data-auth-shell]')).toHaveAttribute(
      'data-auth-keyboard-visible'
    );
    expect(container.querySelector('[data-auth-form-column]')).toHaveClass(
      'auth-form-stack-offset'
    );
  });

  it('hides non-form chrome while the mobile keyboard is visible', async () => {
    keyboardVisible = true;
    render(
      <AuthLayout
        formTitle='Sign In'
        layoutVariant='split'
        footerPrompt='Need an account?'
        footerLinkText='Join now'
        footerLinkHref='/signup'
      >
        <div>Auth form body</div>
      </AuthLayout>
    );

    const logoLink = screen.getByLabelText('Go to homepage');
    expect(logoLink).toHaveAttribute('tabIndex', '-1');
    const hiddenTitle = document.querySelector('h1');
    expect(hiddenTitle).toHaveTextContent('Sign In');
    expect(hiddenTitle).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByText('Need an account?')).not.toBeInTheDocument();
    expect(screen.getByText('Auth form body')).toBeVisible();
  });

  it('hides shared-shell chrome while the mobile keyboard is visible', async () => {
    keyboardVisible = true;
    const { container } = render(
      <AuthLayout formTitle='Log in to Jovie' showFormTitle={false}>
        <div data-auth-shell-identity>Identity</div>
        <button type='submit'>Send sign-in code</button>
      </AuthLayout>
    );

    expect(
      container.querySelector('[data-auth-form-column]')?.className
    ).toContain('[&_[data-auth-shell-identity]]:hidden');
    expect(
      screen.getByRole('button', { name: 'Send sign-in code' })
    ).toBeVisible();
  });
});
