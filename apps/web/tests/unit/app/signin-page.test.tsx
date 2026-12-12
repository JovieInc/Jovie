import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { URL as NodeURL } from 'node:url';
import type { Page, TestInfo } from '@playwright/test';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const { authShellMock, authLayoutMock, routerPrefetchMock, searchParamsState } =
  vi.hoisted(() => ({
    authShellMock: vi.fn(),
    authLayoutMock: vi.fn(),
    routerPrefetchMock: vi.fn(),
    searchParamsState: { value: '' },
  }));

type SmokeCallback = (args: { page: Page }, info: TestInfo) => Promise<void>;

const smokeRegistration = vi.hoisted(() => {
  const callbacks = new Map<string, SmokeCallback>();
  const describe = Object.assign(
    (_title: string, callback: () => void) => callback(),
    { configure: vi.fn() }
  );
  return {
    callbacks,
    test: Object.assign(
      (title: string, callback: SmokeCallback) =>
        callbacks.set(title, callback),
      { describe, use: vi.fn(), setTimeout: vi.fn(), beforeEach: vi.fn() }
    ),
  };
});

// Execute only the real smoke's initial navigation; no browser or OTP is used.
vi.mock('@playwright/test', () => ({ test: smokeRegistration.test, expect }));
vi.mock('../../e2e/utils/prod-cert-steps', () => ({
  recordCertCapabilities: vi.fn(),
  certStep: (_surface: string, _id: string, run: () => Promise<unknown>) =>
    run(),
}));
vi.mock('../../helpers/vercel-preview', async importOriginal => ({
  ...(await importOriginal<typeof import('../../helpers/vercel-preview')>()),
  recordPlaywrightSensitiveValues: vi.fn(),
}));

const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(searchParamsState.value),
  useRouter: () => ({
    replace: replaceMock,
  }),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({
    isLoaded: true,
    isSignedIn: false,
  }),
}));

vi.mock('@/lib/auth/gate', () => ({
  CanonicalUserState: {
    UNAUTHENTICATED: 'UNAUTHENTICATED',
  },
  resolveUserState: vi.fn().mockResolvedValue({
    state: 'UNAUTHENTICATED',
  }),
}));

vi.mock('@/features/auth', async () => {
  const reactModule = await import('react');
  return {
    AuthLayout: (props: { children: ReactNode }) => {
      authLayoutMock(props);
      return reactModule.createElement(
        'div',
        { 'data-testid': 'auth-layout' },
        props.children
      );
    },
    AuthRoutePrefetch: ({ href }: { href: string }) => {
      routerPrefetchMock(href);
      return null;
    },
    AuthShell: (props: Record<string, unknown>) => {
      authShellMock(props);
      return reactModule.createElement('div', { 'data-testid': 'auth-shell' });
    },
  };
});

import { APP_ROUTES } from '@/constants/routes';
import {
  canAccessAppShell,
  getAuthenticatedAuthRouteRedirect,
  getClientAuthenticatedAuthEntryRedirect,
  getStartRouteRedirect,
} from '@/lib/auth/access-route-redirect';
import { CanonicalUserState } from '@/lib/auth/canonical-user-state';
import { SignInPageClient } from '../../../app/(auth)/signin/SignInPageClient';

