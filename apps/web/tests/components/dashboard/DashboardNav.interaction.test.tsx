import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';

import { APP_ROUTES } from '@/constants/routes';
import {
  mockOpenPreviewPanel,
  mockRouterPush,
  mockStartNavigationTelemetry,
  mockToastInfo,
  mockUseChatConversationsQuery,
  mockUsePathname,
  renderDashboardNav,
  resetDashboardNavTestMocks,
} from '@/tests/utils/dashboard-nav-test-support';

const { prefetchForRouteMock } = vi.hoisted(() => ({
  prefetchForRouteMock: vi.fn(),
}));

vi.mock('@/lib/queries/prefetch-dashboard', () => ({
  prefetchForRoute: prefetchForRouteMock,
}));

function conversationsResult(result: Record<string, unknown>) {
  return result as unknown as ReturnType<typeof mockUseChatConversationsQuery>;
}

const SHIP_RAIL_LABELS = [
  'Home',
  'Tasks',
  'Work',
  'Audience',
  'Profile',
] as const;

describe('DashboardNav interactions', () => {
  afterEach(() => {
    vi.useRealTimers();
    prefetchForRouteMock.mockReset();
    resetDashboardNavTestMocks();
  });

  it('exposes an icon and label for each ship-rail item', () => {
    renderDashboardNav({
      renderFn: render,
      headerOwnsInbox: true,
    });

    for (const label of SHIP_RAIL_LABELS) {
      const link = screen.getByRole('link', { name: label });
      expect(link.querySelector('svg')).toBeTruthy();
      expect(link).toHaveAccessibleName(label);
    }
    expect(screen.queryByRole('link', { name: 'New Chat' })).toBeNull();
  });

  it('keeps the legacy command slot for inbox attention when the header does not own inbox', () => {
    const { container } = renderDashboardNav({
      renderFn: render,
      navChildren: <button type='button'>Search</button>,
    });

    const searchSlot = container.querySelector<HTMLElement>(
      '[data-sidebar-search-slot="true"]'
    );
    const inbox = document.querySelector('[data-inbox-attention]');
    expect(inbox).toBeInstanceOf(HTMLElement);
    if (!(inbox instanceof HTMLElement)) return;
    expect(inbox).toHaveAccessibleName('Home — notifications');

    expect(searchSlot).toHaveClass('h-9', 'shrink-0');
    expect(screen.getAllByRole('button', { name: 'Search' })).toHaveLength(1);
    expect(searchSlot).toContainElement(inbox);
    expect(screen.queryByRole('link', { name: 'New Chat' })).toBeNull();
  });

  it('wires a plain nav click to one canonical privacy-safe activation', async () => {
    const user = userEvent.setup();
    renderDashboardNav({ renderFn: render });

    const workLink = screen.getByRole('link', { name: 'Work' });
    workLink.addEventListener('click', event => event.preventDefault());
    await user.click(workLink);

    expect(mockStartNavigationTelemetry).toHaveBeenCalledExactlyOnceWith({
      itemId: 'library',
      sourcePathname: APP_ROUTES.CHAT,
      destinationHref: APP_ROUTES.LIBRARY,
      inputMethod: 'pointer',
      context: {
        isElectron: false,
        isMobile: false,
        navVariant: 'canonical_identity_work_v1',
      },
    });
  });

  it('keeps entity categories and retired workflows out of root navigation', () => {
    renderDashboardNav({ renderFn: render });

    for (const label of [
      'Calendar',
      'Contacts',
      'Events',
      'Library',
      'Links',
      'Products',
      'Releases',
      'Videos',
    ]) {
      expect(screen.queryByRole('link', { name: label })).toBeNull();
      expect(screen.queryByRole('button', { name: label })).toBeNull();
    }
  });

  it('routes Profile through root navigation without a duplicate avatar button', () => {
    renderDashboardNav({
      renderFn: render,

      overrides: {
        selectedProfile: {
          id: 'profile_123',
          displayName: 'Tim White',
          username: 'tim',
          usernameNormalized: 'tim',
        } as DashboardData['selectedProfile'],
      },
    });

    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute(
      'href',
      APP_ROUTES.PRESENCE
    );
    expect(
      screen.queryByRole('button', { name: 'Open Tim White profile' })
    ).toBeNull();
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(mockOpenPreviewPanel).not.toHaveBeenCalled();
  });

  it('marks Work active on the canonical library route', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.LIBRARY);
    renderDashboardNav({ renderFn: render });

    expect(screen.getByRole('link', { name: 'Work' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(
      document.querySelector('[data-navigation-item-id="home"]')
    ).not.toHaveAttribute('aria-current');
  });

  it.each([APP_ROUTES.LIBRARY, APP_ROUTES.CHAT, `${APP_ROUTES.CHAT}/thread-1`])(
    'omits the legacy history group on %s',
    pathname => {
      mockUsePathname.mockReturnValue(pathname);
      renderDashboardNav({ renderFn: render });
      expect(screen.queryByRole('button', { name: 'Chat History' })).toBeNull();
    }
  );

  it('marks an active thread read without changing primary navigation', async () => {
    mockUsePathname.mockReturnValue(`${APP_ROUTES.CHAT}/thread-1`);
    mockUseChatConversationsQuery.mockReturnValue(
      conversationsResult({
        data: [
          {
            id: 'thread-1',
            title: 'Active thread',
            createdAt: '2026-05-01T00:00:00.000Z',
            updatedAt: '2026-05-12T00:00:00.000Z',
          },
        ],
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      })
    );

    renderDashboardNav({
      renderFn: render,
    });

    await waitFor(() => {
      expect(
        JSON.parse(localStorage.getItem('jovie:sidebar-thread-read-at')!)
      ).toMatchObject({ 'thread-1': '2026-05-12T00:00:00.000Z' });
    });
    expect(screen.queryByRole('link', { name: 'New Chat' })).toBeNull();
  });

  it('debounces route prefetch on hover for canonical items', async () => {
    vi.useFakeTimers();
    renderDashboardNav({
      renderFn: render,

      overrides: {
        selectedProfile: {
          id: 'profile_123',
          displayName: 'Tim White',
          username: 'tim',
          usernameNormalized: 'tim',
        } as DashboardData['selectedProfile'],
      },
    });

    fireEvent.mouseEnter(screen.getByRole('link', { name: 'Profile' }));
    expect(prefetchForRouteMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);

    expect(prefetchForRouteMock).toHaveBeenCalledWith(
      'presence',
      expect.anything(),
      'profile_123'
    );
  });

  it('does not warm Work without an interaction', async () => {
    vi.useFakeTimers();
    renderDashboardNav({
      renderFn: render,
      overrides: {
        selectedProfile: {
          id: 'profile_123',
          displayName: 'Tim White',
          username: 'tim',
          usernameNormalized: 'tim',
        } as DashboardData['selectedProfile'],
      },
    });

    await vi.advanceTimersByTimeAsync(300);

    expect(prefetchForRouteMock).not.toHaveBeenCalledWith(
      'library',
      expect.anything(),
      'profile_123'
    );
  });

  it('keeps demo-disabled rows as links while intercepting unavailable content', async () => {
    const user = userEvent.setup();
    mockUsePathname.mockReturnValue('/demo/showcase/settings');
    renderDashboardNav({
      renderFn: render,
    });

    const identityLink = screen.getByRole('link', { name: 'Profile' });
    expect(identityLink).toHaveAttribute('href', APP_ROUTES.PRESENCE);
    await user.click(identityLink);

    expect(mockToastInfo).toHaveBeenCalledWith(
      'Profile is not available in demo mode'
    );
  });
});
