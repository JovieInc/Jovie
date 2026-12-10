'use client';

import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { TasksNavCount } from '@/components/features/dashboard/dashboard-nav/TasksNavCount';
import { usePlanGate } from '@/lib/queries/usePlanGate';
import { useTaskStatsQuery } from '@/lib/queries/useTasksQuery';

/** Live open-task count from the existing task stats query. */
export function ConnectedTasksNavCount() {
  const { selectedProfile } = useDashboardData();
  const { canAccessTasksWorkspace, isLoading, isError } = usePlanGate();
  const enabled = canAccessTasksWorkspace && !isLoading && !isError;
  const { data } = useTaskStatsQuery(selectedProfile?.id, { enabled });
  if (!enabled) return null;
  return <TasksNavCount count={data?.activeTodoCount ?? 0} />;
}