describe('signin page', () => {
  beforeAll(async () => {
    const specUrl = new NodeURL(
      '../../e2e/smoke-prod-auth.spec.ts',
      import.meta.url
    );
    await import(specUrl.href);
  });

  afterEach(() => vi.unstubAllEnvs());

  beforeEach(() => {
    authShellMock.mockReset();
    authLayoutMock.mockReset();
    routerPrefetchMock.mockReset();
    replaceMock.mockReset();
    searchParamsState.value = '';
    document.cookie =
      '__client_uat=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
  });

  it('renders no offer card of its own: AuthShell owns the plan recap', () => {
    searchParamsState.value = 'plan=pro&interval=month';
    render(<SignInPageClient />);

    expect(screen.queryByTestId('auth-offer-summary')).not.toBeInTheDocument();
    expect(screen.getByTestId('auth-shell')).toBeInTheDocument();
  });

  it('renders AuthShell with the expected auth props', () => {
    render(<SignInPageClient />);

    expect(screen.getByTestId('auth-shell')).toBeInTheDocument();
    expect(authLayoutMock).toHaveBeenCalledWith(
      expect.objectContaining({
        formTitle: 'Log in to Jovie',
        showFormTitle: false,
        showFooterPrompt: false,
        layoutVariant: 'stack',
      })
    );
    expect(authLayoutMock.mock.calls[0]?.[0].contentPlacement).toBeUndefined();
    expect(authLayoutMock.mock.calls[0]?.[0].chrome).not.toBe('splash-b');
    expect(routerPrefetchMock).toHaveBeenCalledWith(APP_ROUTES.SIGNUP);
    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        forceOppositeModeHardNavigation: true,
        fallbackRedirectUrl: undefined,
        initialValues: undefined,
        mode: 'sign-in',
        oppositeModeUrl: undefined,
      })
    );
  });

  it('returns the real fresh-user smoke to onboarding without admitting its pending account', async () => {
    vi.stubEnv('GITHUB_RUN_ID', '10063');
    vi.stubEnv('GITHUB_RUN_ATTEMPT', '1');
    const signup = smokeRegistration.callbacks.get(
      'new user signs up with an email code'
    );
    if (!signup) throw new Error('Fresh-user smoke was not registered');
    const stop = new Error('Stop before requesting an OTP');
    const goto = vi.fn<Page['goto']>().mockRejectedValue(stop);
    await expect(
      signup({ page: { goto } as unknown as Page }, {
        project: { use: { baseURL: 'https://jov.ie' } },
      } as TestInfo)
    ).rejects.toBe(stop);
    expect(goto).toHaveBeenCalledTimes(1);
    const entry = new NodeURL(goto.mock.calls[0][0], 'https://jov.ie');
    expect(entry.pathname).toBe(APP_ROUTES.SIGNIN);
    searchParamsState.value = entry.search;

    render(<SignInPageClient />);

    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackRedirectUrl: APP_ROUTES.START })
    );
    expect(getClientAuthenticatedAuthEntryRedirect(entry.searchParams)).toBe(
      APP_ROUTES.START
    );
    // Intake is available to pending users; neither an auth return nor /start
    // grants entry to the protected app or removes the saved waitlist receipt.
    expect(
      getStartRouteRedirect(CanonicalUserState.WAITLIST_PENDING)
    ).toBeNull();
    expect(canAccessAppShell(CanonicalUserState.WAITLIST_PENDING)).toBe(false);
    expect(
      getAuthenticatedAuthRouteRedirect(CanonicalUserState.WAITLIST_PENDING)
    ).toBe(APP_ROUTES.WAITLIST);
  });

  it('passes a valid email query param through to Clerk initialValues', async () => {
    searchParamsState.value = 'email=test%40example.com';

    render(<SignInPageClient />);

    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        initialValues: { emailAddress: 'test@example.com' },
      })
    );
  });

  it('ignores an invalid email query param', async () => {
    searchParamsState.value = 'email=not-an-email';

    render(<SignInPageClient />);

    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        initialValues: undefined,
      })
    );
  });

  it('uses auth_state as the native callback fallback instead of the dashboard', async () => {
    const authState = 'a'.repeat(32);
    searchParamsState.value = `auth_state=${authState}`;

    render(<SignInPageClient />);

    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        fallbackRedirectUrl: `${APP_ROUTES.AUTH_CALLBACK}?state=${authState}`,
      })
    );
  });

  it('preserves redirect_url when linking from sign in to sign up', async () => {
    searchParamsState.value = 'redirect_url=%2Fonboarding';

    render(<SignInPageClient />);

    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        fallbackRedirectUrl: '/onboarding',
        oppositeModeUrl: undefined,
      })
    );
  });

  it('uses desktop_return for desktop browser auth fallback and cross-link', async () => {
    searchParamsState.value =
      'desktop_return=%2Fapp%2Fsettings%3Ftab%3Dbilling';

    render(<SignInPageClient />);

    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        oppositeModeUrl:
          '/signup?desktop_return=%2Fapp%2Fsettings%3Ftab%3Dbilling',
        fallbackRedirectUrl:
          '/auth-return?route=%2Fapp%2Fsettings%3Ftab%3Dbilling',
      })
    );
    expect(routerPrefetchMock).toHaveBeenCalledWith(
      '/signup?desktop_return=%2Fapp%2Fsettings%3Ftab%3Dbilling'
    );
  });

  it('uses mobile_return for mobile browser auth fallback and cross-link', async () => {
    searchParamsState.value = 'mobile_return=%2Fapp%2Fsettings';

    render(<SignInPageClient />);

    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        oppositeModeUrl: '/signup?mobile_return=%2Fapp%2Fsettings',
        fallbackRedirectUrl: '/mobile-auth-return?route=%2Fapp%2Fsettings',
      })
    );
    expect(routerPrefetchMock).toHaveBeenCalledWith(
      '/signup?mobile_return=%2Fapp%2Fsettings'
    );
  });

  it('renders the desktop-return handoff instead of the split auth shell', () => {
    searchParamsState.value = 'runtime=electron';

    render(<SignInPageClient />);

    expect(
      screen.getByTestId('desktop-auth-route-handoff')
    ).toBeInTheDocument();
    expect(authLayoutMock).not.toHaveBeenCalled();
    expect(authShellMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId('auth-shell')).not.toBeInTheDocument();
    expect(screen.queryByTestId('auth-brand-panel')).not.toBeInTheDocument();
  });
});

describe('sign-in page document title (glm/auth-focal-polish)', () => {
  it('exports the heading copy verbatim as the tab title', () => {
    const source = readFileSync(
      resolve(__dirname, '../../../app/(auth)/signin/page.tsx'),
      'utf8'
    );
    expect(source).toContain("title: documentTitle('Log in to Jovie')");
  });
});
