import { Plus } from 'lucide-react';
import { shellSidebarChatNavItem } from '@/lib/app-shell/sidebar-ia';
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
  pendingCount: number
): string {
  if (state === 'available' && pendingCount > 0) {
    return `Home — ${formatInboxPendingWorkLabel(pendingCount)}`;
  }
  if (state === 'empty') {
    return 'Home — all caught up';
  }
  return 'Home — notifications';
}

export function newChatRowItem(workspace: 'customer' | 'ov'): NavItem {
  const base = shellSidebarChatNavItem(workspace);
  return {
    ...base,
    icon: Plus,
    iconName: 'Plus',
    tone: undefined,
  };
}

export function buildDashboardNavSections(input: {
  readonly sidebarNavigation: readonly NavItem[];
  readonly followUpNavigation: readonly NavItem[];
  readonly isInSettings: boolean;
  readonly isDemo: boolean;
}): readonly DashboardNavSection[] {
  return [
    {
      key: 'primary',
      items: [...input.sidebarNavigation],
    },
    ...(input.isInSettings || input.isDemo
      ? []
      : [
          {
            key: 'follow-up',
            label: 'Follow-up',
            items: input.followUpNavigation.map(withTasksCount),
          },
        ]),
  ];
}
