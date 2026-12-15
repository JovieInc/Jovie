import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireCurrentAdminPageAccess = vi.fn();
vi.mock('@/lib/admin/page-access', () => ({ requireCurrentAdminPageAccess }));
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
vi.mock('@/components/features/admin/layout/AdminPage', () => ({
  AdminPage: ({ children }: { readonly children: ReactNode }) => (
    <main>{children}</main>
  ),
}));

describe('Design Review Inbox page', () => {
  beforeEach(() => {
    requireCurrentAdminPageAccess.mockReset().mockResolvedValue('founder');
  });

  it('qualifies the page title', async () => {
    const { metadata } = await import('./page');
    expect(metadata.title).toBe('Design Review Inbox | Ovie');
  });

  it('passes the requested capture id to the workbench', async () => {
    const { default: DesignReviewInboxPage } = await import('./page');
    render(
      await DesignReviewInboxPage({
        searchParams: Promise.resolve({ item: 'profile-public-desktop' }),
      })
    );
    expect(screen.getByTestId('design-review-workbench')).toHaveAttribute(
      'data-initial-item',
      'profile-public-desktop'
    );
  });
});
