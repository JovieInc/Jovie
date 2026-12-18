import { render, screen } from '@testing-library/react';
import { isValidElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  mocks,
  ovieState,
  resetDashboardShellMocks,
} from '@/tests/fixtures/dashboard-shell-content';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DashboardShellContent } from './DashboardShellContent';
import {
  dashboardData,
  essentialReady,
  shell,
} from './DashboardShellContent.test-helpers';

describe('DashboardShellContent warm navigation boundary', () => {
  beforeEach(() => resetDashboardShellMocks(dashboardData));

  it('keeps shell streaming on an inner Suspense fallback during client navigation (MDF-004)', () => {
    mocks.essential.mockReturnValue(true);
    mocks.shellDashboard.mockReturnValue(new Promise(() => {}));
    const tree = DashboardShellContent({
      userId: 'user-1',
      pathname: APP_ROUTES.DASHBOARD,
      mode: 'customer',
      sidebarDefaultOpen: true,
      children: <div>Inbox main</div>,
    });
    expect(
      isValidElement(tree) &&
        (tree as { type?: unknown }).type === Symbol.for('react.suspense')
    ).toBe(true);
    if (!isValidElement<{ fallback: ReactNode }>(tree)) {
      throw new Error('Expected the inner shell streaming boundary');
    }
    expect(JSON.stringify(tree.props.fallback)).toContain('Inbox main');
    expect(JSON.stringify(tree.props.fallback)).toContain(
      '"framePlaceholder":true'
    );
    render(tree.props.fallback);
    expect(screen.getByText('Inbox main')).toBeInTheDocument();
  });
});

