import { isOperatorNavigationHrefActive } from '@/components/organisms/operator-navigation';
import { APP_ROUTES } from '@/constants/routes';
import type { ShellSidebarWorkspace } from '@/lib/app-shell/sidebar-ia';
import type { NavItem } from './types';

const LIBRARY_ROUTE_ROOTS = [
  APP_ROUTES.LIBRARY,
  APP_ROUTES.LEGACY_DASHBOARD_LIBRARY,
  APP_ROUTES.RELEASES,
  APP_ROUTES.DASHBOARD_RELEASES,
  APP_ROUTES.YOUTUBE_REVIVAL,
] as const;

const AUDIENCE_ROUTE_ROOTS = [
  APP_ROUTES.CONTACTS,
  APP_ROUTES.AUDIENCE,
  APP_ROUTES.INSIGHTS,
  APP_ROUTES.DASHBOARD_CONTACTS,
  APP_ROUTES.DASHBOARD_AUDIENCE,
  APP_ROUTES.LEGACY_DASHBOARD_INSIGHTS,
] as const;

/**
 * Work owns the canonical asset surface, release workspaces, and YouTube
 * ledger, including legacy aliases and nested release-task routes.
 */
export function isLibraryNavigationRoute(pathname: string): boolean {
  const normalizedPathname =
    pathname === '/' ? pathname : pathname.replace(/\/$/, '');

  return LIBRARY_ROUTE_ROOTS.some(
    route =>
      normalizedPathname === route || normalizedPathname.startsWith(`${route}/`)
  );
}

interface NavigationSearchParams {
  getAll(name: string): string[];
}

function normalizePathname(pathname: string): string {
  return pathname === '/' ? pathname : pathname.replace(/\/$/, '');
}

/**
 * Workspace roots own all of their views. Other contextual links still match
 * their query parameters, so Links only selects when its identity panel is open.
 */
export function isShellSidebarNavItemActive(
  workspace: ShellSidebarWorkspace,
  item: Pick<NavItem, 'href' | 'id'>,
  pathname: string,
  searchParams: NavigationSearchParams
): boolean {
  if (workspace === 'ov') {
    if (item.id === 'home') {
      return (
        isOperatorNavigationHrefActive(pathname, APP_ROUTES.ADMIN_NOW) ||
        isOperatorNavigationHrefActive(pathname, APP_ROUTES.OV)
      );
    }
    if (item.id === 'inbox' || item.id === 'tasks') {
      return isOperatorNavigationHrefActive(pathname, item.href);
    }
    return isOperatorNavigationHrefActive(pathname, item.href);
  }
  return isNavigationItemActive(item, pathname, searchParams);
}

export function isNavigationItemActive(
  item: Pick<NavItem, 'href' | 'id'>,
  pathname: string,
  searchParams: NavigationSearchParams
): boolean {
  const normalizedPathname = normalizePathname(pathname);

  if (item.id === 'home') {
    return normalizedPathname === APP_ROUTES.DASHBOARD;
  }

  if (item.id === 'library' && isLibraryNavigationRoute(pathname)) {
    return true;
  }

  if (
    item.id === 'audience' &&
    AUDIENCE_ROUTE_ROOTS.some(
      route =>
        normalizedPathname === route ||
        normalizedPathname.startsWith(`${route}/`)
    )
  ) {
    return true;
  }

  const target = new URL(item.href, 'https://jovie.local');
  const targetPathname = normalizePathname(target.pathname);
  if (
    normalizedPathname !== targetPathname &&
    !normalizedPathname.startsWith(`${targetPathname}/`)
  ) {
    return false;
  }

  for (const key of new Set(target.searchParams.keys())) {
    const expected = target.searchParams.getAll(key);
    const current = searchParams.getAll(key);
    if (!expected.every(value => current.includes(value))) {
      return false;
    }
  }

  return true;
}

/**
 * Navigation identity for `/app` (Home). The header bell carries it once the
 * rail drops the Home row, and the warm probe measures that same id.
 */
export const INBOX_NAVIGATION_ITEM_ID = 'home';

/**
 * Rail destinations for the current chrome. When the header bell owns Home,
 * the rail drops its Home row: the bell (with the unread dot) and New Chat
 * already reach `/app` (Tim 2026-11-14).
 */
export function getRailNavigation<Item extends Pick<NavItem, 'id'>>(
  items: readonly Item[],
  headerOwnsInbox: boolean
): readonly Item[] {
  return headerOwnsInbox
    ? items.filter(item => item.id !== INBOX_NAVIGATION_ITEM_ID)
    : items;
}

/**
 * One selected row at a time. While a destination resolves it takes the
 * selected paint and the still-current page yields it, so `/app` never shows
 * Home and Audience highlighted together. `aria-current` stays on the page.
 */
export function isNavigationItemHighlighted(
  itemId: string,
  isActive: boolean,
  pendingItemId: string | undefined
): boolean {
  return pendingItemId === undefined ? isActive : pendingItemId === itemId;
}

/** Keep the destination, accessible name and current-page state on the same route record. */
export function getNavigationLinkProps(
  item: Pick<NavItem, 'href' | 'id' | 'name'>,
  pathname: string,
  searchParams: NavigationSearchParams
) {
  return {
    href: item.href,
    'aria-label': item.name,
    'aria-current': isNavigationItemActive(item, pathname, searchParams)
      ? ('page' as const)
      : undefined,
    'data-navigation-item-id': item.id,
  };
}
