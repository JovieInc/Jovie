import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions';
import {
  DashboardDataProvider,
  useDashboardData,
} from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { InboxAttentionLink } from '@/components/features/dashboard/dashboard-nav/InboxAttentionLink';
import { homeAttentionLabel } from '@/components/features/dashboard/dashboard-nav/shell-nav-helpers';
import { useHomeCatalog } from '@/components/features/opportunity-inbox/useHomeCatalog';
import { resolveInboxNavigationAvailability } from '@/lib/inbox/navigation-availability';
import { queryKeys } from '@/lib/queries/keys';
import { ConnectedTasksNavCount } from './ConnectedTasksNavCount';

vi.mock('@/lib/queries', async () => ({
  queryKeys: (await import('@/lib/queries/keys')).queryKeys,
  STANDARD_CACHE: { staleTime: Infinity },
  usePlanGate: () => ({ canAccessTasksWorkspace: true, isLoading: false }),
  useReleasesQuery: () => ({
    data: [
      {
        id: 'release',
        title: 'Night Ferry',
        status: 'released',
        releaseDate: '2013-10-30',
      },
    ],
  }),
  useDashboardAnalyticsQuery: () => ({}),
}));
vi.mock('@/app/app/(shell)/dashboard/tasks/task-actions', () => ({
  getTasks: async () => ({ tasks: [] }),
  getTaskStats: async () => ({ waitingTaskCount: 0 }),
}));
vi.mock('@/lib/queries/cache-isolation', () => ({ applyCacheScope: vi.fn() }));

function WaitingFixture({ suggestions }: { readonly suggestions: number }) {
  const { inboxNavigation } = useDashboardData();
  const count = inboxNavigation?.pendingCount ?? 0;
  const home = useHomeCatalog('artist');
  const reviews = resolveInboxNavigationAvailability(suggestions, 0);
  return (
    <>
      <InboxAttentionLink
        label={homeAttentionLabel(inboxNavigation?.state, count)}
        itemId='home'
        attention={inboxNavigation?.state ?? 'unknown'}
        pendingCount={count}
      />
      <div>
        Tasks <ConnectedTasksNavCount />
      </div>
      <section aria-label='Home'>
        {reviews.state === 'available' && <div>Review suggestion</div>}
        {home.status === 'ready' &&
          home.catalog.waiting.map(row => <div key={row.id}>{row.title}</div>)}
      </section>
    </>
  );
}

describe('artist waiting count', () => {
  it('updates from existing profile-scoped stats without starting a query', () => {
    const client = new QueryClient();
    const reviews = resolveInboxNavigationAvailability(0, 1);
    function BellCount() {
      return (
        <output>{useDashboardData().inboxNavigation?.pendingCount}</output>
      );
    }
    const view = (id: string) => (
      <QueryClientProvider client={client}>
        <DashboardDataProvider
          value={
            {
              selectedProfile: { id },
              inboxNavigation: reviews,
            } as DashboardData
          }
        >
          <BellCount />
        </DashboardDataProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(view('artist'));
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    act(() => {
      client.setQueryData([...queryKeys.tasks.stats('artist'), null], {
        waitingTaskCount: 5,
      });
    });
    expect(screen.getByRole('status')).toHaveTextContent('6');
    rerender(view('other'));
    expect(screen.getByRole('status')).toHaveTextContent('1');
  });

  it.each([
    ['one open task', 1, 0, 1],
    ['nothing waiting', 0, 0, 0],
    ['only a suggestion', 0, 1, 1],
  ] as const)(
    'agrees across the bell, Home and Tasks for %s',
    (_, tasks, suggestions, expected) => {
      const client = new QueryClient();
      client.setQueryData([...queryKeys.tasks.stats('artist'), null], {
        activeTodoCount: tasks,
        waitingTaskCount: tasks,
      });
      client.setQueryData(
        queryKeys.tasks.list('artist', {
          status: 'todo',
          assigneeKind: 'human',
          limit: 3,
        }),
        {
          tasks: tasks
            ? [{ id: 'cover', title: 'Pick a cover', dueAt: null }]
            : [],
          nextCursor: null,
        }
      );
      // Home swaps the skeleton once both task lists have resolved.
      client.setQueryData(
        queryKeys.tasks.list('artist', {
          status: 'in_progress',
          assigneeKind: 'jovie',
          limit: 3,
        }),
        { tasks: [], nextCursor: null }
      );
      const value = {
        selectedProfile: { id: 'artist' },
        inboxNavigation: resolveInboxNavigationAvailability(suggestions, 0),
      } as DashboardData;
      render(
        <QueryClientProvider client={client}>
          <DashboardDataProvider value={value}>
            <WaitingFixture suggestions={suggestions} />
          </DashboardDataProvider>
        </QueryClientProvider>
      );
      expect(
        screen.getByRole('region', { name: 'Home' }).children
      ).toHaveLength(expected);
      expect(screen.getByRole('link').getAttribute('aria-label')).toBe(
        expected ? 'Home — 1 Item Needs Attention' : 'Home — all caught up'
      );
      expect(
        Number(
          screen.queryByTestId('tasks-nav-count')?.firstChild?.textContent ?? 0
        )
      ).toBe(expected);
    }
  );
});
