import { checkTooltipCopy } from '@jovie/copy/tooltip-copy';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BannerViewport } from '@/components/feedback/BannerViewport';
import { banner } from '@/components/feedback/banner-store';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  SidebarDock,
  type SidebarDockProps,
  sidebarDockSeenKey,
} from './SidebarDock';
import { Tooltip } from './Tooltip';

// Cards load through the app's own loader, as they do in the build. See
// SidebarDock.suspense.test.tsx for the frame before a card arrives.
vi.mock('next/dynamic', async () => {
  const appDynamic = await import('next/dist/shared/lib/app-dynamic');
  const loader = appDynamic.default as unknown as { default?: unknown };
  return { default: loader.default ?? loader };
});

const release = {
  id: '2026-10-15',
  title: 'Your latest releases',
  date: '2026-10-15',
  summary: '',
  url: 'https://jov.ie/changelog/2026-10-15',
  highlights: [],
  dogfood: [],
};
const control = (
  overrides: Partial<NonNullable<SidebarDockProps['updateControl']>> = {}
): NonNullable<SidebarDockProps['updateControl']> => ({
  visible: true,
  label: 'Update available',
  urgent: false,
  node: <button type='button'>Slotted control</button>,
  ...overrides,
});
const update = control();
const install = { onInstall: vi.fn(), onDismiss: vi.fn() };
const cards = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-dock-slot]')].map(card =>
    card.getAttribute('data-dock-slot')
  );

beforeEach(() => {
  banner.dismiss();
  localStorage.clear();
  vi.clearAllMocks();
});

