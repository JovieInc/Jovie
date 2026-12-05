import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { E2E_DASHBOARD_PROFILE_ID } from '@/lib/app-shell/e2e-dashboard-profile';

const loaders = vi.hoisted(() => ({
  legacy: vi.fn(async () => {
    throw new Error('NEXT_REDIRECT:/start');
  }),
  releases: vi.fn().mockResolvedValue([{ id: 'rel-1' }]),
  events: vi.fn().mockResolvedValue([{ id: 'event-1' }]),
}));

vi.mock('@/lib/releases/release-matrix-loader', () => ({
  loadReleaseMatrix: loaders.legacy,
  loadReleaseMatrixForProfile: loaders.releases,
}));
vi.mock('@/app/app/(shell)/dashboard/tour-dates/actions', () => ({
  loadTourDates: loaders.legacy,
  loadTourDatesForActiveProfile: loaders.events,
}));
vi.mock('@/app/app/(shell)/dashboard/tasks/task-actions', () => ({
  getTasks: vi.fn(),
}));
vi.mock('./fetch', () => ({
  createQueryFn: vi.fn(() => vi.fn()),
  fetchWithTimeout: vi.fn().mockResolvedValue([{ id: 'contact-1' }]),
}));
// Avoid the heavy @/lib/queries barrel that useEventsQuery pulls in.
vi.mock('./useEventsQuery', () => ({
  tourDateToEventRecord: (td: unknown) => td,
}));

import { queryKeys } from './keys';
import {
  prefetchChatEntityPanelData,
  prefetchForRoute,
} from './prefetch-dashboard';

// Perceived-instant guard (JOV-3800): chat entity panels must be warmed under
// the exact query keys the panel hooks read, so opening a panel from an
// entity chip paints content instead of a loading state.
describe('prefetchChatEntityPanelData', () => {
  it('skips chat and calendar warm-up for the synthetic dashboard profile', () => {
    const queryClient = new QueryClient();
    const prefetchQuery = vi.spyOn(queryClient, 'prefetchQuery');

    prefetchChatEntityPanelData(queryClient, E2E_DASHBOARD_PROFILE_ID);
    prefetchForRoute('calendar', queryClient, E2E_DASHBOARD_PROFILE_ID);

    expect(prefetchQuery).not.toHaveBeenCalled();
  });

  it('warms releases, contacts, and events caches under the hook query keys', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    prefetchChatEntityPanelData(queryClient, 'profile-1');

    await vi.waitFor(() => {
      expect(
        queryClient.getQueryData(queryKeys.releases.matrix('profile-1'))
      ).toEqual([{ id: 'rel-1' }]);
      expect(
        queryClient.getQueryData(queryKeys.contacts.list('profile-1'))
      ).toEqual([{ id: 'contact-1' }]);
      expect(
        queryClient.getQueryData(queryKeys.events.list('profile-1'))
      ).toEqual([{ id: 'event-1' }]);
    });
    expect(loaders.releases).toHaveBeenCalledWith({ profileId: 'profile-1' });
    expect(loaders.events).toHaveBeenCalledWith('profile-1');
    expect(loaders.legacy).not.toHaveBeenCalled();
    queryClient.clear();
  });

  it('keeps authorization failures out of the hydrated cache without navigating', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    loaders.releases.mockRejectedValueOnce(new Error('Unauthorized'));
    loaders.events.mockRejectedValueOnce(new Error('Unauthorized'));

    prefetchChatEntityPanelData(queryClient, 'unavailable-profile');
    const keys = [
      queryKeys.releases.matrix('unavailable-profile'),
      queryKeys.events.list('unavailable-profile'),
    ];
    await vi.waitFor(() => {
      for (const key of keys) {
        expect(queryClient.getQueryState(key)?.status).toBe('error');
        expect(queryClient.getQueryData(key)).toBeUndefined();
      }
    });
    expect(loaders.legacy).not.toHaveBeenCalled();
    queryClient.clear();
  });
});
