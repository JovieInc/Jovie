'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback } from 'react';
import { isShellSidebarNavItemActive } from '@/features/dashboard/dashboard-nav/navigation-state';
import type { NavItem } from '@/features/dashboard/dashboard-nav/types';
import { LiquidGlassMenu } from '@/features/dashboard/organisms/LiquidGlassMenu';
import { useAuthSafe } from '@/hooks/useClerkSafe';
import {
  resolveShellSidebarCanonicalNavigation,
  resolveShellSidebarFollowUpNavigation,
} from '@/lib/app-shell/sidebar-ia';
import { visibleNavItems } from '@/lib/availability/visibility';
import {
  isOperatorNavigationHrefActive,
  OPERATOR_NAV_ITEMS,
  type OperatorNavItem,
} from './operator-navigation';

const SHELL_SLOT_REGISTRY_ID: Record<string, OperatorNavItem['registryId']> = {
  home: 'overview',
  library: 'shipping',
  audience: 'people',
  presence: 'operations',
  inbox: 'inbox',
};

function toOperatorShellItem(item: NavItem): OperatorNavItem {
  const registryId = SHELL_SLOT_REGISTRY_ID[item.id] ?? 'ops';
  return {
    ...item,
    label: item.name,
    registryId,
    section: 'workspaces',
  };
}

const SHELL_OPERATOR_ITEMS = visibleNavItems('sidebar-ov', [
  ...resolveShellSidebarCanonicalNavigation('ov'),
  ...resolveShellSidebarFollowUpNavigation('ov'),
]).map(toOperatorShellItem);

const SHELL_OPERATOR_HREFS = new Set(
  SHELL_OPERATOR_ITEMS.map(item => item.href)
);

const PRIMARY_OPERATOR_ITEMS = SHELL_OPERATOR_ITEMS.slice(0, 4);
const EXPANDED_OPERATOR_ITEMS = [
  ...SHELL_OPERATOR_ITEMS.slice(4),
  ...OPERATOR_NAV_ITEMS.filter(item => !SHELL_OPERATOR_HREFS.has(item.href)),
];

export function OperatorMobileNavigation(): React.JSX.Element {
  const { signOut } = useAuthSafe();
  const searchParams = useSearchParams();
  const handleSignOut = useCallback(async () => {
    await signOut({ redirectUrl: '/' });
  }, [signOut]);

  return (
    <LiquidGlassMenu
      primaryItems={PRIMARY_OPERATOR_ITEMS}
      expandedItems={EXPANDED_OPERATOR_ITEMS}
      navigationLabel='OV Mobile Navigation'
      expandedNavigationLabel='OV Navigation Menu'
      onSignOut={handleSignOut}
      isItemActive={(item, activePathname) => {
        if (SHELL_SLOT_REGISTRY_ID[item.id]) {
          return isShellSidebarNavItemActive(
            'ov',
            { id: item.id, href: item.href },
            activePathname,
            searchParams
          );
        }
        return isOperatorNavigationHrefActive(activePathname, item.href);
      }}
      inFlow
      className='lg:hidden'
    />
  );
}
