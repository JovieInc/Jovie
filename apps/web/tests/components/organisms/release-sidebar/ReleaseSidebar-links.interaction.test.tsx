import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReleaseSidebar } from '@/components/organisms/release-sidebar/ReleaseSidebar';
import { convertToCommonDropdownItems } from '@/components/organisms/table';
import { buildReleaseActions } from '@/features/dashboard/organisms/releases/release-actions';
import { resolveProviderMark } from '@/lib/provider-mark';
import { createMockRelease } from '@/tests/test-utils/factories';
import { renderWithQueryClient } from '@/tests/utils/test-utils';

const prefetch = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/releases',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/queries', async original => ({
  ...(await original<typeof import('@/lib/queries')>()),
  usePlanGate: () => ({ canAccessTasksWorkspace: true, isLoading: false }),
}));
const release = {
  ...createMockRelease({
    title: 'Night Ferry',

    status: 'released',
    providers: [],
  }),
  artistNames: ['Ivo Lindqvist'],
  smartLinkPath: '/ivo/night-ferry',
};
const onDelete = vi.fn();
const onChangeStatus = vi.fn();
const onGeneratePitch = vi.fn();
const shared = {
  onDelete,
  onChangeStatus,
  onGeneratePitch,
  isSmartLinkLocked: () => true,
  getSmartLinkLockReason: () => 'cap' as const,
};
const props = {
  ...shared,
  release,
  mode: 'admin' as const,
  isOpen: true,
  showCredits: false,
  analyticsOverride: {
    totalClicks: 0,
    last7DaysClicks: 0,
    lastClickAt: null,
    providerClicks: [],
  },
  providerConfig: {} as React.ComponentProps<
    typeof ReleaseSidebar
  >['providerConfig'],
};
describe('Release link inspector', () => {
  it('preserves measured zero and omits absent metrics', () => {
    const { rerender } = renderWithQueryClient(<ReleaseSidebar {...props} />);
    expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/not measured/i)).toBeNull();
    expect(
      screen.getByRole('link', { name: /ivo\/night-ferry/ })
    ).toBeVisible();
    rerender(<ReleaseSidebar {...props} analyticsOverride={null} />);
    expect(screen.queryByText('Total clicks')).toBeNull();
  });
  it('exposes the row builder actions, including status, deletion and the lock, through both menus', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<ReleaseSidebar {...props} />);
    const items = convertToCommonDropdownItems(
      buildReleaseActions({
        ...shared,
        release,
        onEdit: vi.fn(),
        onCopy: vi.fn(),
      })
    );
    const labels = items.flatMap(item =>
      item.type === 'action' || item.type === 'submenu' ? [item.label] : []
    );
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    const header = screen
      .getAllByRole('menuitem')
      .map(item => item.textContent);
    expect(header).toHaveLength(labels.length);
    labels.forEach((label, i) => expect(header[i]).toContain(label));
    await user.keyboard('{Escape}');
    fireEvent.contextMenu(screen.getByRole('heading', { name: 'Night Ferry' }));
    const context = await screen.findAllByRole('menuitem');
    expect(context).toHaveLength(labels.length);
    labels.forEach((label, i) => expect(context[i]).toHaveTextContent(label));
  });
  it('lists every available provider and its Open and Copy Link menu with real glyphs', async () => {
    const user = userEvent.setup();
    const providers = (['deezer', 'tidal'] as const).map(key => ({
      key,
      label: key === 'deezer' ? 'Deezer' : 'Tidal',
      url: 'https://example.com/' + key,
      source: 'manual' as const,
      updatedAt: '2026-01-01',
      isPrimary: false,
      path: key,
    }));
    renderWithQueryClient(
      <ReleaseSidebar {...props} release={{ ...release, providers }} />
    );
    await user.click(screen.getByRole('tab', { name: 'Providers' }));
    const panel = within(screen.getByRole('tabpanel'));
    for (const service of providers) {
      expect(resolveProviderMark(service.key).monogram).toBeNull();
      expect(panel.getByRole('link', { name: service.label })).toHaveAttribute(
        'href',
        service.url
      );
      await user.click(
        panel.getByRole('button', { name: service.label + ' actions' })
      );
      expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveAttribute(
        'href',
        service.url
      );
      expect(screen.getByRole('menuitem', { name: 'Copy Link' })).toBeVisible();
      await user.keyboard('{Escape}');
    }
  });
});
