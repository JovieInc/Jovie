import { isCoreDoor } from './core-doors';
import {
  type AvailabilitySnapshot,
  commandDoor,
  navDoor,
  parseDoorKey,
  type RouteDoorKey,
  routeDoor,
} from './doors';
import { DOOR_REGISTRY } from './registry';

/**
 * Synchronous door visibility for the surfaces that list doors (JOV-17792):
 * nav, settings, the command menu, marketing navigation and the sitemap.
 *
 * Only registered doors can be hidden: a grandfathered door is never in the
 * registry (`baseline.test.ts`), and a door in neither cannot merge
 * (`scripts/company-guards/door-registration-check.mjs`). So listing surfaces
 * read the small registry, never the baseline, which keeps the baseline out of
 * client bundles. A registered door is visible only when the server's
 * availability snapshot (`getRegisteredDoorSnapshot`) says the ledger
 * certified it. Routes still gate on the full resolver (`requireDoor`).
 */
export interface DoorVisibilityContext {
  readonly snapshot?: AvailabilitySnapshot | null;
  readonly registry?: Readonly<Record<string, unknown>>;
}

export function isDoorVisible(
  door: string,
  ctx: DoorVisibilityContext = {}
): boolean {
  if (!parseDoorKey(door)) return false;
  if (isCoreDoor(door)) return true;
  if (!Object.hasOwn(ctx.registry ?? DOOR_REGISTRY.doors, door)) return true;
  return ctx.snapshot?.[door] === true;
}

interface DoorItem {
  readonly id: string;
  readonly children?: readonly DoorItem[];
}

/** Nav items whose `nav:<surface>:<id>` door is visible, children included. */
export function visibleNavItems<T extends DoorItem>(
  surface: string,
  items: readonly T[],
  ctx: DoorVisibilityContext = {}
): T[] {
  return items.flatMap(item => {
    if (!isDoorVisible(navDoor(surface, item.id), ctx)) return [];
    if (!item.children) return [item];
    return [
      { ...item, children: visibleNavItems(surface, item.children, ctx) },
    ];
  });
}

/** Commands whose `command:<id>` door is visible. */
export function visibleCommands<T extends { readonly id: string }>(
  commands: readonly T[],
  ctx: DoorVisibilityContext = {}
): T[] {
  return commands.filter(command =>
    isDoorVisible(commandDoor(command.id), ctx)
  );
}

function splitPath(path: string): string[] {
  return path.split('/').filter(Boolean);
}

/** Next.js segment matching: `[x]` one segment, `[...x]` one or more, `[[...x]]` any. */
function matchesRoute(door: RouteDoorKey, parts: readonly string[]): boolean {
  const segments = splitPath(door.slice('route:'.length));
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (/^\[\[\.\.\.[^\]]+\]\]$/u.test(segment)) return true;
    if (/^\[\.\.\.[^\]]+\]$/u.test(segment)) return parts.length > i;
    if (i >= parts.length) return false;
    if (!/^\[[^\]]+\]$/u.test(segment) && segment !== parts[i]) return false;
  }
  return parts.length === segments.length;
}

/** The registered route door that serves a concrete pathname, if any. */
export function registeredRouteDoorForPath(
  href: string,
  ctx: DoorVisibilityContext = {}
): RouteDoorKey | null {
  const path = routeDoor(href.split(/[?#]/u)[0] ?? '').slice('route:'.length);
  const exact = routeDoor(path);
  const registry = ctx.registry ?? DOOR_REGISTRY.doors;
  if (Object.hasOwn(registry, exact)) return exact;
  const parts = splitPath(path);
  return (
    (Object.keys(registry).find(
      door =>
        door.startsWith('route:') && matchesRoute(door as RouteDoorKey, parts)
    ) as RouteDoorKey | undefined) ?? null
  );
}

/**
 * Whether a link to `href` may be listed. Off-site links (`https:`,
 * `mailto:`) are not doors; a same-site path is hidden only while the
 * registered route door that serves it is uncertified.
 */
export function isPathVisible(
  href: string,
  ctx: DoorVisibilityContext = {}
): boolean {
  if (!href.startsWith('/') || href.startsWith('//')) return true;
  const door = registeredRouteDoorForPath(href, ctx);
  return door === null || isDoorVisible(door, ctx);
}
