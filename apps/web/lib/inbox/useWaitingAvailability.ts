'use client';

import { QueryClientContext } from '@tanstack/react-query';
import { useCallback, useContext, useSyncExternalStore } from 'react';
import {
  displayReading,
  measuredValue,
  screenPair,
} from '@/lib/analytics/invariants';
import { queryKeys } from '@/lib/queries/keys';
import type { TaskListResult, TaskStats } from '@/lib/tasks/types';
import {
  type InboxNavigationAvailability,
  resolveWaitingAvailability,
  UNKNOWN_INBOX_NAVIGATION_AVAILABILITY,
} from './navigation-availability';
import { WAITING_TASKS } from './waiting';

/** Observe the existing plan-gated Tasks badge and Home preview. Never start
 * a request from the shell, including in shells without a Tasks destination. */
export function useWaitingAvailability(
  profileId: string | undefined,
  reviews: InboxNavigationAvailability | undefined
) {
  const client = useContext(QueryClientContext);
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!client || !profileId) return () => {};
      return client.getQueryCache().subscribe(({ query }) => {
        const [scope, kind, id] = query.queryKey;
        if (
          scope === 'tasks' &&
          id === profileId &&
          (kind === 'stats' || kind === 'list')
        )
          notify();
      });
    },
    [client, profileId]
  );
  const waiting = useSyncExternalStore(
    subscribe,
    () => {
      if (!client || !profileId) return undefined;
      const stats = client.getQueryState<TaskStats>([
        ...queryKeys.tasks.stats(profileId),
        null,
      ]);
      const home = client.getQueryState<TaskListResult>(
        queryKeys.tasks.list(profileId, WAITING_TASKS)
      );
      const total = stats?.data?.waitingTaskCount;
      if (
        home?.data &&
        (total === undefined ||
          home.dataUpdatedAt > (stats?.dataUpdatedAt ?? 0))
      ) {
        // A capped preview only proves a lower bound. Wait for uncapped stats.
        return home.data.nextCursor ? undefined : home.data.tasks.length;
      }
      return total;
    },
    () => undefined
  );
  return combineWaitingCounts(reviews, waiting);
}

export function combineWaitingCounts(
  reviews: InboxNavigationAvailability | undefined,
  waiting: number | undefined
): InboxNavigationAvailability {
  const [review, task] = screenPair('home', {
    pendingCount: displayReading(
      reviews?.pendingCount,
      reviews?.state === 'unknown'
    ),
    waitingTaskCount: displayReading(waiting, waiting === undefined),
  });
  const reviewCount = measuredValue(review);
  const taskCount = measuredValue(task);
  if (reviewCount === undefined || taskCount === undefined) {
    // Keep confirmed outstanding work reachable without claiming a combined total.
    const minimumPendingCount = reviewCount ?? taskCount;
    if (minimumPendingCount !== undefined && minimumPendingCount > 0)
      return { state: 'available', pendingCount: null, minimumPendingCount };
    return UNKNOWN_INBOX_NAVIGATION_AVAILABILITY;
  }
  return resolveWaitingAvailability(reviewCount, taskCount);
}
