import { withTasksCount } from '@/lib/app-shell/withTasksCount';
import { formatInboxPendingWorkLabel } from '@/lib/inbox/navigation-availability';
import type { NavItem } from './types';

export type DashboardNavSection = {
  readonly key: string;
  readonly label?: string;
  readonly items: NavItem[];
};

export function normalizeTrailingSlash(pathname: string): string {
  return pathname === '/' ? pathname : pathname.replace(/\/$/, '');
}

/** Rail Home bell name — never bare "Home" beside the Home nav row. */
export function homeAttentionLabel(
  state: string | undefined,
  total: number | null | undefined,
  minimum?: number
): string {
  const pendingCount =
    total ?? (minimum !== undefined && minimum > 0 ? { minimum } : undefined);
  if (
    state === 'available' &&
    pendingCount !== undefined &&
    (typeof pendingCount !== 'number' || pendingCount > 0)
  ) {
    return `Home — ${formatInboxPendingWorkLabel(pendingCount)}`;
  }
  if (state === 'empty') {
    return 'Home — all caught up';
  }
  return 'Home — notifications';
}

export function buildDashboardNavSections(input: {
  readonly shipRailItems: readonly NavItem[];
  readonly isInSettings: boolean;
  readonly isDemo: boolean;
}): readonly DashboardNavSection[] {
  if (input.isInSettings) {
    return [];
  }
  return [
    {
      key: 'shell',
      items: input.shipRailItems.map(item =>
        item.id === 'tasks' ? withTasksCount(item) : item
      ),
    },
  ];
}
