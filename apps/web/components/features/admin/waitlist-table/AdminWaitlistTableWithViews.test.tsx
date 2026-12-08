import { TooltipProvider } from '@jovie/ui';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WaitlistEntryRow } from '@/lib/admin/types';
import { AdminWaitlistTableWithViews } from './AdminWaitlistTableWithViews';

vi.mock('@/lib/queries', async () => {
  const { useMemo } = await import('react');
  const mutation = { mutateAsync: vi.fn() };
  return {
    QueryErrorBoundary: ({ children }: { children: ReactNode }) => children,
    useAdminWaitlistInfiniteQuery: ({
      initialData: { rows, total },
    }: {
      initialData: { rows: WaitlistEntryRow[]; total: number };
    }) => ({
      data: useMemo(() => ({ pages: [{ rows, total }] }), [rows, total]),
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
    }),
    useApproveWaitlistMutation: () => mutation,
    useDisapproveWaitlistMutation: () => mutation,
    useResendWaitlistInviteMutation: () => mutation,
  };
});

// Keep unrelated hook results stable so they cannot hide a stale bulk action.
vi.mock('./useApproveEntry', () => {
  const result = { approveStatuses: {}, approveEntry: vi.fn() };
  return { useApproveEntry: () => result };
});

const entries: WaitlistEntryRow[] = [
  {
    id: 'waitlist_1',
    fullName: 'Ari Lane',
    email: 'ari@example.com',
    primaryGoal: null,
    primarySocialUrl: 'https://instagram.com/ari',
    primarySocialPlatform: 'instagram',
    primarySocialUrlNormalized: 'https://instagram.com/ari',
    spotifyUrl: null,
    spotifyUrlNormalized: null,
    spotifyArtistName: null,
    heardAbout: null,
    status: 'new',
    primarySocialFollowerCount: null,
    createdAt: new Date('2026-01-10T00:00:00.000Z'),
    updatedAt: new Date('2026-01-10T00:00:00.000Z'),
  } as WaitlistEntryRow,
];

// JOV-17016: page-toolbar display tooltip has no shortcut suffix.
describe('AdminWaitlistTableWithViews', () => {
  beforeEach(() => localStorage.clear());
  it('shows a healthy disposition when every integrity count is zero', () => {
    render(
      <TooltipProvider>
        <AdminWaitlistTableWithViews
          entries={entries}
          page={1}
          pageSize={25}
          total={1}
          integrity={{
            totalIssues: 0,
            usersMissingWaitlistEntry: 0,
            entriesMissingUser: 0,
            signedUpEntriesMissingUser: 0,
          }}
        />
      </TooltipProvider>
    );
    expect(screen.getByText('Waitlist links look healthy')).toBeVisible();
    expect(screen.queryByText(/waitlist integrity issues/)).toBeNull();
    const healthyIcon = screen
      .getByText('Waitlist links look healthy')
      .parentElement?.querySelector('svg');
    expect(healthyIcon).toHaveClass('text-success');
    expect(healthyIcon).not.toHaveClass('text-emerald-500');
  });

  it('keeps integrity visible and excludes covered actions until selection is cleared', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <AdminWaitlistTableWithViews
          entries={entries}
          page={1}
          pageSize={25}
          total={1}
          integrity={{
            totalIssues: 3,
            usersMissingWaitlistEntry: 2,
            entriesMissingUser: 1,
            signedUpEntriesMissingUser: 0,
          }}
        />
      </TooltipProvider>
    );
    const notice = screen.getByText('3 waitlist integrity issues');
    expect(
      screen.getByRole('button', { name: 'Export waitlist to CSV file' })
    ).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'Select row 1' }));
    expect(notice).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Export waitlist to CSV file' })
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Display' })).toBeNull();
    const clear = screen.getByRole('button', { name: 'Clear' });
    // The overlay's positioning boundary must not include the integrity notice.
    expect(clear.closest('.relative')).not.toContainElement(notice);
    await user.click(clear);
    expect(
      screen.getByRole('button', { name: 'Export waitlist to CSV file' })
    ).toBeVisible();
    expect(
      screen.getByRole('checkbox', { name: 'Select row 1' })
    ).not.toBeChecked();
  });

  it.each(['Emails', 'Names'])(
    'reports failed Copy %s to the current owner after rerender',
    async target => {
      const user = userEvent.setup();
      const previousOwner = vi.fn();
      const currentOwner = vi.fn();
      const table = (onActionError: (message: string) => void) => (
        <TooltipProvider>
          <AdminWaitlistTableWithViews
            entries={entries}
            page={1}
            pageSize={25}
            total={1}
            onActionError={onActionError}
          />
        </TooltipProvider>
      );
      const { rerender } = render(table(previousOwner));
      await user.click(screen.getByRole('checkbox', { name: 'Select row 1' }));
      rerender(table(currentOwner));

      const originalClipboard = navigator.clipboard;
      const execCommand = document.execCommand;
      document.execCommand = () => false;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('denied')) },
      });
      try {
        await user.click(screen.getByRole('button', { name: 'Actions' }));
        await user.click(
          await screen.findByRole('menuitem', { name: `Copy ${target}` })
        );
        await waitFor(() =>
          expect(currentOwner).toHaveBeenCalledWith(
            `Failed to copy ${target.toLowerCase()}`
          )
        );
        expect(previousOwner).not.toHaveBeenCalled();
      } finally {
        document.execCommand = execCommand;
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: originalClipboard,
        });
      }
    }
  );

  it('reports clipboard failures to the owner alongside the error toast', async () => {
    const user = userEvent.setup();
    const onActionError = vi.fn();
    render(
      <TooltipProvider>
        <AdminWaitlistTableWithViews
          entries={entries}
          page={1}
          pageSize={25}
          total={1}
          onActionError={onActionError}
        />
      </TooltipProvider>
    );

    const originalClipboard = navigator.clipboard;
    const execCommand = document.execCommand;
    document.execCommand = () => false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    });
    try {
      await user.click(screen.getByRole('checkbox', { name: 'Select row 1' }));
      await user.click(screen.getByRole('button', { name: 'Actions' }));
      await user.click(
        await screen.findByRole('menuitem', { name: 'Copy Emails' })
      );

      await waitFor(() =>
        expect(onActionError).toHaveBeenCalledWith('Failed to copy emails')
      );
    } finally {
      document.execCommand = execCommand;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
    }
  });
});
