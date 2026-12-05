'use client';

import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { useTaskStatsQuery } from '@/lib/queries/useTasksQuery';
import type { NavItem } from './types';

/**
 * Open-task count for the Follow-up Tasks row, from the existing task stats
 * query. Renders nothing while loading, on error or at zero.
 */
export function TasksNavCount({ count }: Readonly<{ count: number }>) {
  if (count <= 0) return null;
  return (
    <span
      data-testid='tasks-nav-count'
      className='text-2xs tabular-nums text-tertiary-token'
    >
      {count}
      <span className='sr-only'> open tasks</span>
    </span>
  );
}

function ConnectedTasksNavCount() {
  const { selectedProfile } = useDashboardData();
  const { data } = useTaskStatsQuery(selectedProfile?.id);
  return <TasksNavCount count={data?.activeTodoCount ?? 0} />;
}

/** Adds the live open-task count as the badge on the Tasks row. */
export function withTasksCount(item: NavItem): NavItem {
  return item.id === 'tasks'
    ? { ...item, badge: <ConnectedTasksNavCount /> }
    : item;
}
