import { TooltipProvider } from '@jovie/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSidebar } from '@/components/organisms/sidebar';
import { APP_ROUTES } from '@/constants/routes';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { AppShellSection } from '@/types/app-shell';
import type { DashboardBreadcrumbItem } from '@/types/dashboard';
import { AuthShell } from './AuthShell';
import { useOPresence } from './o-presence/OPresenceProvider';
import { PageComposerHost } from './o-presence/PageComposerHost';

const mocks = vi.hoisted(() => ({
  pathname: '/',
  headerRenders: 0,
  togglePreviewPanel: () => {},
  audioAction: vi.fn(),
  framePlaceholder: false,
  isMobile: false,
}));

vi.mock('@/lib/queries', () => ({
  useBillingStatusQuery: () => ({ data: { cardFailed: true } }),
  usePortalMutation: () => ({}),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => mocks.pathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/hooks/useBreakpoint', () => ({
  useBreakpointDown: () => mocks.isMobile,
}));
vi.mock('@/lib/desktop/electron-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-runtime')>()),
  useIsElectronRuntime: () => false,
}));
vi.mock('./AppShellFrame', () => ({
  AppShellFrame: ({
    sidebar,
    header,
    main,
    rightPanel,
    mobileBottomNav,
    audioPlayer,
    placeholder,
  }: {
    sidebar: ReactNode;
    header?: ReactNode;
    main: ReactNode;
    rightPanel?: ReactNode;
    mobileBottomNav?: ReactNode;
    audioPlayer?: ReactNode;
    placeholder?: boolean;
  }) => {
    mocks.framePlaceholder = placeholder ?? false;
    return (
      <div data-testid='auth-shell-frame'>
        {sidebar}
        {header}
        <main>{main}</main>
        {rightPanel}
        {mobileBottomNav}
        {audioPlayer}
      </div>
    );
  },
}));
vi.mock('@/components/organisms/UnifiedSidebar', () => ({
  UnifiedSidebar: ({ section }: { section: string }) => {
    const { isMobile, openMobile } = useSidebar();
    if (isMobile) {
      return openMobile
        ? createPortal(
            <div id='shell-left-rail' role='dialog' aria-label='Sidebar' />,
            document.body
          )
        : null;
    }
    return (
      <nav aria-label='Sidebar' data-section={section}>
        Sidebar
      </nav>
    );
  },
}));
vi.mock('@/features/dashboard/organisms/DashboardHeader', () => ({
  DashboardHeader: ({
    breadcrumbs,
    sidebarTrigger,
    searchSurface,
  }: {
    breadcrumbs: DashboardBreadcrumbItem[];
    sidebarTrigger?: ReactNode;
    searchSurface?: ReactNode;
  }) => {
    mocks.headerRenders += 1;
    return (
      <header>
        {sidebarTrigger}
        {searchSurface ? (
          <button type='button' data-testid='header-search-field'>
            Search
          </button>
        ) : null}
        <nav aria-label='Breadcrumb'>
          {breadcrumbs.map(crumb => (
            <span key={crumb.label}>{crumb.label}</span>
          ))}
        </nav>
      </header>
    );
  },
}));
vi.mock('@/app/app/(shell)/dashboard/PreviewPanelContext', () => ({
  usePreviewPanelState: () => ({ toggle: mocks.togglePreviewPanel }),
}));
vi.mock('@/components/features/chat/Composer', () => ({
  useComposerFocus: () => ({ isComposerFocused: false }),
}));
vi.mock('./PersistentAudioBar', () => ({
  PersistentAudioBar: () => (
    <button type='button' onClick={mocks.audioAction}>
      Audio playback toggle
    </button>
  ),
}));
vi.mock('@/components/shell/RuntimeUpdateProvider', () => ({
  RuntimeUpdateProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./OperatorMobileNavigation', () => ({
  OperatorMobileNavigation: () => (
    <nav aria-label='OV Mobile Navigation'>OV</nav>
  ),
}));
vi.mock('@/features/dashboard/dashboard-nav/DashboardMobileTabs', () => ({
  DashboardMobileTabs: () => <nav aria-label='Dashboard Tabs'>Tabs</nav>,
}));
vi.mock('@/features/dashboard/organisms/MobileProfileDrawer', () => ({
  MobileProfileDrawer: () => null,
}));

