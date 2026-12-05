import type { QueryClient } from '@tanstack/react-query';
import { getTasks } from '@/app/app/(shell)/dashboard/tasks/task-actions';
import { loadTourDatesForActiveProfile } from '@/app/app/(shell)/dashboard/tour-dates/actions';
import { E2E_DASHBOARD_PROFILE_ID } from '@/lib/app-shell/e2e-dashboard-profile';
import { loadReleaseMatrixForProfile } from '@/lib/releases/release-matrix-loader';
import { DEFAULT_TASK_WORKSPACE_FILTERS } from '@/lib/tasks/query-defaults';
import type { DashboardContact } from '@/types/contacts';
import { FREQUENT_CACHE } from './cache-strategies';
import { createQueryFn, fetchWithTimeout } from './fetch';
import { queryKeys } from './keys';
import { tourDateToEventRecord } from './useEventsQuery';

const fetchEarnings = createQueryFn('/api/dashboard/earnings');

/**
 * Prefetch dashboard page data into TanStack Query cache on nav hover.
 *
 * Maps dashboard route IDs to their primary query keys and fetch functions
 * so hovering a nav link warms the cache before the user clicks. Uses
 * FREQUENT_CACHE staleTime to avoid re-prefetching on rapid hover events.
 */
export function prefetchForRoute(
  routeId: string,
  queryClient: QueryClient,
  profileId: string | undefined
): void {
  if (!profileId || profileId === E2E_DASHBOARD_PROFILE_ID) return;

  const { staleTime } = FREQUENT_CACHE;

  switch (routeId) {
    case 'library':
    case 'releases':
      queryClient.prefetchQuery({
        queryKey: queryKeys.releases.matrix(profileId),
        queryFn: () => loadReleaseMatrixForProfile({ profileId }),
        staleTime,
      });
      break;
    case 'contacts':
      queryClient.prefetchQuery({
        queryKey: queryKeys.contacts.list(profileId),
        queryFn: ({ signal }) =>
          fetchWithTimeout<DashboardContact[]>(
            `/api/dashboard/contacts?profileId=${encodeURIComponent(profileId)}`,
            { signal }
          ),
        staleTime,
      });
      break;
    case 'calendar':
      queryClient.prefetchQuery({
        queryKey: queryKeys.events.list(profileId),
        queryFn: async () => {
          const dates = await loadTourDatesForActiveProfile(profileId);
          return dates.map(tourDateToEventRecord);
        },
        staleTime,
      });
      queryClient.prefetchQuery({
        queryKey: queryKeys.releases.matrix(profileId),
        queryFn: () => loadReleaseMatrixForProfile({ profileId }),
        staleTime,
      });
      break;
    case 'audience':
      // Audience is SSR-first (first page awaited on the route). A hover warm
      // can occupy the infinite-query cache and block newer SSR initialData
      // (Tim native-first audit / JOV-12668). Stock/SSR-only wins ties — do
      // not reintroduce a nav warm without a matched authenticated
      // hover→navigate A/B proving faster first usable rows, no request-budget
      // regression, and correct freshness when SSR is newer. ASR-043.
      break;
    case 'presence':
      // Identity (/app/presence) is ProfilesWorkspace (connection suggestions),
      // not the legacy DSP presence loader. Warming dspEnrichment.presence is a
      // dead cache write that burns the request budget (ASR-043). Identity is
      // SSR-first via loadProfilesWorkspaceData; do not invent a second warm.
      break;
    case 'earnings':
      queryClient.prefetchQuery({
        queryKey: queryKeys.earnings.stats(),
        queryFn: fetchEarnings,
        staleTime,
      });
      break;
    case 'tasks':
      queryClient.prefetchQuery({
        queryKey: queryKeys.tasks.list(
          profileId,
          DEFAULT_TASK_WORKSPACE_FILTERS
        ),
        queryFn: () => getTasks(DEFAULT_TASK_WORKSPACE_FILTERS),
        staleTime,
      });
      break;
    // 'profile' is chat-driven — no data prefetch needed
  }
}

/**
 * Warm the caches behind the chat entity right panels (releases matrix,
 * contacts, events) so opening a panel from an entity chip paints content
 * immediately instead of a loading state. Keys and fetchers mirror
 * useReleasesQuery / useContactsQuery / useEventsQuery exactly.
 */
export function prefetchChatEntityPanelData(
  queryClient: QueryClient,
  profileId: string
): void {
  if (profileId === E2E_DASHBOARD_PROFILE_ID) return;

  const { staleTime } = FREQUENT_CACHE;

  queryClient.prefetchQuery({
    queryKey: queryKeys.releases.matrix(profileId),
    queryFn: () => loadReleaseMatrixForProfile({ profileId }),
    staleTime,
  });
  queryClient.prefetchQuery({
    queryKey: queryKeys.contacts.list(profileId),
    queryFn: ({ signal }) =>
      fetchWithTimeout<DashboardContact[]>(
        `/api/dashboard/contacts?profileId=${encodeURIComponent(profileId)}`,
        { signal }
      ),
    staleTime,
  });
  queryClient.prefetchQuery({
    queryKey: queryKeys.events.list(profileId),
    queryFn: async () => {
      const dates = await loadTourDatesForActiveProfile(profileId);
      return dates.map(tourDateToEventRecord);
    },
    staleTime,
  });
}
