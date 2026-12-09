import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSetHeaderActions } from '@/contexts/HeaderActionsContext';
import { SIDEBAR_PERSIST_DEBOUNCE_MS } from '@/hooks/useSidebarPreferencePersist';
import * as appShellPrimaryFocus from '@/lib/app-shell/useAppShellPrimaryFocus';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AuthShellWrapper, usePendingShell } from './AuthShellWrapper';

const { routeConfig, captureError } = vi.hoisted(() => ({
  routeConfig: {
    section: 'dashboard',
    isDemoRoute: false,
    isSetupShellRoute: false,
    breadcrumbs: [] as { label: string }[],
  },
  captureError: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/releases',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('@/hooks/useAuthRouteConfig', () => ({
  useAuthRouteConfig: () => ({
    section: routeConfig.section,
    breadcrumbs: routeConfig.breadcrumbs,
    showMobileTabs: false,
    isTableRoute: false,
    isChatRoute: false,
    isDemoRoute: routeConfig.isDemoRoute,
    isProfileSettings: false,
    isSetupShellRoute: routeConfig.isSetupShellRoute,
  }),
}));
vi.mock('@/hooks/useGlobalShortcutActions', () => ({
  useGlobalShortcutActions: vi.fn(),
}));
vi.mock('@/hooks/RightRailKeyboardHandler', () => ({
  RightRailKeyboardHandler: () => null,
}));
vi.mock('@/app/app/(shell)/dashboard/PreviewPanelContext', () => ({
  PreviewPanelProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/features/chat/Composer', () => ({
  ComposerFocusProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/contexts/RightPanelContext', () => ({
  RightPanelProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/shell/ArtistProfileRailToggle', () => ({
  ArtistProfileRailToggle: () => null,
}));
vi.mock('@/lib/sentry/init', () => ({
  getSentryMode: () => 'disabled',
  isSentryInitialized: () => false,
}));
vi.mock('@/lib/errors/capture', async importOriginal => ({
  ...(await importOriginal<object>()),
  captureErrorInSentry: captureError,
}));
vi.mock('./AuthShell', () => ({
  AuthShell: ({
    breadcrumbs,
    headerAction,
    onSidebarOpenChange,
    framePlaceholder,
    enableMobileSwipe,
    hideHeaderSearch,
    children,
  }: {
    breadcrumbs: { label: string }[];
    headerAction?: ReactNode;
    onSidebarOpenChange?: (open: boolean) => void;
    framePlaceholder?: boolean;
    enableMobileSwipe?: boolean;
    hideHeaderSearch?: boolean;
    children: ReactNode;
  }) => (
    <>
      <header>
        <nav aria-label='Breadcrumb'>
          {breadcrumbs.map(crumb => (
            <span key={crumb.label}>{crumb.label}</span>
          ))}
        </nav>
        <button type='button' onClick={() => onSidebarOpenChange?.(false)}>
          Collapse sidebar
        </button>
        {headerAction}
      </header>
      <main
        data-frame-placeholder={String(framePlaceholder)}
        data-mobile-swipe={String(enableMobileSwipe)}
        data-hide-header-search={String(Boolean(hideHeaderSearch))}
      >
        {children}
      </main>
    </>
  ),
}));

function OpenReleasesShell() {
  const { showPendingShell } = usePendingShell();
  return (
    <button type='button' onClick={() => showPendingShell('releases')}>
      Open Releases
    </button>
  );
}

function ThrowingAction(): ReactNode {
  throw new Error('header action failed');
}

function RegisterThrowingAction() {
  const { setHeaderActions } = useSetHeaderActions();
  useEffect(() => {
    setHeaderActions(<ThrowingAction />);
  }, [setHeaderActions]);
  return <p>Route content</p>;
}

