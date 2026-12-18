'use client';

import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { TasksNavCount } from '@/components/features/dashboard/dashboard-nav/TasksNavCount';
import { usePlanGate } from '@/lib/queries';
import { useTaskStatsQuery } from '@/lib/queries/useTasksQuery';

/**
 * Live open-task count from the existing task stats query.
 *
 * The stats server action throws `TasksUpgradeRequiredError` for plans without
 * the Tasks workspace, which Next.js answers with HTTP 500. The badge sits in
 * every shell route, so only query once billing confirms access.
 */
export function ConnectedTasksNavCount() {
  const { selectedProfile } = useDashboardData();
  const { canAccessTasksWorkspace, isLoading, isError } = usePlanGate();
  const enabled = canAccessTasksWorkspace && !isLoading && !isError;
  const { data } = useTaskStatsQuery(selectedProfile?.id, { enabled });
  if (!enabled) return null;
  return <TasksNavCount count={data?.activeTodoCount ?? 0} />;
}
