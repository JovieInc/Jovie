import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { resolveShellSidebarCanonicalNavigation } from '@/lib/app-shell/sidebar-ia';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OperatorMobileNavigation } from './OperatorMobileNavigation';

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

const { mockPathname, mockSignOut } = vi.hoisted(() => ({
  mockPathname: vi.fn(() => '/'),
  mockSignOut: vi.fn(async () => undefined),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ signOut: mockSignOut }),
}));

describe('OperatorMobileNavigation', () => {
  beforeEach(() => {
    mockPathname.mockReset();
    mockPathname.mockReturnValue(APP_ROUTES.ADMIN_NOW);
    mockSignOut.mockClear();
  });

  it('renders mirrored shell primaries in the bottom bar', async () => {
    const { container } = render(<OperatorMobileNavigation />);
    const shellPrimary = resolveShellSidebarCanonicalNavigation('ov');

    const nav = screen.getByRole('navigation', {
      name: 'OV Mobile Navigation',
    });
    expect(nav).toBeInTheDocument();
    for (const item of shellPrimary) {
      expect(
        screen.getAllByRole('link', { name: item.name }).length
      ).toBeGreaterThan(0);
    }
    await expectNoA11yViolations(container);
  });

  it('omits a shell door the availability resolver hides (JOV-17792)', async () => {
    const hidden = resolveShellSidebarCanonicalNavigation('ov')[0];
    registeredDoors.add(`nav:sidebar-ov:${hidden.id}`);
    try {
      vi.resetModules();
      const { OperatorMobileNavigation: Navigation } = await import(
        './OperatorMobileNavigation'
      );
      render(<Navigation />);
      const nav = screen.getByRole('navigation', {
        name: 'OV Mobile Navigation',
      });
      expect(
        nav.querySelector(`a[href="${hidden.href}"]`),
        hidden.href
      ).toBeNull();
    } finally {
      registeredDoors.clear();
      vi.resetModules();
    }
  });

  it('opens the expanded operator menu and signs out to the home page', async () => {
    const user = userEvent.setup();
    const { container } = render(<OperatorMobileNavigation />);

    await user.click(screen.getByRole('button', { name: 'More options' }));

    expect(
      screen.getByRole('dialog', { name: 'OV Navigation Menu' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);

    await user.click(screen.getByRole('button', { name: /Sign out/ }));

    expect(mockSignOut).toHaveBeenCalledExactlyOnceWith({ redirectUrl: '/' });
  });
});
