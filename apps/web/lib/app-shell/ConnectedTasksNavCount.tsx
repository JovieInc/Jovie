'use client';

import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { TasksNavCount } from '@/components/features/dashboard/dashboard-nav/TasksNavCount';
import { useTaskStatsQuery } from '@/lib/queries/useTasksQuery';

/** Live open-task count from the existing task stats query. */
export function ConnectedTasksNavCount() {
  const { selectedProfile } = useDashboardData();
  const { data } = useTaskStatsQuery(selectedProfile?.id);
  return <TasksNavCount count={data?.activeTodoCount ?? 0} />;
}