/** Press the collapse control, then let the debounced persist fire. */
async function collapseSidebarAndSettle(presses = 1) {
  vi.useFakeTimers();
  try {
    const collapse = screen.getByRole('button', { name: 'Collapse sidebar' });
    for (let press = 0; press < presses; press += 1) fireEvent.click(collapse);
    // The write is debounced: nothing is sent while the burst is in flight.
    await act(() =>
      vi.advanceTimersByTimeAsync(SIDEBAR_PERSIST_DEBOUNCE_MS - 1)
    );
    expect(vi.getTimerCount()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
  } finally {
    vi.useRealTimers();
  }
}

beforeEach(() => {
  routeConfig.section = 'dashboard';
  routeConfig.breadcrumbs = [];
  routeConfig.isDemoRoute = false;
  routeConfig.isSetupShellRoute = false;
  captureError.mockClear();
  vi.spyOn(appShellPrimaryFocus, 'useAppShellPrimaryFocus').mockImplementation(
    () => {}
  );
});

describe('AuthShellWrapper accessibility', () => {
  it.each([
    { demo: false, locked: false, expected: true },
    { demo: true, locked: false, expected: false },
    { demo: false, locked: true, expected: false },
  ])(
    'enables swipe only in an unlocked authenticated shell ($demo, $locked)',
    ({ demo, locked, expected }) => {
      routeConfig.isDemoRoute = demo;
      render(
        <AuthShellWrapper isWorkspaceLocked={locked}>
          <p>Route content</p>
        </AuthShellWrapper>
      );
      expect(screen.getByRole('main')).toHaveAttribute(
        'data-mobile-swipe',
        String(expected)
      );
    }
  );

  it('passes hideHeaderSearch to AuthShell on setup routes', () => {
    routeConfig.isSetupShellRoute = true;
    render(
      <AuthShellWrapper>
        <p>Setup route content</p>
      </AuthShellWrapper>
    );
    expect(screen.getByRole('main')).toHaveAttribute(
      'data-hide-header-search',
      'true'
    );
  });

  it.each([true, false])(
    'forwards the streamed placeholder state (%s)',
    framePlaceholder => {
      render(
        <AuthShellWrapper framePlaceholder={framePlaceholder}>
          <p>Route content</p>
        </AuthShellWrapper>
      );
      expect(screen.getByRole('main')).toHaveAttribute(
        'data-frame-placeholder',
        String(framePlaceholder)
      );
    }
  );

  it('keeps the live shell frame during warm navigation placeholder streaming', () => {
    function WarmNavProbe() {
      const [framePlaceholder, setFramePlaceholder] = useState(false);
      return (
        <>
          <button type='button' onClick={() => setFramePlaceholder(true)}>
            Stream placeholder
          </button>
          <AuthShellWrapper framePlaceholder={framePlaceholder}>
            <p>Route content</p>
          </AuthShellWrapper>
        </>
      );
    }

    render(<WarmNavProbe />);
    expect(screen.getByRole('main')).toHaveAttribute(
      'data-frame-placeholder',
      'false'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stream placeholder' }));

    expect(screen.getByRole('main')).toHaveAttribute(
      'data-frame-placeholder',
      'false'
    );
  });

  it('persists a collapsed sidebar and survives an offline save', async () => {
    const persist = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const { container } = render(
      <AuthShellWrapper persistSidebarCollapsed={persist}>
        <p>Route content</p>
      </AuthShellWrapper>
    );

    await collapseSidebarAndSettle();

    expect(persist).toHaveBeenCalledWith(true);
    expect(screen.getByText('Route content')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('coalesces a burst of sidebar toggles into one persist', async () => {
    const persist = vi.fn(async () => {});
    render(
      <AuthShellWrapper persistSidebarCollapsed={persist}>
        <p>Route content</p>
      </AuthShellWrapper>
    );

    await collapseSidebarAndSettle(5);

    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith(true);
  });

  it('announces the pending Releases shell without axe violations', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AuthShellWrapper>
        <OpenReleasesShell />
      </AuthShellWrapper>
    );

    await user.click(screen.getByRole('button', { name: 'Open Releases' }));

    expect(screen.getByRole('status')).toHaveTextContent('Opening Releases');
    await expectNoA11yViolations(container);
  });

  it('drops a throwing header action and keeps the route', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(
      <AuthShellWrapper>
        <RegisterThrowingAction />
      </AuthShellWrapper>
    );

    await waitFor(() => expect(captureError).toHaveBeenCalled());
    expect(screen.getByText('Route content')).toBeInTheDocument();
    expect(screen.getByRole('banner')).not.toHaveTextContent(
      'header action failed'
    );
    await expectNoA11yViolations(container);
  });

  it('renders a locked workspace without the command palette or retained route', async () => {
    const { container } = render(
      <AuthShellWrapper isWorkspaceLocked>
        <p>Unlock Ovie</p>
      </AuthShellWrapper>
    );
    expect(screen.getByText('Unlock Ovie')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('has no axe violations with long breadcrumbs in a right-to-left document', async () => {
    routeConfig.breadcrumbs = [
      { label: 'الإصدارات' },
      {
        label:
          'عنوان ألبوم طويل جدا يستمر إلى ما بعد عرض الشريط (إصدار الذكرى الموسع)',
      },
    ];
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <AuthShellWrapper>
          <p>محتوى الصفحة</p>
        </AuthShellWrapper>
      </div>
    );
    expect(screen.getByText('محتوى الصفحة')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