describe('SidebarDock', () => {
  it.each(Array.from({ length: 4 }, (_, mask) => mask))(
    'keeps fixed order for combination %i',
    async mask => {
      const { container } = render(
        <SidebarDock
          userId='one'
          updateControl={mask & 2 ? update : undefined}
          release={mask & 1 ? release : null}
        />
      );
      expect(cards(container)).toEqual(
        [
          mask & 2 ? 'update' : null,
          !(mask & 2) && mask & 1 ? 'whats-new' : null,
        ].filter(Boolean)
      );
      await expectNoA11yViolations(container);
    }
  );

  it('puts install last and routes all actions', async () => {
    const { container, rerender } = render(
      <SidebarDock
        userId='one'
        updateControl={update}
        release={release}
        install={install}
      />
    );
    expect(cards(container)).toEqual(['update']);
    await expectNoA11yViolations(container);
    // The update has no dismiss: it leaves only when the updater is done.
    rerender(
      <SidebarDock
        userId='one'
        updateControl={control({ visible: false, label: null, node: null })}
        release={release}
        install={install}
      />
    );
    expect(cards(container)).toEqual(['whats-new']);
    fireEvent.click(
      await screen.findByRole('button', { name: "Dismiss what's new" })
    );
    expect(cards(container)).toEqual(['install']);
    fireEvent.click(await screen.findByRole('button', { name: 'Install' }));
    expect(install.onInstall).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss install' }));
    expect(install.onDismiss).toHaveBeenCalledOnce();
  });

  it('yields install/update/release to a canonical permission notice without discarding them', () => {
    const { container } = render(
      <>
        <BannerViewport />
        <SidebarDock
          userId='one'
          updateControl={update}
          release={release}
          install={install}
        />
      </>
    );
    act(() => {
      banner.warning('Allow notifications', {
        id: 'permission',
        action: { label: 'Review', onClick: vi.fn() },
      });
    });
    expect(cards(container)).toEqual([]);
    expect(screen.getAllByTestId('app-banner')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Review' })).toBeVisible();
    act(() => {
      banner.dismiss('permission');
    });
    expect(cards(container)).toEqual(['update']);
    expect(screen.queryByTestId('app-banner')).toBeNull();
  });

  it('offers the desktop link in the install slot only after higher priority notices', async () => {
    const desktop = { desktopRoute: '/app/chats', onDismiss: vi.fn() };
    const { container, rerender } = render(
      <SidebarDock
        userId='one'
        updateControl={update}
        release={release}
        install={desktop}
      />
    );
    expect(cards(container)).toEqual(['update']);
    rerender(<SidebarDock userId='one' release={release} install={desktop} />);
    expect(cards(container)).toEqual(['whats-new']);
    fireEvent.click(
      await screen.findByRole('button', { name: "Dismiss what's new" })
    );
    const open = await screen.findByRole('link', {
      name: 'Open in desktop app',
    });
    expect(open).toBeVisible();
    expect(cards(container)).toEqual(['install']);
    expect(banner.getActiveBanner()?.title).toBe('Open in desktop app');
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Dismiss desktop app prompt' })
    );
    expect(desktop.onDismiss).toHaveBeenCalledOnce();
  });

  it('persists the release per user and shows a newer release', async () => {
    const { rerender, unmount } = render(
      <SidebarDock userId='one' release={release} />
    );
    fireEvent.click(
      await screen.findByRole('button', { name: "Dismiss what's new" })
    );
    expect(localStorage.getItem(sidebarDockSeenKey('one'))).toBe(release.id);
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<SidebarDock userId='two' release={release} />);
    const link = await screen.findByRole('link');
    expect(link).toHaveAttribute('href', release.url);
    expect(link).toHaveAttribute('target', '_blank');
    rerender(<SidebarDock userId='one' release={release} />);
    expect(screen.queryByRole('link')).toBeNull();
    unmount();
    const next = render(<SidebarDock userId='one' release={release} />);
    expect(screen.queryByRole('link')).toBeNull();
    next.rerender(
      <SidebarDock userId='one' release={{ ...release, id: 'newer' }} />
    );
    fireEvent.click(await screen.findByRole('link'));
    expect(localStorage.getItem(sidebarDockSeenKey('one'))).toBe('newer');
  });

  describe('update control slot', () => {
    it('gives the control a fixed row and no chrome of its own', async () => {
      const { container } = render(
        <SidebarDock userId='one' updateControl={control()} />
      );
      expect(cards(container)).toEqual(['update']);
      const controlButton = await screen.findByRole('button', {
        name: 'Slotted control',
      });
      const card = container.querySelector('[data-dock-card="update"]');
      // The panel's fixed 32px row holds the control while its chunk loads.
      expect(card?.querySelector('[data-dock-update-slot]')).toHaveClass('h-8');
      expect(card?.children).toHaveLength(1);
      // The control is the card's only button: no collapse, no dismiss.
      expect(screen.getAllByRole('button')).toEqual([controlButton]);
      await expectNoA11yViolations(container);
    });

    it('has no card while the control is hidden or absent', () => {
      const { container, rerender } = render(
        <SidebarDock
          userId='one'
          updateControl={control({ visible: false, label: null, node: null })}
        />
      );
      expect(cards(container)).toEqual([]);
      rerender(<SidebarDock userId='one' />);
      expect(cards(container)).toEqual([]);
    });

    it('keeps the card mounted while the control changes state', () => {
      const { container, rerender } = render(
        <SidebarDock userId='one' updateControl={control()} />
      );
      const card = container.querySelector('[data-dock-card="update"]');
      rerender(
        <SidebarDock
          userId='one'
          updateControl={control({ label: 'Update failed', urgent: true })}
        />
      );
      expect(container.querySelector('[data-dock-card="update"]')).toBe(card);
    });

    it('lets a failed update outrank a permission notice', () => {
      banner.show({ id: 'permission', title: 'Permission', priority: 900 });
      const { container, rerender } = render(
        <SidebarDock userId='one' updateControl={control()} />
      );
      expect(cards(container)).toEqual([]);
      rerender(
        <SidebarDock
          userId='one'
          updateControl={control({ label: 'Update failed', urgent: true })}
        />
      );
      expect(cards(container)).toEqual(['update']);
    });

    it('names the collapsed rail badge from the control', () => {
      render(
        <SidebarDock
          userId='one'
          collapsed
          updateControl={control({ label: 'Restart to update' })}
        >
          {status => (
            <button type='button' aria-label={status?.label}>
              {status?.badges}
            </button>
          )}
        </SidebarDock>
      );
      expect(screen.getByRole('button')).toHaveAccessibleName(
        'Restart to update'
      );
    });
  });

  it('keeps long release titles reachable', async () => {
    const title =
      'Release pages now show every streaming service, presave countdowns and per-territory analytics';
    const { container } = render(
      <SidebarDock userId='one' release={{ ...release, title }} />
    );
    expect(cards(container)).toEqual(['whats-new']);
    expect(await screen.findByText(title)).toHaveClass('line-clamp-2');
    await expectNoA11yViolations(container);
  });

  it('keeps the update control reachable in a right-to-left sidebar', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <SidebarDock userId='one' updateControl={update} />
      </div>
    );
    expect(
      await screen.findByRole('button', { name: 'Slotted control' })
    ).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('collapses cards to named user-button badges', () => {
    const { container, rerender } = render(
      <SidebarDock
        userId='one'
        collapsed
        updateControl={update}
        release={release}
        install={install}
      >
        {status => (
          <button type='button' aria-label={status?.label}>
            {status?.badges}
          </button>
        )}
      </SidebarDock>
    );
    expect(cards(container)).toEqual([]);
    expect(
      [...container.querySelectorAll('[data-dock-badge]')].map(node =>
        node.getAttribute('data-dock-badge')
      )
    ).toEqual(['update', 'whats-new', 'install']);
    expect(screen.getByRole('button')).toHaveAccessibleName(
      "Update available · What's new: Your latest releases · Install Jovie"
    );
    rerender(
      <SidebarDock userId='one' collapsed>
        {status => <button type='button'>{status?.badges}</button>}
      </SidebarDock>
    );
    expect(container.querySelector('[data-dock-badges]')).toBeNull();
  });

  // Founder report: the sidebar opened, the status tooltip armed, the sidebar
  // collapsed, and the tooltip stayed up with no pointer on it. UserButton
  // wires the dock status exactly like this harness.
  describe('status tooltip across collapse', () => {
    const qrNote =
      'Profile QR codes are now drawn right on your device. Visiting a profile no longer reaches an outside service to render them, so pages load with zero third-party requests, keeping the promise we publish on our comparison page.';
    const Dock = ({ collapsed }: { readonly collapsed: boolean }) => (
      <SidebarDock
        userId='one'
        collapsed={collapsed}
        release={{ ...release, title: qrNote }}
      >
        {status => (
          <Tooltip
            label={status?.label ?? 'Open user menu'}
            side='right'
            open={status ? undefined : false}
          >
            <button type='button'>Account</button>
          </Tooltip>
        )}
      </SidebarDock>
    );
    const tooltip = () => screen.queryByRole('tooltip');
    const settle = () => act(async () => {});

    it('never leaves the tooltip up after the sidebar collapses', async () => {
      const { rerender } = render(<Dock collapsed={false} />);
      const trigger = screen.getByRole('button', { name: 'Account' });

      // Sidebar open: hover arms the tooltip, then the pointer leaves.
      fireEvent.focus(trigger);
      await settle();
      expect(tooltip()).not.toBeInTheDocument();
      fireEvent.blur(trigger);
      await settle();

      rerender(<Dock collapsed />);
      await settle();
      expect(tooltip()).not.toBeInTheDocument();
    });

    it('closes when collapsed flips, even with focus still on the trigger', async () => {
      const { rerender } = render(<Dock collapsed />);
      const trigger = screen.getByRole('button', { name: 'Account' });
      fireEvent.focus(trigger);
      expect(await screen.findByRole('tooltip')).toBeInTheDocument();

      rerender(<Dock collapsed={false} />);
      await settle();
      expect(tooltip()).not.toBeInTheDocument();
      rerender(<Dock collapsed />);
      await settle();
      expect(tooltip()).not.toBeInTheDocument();

      // Fresh intent still works.
      fireEvent.blur(trigger);
      fireEvent.focus(trigger);
      expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    });

    it('shows a short title, not the changelog paragraph', async () => {
      render(<Dock collapsed />);
      fireEvent.focus(screen.getByRole('button', { name: 'Account' }));
      const label = "What's new: Profile QR codes are now drawn…";
      expect(await screen.findByRole('tooltip')).toHaveTextContent(label);
      expect(checkTooltipCopy(label)).toEqual([]);
    });
  });

  it('returns keyboard focus after dismissing a card', async () => {
    render(
      <div>
        <SidebarDock userId='one' release={release} />
        <button type='button' data-slot='common-dropdown-trigger'>
          Account
        </button>
      </div>
    );
    const dismiss = screen.getByRole('button', { name: "Dismiss what's new" });
    dismiss.focus();
    fireEvent.click(dismiss);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Account' })).toHaveFocus()
    );
  });

  it('dismisses in memory when browser storage is unavailable', async () => {
    const get = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    const set = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    render(<SidebarDock userId='one' release={release} />);
    fireEvent.click(
      await screen.findByRole('button', { name: "Dismiss what's new" })
    );
    expect(screen.queryByRole('link')).toBeNull();
    get.mockRestore();
    set.mockRestore();
  });
  it('measures card positions only when the card stack changes', () => {
    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    const { rerender } = render(<SidebarDock userId='one' release={release} />);
    const mounted = measure.mock.calls.length;
    expect(mounted).toBeGreaterThan(0);
    rerender(<SidebarDock userId='one' release={{ ...release }} />);
    expect(measure.mock.calls.length).toBe(mounted);
    rerender(
      <SidebarDock userId='one' release={release} updateControl={update} />
    );
    expect(measure.mock.calls.length).toBeGreaterThan(mounted);
    measure.mockRestore();
  });

  it('reports the icon-rail status once per label change', () => {
    const onStatusChange = vi.fn();
    const props = { userId: 'one', collapsed: true, updateControl: update };
    const { rerender } = render(
      <SidebarDock {...props} onStatusChange={onStatusChange} />
    );
    rerender(<SidebarDock {...props} onStatusChange={onStatusChange} />);
    expect(onStatusChange).toHaveBeenCalledTimes(1);
    expect(onStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Update available' })
    );
  });
});

it('uses one dock slot as updater eligibility changes', async () => {
  const { container, rerender } = render(
    <SidebarDock userId='one' release={release} updateControl={update} />
  );
  const slot = container.querySelector('[data-sidebar-dock]');
  expect(cards(container)).toEqual(['update']);
  rerender(<SidebarDock userId='one' release={release} />);
  await screen.findByRole('link', { name: /Read update/ });
  expect(cards(container)).toEqual(['whats-new']);
  expect(container.querySelector('[data-sidebar-dock]')).toBe(slot);
});

it('suppresses the notice and card together when a route disables the slot', () => {
  const { container } = render(
    <SidebarDock userId='one' enabled={false} updateControl={update} />
  );
  expect(container.querySelector('[data-sidebar-dock]')).toBeNull();
  expect(banner.getActiveBanner()).toBeNull();
});
