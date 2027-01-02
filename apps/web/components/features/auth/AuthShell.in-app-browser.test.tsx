import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isLoaded: true, isSignedIn: false }),
}));
vi.mock('@/lib/auth/client', () => ({
  authClient: {
    signIn: { social: vi.fn(), emailOtp: vi.fn() },
    emailOtp: { sendVerificationOtp: vi.fn() },
    oneTap: vi.fn(),
  },
  isGoogleOneTapConfigured: () => false,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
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
    getEnabledAuthOAuthProviders: () => actual.AUTH_OAUTH_PROVIDER_ORDER,
  };
});

import { AuthShell } from './AuthShell';

describe('AuthShell inside another app', () => {
  // JOV-18769: Google answers these browsers with an error page.
  it.each([
    ['Instagram', 'Mozilla/5.0 (iPhone) Mobile/15E148 Instagram 410.0.0.29'],
    ['TikTok', 'Mozilla/5.0 (iPhone) Mobile/15E148 musical_ly_43.1.0'],
    ['Facebook', 'Mozilla/5.0 (iPhone) Mobile/15E148 [FBAN/FBIOS;FBAV/540.0]'],
    ['Facebook on Android', 'Mozilla/5.0 (Linux; wv) [FB_IAB/FB4A;FBAV/540.0]'],
  ])(
    'leads with email and hides Google inside %s',
    async (_name, userAgent) => {
      const agent = vi
        .spyOn(globalThis.navigator, 'userAgent', 'get')
        .mockReturnValue(userAgent);
      try {
        for (const mode of ['sign-in', 'sign-up'] as const) {
          const { unmount } = render(<AuthShell mode={mode} suppressOneTap />);
          const email = await screen.findByRole('button', {
            name: 'Continue with email',
          });
          await waitFor(() => expect(email).toBeEnabled());
          expect(screen.queryByRole('button', { name: /Google/ })).toBeNull();
          const apple = screen.getByRole('button', { name: /Apple/ });
          expect(
            email.compareDocumentPosition(apple) &
              Node.DOCUMENT_POSITION_FOLLOWING
          ).toBeTruthy();
          unmount();
        }
      } finally {
        agent.mockRestore();
      }
    }
  );

  it('keeps Google first in an ordinary phone browser', async () => {
    const agent = vi
      .spyOn(globalThis.navigator, 'userAgent', 'get')
      .mockReturnValue(
        'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/26.2 Mobile/15E148 Safari/604.1'
      );
    try {
      render(<AuthShell mode='sign-in' suppressOneTap />);
      const google = await screen.findByRole('button', { name: /Google/ });
      await waitFor(() => expect(google).toBeEnabled());
    } finally {
      agent.mockRestore();
    }
  });
});
