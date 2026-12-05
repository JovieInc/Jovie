'use client';

import dynamic from 'next/dynamic';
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

// The connected badge pulls in the task queries; keep them out of every
// shell route's initial bundle (admin and operator shells ship no Tasks row).
const ConnectedTasksNavCount = dynamic(
  () =>
    import('@/lib/app-shell/ConnectedTasksNavCount').then(
      module => module.ConnectedTasksNavCount
    ),
  { ssr: false }
);

/** Adds the live open-task count as the badge on the Tasks row. */
export function withTasksCount(item: NavItem): NavItem {
  return item.id === 'tasks'
    ? { ...item, badge: <ConnectedTasksNavCount /> }
    : item;
}
