'use client';

import dynamic from 'next/dynamic';
import type { NavItem } from '@/components/features/dashboard/dashboard-nav/types';

// The connected badge pulls in the task queries; keep them out of every
// shell route's initial bundle (admin and operator shells ship no Tasks row).
const ConnectedTasksNavCount = dynamic(
  () =>
    import('./ConnectedTasksNavCount').then(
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
