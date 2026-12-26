'use client';

import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { TasksNavCount } from '@/components/features/dashboard/dashboard-nav/TasksNavCount';
import { usePlanGate } from '@/lib/queries';
import { useTaskStatsQuery } from '@/lib/queries/useTasksQuery';

/**
 * Waiting items, including reviews when connected to the shared inbox.
 *
 * The stats server action throws `TasksUpgradeRequiredError` for plans without
 * the Tasks workspace, which Next.js answers with HTTP 500. The badge sits in
 * every shell route, so only query once billing confirms access.
 */
export function ConnectedTasksNavCount() {
  const { selectedProfile, inboxNavigation } = useDashboardData();
  const { canAccessTasksWorkspace, isLoading } = usePlanGate();
  const { data } = useTaskStatsQuery(selectedProfile?.id, {
    enabled: !isLoading && canAccessTasksWorkspace,
  });
  const count = inboxNavigation
    ? inboxNavigation.pendingCount
    : data?.waitingTaskCount;
  return count == null ? null : <TasksNavCount count={count} />;
}
