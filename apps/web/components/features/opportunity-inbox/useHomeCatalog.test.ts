import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { useHomeCatalog } from './useHomeCatalog';

const state = vi.hoisted(() => ({
  releases: { isPending: false, data: undefined as unknown },
  tasks: new Map<string, unknown>(),
  analytics: undefined as unknown,
}));

vi.mock('@/lib/queries', () => ({
  useReleasesQuery: () => state.releases,
  useDashboardAnalyticsQuery: () => ({ data: state.analytics }),
}));
vi.mock('@/lib/queries/useTasksQuery', () => ({
  useTasksQuery: (_profileId: string, filters: { assigneeKind: string }) => ({
    data: state.tasks.get(filters.assigneeKind),
  }),
}));

function release(overrides: Partial<ReleaseViewModel>): ReleaseViewModel {
  return {
    id: 'night-ferry',
    title: 'Night Ferry',
    status: 'released',
    releaseDate: '2013-10-30',
    smartLinkPath: '/paper-satellites/night-ferry',
    ...overrides,
  } as ReleaseViewModel;
}

describe('useHomeCatalog', () => {
  beforeEach(() => {
    state.releases = {
      isPending: false,
      data: [release({ weeklyStreams: 12 })],
    };
    state.tasks = new Map();
    state.analytics = undefined;
  });

  it('waits for the release list before choosing a case', () => {
    state.releases = { isPending: true, data: undefined };
    const { result } = renderHook(() => useHomeCatalog('profile-1'));
    expect(result.current).toEqual({ status: 'loading' });
  });

  it('has no catalog case without released music', () => {
    state.releases = { isPending: false, data: [] };
    expect(
      renderHook(() => useHomeCatalog('profile-1')).result.current
    ).toEqual({
      status: 'none',
    });
    state.releases = {
      isPending: false,
      data: [
        release({}),
        release({
          id: 'first-frost',
          status: 'scheduled',
          releaseDate: '2099-01-01',
        }),
      ],
    };
    expect(
      renderHook(() => useHomeCatalog('profile-1')).result.current
    ).toMatchObject({
      status: 'ready',
      catalog: { lead: { id: 'first-frost' } },
    });
  });

  it('keeps tasks visible without a release', () => {
    state.releases.data = [];
    state.tasks.set('human', { tasks: [{ id: 't1', title: 'Test' }] });
    expect(
      renderHook(() => useHomeCatalog('profile-1')).result.current
    ).toMatchObject({
      status: 'ready',
      catalog: { lead: null, waiting: [{ id: 't1' }] },
    });
  });

  it('joins the lead release, tasks and non-zero daily numbers', () => {
    state.tasks.set('human', {
      tasks: [
        { id: 't1', title: 'Pick a cover', dueAt: null, agentStatus: 'idle' },
      ],
    });
    state.tasks.set('jovie', {
      tasks: [
        {
          id: 't2',
          title: 'Credits for Paper Satellites',
          dueAt: null,
          agentStatus: 'drafting',
        },
      ],
    });
    state.analytics = { subscribers: 1284, total_clicks: 0 };

    const { result } = renderHook(() => useHomeCatalog('profile-1'));
    expect(result.current).toEqual({
      status: 'ready',
      catalog: {
        lead: expect.objectContaining({ id: 'night-ferry', weeklyClicks: 12 }),
        waiting: [{ id: 't1', title: 'Pick a cover', detail: undefined }],
        jovieDoing: [
          {
            id: 't2',
            title: 'Credits for Paper Satellites',
            detail: 'Now',
          },
        ],
        sinceYesterday: [
          { id: 'subscribers', label: 'New people', value: 1284 },
        ],
      },
    });
  });
});
