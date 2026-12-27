'use client';

import { QueryClientContext } from '@tanstack/react-query';
import { useCallback, useContext, useSyncExternalStore } from 'react';
import { queryKeys } from '@/lib/queries/keys';
import type { TaskListResult, TaskStats } from '@/lib/tasks/types';
import {
  type InboxNavigationAvailability,
  resolveWaitingAvailability,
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
      if (!client || !profileId) return 0;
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
        return home.data.nextCursor
          ? Math.max(home.data.tasks.length, total ?? 0)
          : home.data.tasks.length;
      }
      return total ?? 0;
    },
    () => 0
  );
  if (!waiting) return reviews;
  return resolveWaitingAvailability(reviews?.pendingCount ?? 0, waiting);
}
