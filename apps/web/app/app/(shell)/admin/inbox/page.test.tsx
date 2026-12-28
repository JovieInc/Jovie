import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireCurrentAdminPageAccess = vi.fn();
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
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
vi.mock('@/lib/admin/page-access', () => ({ requireCurrentAdminPageAccess }));
vi.mock('@/components/features/admin/hud/OvieInbox', () => ({
  OvieInbox: ({
    caseId,
    showHeading,
    showQueue,
  }: {
    readonly caseId?: string;
    readonly showHeading?: boolean;
    readonly showQueue?: boolean;
  }) => (
    <section
      data-testid='existing-unified-inbox'
      data-case-id={caseId}
      data-show-heading={showHeading}
      data-show-queue={showQueue}
    />
  ),
}));
vi.mock(
  '@/components/features/admin/review-inbox/ReviewInboxPilotWorkbench',
  () => ({
    ReviewInboxPilotWorkbench: () => (
      <section data-testid='review-inbox-pilot-workbench' />
    ),
  })
);
vi.mock('@/components/features/admin/layout/AdminPage', () => ({
  AdminPage: ({
    actions,
    children,
    layout,
  }: {
    readonly actions?: ReactNode;
    readonly children: ReactNode;
    readonly layout?: string;
  }) => (
    <main data-layout={layout}>
      {actions}
      {children}
    </main>
  ),
}));

describe('guarded Ovie Operator Inbox destination', () => {
  beforeEach(() => {
    requireCurrentAdminPageAccess.mockReset().mockResolvedValue('founder');
  });

  it('qualifies the page title as Operator Inbox', async () => {
    const { metadata } = await import('./page');
    expect(metadata.title).toBe('Operator Inbox | Ovie');
  });

  it('shows decisions first, with design one press away in the same inbox', async () => {
    const { default: InboxPage } = await import('./page');
    render(await InboxPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId('existing-unified-inbox')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Decisions' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Design' }));
    expect(push).toHaveBeenCalledWith('/app/ov/inbox?view=design');
  });

  it('opens a design capture inside the same inbox', async () => {
    const { default: InboxPage } = await import('./page');
    render(
      await InboxPage({
        searchParams: Promise.resolve({
          view: 'design',
          item: 'profile-public-desktop',
        }),
      })
    );
    expect(screen.getByTestId('design-review-workbench')).toHaveAttribute(
      'data-initial-item',
      'profile-public-desktop'
    );
    expect(
      screen.queryByTestId('existing-unified-inbox')
    ).not.toBeInTheDocument();
  });

  it('renders the pilot workbench when pilot=1', async () => {
    const { default: InboxPage } = await import('./page');
    render(await InboxPage({ searchParams: Promise.resolve({ pilot: '1' }) }));
    expect(
      screen.getByTestId('review-inbox-pilot-workbench')
    ).toBeInTheDocument();
  });

  it('opens the review canvas from the review item case id alone', async () => {
    const { default: InboxPage } = await import('./page');
    render(
      await InboxPage({
        searchParams: Promise.resolve({ case: 'pilot-synthetic-photo' }),
      })
    );
    expect(
      screen.getByTestId('review-inbox-pilot-workbench')
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('existing-unified-inbox')
    ).not.toBeInTheDocument();
  });

  it('renders the full queue after the current admin and privacy guard', async () => {
    const { default: InboxPage } = await import('./page');
    render(await InboxPage({ searchParams: Promise.resolve({}) }));
    expect(requireCurrentAdminPageAccess).toHaveBeenCalledOnce();
    // List and document scroll on their own, so the page takes the viewport.
    expect(screen.getByRole('main')).toHaveAttribute(
      'data-layout',
      'workspace'
    );
    expect(screen.getByTestId('existing-unified-inbox')).toHaveAttribute(
      'data-show-heading',
      'false'
    );
    expect(screen.getByTestId('existing-unified-inbox')).toHaveAttribute(
      'data-show-queue',
      'true'
    );
    expect(screen.getByTestId('existing-unified-inbox')).not.toHaveAttribute(
      'data-case-id'
    );
  });
  it('binds an explicit current case without interpreting a decision', async () => {
    const { default: InboxPage } = await import('./page');
    const caseId = 'summer-card:sc_current_r2';
    render(
      await InboxPage({
        searchParams: Promise.resolve({ case: caseId, decision: 'approve' }),
      })
    );
    expect(screen.getByTestId('existing-unified-inbox')).toHaveAttribute(
      'data-case-id',
      caseId
    );
  });
  it.each([{ requested: ['one', 'two'] }, { requested: '' }])(
    'does not turn an ambiguous or empty requested case $requested into the default card',
    async ({ requested }) => {
      const { default: InboxPage } = await import('./page');
      render(
        await InboxPage({ searchParams: Promise.resolve({ case: requested }) })
      );
      expect(screen.getByTestId('existing-unified-inbox')).toHaveAttribute(
        'data-case-id',
        ''
      );
    }
  );
  it.each(['unauthenticated', 'non-admin', 'privacy-locked'])(
    'does not render or read the requested case when %s',
    async reason => {
      const { default: InboxPage } = await import('./page');
      requireCurrentAdminPageAccess.mockRejectedValue(new Error(reason));
      let read = false;
      const searchParams = {
        then: () => {
          read = true;
        },
      } as unknown as Promise<Record<string, string | string[] | undefined>>;
      await expect(InboxPage({ searchParams })).rejects.toThrow(reason);
      expect(read).toBe(false);
      expect(
        screen.queryByTestId('existing-unified-inbox')
      ).not.toBeInTheDocument();
    }
  );
});
