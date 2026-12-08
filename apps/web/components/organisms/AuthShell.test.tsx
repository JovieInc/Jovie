import { TooltipProvider } from '@jovie/ui';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { AppShellSection } from '@/types/app-shell';
import type { DashboardBreadcrumbItem } from '@/types/dashboard';
import { AuthShell } from './AuthShell';
import { useOPresence } from './o-presence/OPresenceProvider';
import { PageComposerHost } from './o-presence/PageComposerHost';

const mocks = vi.hoisted(() => ({
  headerRenders: 0,
  togglePreviewPanel: () => {},
  audioAction: vi.fn(),
  framePlaceholder: false,
}));

vi.mock('@/hooks/useBreakpoint', () => ({
  useBreakpointDown: () => false,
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
    mobileBottomNav,
    audioPlayer,
    placeholder,
  }: {
    sidebar: ReactNode;
    header?: ReactNode;
    main: ReactNode;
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
        {mobileBottomNav}
        {audioPlayer}
      </div>
    );
  },
}));
vi.mock('@/components/organisms/UnifiedSidebar', () => ({
  UnifiedSidebar: ({ section }: { section: string }) => (
    <nav aria-label='Sidebar' data-section={section}>
      Sidebar
    </nav>
  ),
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
vi.mock('@/contexts/RightPanelContext', () => ({
  useRightPanel: () => null,
}));
vi.mock('./OperatorMobileNavigation', () => ({
  OperatorMobileNavigation: () => (
    <nav aria-label='OV Mobile Navigation'>OV</nav>
  ),
}));
vi.mock('@/features/dashboard/organisms/DashboardMobileTabs', () => ({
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
  children = <p>Customer shell content</p>,
}: {
  readonly section?: AppShellSection;
  readonly breadcrumbs?: DashboardBreadcrumbItem[];
  readonly sidebarDefaultOpen?: boolean;
  readonly onSidebarOpenChange?: (open: boolean) => void;
  readonly framePlaceholder?: boolean;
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
          showMobileTabs
        >
          {children}
        </AuthShell>
      </HeaderActionsProvider>
    </TooltipProvider>
  );
}

describe('AuthShell', () => {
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

  it('drops the top header in settings and swaps in operator navigation', async () => {
    const { container, rerender } = render(<Shell section='settings' />);
    expect(screen.queryByRole('banner')).toBeNull();
    await expectNoA11yViolations(container);

    rerender(<Shell section='ov' />);
    expect(
      screen.getByRole('navigation', { name: 'OV Mobile Navigation' })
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
