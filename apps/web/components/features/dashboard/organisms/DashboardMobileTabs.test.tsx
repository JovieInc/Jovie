import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Music } from 'lucide-react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { NavMenuInteractiveElement } from '../dashboard-nav/NavMenuItem';
import { DashboardMobileTabs, MobileProfileLinks } from './DashboardMobileTabs';

const { mockProfileHref } = vi.hoisted(() => ({
  mockProfileHref: vi.fn<() => string | null>(() => '/timwhite'),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => APP_ROUTES.CHAT,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }));
vi.mock('@/hooks/useProfileData', () => ({
  useProfileData: () => ({ profileHref: mockProfileHref() }),
}));
vi.mock('@/lib/desktop/electron-bridge', () => ({
  useIsElectronRuntime: () => false,
}));
vi.mock('@/lib/tracking/navigation-telemetry', () => ({
  NAVIGATION_DROP_OFF_MS: 10_000,
  navigationInputMethodFromClick: (detail: number) =>
    detail === 0 ? 'keyboard' : 'pointer',
  startNavigationTelemetry: vi.fn(),
  trackNavigationImpressions: vi.fn(),
}));

describe('DashboardMobileTabs', () => {
  beforeEach(() => {
    mockProfileHref.mockReset();
    mockProfileHref.mockReturnValue('/timwhite');
  });

  it('has four accessible tabs and no overflow dialog', async () => {
    const { container } = render(<DashboardMobileTabs />);
    expect(
      screen.getByRole('navigation', { name: 'Dashboard Tabs' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(4);
    await expectNoA11yViolations(container);
  });

  it('keeps the direct profile URL beside the Settings gear', async () => {
    const { container } = render(<MobileProfileLinks />);
    expect(
      screen.getByRole('link', { name: 'Public Profile' })
    ).toHaveAttribute('href', '/timwhite');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      APP_ROUTES.SETTINGS
    );
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole('link', { name: 'Public Profile' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveFocus();
    await expectNoA11yViolations(container);
  });

  it('renders a current phone link without desktop shortcut or pending state', () => {
    render(
      <NavMenuInteractiveElement
        item={{
          id: 'library',
          name: 'Work',
          href: '/app/library',
          icon: Music,
        }}
        isActive
        className='min-h-11'
        onLinkClick={vi.fn()}
      >
        Work
      </NavMenuInteractiveElement>
    );
    const link = screen.getByRole('link', { name: 'Work' });
    expect(link).toHaveAttribute('href', '/app/library');
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link).not.toHaveAttribute('aria-keyshortcuts');
    expect(link).not.toHaveAttribute('aria-busy');
  });

  it('keeps Settings available before a profile has a URL', () => {
    mockProfileHref.mockReturnValue(null);
    render(<MobileProfileLinks />);
    expect(screen.queryByRole('link', { name: 'Public Profile' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeVisible();
  });

  it('stays accessible right to left', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <DashboardMobileTabs />
      </div>
    );
    expect(
      within(
        screen.getByRole('navigation', { name: 'Dashboard Tabs' })
      ).getAllByRole('link')
    ).toHaveLength(4);
    await expectNoA11yViolations(container);
  });
});