/** ViewTransition shell wrap (JOV-14244). */
describe('DashboardShellContent privacy decision', () => {
  afterEach(() => vi.clearAllMocks());
  beforeEach(() => resetDashboardShellMocks(dashboardData));

  it('paints essential-shell children from the placeholder before workspace data settles (JOV-14776)', async () => {
    mocks.essential.mockReturnValue(true);
    mocks.shellDashboard.mockReturnValue(new Promise(() => {}));
    const tree = await shell(
      'customer',
      <div>Contacts page</div>,
      '/app/contacts'
    );
    // Outer shell returns after ban with a Suspense fallback that already
    // includes the route main — do not RTL-render the async Ready child.
    expect(tree).toMatchObject({
      props: {
        fallback: expect.anything(),
      },
    });
    expect(
      typeof tree === 'object' &&
        tree !== null &&
        '$$typeof' in tree &&
        (tree as { type?: unknown }).type === Symbol.for('react.suspense')
    ).toBe(true);
    expect(JSON.stringify(tree)).toContain('Contacts page');
    // The streamed fallback still mounts while the resolved shell streams in,
    // so it must not carry the live frame landmark — two frames collide and
    // Playwright's strict shell locator aborts (JOV-14936).
    expect(JSON.stringify(tree)).not.toContain('data-app-shell-frame');
    expect(JSON.stringify(tree)).not.toContain('"id":"main-content"');
    // This boundary is mocked here. AuthShell and AppShellFrame tests prove
    // that the forwarded flag removes both live attributes in the DOM.
    expect(JSON.stringify(tree)).toContain('"framePlaceholder":true');
    expect(mocks.shellDashboard).toHaveBeenCalledOnce();

    if (!isValidElement<{ fallback: ReactNode }>(tree)) {
      throw new Error('Expected the streaming shell fallback');
    }
    render(tree.props.fallback);
    expect(screen.getByText('Contacts page')).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('EssentialShellReady shows an error when workspace data stalls past the timeout', async () => {
    vi.useFakeTimers();
    try {
      const { withTimeout } = await import('@/lib/resilience/primitives');
      mocks.shellDashboard.mockReturnValue(new Promise(() => {}));
      const workspacePromise = withTimeout(
        Promise.all([mocks.shellDashboard('user-1'), Promise.resolve({})]),
        { timeoutMs: 10_000, context: 'App shell workspace data' }
      );
      let result: React.ReactNode;
      const pending = essentialReady(
        workspacePromise as never,
        <div>Contacts page</div>
      ).then(tree => {
        result = tree;
      });
      await vi.advanceTimersByTimeAsync(10_001);
      expect(result).toBeDefined();
      await pending;
      render(result);

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Failed to load your workspace. Please refresh the page.'
      );
      expect(screen.queryByText('Contacts page')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows an error instead of holding a full-data route behind the shell skeleton when dashboard stalls', async () => {
    vi.useFakeTimers();
    try {
      mocks.essential.mockReturnValue(false);
      mocks.dashboard.mockReturnValue(new Promise(() => {}));
      let result: React.ReactNode;
      const pending = shell(
        'customer',
        <div>Contacts page</div>,
        '/app/contacts'
      ).then(tree => {
        result = tree;
      });
      await vi.advanceTimersByTimeAsync(10_001);
      expect(result).toBeDefined();
      await pending;
      render(result);

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Failed to load your workspace. Please refresh the page.'
      );
      expect(screen.queryByText('Contacts page')).not.toBeInTheDocument();
      expect(mocks.dashboard).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves a dashboard authentication redirect from EssentialShellReady', async () => {
    const redirect = Object.assign(new Error('redirect'), {
      digest: 'NEXT_REDIRECT;replace;/signin;307;',
    });
    await expect(
      essentialReady(Promise.reject(redirect), <div>Contacts page</div>)
    ).rejects.toBe(redirect);
  });

  it('does not invoke dashboard data or serialize child pages while Ovie is locked', async () => {
    ovieState(true, true);
    const tree = await shell('ov', <div>Private route child</div>);

    render(tree);
    expect(screen.getByText('Unlock Ovie')).toBeInTheDocument();
    expect(screen.queryByText('Private route child')).not.toBeInTheDocument();
    expect(
      document.querySelector('[data-initially-locked="true"]')
    ).toHaveAttribute('data-has-children', 'false');
    expect(
      document.querySelector('[data-initially-locked="true"]')
    ).toHaveAttribute('data-has-chrome', 'false');
    expect(mocks.dehydrated).not.toHaveBeenCalled();
    expect(mocks.shellDashboard).not.toHaveBeenCalled();
    expect(mocks.dashboard).not.toHaveBeenCalled();
    expect(mocks.flags).not.toHaveBeenCalled();
  });

  it('keeps disabled Ovie privacy usable without consulting the legacy step-up state', async () => {
    mocks.essential.mockReturnValue(false);
    ovieState(false, false);
    mocks.dashboard.mockResolvedValue(dashboardData);
    const tree = await shell('ov', <div>Ovie dashboard</div>);

    render(tree);
    expect(screen.getByText('Ovie dashboard')).toBeInTheDocument();
    expect(mocks.dashboard).toHaveBeenCalledOnce();
    expect(mocks.dehydrated).toHaveBeenCalledOnce();
  });

  it('never queries Ovie privacy for the ordinary Jovie shell', async () => {
    mocks.shellDashboard.mockResolvedValue(dashboardData);
    const tree = await shell('customer', <div>Jovie dashboard</div>);

    render(tree);
    expect(screen.getByText('Jovie dashboard')).toBeInTheDocument();
    expect(mocks.privacyState).not.toHaveBeenCalled();
    expect(mocks.getFreshAuth).not.toHaveBeenCalled();
  });

  it('renders the workspace error state accessibly when the shell read fails', async () => {
    const { container } = render(
      await essentialReady(
        Promise.reject(new Error('DAL unavailable')),
        <div>Contacts page</div>
      )
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Failed to load your workspace. Please refresh the page.'
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(mocks.captureError).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
  });

  it('shows a banned account only the unavailable page, axe-clean', async () => {
    mocks.banned = true;
    const { container } = render(
      await shell('customer', <div>Private route child</div>)
    );

    expect(
      screen.getByRole('heading', { name: 'Unavailable' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Private route child')).not.toBeInTheDocument();
    expect(mocks.banStatus).toHaveBeenCalledWith('user-1');
    expect(mocks.dehydrated).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('starts the workspace read while the ban check is still pending', async () => {
    let resolveBan: (status: { isBanned: boolean }) => void = () => {};
    mocks.banStatus.mockReturnValue(
      new Promise<{ isBanned: boolean }>(resolve => {
        resolveBan = resolve;
      })
    );
    let tree: React.ReactNode;
    const pending = shell('customer', <div>Jovie dashboard</div>).then(
      result => {
        tree = result;
      }
    );

    await vi.waitFor(() => {
      expect(mocks.shellDashboard).toHaveBeenCalledOnce();
      expect(mocks.flags).toHaveBeenCalledOnce();
    });
    // Workspace data has resolved, but nothing renders without a ban verdict.
    await Promise.resolve();
    expect(tree).toBeUndefined();

    resolveBan({ isBanned: false });
    await pending;
    render(tree);
    expect(screen.getByText('Jovie dashboard')).toBeInTheDocument();
  });

  it('blocks a banned account even when workspace data resolved first', async () => {
    let resolveBan: (status: { isBanned: boolean }) => void = () => {};
    mocks.banStatus.mockReturnValue(
      new Promise<{ isBanned: boolean }>(resolve => {
        resolveBan = resolve;
      })
    );
    const pending = shell('customer', <div>Private route child</div>);
    await vi.waitFor(() => expect(mocks.shellDashboard).toHaveBeenCalledOnce());
    await mocks.shellDashboard.mock.results[0]?.value;

    resolveBan({ isBanned: true });
    render(await pending);

    expect(
      screen.getByRole('heading', { name: 'Unavailable' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Private route child')).not.toBeInTheDocument();
    expect(mocks.dehydrated).not.toHaveBeenCalled();
  });

  it.each([
    [
      'redirects',
      Object.assign(new Error('redirect'), {
        digest: 'NEXT_REDIRECT;replace;/start;307;',
      }),
    ],
    ['fails', new Error('DAL unavailable')],
  ])(
    'keeps a banned account on the unavailable page when the workspace read %s',
    async (_label, failure) => {
      mocks.banned = true;
      mocks.shellDashboard.mockRejectedValue(failure);

      render(await shell('customer', <div>Private route child</div>));

      expect(
        screen.getByRole('heading', { name: 'Unavailable' })
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(mocks.captureError).not.toHaveBeenCalled();
    }
  );

  it('renders nothing when the ban check itself fails', async () => {
    const failure = new Error('ban check unavailable');
    mocks.banStatus.mockRejectedValue(failure);

    await expect(
      shell('customer', <div>Private route child</div>)
    ).rejects.toBe(failure);
    expect(mocks.dehydrated).not.toHaveBeenCalled();
  });

  it('blocks a banned Ovie account without rendering the workspace', async () => {
    mocks.banned = true;
    mocks.essential.mockReturnValue(false);
    ovieState(false, false);

    render(await shell('ov', <div>Private Ovie dashboard</div>));

    expect(
      screen.getByRole('heading', { name: 'Unavailable' })
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Private Ovie dashboard')
    ).not.toBeInTheDocument();
  });

  it.each([
    ['unlocked Jovie shell', 'customer', false],
    ['locked Ovie shell', 'ov', true],
  ] as const)('keeps the %s axe-clean', async (_label, mode, locked) => {
    if (mode === 'ov') ovieState(true, locked);
    const { container } = render(await shell(mode, <main>Route content</main>));

    expect(
      screen.queryByText(locked ? 'Route content' : 'Unlock Ovie')
    ).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
