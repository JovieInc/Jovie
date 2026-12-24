import {
  artistSettingsNavigation,
  audienceNavItem,
  calendarNavItem,
  chatNavItem,
  contactsNavItem,
  homeNavItem,
  libraryNavItem,
  linksNavItem,
  paymentsNavItem,
  presenceNavItem,
  settingsNavItem,
  tasksNavItem,
  userSettingsNavigation,
} from '@/components/features/dashboard/dashboard-nav/config';
import type { NavItem } from '@/components/features/dashboard/dashboard-nav/types';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing/routeManifest';
import {
  type CapabilityDefinition,
  PRODUCT_CAPABILITIES,
  ROUTE_CAPABILITY_BINDINGS,
} from '@/data/product-truth/registry';
import {
  resolveShellSidebarCanonicalNavigation,
  resolveShellSidebarFollowUpNavigation,
  type ShellSidebarWorkspace,
  shellSidebarChatNavItem,
} from '@/lib/app-shell/sidebar-ia';
import { buildCommands } from '@/lib/commands/registry';
import {
  capabilityDoor,
  commandDoor,
  type DoorKey,
  navDoor,
  routeDoor,
} from './doors';

/**
 * Every door reachable on main (JOV-17788), from the sources that render it.
 * Used only by the baseline generator and its sync test; the resolver reads
 * the committed baseline, never these imports.
 *
 * - Capabilities: every `PRODUCT_CAPABILITIES` record whose `access` is not
 *   `unavailable` (an unavailable capability has no door to grandfather).
 * - Routes: App Router pages (the inventory `scripts/product-crawl` crawls,
 *   passed in by the caller), marketing manifest URLs that are still served,
 *   and `ROUTE_CAPABILITY_BINDINGS`.
 * - Nav: dashboard nav items, settings nav, and the shell sidebar for the
 *   customer and operator workspaces.
 * - Commands: every command menu entry, with discoverability flags on, so a
 *   flagged entry is a door before its flag flips (JOV-17792).
 */

export interface LiveDoorSources {
  /** App Router page routes, e.g. `buildManifest().inventory` pages. */
  readonly appPageRoutes: readonly string[];
}

function capabilityDoors(): DoorKey[] {
  return Object.entries(
    PRODUCT_CAPABILITIES as Readonly<Record<string, CapabilityDefinition>>
  )
    .filter(([, definition]) => definition.access !== 'unavailable')
    .map(([id]) => capabilityDoor(id));
}

function routeDoors(appPageRoutes: readonly string[]): DoorKey[] {
  const marketing = MARKETING_ROUTE_MANIFEST.filter(
    entry => entry.status !== 'removed' && entry.url.startsWith('/')
  ).map(entry => entry.url);
  return [
    ...appPageRoutes,
    ...marketing,
    ...Object.keys(ROUTE_CAPABILITY_BINDINGS),
  ].map(routeDoor);
}

function flatten(items: readonly NavItem[]): NavItem[] {
  return items.flatMap(item => [item, ...flatten(item.children ?? [])]);
}

function navDoorsFor(surface: string, items: readonly NavItem[]): DoorKey[] {
  return flatten(items).map(item => navDoor(surface, item.id));
}

function sidebarDoors(workspace: ShellSidebarWorkspace): DoorKey[] {
  return navDoorsFor(`sidebar-${workspace}`, [
    shellSidebarChatNavItem(workspace),
    ...resolveShellSidebarCanonicalNavigation(workspace),
    ...resolveShellSidebarFollowUpNavigation(workspace),
  ]);
}

function navDoors(): DoorKey[] {
  return [
    ...sidebarDoors('customer'),
    ...sidebarDoors('ov'),
    ...navDoorsFor('dashboard', [
      homeNavItem,
      chatNavItem,
      libraryNavItem,
      contactsNavItem,
      presenceNavItem,
      linksNavItem,
      audienceNavItem,
      calendarNavItem,
      tasksNavItem,
      settingsNavItem,
    ]),
    ...navDoorsFor('settings-user', userSettingsNavigation),
    ...navDoorsFor('settings-artist', artistSettingsNavigation),
    ...navDoorsFor('settings-user', [paymentsNavItem]),
  ];
}

function commandDoors(): DoorKey[] {
  return buildCommands({ youtubeWorkspaceNav: true, jovieWorkNav: true }).map(
    command => commandDoor(command.id)
  );
}

export function collectLiveDoors(sources: LiveDoorSources): DoorKey[] {
  return [
    ...new Set([
      ...capabilityDoors(),
      ...routeDoors(sources.appPageRoutes),
      ...navDoors(),
      ...commandDoors(),
    ]),
  ].sort();
}
