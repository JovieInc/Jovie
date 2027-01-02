import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import { APP_ROUTES } from '@/constants/routes';
import { AvailabilitySnapshotProvider } from '@/lib/availability/AvailabilitySnapshotProvider';
import { NAVIGATION_DROP_OFF_MS } from '@/lib/tracking/navigation-telemetry';
import {
  mockUseChatConversationsQuery,
  mockUsePathname,
  renderDashboardNav,
  resetDashboardNavTestMocks,
} from '@/tests/utils/dashboard-nav-test-support';

const registeredDoors = vi.hoisted(() => new Set<string>());
vi.mock('@/lib/availability/registry', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/availability/registry')>();
  const doors = new Proxy(actual.DOOR_REGISTRY.doors, {
    getOwnPropertyDescriptor: (target, key) =>
      registeredDoors.has(String(key))
        ? {
            value: { issue: 'JOV-17792' },
            configurable: true,
            enumerable: true,
          }
        : Reflect.getOwnPropertyDescriptor(target, key),
  });
  return { ...actual, DOOR_REGISTRY: { ...actual.DOOR_REGISTRY, doors } };
});

const runtimeUpdateState = vi.hoisted(() => ({ available: false }));
vi.mock('@/components/shell/RuntimeUpdateProvider', () => ({
  useRuntimeUpdate: () =>
    runtimeUpdateState.available ? { available: true } : null,
}));

vi.mock('next/link', () => ({
  default: React.forwardRef<
    HTMLAnchorElement,
    React.ComponentPropsWithoutRef<'a'> & { readonly prefetch?: boolean }
  >(function TestLink({ prefetch, ...props }, ref) {
    return <a {...props} data-prefetch={String(prefetch)} ref={ref} />;
  }),
}));

function readWebSource(sourcePath: string): string {
  const webRoot = process.cwd().endsWith('/apps/web')
    ? process.cwd()
    : resolve(process.cwd(), 'apps/web');
  return readFileSync(resolve(webRoot, sourcePath), 'utf8');
}

describe('shell sidebar IA workspace', () => {
  it('exposes ov-shell-nav when workspace is ov', () => {
    renderDashboardNav({ renderFn: render, workspace: 'ov' });
    expect(screen.getByTestId('ov-shell-nav')).toBeInTheDocument();
    expect(screen.getByTestId('ov-shell-nav')).toHaveClass('flex-none');
    expect(screen.queryByTestId('dashboard-nav')).not.toBeInTheDocument();
  });
});

describe('Linear-scale density (founder lock 2026-09-25)', () => {
  it('retains ship rail order when the shared header owns Home (JOV-16959)', () => {
    renderDashboardNav({ renderFn: render, headerOwnsInbox: true });
    const destinations = Array.from(
      document.querySelectorAll('[data-navigation-item-id]')
    ).map(element => element.getAttribute('data-navigation-item-id'));
    expect(destinations).toEqual([
      'home',
      'tasks',
      'library',
      'audience',
      'presence',
    ]);
    expect(screen.queryByRole('link', { name: 'New Chat' })).toBeNull();
  });
});

describe('DashboardNav availability (JOV-17792)', () => {
  const railIds = () =>
    Array.from(document.querySelectorAll('[data-navigation-item-id]')).map(
      element => element.getAttribute('data-navigation-item-id')
    );

  it('omits a hidden rail door until the snapshot certifies it', () => {
    const door = 'nav:sidebar-customer:tasks';
    registeredDoors.add(door);
    try {
      const hidden = renderDashboardNav({ renderFn: render });
      expect(railIds()).not.toContain('tasks');
      hidden.unmount();
      renderDashboardNav({
        renderFn: ui =>
          render(
            <AvailabilitySnapshotProvider snapshot={{ [door]: true }}>
              {ui}
            </AvailabilitySnapshotProvider>
          ),
      });
      expect(railIds()).toContain('tasks');
    } finally {
      registeredDoors.delete(door);
    }
  });
});

