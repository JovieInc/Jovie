/**
 * Door inventory for the availability resolver (JOV-17788).
 *
 * A door is anything a user can reach: a product capability, a public
 * marketing route bound to a capability, or an app navigation item. Each is
 * keyed separately, so a new public route to an already-baselined capability
 * is a new door.
 */
import {
  artistSettingsNavigation,
  canonicalSidebarNavigation,
  desktopMoreNavigation,
  followUpNavigation,
  mobileExpandedNavigation,
  mobilePrimaryNavigation,
  paymentsNavItem,
  primaryNavigation,
  settingsNavItem,
  userSettingsNavigation,
} from '@/components/features/dashboard/dashboard-nav/config';
import { APP_ROUTES } from '@/constants/routes';
import {
  PRODUCT_CAPABILITIES,
  ROUTE_CAPABILITY_BINDINGS,
} from '@/data/product-truth/registry';
import { type DoorId, doorId } from './resolve';

interface NavLike {
  readonly id?: string;
  readonly href?: string;
}

function navKey(item: NavLike): string | null {
  return item.id || item.href || null;
}

export function collectDoors(): readonly DoorId[] {
  const doors = new Set<DoorId>();
  for (const id of Object.keys(PRODUCT_CAPABILITIES)) {
    doors.add(doorId('capability', id));
  }
  for (const route of Object.keys(ROUTE_CAPABILITY_BINDINGS)) {
    doors.add(doorId('route', route));
  }
  const navGroups: readonly (readonly NavLike[])[] = [
    primaryNavigation,
    followUpNavigation,
    canonicalSidebarNavigation,
    desktopMoreNavigation,
    mobilePrimaryNavigation,
    mobileExpandedNavigation,
    userSettingsNavigation,
    artistSettingsNavigation,
    [settingsNavItem, paymentsNavItem],
  ];
  for (const group of navGroups) {
    for (const item of group) {
      const key = navKey(item);
      if (key) doors.add(doorId('nav', key));
    }
  }
  return [...doors].sort();
}

/** Doors certification may never hide: their gate is the release canary. */
export const CORE_DOORS: ReadonlySet<DoorId> = new Set<DoorId>([
  doorId('route', APP_ROUTES.SIGNIN),
  doorId('route', APP_ROUTES.SIGNUP),
  doorId('route', APP_ROUTES.PRICING),
  doorId('route', APP_ROUTES.SETTINGS_BILLING),
]);
