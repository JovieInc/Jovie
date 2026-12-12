import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const { authLayoutMock, authShellMock, pageMock, roleFormMock, trackMock } =
  vi.hoisted(() => ({
    authLayoutMock: vi.fn(),
    authShellMock: vi.fn(),
    pageMock: vi.fn(),
    roleFormMock: vi.fn(),
    trackMock: vi.fn(),
  }));

vi.mock('@/lib/analytics', () => ({
  page: (...args: unknown[]) => pageMock(...args),
  track: (...args: unknown[]) => trackMock(...args),
}));

vi.mock('@/components/features/auth/AuthLayout', async () => {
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
  };
});

vi.mock('@/features/auth', async () => {
  const reactModule = await import('react');
  return {
    AuthRoutePrefetch: () => null,
    AuthShell: (props: Record<string, unknown>) => {
      authShellMock(props);
      return reactModule.createElement('div', { 'data-testid': 'auth-shell' });
    },
  };
});

vi.mock('./WaitlistRoleForm', async () => {
  const reactModule = await import('react');
  return {
    WaitlistRoleForm: (props: Record<string, unknown>) => {
      roleFormMock(props);
      return reactModule.createElement('div', { 'data-testid': 'role-form' });
    },
  };
});

import { APP_ROUTES } from '@/constants/routes';
import { WAITLIST_FRONT_DOOR_VARIANT_ID } from '@/data/homepageFrontDoorCta';
import { WaitlistPublicLanding } from './WaitlistPublicLanding';

describe('WaitlistPublicLanding', () => {
  it('renders the shared sign-up shell on the waitlist URL without a second Get started', async () => {
    const { container } = render(<WaitlistPublicLanding />);

    expect(authLayoutMock).toHaveBeenCalledWith(
      expect.objectContaining({
        formTitle: 'Continue to Jovie',
        layoutVariant: 'stack',
        showFormTitle: false,
        showFooterPrompt: false,
      })
    );
    expect(authLayoutMock.mock.calls[0]?.[0].chrome).toBe('splash-b');
    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'sign-up',
        oppositeModeUrl: APP_ROUTES.SIGNIN,
        fallbackRedirectUrl: APP_ROUTES.START,
        suppressOneTap: true,
        marketingCapture: true,
      })
    );
    expect(screen.getByTestId('auth-shell')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Get started' })
    ).not.toBeInTheDocument();
    expect(pageMock).toHaveBeenCalledWith(
      'waitlist',
      expect.objectContaining({
        variantIdentity: WAITLIST_FRONT_DOOR_VARIANT_ID,
      })
    );
    expect(trackMock).toHaveBeenCalledWith(
      'waitlist_front_door_viewed',
      expect.objectContaining({
        variantIdentity: WAITLIST_FRONT_DOOR_VARIANT_ID,
      })
    );
    expect(trackMock).toHaveBeenCalledWith(
      'waitlist_front_door_cta_exposed',
      expect.objectContaining({
        variantIdentity: WAITLIST_FRONT_DOOR_VARIANT_ID,
      })
    );
    await expectNoA11yViolations(container);
  });

  it('shows the role waitlist form and a sign-in path when signup is closed', async () => {
    authLayoutMock.mockClear();
    authShellMock.mockClear();
    const { container } = render(<WaitlistPublicLanding signupClosed />);

    expect(screen.getByTestId('role-form')).toBeInTheDocument();
    expect(screen.getByTestId('waitlist-public-landing')).toBeInTheDocument();
    // Waitlist copy, never invitation copy (Tim, 2026-11-19), and sentence
    // case sign-in.
    expect(roleFormMock).toHaveBeenCalledWith(
      expect.objectContaining({
        qualify: true,
        presentation: 'chips',
        align: 'start',
        title: 'Join the waitlist',
      })
    );
    expect(screen.getByTestId('auth-shell')).toBeInTheDocument();
    expect(authShellMock).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'sign-in',
        oauthOnly: true,
        suppressOneTap: true,
        fallbackRedirectUrl: APP_ROUTES.DASHBOARD,
      })
    );
    expect(authLayoutMock).toHaveBeenCalledWith(
      expect.objectContaining({
        chrome: 'default',
        layoutVariant: 'split',
        showFormTitle: true,
        showFooterPrompt: false,
        formTitle: 'Join the waitlist',
      })
    );
    await expectNoA11yViolations(container);
  });
});