function Shell({
  section = 'dashboard',
  breadcrumbs = [{ label: 'Releases' }],
  sidebarDefaultOpen = true,
  onSidebarOpenChange,
  framePlaceholder,
  enableMobileSwipe,
  children = <p>Customer shell content</p>,
}: {
  readonly section?: AppShellSection;
  readonly breadcrumbs?: DashboardBreadcrumbItem[];
  readonly sidebarDefaultOpen?: boolean;
  readonly onSidebarOpenChange?: (open: boolean) => void;
  readonly framePlaceholder?: boolean;
  readonly enableMobileSwipe?: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <TooltipProvider>
      <HeaderActionsProvider>
        <AuthShell
          section={section}
          breadcrumbs={breadcrumbs}
          sidebarDefaultOpen={sidebarDefaultOpen}
          onSidebarOpenChange={onSidebarOpenChange}
          framePlaceholder={framePlaceholder}
          enableMobileSwipe={enableMobileSwipe}
          showMobileTabs
        >
          {children}
        </AuthShell>
      </HeaderActionsProvider>
    </TooltipProvider>
  );
}

describe('AuthShell', () => {
  it('keeps the failed payment in the plan row on Billing', () => {
    mocks.pathname = '/app/library';
    const view = render(<Shell />);
    expect(screen.getByText('Your card didn’t go through')).toBeVisible();
    mocks.pathname = APP_ROUTES.SETTINGS_BILLING;
    view.rerender(<Shell />);
    expect(screen.queryByText('Update Card')).toBeNull();
  });
  afterEach(() => {
    mocks.pathname = '/';
  });

  it('starts on main and opens and closes each mobile pane by swipe', () => {
    mocks.isMobile = true;
    try {
      render(
        <Shell enableMobileSwipe>
          <p>Customer shell content</p>
          <div data-shell-swipe-exclude=''>Swipeable row</div>
        </Shell>
      );
      const main = screen.getByText('Customer shell content');
      const sidebar = () => screen.queryByRole('dialog', { name: 'Sidebar' });
      const rail = () => screen.queryByRole('dialog', { name: 'Context' });
      const at = (clientX: number, clientY = 150) => ({
        identifier: 1,
        clientX,
        clientY,
      });
      const swipe = (target: HTMLElement, startX: number, endX: number) => {
        fireEvent.touchStart(target, { touches: [at(startX)] });
        fireEvent.touchEnd(target, {
          touches: [],
          changedTouches: [at(endX)],
        });
      };

      expect(main).toBeVisible();
      expect(sidebar()).toBeNull();
      expect(rail()).toBeNull();

      swipe(screen.getByText('Swipeable row'), 100, 225);
      expect(sidebar()).toBeNull();

      swipe(main, 100, 225);
      expect(sidebar()).toBeVisible();
      swipe(screen.getByRole('dialog', { name: 'Sidebar' }), 225, 100);
      expect(sidebar()).toBeNull();

      swipe(main, 225, 100);
      expect(rail()).toBeVisible();
      swipe(screen.getByRole('dialog', { name: 'Context' }), 100, 225);
      expect(rail()).toBeNull();
      expect(main).toBeVisible();

      fireEvent.touchStart(main, { touches: [at(100)] });
      fireEvent.touchMove(main, { touches: [at(104, 180)] });
      fireEvent.touchEnd(main, { touches: [], changedTouches: [at(220, 180)] });
      expect(sidebar()).toBeNull();

      fireEvent.touchStart(main, { touches: [at(225)] });
      fireEvent.touchCancel(main);
      fireEvent.touchEnd(main, { touches: [], changedTouches: [at(100)] });
      expect(rail()).toBeNull();
    } finally {
      mocks.isMobile = false;
    }
  });

  it('puts the one search field in the shared top bar for customer and Ovie shells', async () => {
    const { unmount } = render(<Shell />);
    expect(
      await screen.findByTestId('header-search-field')
    ).toBeInTheDocument();
    unmount();
    cleanup();
    render(<Shell section='ov' />);
    expect(
      await screen.findByTestId('header-search-field')
    ).toBeInTheDocument();
    unmount();
    cleanup();
    render(<Shell section='admin' />);
    expect(screen.queryByTestId('header-search-field')).toBeNull();
  });

  it('keeps the live frame landmark off the streamed fallback and on the real shell (JOV-14936)', () => {
    const fallback = render(<Shell framePlaceholder />);
    expect(mocks.framePlaceholder).toBe(true);
    fallback.unmount();

    render(<Shell />);
    expect(mocks.framePlaceholder).toBe(false);
  });

  it('retains the loaded audio controls and focus through route updates', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Shell />);
    const transport = await screen.findByRole('button', {
      name: 'Audio playback toggle',
    });
    await user.click(transport);
    expect(transport).toHaveFocus();
    const actions = mocks.audioAction.mock.calls.length;

    rerender(<Shell breadcrumbs={[{ label: 'Tasks' }]} />);
    expect(screen.getByRole('button', { name: 'Audio playback toggle' })).toBe(
      transport
    );
    expect(transport).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(mocks.audioAction).toHaveBeenCalledTimes(actions + 1);
  });

  it('mounts exactly one audio bar through the shared lazy wrapper', async () => {
    render(<Shell />);
    expect(
      await screen.findAllByRole('button', { name: 'Audio playback toggle' })
    ).toHaveLength(1);
  });

  it('can reopen hidden navigation in Settings without a dashboard header', () => {
    render(<Shell section='settings' sidebarDefaultOpen={false} />);
    expect(screen.getByRole('button', { expanded: false })).toBeVisible();
  });

  it('pins a collapsed sidebar from the header toggle and reports the change', async () => {
    const user = userEvent.setup();
    const onSidebarOpenChange = vi.fn();
    const { container } = render(
      <Shell
        sidebarDefaultOpen={false}
        onSidebarOpenChange={onSidebarOpenChange}
      />
    );

    const toggle = screen.getByRole('button', { expanded: false });
    await user.click(toggle);

    expect(onSidebarOpenChange).toHaveBeenCalledWith(true);
    // Once pinned, the rail owns its toggle and the header trigger leaves.
    expect(toggle).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('reuses the header when only the route content re-renders', () => {
    const breadcrumbs = [{ label: 'Releases' }];
    const { rerender } = render(
      <Shell breadcrumbs={breadcrumbs}>
        <p>First render</p>
      </Shell>
    );
    const rendersAfterMount = mocks.headerRenders;

    // A route render (or a sidebar hover peek) re-renders the shell; a
    // rebuilt header element would re-render the whole header each time.
    rerender(
      <Shell breadcrumbs={breadcrumbs}>
        <p>Second render</p>
      </Shell>
    );

    expect(screen.getByText('Second render')).toBeInTheDocument();
    expect(mocks.headerRenders).toBe(rendersAfterMount);
  });

  it('renders the customer header, content and mobile tabs', async () => {
    const { container } = render(<Shell />);

    expect(screen.getByRole('navigation', { name: 'Sidebar' })).toHaveAttribute(
      'data-section',
      'dashboard'
    );
    expect(screen.getByText('Releases')).toBeInTheDocument();
    expect(screen.getByText('Customer shell content')).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: 'Dashboard Tabs' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps phone tabs on Settings pages without the Account back link', () => {
    mocks.pathname = APP_ROUTES.SETTINGS_USAGE;
    render(<Shell section='settings' />);
    expect(
      screen.getByRole('navigation', { name: 'Dashboard Tabs' })
    ).toBeInTheDocument();
  });

  it('drops the top header in settings and swaps in operator navigation', async () => {
    mocks.pathname = APP_ROUTES.SETTINGS_ACCOUNT;
    const { container, rerender } = render(<Shell section='settings' />);
    expect(screen.queryByRole('banner')).toBeNull();
    expect(
      screen.queryByRole('navigation', { name: 'Dashboard Tabs' })
    ).toBeNull();
    await expectNoA11yViolations(container);

    rerender(<Shell section='ov' />);
    expect(
      await screen.findByRole('navigation', { name: 'OV Mobile Navigation' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Dashboard Tabs' })
    ).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('has no axe violations with long breadcrumbs in a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <Shell
          breadcrumbs={[
            { label: 'الإصدارات' },
            {
              label:
                'عنوان ألبوم طويل جدا يستمر إلى ما بعد عرض الشريط (إصدار الذكرى الموسع)',
            },
          ]}
        >
          <p>محتوى الصفحة</p>
        </Shell>
      </div>
    );
    expect(screen.getByText('محتوى الصفحة')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

describe('AuthShell O presence store', () => {
  it('mounts one O store above the page, so a page composer reaches it', () => {
    function Probe() {
      return <output data-testid='o-state'>{useOPresence().state.id}</output>;
    }
    const children = (
      <>
        <Probe />
        <PageComposerHost>
          <textarea aria-label='Page composer' />
        </PageComposerHost>
      </>
    );
    render(<Shell>{children}</Shell>);
    expect(screen.getByTestId('o-state')).toHaveTextContent('S3');
  });
});
