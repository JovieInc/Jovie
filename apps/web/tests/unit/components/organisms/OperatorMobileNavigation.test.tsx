import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OperatorMobileNavigation } from '@/components/organisms/OperatorMobileNavigation';
import {
  OPERATOR_NAV_ITEMS,
  OPERATOR_NAV_SECTIONS,
} from '@/components/organisms/operator-navigation';
import { ADMIN_NAV_REGISTRY } from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';
import {
  mobileExpandedNavigation,
  mobilePrimaryNavigation,
} from '@/features/dashboard/dashboard-nav/config';

const { signOutMock, pathnameMock } = vi.hoisted(() => ({
  signOutMock: vi.fn(),
  pathnameMock: vi.fn(() => '/app/ov'),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => pathnameMock(),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ signOut: signOutMock }),
}));

describe('OperatorMobileNavigation', () => {
  beforeEach(() => {
    signOutMock.mockReset();
    pathnameMock.mockReturnValue('/app/ov');
  });

  it('adapts every canonical registry entry once for both responsive renderers', () => {
    expect(
      OPERATOR_NAV_ITEMS.map(({ label, href }) => ({ label, href }))
    ).toEqual(ADMIN_NAV_REGISTRY.map(({ label, href }) => ({ label, href })));
    expect(OPERATOR_NAV_SECTIONS.flatMap(section => section.items)).toEqual(
      OPERATOR_NAV_ITEMS
    );
    expect(OPERATOR_NAV_ITEMS.every(item => item.icon)).toBe(true);
  });

  it('exposes every OV destination with accessible labels and no customer links', () => {
    render(<OperatorMobileNavigation />);

    const tabs = screen.getByRole('navigation', {
      name: 'OV Mobile Navigation',
    });
    expect(
      screen.queryByRole('navigation', { name: 'OV Navigation Menu' })
    ).not.toBeInTheDocument();

    const primaryHrefs = within(tabs)
      .getAllByRole('link')
      .map(link => link.getAttribute('href'))
      .filter((href): href is string => Boolean(href));

    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    const menu = screen.getByRole('navigation', {
      name: 'OV Navigation Menu',
    });

    const reachableHrefs = new Set([
      ...primaryHrefs,
      ...within(menu)
        .getAllByRole('link')
        .map(link => link.getAttribute('href'))
        .filter((href): href is string => Boolean(href)),
    ]);
    for (const item of ADMIN_NAV_REGISTRY) {
      expect(reachableHrefs.has(item.href)).toBe(true);
    }

    const customerHrefs = new Set(
      [...mobilePrimaryNavigation, ...mobileExpandedNavigation].map(
        item => item.href
      )
    );
    for (const href of customerHrefs) {
      expect(
        tabs
          .closest('[data-mobile-navigation]')
          ?.querySelector(`a[href="${href}"]`)
      ).toBeNull();
    }
  });

  it('uses the shared in-flow bottom surface and keeps the canonical sign-out action keyboard reachable', async () => {
    const user = userEvent.setup();
    render(<OperatorMobileNavigation />);

    const mobileNavigation = screen
      .getByRole('navigation', { name: 'OV Mobile Navigation' })
      .closest('[data-mobile-navigation]');
    expect(mobileNavigation).toHaveAttribute('data-layout', 'in-flow');

    const more = screen.getByRole('button', { name: 'More options' });
    more.focus();
    await user.keyboard('{Enter}');
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('navigation', {
      name: 'OV Navigation Menu',
    });
    expect(within(menu).getByRole('link', { name: 'Home' })).toHaveFocus();

    const menuLinks = within(menu).getAllByRole('link');
    for (let index = 1; index < Math.min(4, menuLinks.length); index += 1) {
      await user.tab();
      expect(menuLinks[index]).toHaveFocus();
    }

    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('navigation', { name: 'OV Navigation Menu' })
    ).not.toBeInTheDocument();
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(more).toHaveFocus());

    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOutMock).toHaveBeenCalledWith({ redirectUrl: '/' });
  });

  it('closes on route changes without restoring focus to the previous trigger', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<OperatorMobileNavigation />);

    const more = screen.getByRole('button', { name: 'More options' });
    await user.click(more);
    expect(
      screen.getByRole('navigation', { name: 'OV Navigation Menu' })
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole('navigation', { name: 'OV Navigation Menu' })
      ).getByRole('link', { name: 'Home' })
    ).toHaveFocus();

    pathnameMock.mockReturnValue(APP_ROUTES.ADMIN_OPERATIONS);
    rerender(<OperatorMobileNavigation />);

    await waitFor(() =>
      expect(
        screen.queryByRole('navigation', { name: 'OV Navigation Menu' })
      ).not.toBeInTheDocument()
    );
    expect(more).not.toHaveFocus();
  });

  it('marks only the exact Home destination current while keeping Tools utilities inactive', async () => {
    pathnameMock.mockReturnValue(APP_ROUTES.ADMIN_NOW);
    const user = userEvent.setup();
    render(<OperatorMobileNavigation />);

    const primaryNavigation = screen.getByRole('navigation', {
      name: 'OV Mobile Navigation',
    });
    expect(
      within(primaryNavigation).getByRole('link', { name: 'Home' })
    ).toHaveAttribute('aria-current', 'page');
    expect(
      primaryNavigation.querySelectorAll('[aria-current="page"]')
    ).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'More options' }));
    const expandedNavigation = screen.getByRole('navigation', {
      name: 'OV Navigation Menu',
    });
    expect(
      within(expandedNavigation).getByRole('link', { name: 'Capacity' })
    ).not.toHaveAttribute('aria-current');
    expect(
      within(expandedNavigation).getByRole('link', { name: 'Home' })
    ).toHaveAttribute('aria-current', 'page');
    expect(
      expandedNavigation.querySelectorAll('[aria-current="page"]')
    ).toHaveLength(1);
  });

  it('selects Operator Inbox in the expanded menu without selecting Home', async () => {
    const user = userEvent.setup();
    pathnameMock.mockReturnValue(APP_ROUTES.ADMIN_INBOX);
    render(<OperatorMobileNavigation />);
    const tabs = screen.getByRole('navigation', {
      name: 'OV Mobile Navigation',
    });
    expect(
      within(tabs).getByRole('link', { name: 'Home' })
    ).not.toHaveAttribute('aria-current');

    await user.click(screen.getByRole('button', { name: 'More options' }));
    const menu = screen.getByRole('navigation', { name: 'OV Navigation Menu' });
    const inbox = within(menu).getByRole('link', { name: 'Operator Inbox' });
    expect(inbox).toHaveAttribute('href', APP_ROUTES.ADMIN_INBOX);
    expect(inbox).toHaveAttribute('aria-current', 'page');
    expect(menu.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Needs You' })).toBeNull();
  });

  it('keeps five 44px bottom-bar targets within the 320px contract', () => {
    render(<OperatorMobileNavigation />);

    const tabs = screen.getByRole('navigation', {
      name: 'OV Mobile Navigation',
    });
    const controls = [
      ...within(tabs).getAllByRole('link'),
      ...within(tabs).getAllByRole('button'),
    ];

    expect(controls).toHaveLength(5);
    for (const control of controls) {
      expect(control).toHaveClass('min-h-11', 'min-w-11', 'flex-1');
    }
    expect(5 * 44 + 2 * 8).toBeLessThanOrEqual(320);
  });
});
