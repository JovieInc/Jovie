import { render, screen } from '@testing-library/react';
import { isValidElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  mocks,
  ovieState,
  resetDashboardShellMocks,
} from '@/tests/fixtures/dashboard-shell-content';
import {
  boundaryMount,
  dashboardData,
  essentialReady,
  shell,
} from './DashboardShellContent.test-helpers';

describe('DashboardShellContent loading and navigation lifecycle', () => {
  afterEach(() => vi.clearAllMocks());
  beforeEach(() => resetDashboardShellMocks(dashboardData));

  it.each([
    ['complete', true, false],
    ['missing', false, true],
    ['incomplete', true, true],
  ] as const)(
    'waits for workspace data before deciding whether a %s profile needs onboarding',
    async (state, hasProfile, shouldRedirect) => {
      let finishLoading: (value: unknown) => void = () => {};
      const loading = new Promise(resolve => {
        finishLoading = resolve;
      });
      mocks.shellDashboard.mockReturnValue(loading);
      const tree = await shell(
        'customer',
        <div>Contacts page</div>,
        '/app/contacts'
      );
      if (!isValidElement<{ fallback: ReactNode }>(tree)) {
        throw new Error('Expected the streaming shell fallback');
      }
      const view = render(tree.props.fallback);
      expect(screen.getByText('Contacts page')).toBeInTheDocument();
      expect(mocks.replace).not.toHaveBeenCalled();

      const resolvedData = {
        ...dashboardData,
        isAdmin: false,
        selectedProfile: hasProfile
          ? {
              id: 'profile-1',
              username: 'sashawaves',
              usernameNormalized: 'sashawaves',
              displayName: 'Sasha Waves',
              isPublic: true,
              onboardingCompletedAt:
                state === 'complete' ? new Date('2026-01-02') : null,
            }
          : null,
      };
      // Suspense replaces its fallback subtree when the server payload arrives.
      view.unmount();
      finishLoading(resolvedData);
      render(
        await essentialReady(
          Promise.all([loading, Promise.resolve({})]) as never,
          <div>Contacts page</div>
        )
      );
      if (shouldRedirect) {
        expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(APP_ROUTES.START);
      } else {
        expect(mocks.replace).not.toHaveBeenCalled();
        expect(screen.getByText('Contacts page')).toBeInTheDocument();
      }
    }
  );

  it('reinitializes the privacy boundary on warm Jovie to locked Ovie navigation', async () => {
    mocks.shellDashboard.mockResolvedValue(dashboardData);
    const jovieTree = await shell('customer', <div>Jovie dashboard</div>);
    const view = render(jovieTree);
    const jovieMount = boundaryMount();
    expect(screen.getByText('Jovie dashboard')).toBeInTheDocument();

    ovieState(true, true);
    const ovieTree = await shell('ov', <div>Private Ovie dashboard</div>);
    view.rerender(ovieTree);

    expect(screen.getByText('Unlock Ovie')).toBeInTheDocument();
    expect(screen.queryByText('Jovie dashboard')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Private Ovie dashboard')
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('[data-effective-locked="true"]')
    ).toBeTruthy();
    expect(boundaryMount()).not.toBe(jovieMount);
  });

  it('keeps the privacy boundary mounted across ordinary route changes', async () => {
    mocks.shellDashboard.mockResolvedValue(dashboardData);
    const firstTree = await shell('customer', <div>Dashboard route</div>);
    const view = render(firstTree);
    const initialMount = boundaryMount();

    const nextTree = await shell(
      'customer',
      <div>Settings route</div>,
      '/app/settings'
    );
    view.rerender(nextTree);

    expect(screen.getByText('Settings route')).toBeInTheDocument();
    expect(boundaryMount()).toBe(initialMount);
  });
});
