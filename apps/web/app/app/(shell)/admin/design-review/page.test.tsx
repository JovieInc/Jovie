import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireCurrentAdminPageAccess = vi.fn();
const push = vi.fn();
vi.mock('@/lib/admin/page-access', () => ({ requireCurrentAdminPageAccess }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/features/admin/layout/AdminPage', () => ({
  AdminPage: ({
    actions,
    children,
  }: {
    readonly actions?: ReactNode;
    readonly children: ReactNode;
  }) => (
    <main>
      {actions}
      {children}
    </main>
  ),
}));
vi.mock(
  '@/components/features/admin/design-review-inbox/DesignReviewInboxWorkbench',
  () => ({
    DesignReviewInboxWorkbench: ({
      initialItemId,
    }: {
      readonly initialItemId?: string | null;
    }) => (
      <section
        data-testid='design-review-workbench'
        data-initial-item={initialItemId ?? ''}
      />
    ),
  })
);

describe('Design Review address', () => {
  beforeEach(() => {
    requireCurrentAdminPageAccess.mockReset().mockResolvedValue('founder');
  });

  it('opens the design view of the one inbox, on the same capture', async () => {
    const { default: Page } = await import('./page');
    render(
      await Page({
        searchParams: Promise.resolve({ item: 'profile-public-desktop' }),
      })
    );
    expect(screen.getByTestId('design-review-workbench')).toHaveAttribute(
      'data-initial-item',
      'profile-public-desktop'
    );
    expect(screen.getByRole('tab', { name: 'Design' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await userEvent
      .setup()
      .click(screen.getByRole('tab', { name: 'Decisions' }));
    expect(push).toHaveBeenCalledWith('/app/ov/inbox');
  });

  it('shows nothing to someone who is not an admin', async () => {
    requireCurrentAdminPageAccess.mockRejectedValue(new Error('not admin'));
    const { default: Page } = await import('./page');
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'not admin'
    );
  });
});
