import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardMobileTabs } from '@/components/features/dashboard/dashboard-nav/DashboardMobileTabs';
import { APP_ROUTES } from '@/constants/routes';

const {
  mockPathname,
  mockSearchParams,
  mockStartNavigationTelemetry,
  mockTrackNavigationImpressions,
} = vi.hoisted(() => ({
  mockPathname: vi.fn<() => string>(() => APP_ROUTES.CHAT),
  mockSearchParams: vi.fn(() => new URLSearchParams()),
  mockStartNavigationTelemetry: vi.fn(),
  mockTrackNavigationImpressions: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
  useSearchParams: () => mockSearchParams(),
}));

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }));
vi.mock('@/lib/desktop/electron-bridge', () => ({
  useIsElectronRuntime: () => false,
}));
vi.mock('@/lib/tracking/navigation-telemetry', () => ({
  NAVIGATION_DROP_OFF_MS: 10_000,
  navigationInputMethodFromClick: (detail: number) =>
    detail === 0 ? 'keyboard' : 'pointer',
  startNavigationTelemetry: (...args: unknown[]) =>
    mockStartNavigationTelemetry(...args),
  trackNavigationImpressions: (...args: unknown[]) =>
    mockTrackNavigationImpressions(...args),
}));

const TAB_LABELS = ['Home', 'Profile', 'Work', 'Audience'] as const;

describe('DashboardMobileTabs', () => {
  beforeEach(() => {
    mockPathname.mockReset();
    mockPathname.mockReturnValue(APP_ROUTES.CHAT);
    mockSearchParams.mockReset();
    mockSearchParams.mockReturnValue(new URLSearchParams());
    mockStartNavigationTelemetry.mockReset();
    mockTrackNavigationImpressions.mockReset();
  });

  it('keeps four direct links in flow without a More button', () => {
    render(<DashboardMobileTabs />);
    const tabs = screen.getByRole('navigation', { name: 'Dashboard Tabs' });
    expect(tabs).toHaveAttribute('data-layout', 'in-flow');
    expect(tabs).not.toHaveClass('fixed');
    const links = within(tabs).getAllByRole('link');
    expect(links.map(link => link.textContent)).toEqual(TAB_LABELS);
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      APP_ROUTES.DASHBOARD,
      APP_ROUTES.PRESENCE,
      APP_ROUTES.LIBRARY,
      APP_ROUTES.CONTACTS_AUDIENCE,
    ]);
    expect(within(tabs).queryByRole('button')).toBeNull();
    for (const link of links) expect(link).toHaveClass('min-w-11', 'min-h-11');
  });

  it('tracks visible items and wires one mobile activation', async () => {
    const user = userEvent.setup();
    render(<DashboardMobileTabs />);

    expect(mockTrackNavigationImpressions).toHaveBeenCalledWith(
      ['home', 'presence', 'library', 'audience'],
      APP_ROUTES.CHAT,
      expect.objectContaining({
        isMobile: true,
        navVariant: 'canonical_identity_work_v1',
      })
    );

    const audienceLink = screen.getByRole('link', { name: 'Audience' });
    audienceLink.addEventListener('click', event => event.preventDefault());
    await user.click(audienceLink);
    expect(mockStartNavigationTelemetry).toHaveBeenCalledExactlyOnceWith({
      itemId: 'audience',
      sourcePathname: APP_ROUTES.CHAT,
      destinationHref: APP_ROUTES.CONTACTS_AUDIENCE,
      inputMethod: 'pointer',
      context: {
        isElectron: false,
        isMobile: true,
        navVariant: 'canonical_identity_work_v1',
      },
    });
  });

  it('tabs in order and activates Audience with Enter without trapping focus', async () => {
    const user = userEvent.setup();
    mockSearchParams.mockReturnValue(new URLSearchParams('tab=people'));
    mockPathname.mockReturnValue(APP_ROUTES.CONTACTS);
    render(
      <>
        <DashboardMobileTabs />
        <button type='button'>After</button>
      </>
    );
    for (const name of TAB_LABELS) {
      await user.tab();
      expect(screen.getByRole('link', { name })).toHaveFocus();
    }
    document.activeElement?.addEventListener('click', event =>
      event.preventDefault()
    );
    await user.keyboard('{Enter}');
    expect(mockStartNavigationTelemetry).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        inputMethod: 'keyboard',
        sourcePathname: APP_ROUTES.CONTACTS + '?tab=people',
        destinationHref: APP_ROUTES.CONTACTS_AUDIENCE,
      })
    );
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
  });

  it('marks Home active only at the shell root', () => {
    const chat = render(<DashboardMobileTabs />);
    const chatTabs = screen.getByRole('navigation', { name: 'Dashboard Tabs' });
    expect(
      within(chatTabs).getByRole('link', { name: 'Home' })
    ).not.toHaveAttribute('aria-current');
    chat.unmount();

    mockPathname.mockReturnValue(APP_ROUTES.DASHBOARD);
    render(<DashboardMobileTabs />);
    const homeTabs = screen.getByRole('navigation', {
      name: 'Dashboard Tabs',
    });
    expect(
      within(homeTabs).getByRole('link', { name: 'Home' })
    ).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    [APP_ROUTES.CONTACTS, 'tab=audience'],
    [APP_ROUTES.INSIGHTS, ''],
  ])('keeps Audience selected in fourth place for %s', (pathname, search) => {
    mockPathname.mockReturnValue(pathname);
    mockSearchParams.mockReturnValue(new URLSearchParams(search));
    render(<DashboardMobileTabs />);

    const tabs = screen.getByRole('navigation', { name: 'Dashboard Tabs' });
    const directLinks = within(tabs).getAllByRole('link');
    expect(directLinks.map(link => link.textContent?.trim())).toEqual([
      'Home',
      'Profile',
      'Work',
      'Audience',
    ]);
    expect(
      within(tabs).getByRole('link', { name: 'Audience' })
    ).toHaveAttribute('aria-current', 'page');
  });
});
