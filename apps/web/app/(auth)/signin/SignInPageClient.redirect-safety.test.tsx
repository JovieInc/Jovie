import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The redirect_url query param feeds the post-auth fallback. An unsafe value
// must never reach AuthShell, or a crafted /signin link turns the OTP success
// path into an open redirect off jov.ie.
const { authShellMock, searchParamsState } = vi.hoisted(() => ({
  authShellMock: vi.fn(),
  searchParamsState: { value: '' },
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(searchParamsState.value),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/signin',
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isLoaded: true, isSignedIn: false }),
}));

vi.mock('@/features/auth', async () => {
  const reactModule = await import('react');
  return {
    AuthLayout: (props: { children: ReactNode }) =>
      reactModule.createElement('div', null, props.children),
    AuthRoutePrefetch: () => null,
    AuthShell: (props: Record<string, unknown>) => {
      authShellMock(props);
      return reactModule.createElement('div', { 'data-testid': 'auth-shell' });
    },
  };
});

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/analytics/signup-funnel-client', () => ({
  trackFunnelStep: vi.fn(),
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { SignInPageClient } from './SignInPageClient';

describe('SignInPageClient redirect_url safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchParamsState.value = '';
    window.history.replaceState({}, '', '/signin');
  });

  it.each([
    ['protocol-relative', '//evil.example'],
    ['absolute URL', 'https://evil.example/steal'],
    ['backslash escape', '/\\evil.example'],
    ['encoded backslash escape', '%2F%5Cevil.example'],
    ['encoded absolute URL', 'https%3A%2F%2Fevil.example'],
  ])('drops an unsafe %s redirect_url', (_label, redirectUrl) => {
    searchParamsState.value = `redirect_url=${redirectUrl}`;

    render(<SignInPageClient />);

    expect(screen.getByTestId('auth-shell')).toBeInTheDocument();
    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackRedirectUrl: undefined })
    );
  });

  it('keeps a same-origin relative redirect_url as the fallback', () => {
    searchParamsState.value = 'redirect_url=%2Fapp%2Fsettings%3Ftab%3Dbilling';

    render(<SignInPageClient />);

    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        fallbackRedirectUrl: '/app/settings?tab=billing',
      })
    );
  });
});