describe('DashboardNav route warming', () => {
  afterEach(() => {
    vi.useRealTimers();
    runtimeUpdateState.available = false;
    resetDashboardNavTestMocks();
  });

  it('does not fetch sidebar history when the Chat header owns history', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.CHAT);
    renderDashboardNav({ renderFn: render });
    expect(mockUseChatConversationsQuery).toHaveBeenCalledWith({
      limit: 10,
      enabled: false,
    });
  });

  it('keeps history out of Settings and on Work without a sidebar chat row', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.SETTINGS);
    const settings = renderDashboardNav({ renderFn: render });
    expect(screen.queryByRole('button', { name: 'Chat History' })).toBeNull();
    settings.unmount();
    mockUsePathname.mockReturnValue(APP_ROUTES.LIBRARY);
    renderDashboardNav({ renderFn: render });
    expect(
      screen.getByRole('button', { name: 'Chat History' })
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'New Chat' })).toBeNull();
  });

  it('leaves home attention to the brand row and retains destinations', () => {
    const destinations = () =>
      screen.getAllByRole('link').map(link => ({
        label: link.getAttribute('aria-label') ?? link.textContent?.trim(),
        href: link.getAttribute('href'),
      }));
    const baseline = renderDashboardNav({
      renderFn: render,
    });
    const attention = document.querySelector('[data-inbox-attention]');
    // Qualified so it does not collide with the Home nav row.
    expect(attention).toHaveAccessibleName('Home — notifications');
    expect(attention).not.toHaveAccessibleName(/all caught up/i);
    expect(attention).toHaveAttribute('href', APP_ROUTES.DASHBOARD);
    const retained = destinations();
    const attentionIndex = screen
      .getAllByRole('link')
      .findIndex(link => link === attention);
    retained.splice(attentionIndex, 1);
    expect(retained.length).toBeGreaterThan(0);
    baseline.unmount();
    renderDashboardNav({
      renderFn: render,
      headerOwnsInbox: true,
    });
    expect(document.querySelector('[data-inbox-attention]')).toBeNull();
    expect(screen.getByRole('link', { name: /^Home$/ })).toHaveAttribute(
      'href',
      APP_ROUTES.DASHBOARD
    );
    expect(document.querySelector('[data-sidebar-search-slot]')).toBeNull();
    expect(screen.queryByRole('link', { name: 'New Chat' })).toBeNull();
  });

  it('omits the sidebar command slot when the header owns Home and inbox', () => {
    renderDashboardNav({
      renderFn: render,
      headerOwnsInbox: true,
    });
    expect(document.querySelector('[data-sidebar-search-slot]')).toBeNull();
    expect(document.querySelector('[data-nav-section="create"]')).toBeNull();
  });

  it('keeps the divider when a search surface precedes navigation actions', () => {
    renderDashboardNav({
      renderFn: render,
      navChildren: <button type='button'>Search</button>,
    });
    expect(screen.getByRole('button', { name: 'Search' })).toBeVisible();
    expect(
      document.querySelector('[data-sidebar-search-divider]')
    ).toBeInTheDocument();
  });

  it('does not full-prefetch customer routes on mount', () => {
    renderDashboardNav({
      renderFn: render,
      headerOwnsInbox: true,
    });

    for (const label of ['Home', 'Work', 'Audience', 'Profile', 'Tasks']) {
      expect(screen.getByRole('link', { name: label })).toHaveAttribute(
        'data-prefetch',
        'false'
      );
    }
    // Exact "Home" is the nav row only; the rail bell uses a qualified name.
    expect(screen.getByRole('link', { name: /^Home$/ })).toHaveAttribute(
      'data-prefetch',
      'false'
    );
    for (const label of ['Library', 'Links', 'Contacts', 'Calendar']) {
      expect(
        screen.queryByRole('link', { name: label })
      ).not.toBeInTheDocument();
    }
  });

  it('acknowledges a sidebar destination on click without changing row geometry', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.DASHBOARD);
    renderDashboardNav({ renderFn: render });

    const work = screen.getByRole('link', { name: 'Work' });
    work.addEventListener('click', event => event.preventDefault());
    fireEvent.click(work);

    expect(work).toHaveAttribute('aria-busy', 'true');
    expect(work).toHaveAttribute('data-navigation-item-id', 'library');
    expect(work).toHaveAttribute('data-navigation-pending', 'true');
    expect(work.className).toContain('bg-sidebar-accent-active');
  });

  it('recovers the pending acknowledgment after a failed no-URL transition', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.DASHBOARD);
    renderDashboardNav({ renderFn: render });

    const work = screen.getByRole('link', { name: 'Work' });
    work.addEventListener('click', event => event.preventDefault());

    vi.useFakeTimers();
    try {
      fireEvent.click(work);
      expect(work).toHaveAttribute('data-navigation-pending', 'true');

      // The URL never commits (the transition failed or was aborted), so the
      // acknowledgment must recover on the navigation drop-off window.
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(work).not.toHaveAttribute('data-navigation-pending');
      expect(work).not.toHaveAttribute('aria-busy');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['home'] as const)(
    'clears a stalled %s acknowledgment and accepts a retry without replacing the source content',
    itemId => {
      vi.useFakeTimers();
      mockUsePathname.mockReturnValue(APP_ROUTES.CALENDAR);
      const view = renderDashboardNav({
        renderFn: render,
        children: <main data-testid='retained-route'>Source content</main>,
      });
      const link = view.container.querySelector(
        `[data-navigation-item-id="${itemId}"]`
      );
      expect(link).toBeInstanceOf(HTMLElement);
      if (!(link instanceof HTMLElement)) return;
      link.addEventListener('click', event => event.preventDefault());
      fireEvent.click(link);
      expect(link).toHaveAttribute('aria-busy', 'true');

      act(() => vi.advanceTimersByTime(NAVIGATION_DROP_OFF_MS));

      expect(link).not.toHaveAttribute('aria-busy');
      expect(link).not.toHaveAttribute('data-navigation-pending');
      expect(screen.getByTestId('retained-route')).toHaveTextContent(
        'Source content'
      );
      fireEvent.click(link);
      expect(link).toHaveAttribute('aria-busy', 'true');
    }
  );

  it('clears a pending acknowledgment immediately when connectivity is lost', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.DASHBOARD);
    renderDashboardNav({ renderFn: render, headerOwnsInbox: true });
    const link = screen.getByRole('link', { name: 'Work' });
    link.addEventListener('click', event => event.preventDefault());
    fireEvent.click(link);
    expect(link).toHaveAttribute('aria-busy', 'true');

    act(() => globalThis.dispatchEvent(new Event('offline')));

    expect(link).not.toHaveAttribute('aria-busy');
  });

  it('does not announce a combined count before task stats arrive', () => {
    const view = renderDashboardNav({
      overrides: { inboxNavigation: { state: 'available', pendingCount: 3 } },
    });
    const bell = view.container.querySelector('[data-inbox-attention]');
    expect(bell).toHaveAccessibleName('Home — At least 3 Items Need Attention');
    expect(bell).not.toHaveAccessibleName('Home — 3 Items Need Attention');
    expect(view.container.querySelector('[data-inbox-count]')).toBeNull();
  });

  it('keeps opportunity counts on the Home bell and leaves app updates to the shell pill', () => {
    // The update now lives in the shell's corner pill; Home shows
    // no update, so the bell must not point there for one.
    runtimeUpdateState.available = true;
    const pending = renderDashboardNav({
      renderFn: render,
      waitingTaskCount: 0,
      overrides: {
        selectedProfile: {
          id: 'profile-1',
        } as DashboardData['selectedProfile'],
        inboxNavigation: { state: 'available', pendingCount: 3 },
      },
    });
    const pendingLink = pending.container.querySelector(
      '[data-navigation-item-id="home"]'
    );
    expect(pendingLink).toHaveAccessibleName('Home — 3 Items Need Attention');
    expect(pendingLink).toHaveAttribute('href', APP_ROUTES.DASHBOARD);
    expect(pendingLink).toHaveAttribute('data-inbox-attention', 'available');
    expect(
      pending.getByRole('status', { name: '3 pending items' })
    ).toHaveTextContent('3');
    // A count is not a status: neutral surface and text, never an accent fill.
    expect(
      pending.getByRole('status', { name: '3 pending items' })
    ).toHaveClass('bg-surface-2', 'text-secondary-token');
    pending.unmount();

    const updateOnly = renderDashboardNav({
      renderFn: render,
      waitingTaskCount: 0,
      overrides: {
        selectedProfile: {
          id: 'profile-1',
        } as DashboardData['selectedProfile'],
        inboxNavigation: { state: 'empty', pendingCount: 0 },
      },
    });
    expect(
      updateOnly.queryByRole('link', { name: /App Update Available/ })
    ).toBeNull();
    const link = updateOnly.container.querySelector(
      '[data-navigation-item-id="home"]'
    );
    expect(link).toHaveAccessibleName('Home — all caught up');
    expect(link).toHaveAttribute('data-inbox-attention', 'empty');
    expect(link?.querySelector('[data-inbox-runtime-update]')).toBeNull();
    runtimeUpdateState.available = false;
  });

  it('moves selection from Chat to Home before the route commits', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.CHAT);
    const { container } = renderDashboardNav({
      renderFn: render,
      headerOwnsInbox: true,
      penRail: true,
    });
    const chat = screen.getByRole('link', { name: 'Chat' });
    expect(chat).toHaveClass('bg-sidebar-accent-active');
    const home = container.querySelector<HTMLAnchorElement>(
      'a[data-navigation-item-id="home"]'
    )!;
    fireEvent.click(home);
    expect(chat).toHaveAttribute('aria-current', 'page');
    expect([...container.querySelectorAll('[data-nav-highlighted]')]).toEqual([
      home,
    ]);
    expect(chat).not.toHaveClass('bg-sidebar-accent-active');
  });

  it('labels the rail Home bell with a qualified accessible name', () => {
    const view = renderDashboardNav({
      renderFn: render,
    });
    expect(
      view.container.querySelector('[data-navigation-item-id="home"]')
    ).toHaveAccessibleName('Home — notifications');
  });

  it('imports sidebar chrome from the modular sidebar specifier', () => {
    const source = readWebSource(
      'components/features/dashboard/dashboard-nav/DashboardNav.tsx'
    );
    expect(source).toContain("@/components/organisms/sidebar'");
    expect(source).not.toContain(`@/components/organisms/${'Sidebar'}'`);
  });
});

it('keeps direct Chat access above the existing Pen rail destinations', () => {
  renderDashboardNav({
    renderFn: render,
    headerOwnsInbox: true,
    penRail: true,
  });
  expect(screen.getByRole('link', { name: 'Chat' })).toHaveAttribute(
    'href',
    APP_ROUTES.CHAT
  );
  expect(
    screen
      .getAllByRole('link')
      .map(link => link.getAttribute('data-navigation-item-id'))
  ).toEqual(['chat', 'home', 'tasks', 'library', 'audience', 'presence']);
  expect(screen.queryByRole('button', { name: 'Search Jovie' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Chat History' })).toBeNull();
});

it('keeps one row pitch from Chat into the Pen rail places (JOV-16959)', () => {
  renderDashboardNav({
    renderFn: render,
    headerOwnsInbox: true,
    penRail: true,
  });
  const places = document
    .querySelector('[data-nav-section]')
    ?.closest('[data-sidebar="group-content"]');
  expect(places).toHaveClass('pt-0');
  expect(places).not.toHaveClass('pt-2');
});
