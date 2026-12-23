import {
  AVAILABILITY_BASELINE,
  type AvailabilityBaseline,
  isGrandfathered,
} from './baseline';
import { isCoreDoor } from './core-doors';
import {
  type AvailabilitySnapshot,
  commandDoor,
  type DoorKey,
  navDoor,
  parseDoorKey,
  type RouteDoorKey,
  routeDoor,
} from './doors';
import { REGISTERED_DOOR_KEYS } from './registry';

/**
 * Synchronous door visibility for the surfaces that list doors (JOV-17792):
 * nav, settings, the command menu, marketing navigation and the sitemap.
 *
 * Same answer as `resolveAvailability` without entitlements: core and
 * grandfathered doors are visible; any other door is visible only when the
 * server's availability snapshot (`getRegisteredDoorSnapshot`) says the ledger
 * certified it. No snapshot, or a door missing from it, means hidden.
 */
export interface DoorVisibilityContext {
  readonly snapshot?: AvailabilitySnapshot | null;
  readonly baseline?: AvailabilityBaseline;
}

export function isDoorVisible(
  door: string,
  ctx: DoorVisibilityContext = {}
): boolean {
  if (!parseDoorKey(door)) return false;
  if (isCoreDoor(door)) return true;
  if (isGrandfathered(door as DoorKey, ctx.baseline ?? AVAILABILITY_BASELINE)) {
    return true;
  }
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

type SegmentKind = 'static' | 'dynamic' | 'catch-all' | 'optional-catch-all';

interface RoutePattern {
  readonly door: RouteDoorKey;
  readonly segments: readonly { kind: SegmentKind; value: string }[];
}

function segmentKind(segment: string): SegmentKind {
  if (segment === '*' || /^\[\.\.\.[^\]]+\]$/u.test(segment))
    return 'catch-all';
  if (/^\[\[\.\.\.[^\]]+\]\]$/u.test(segment)) return 'optional-catch-all';
  if (/^\[[^\]]+\]$/u.test(segment)) return 'dynamic';
  return 'static';
}

function splitPath(path: string): string[] {
  return path.split('/').filter(Boolean);
}

function toPattern(door: RouteDoorKey): RoutePattern {
  return {
    door,
    segments: splitPath(door.slice('route:'.length)).map(value => ({
      kind: segmentKind(value),
      value,
    })),
  };
}

function matches(pattern: RoutePattern, parts: readonly string[]): boolean {
  const { segments } = pattern;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (segment.kind === 'catch-all') return parts.length > i;
    if (segment.kind === 'optional-catch-all') return true;
    if (i >= parts.length) return false;
    if (segment.kind === 'static' && segment.value !== parts[i]) return false;
  }
  return parts.length === segments.length;
}

const SPECIFICITY: Readonly<Record<SegmentKind, number>> = {
  static: 3,
  dynamic: 2,
  'catch-all': 1,
  'optional-catch-all': 0,
};

/** Next.js precedence: a static segment beats a dynamic one, then catch-alls. */
function compareSpecificity(a: RoutePattern, b: RoutePattern): number {
  const length = Math.max(a.segments.length, b.segments.length);
  for (let i = 0; i < length; i++) {
    const left = a.segments[i] ? SPECIFICITY[a.segments[i].kind] : -1;
    const right = b.segments[i] ? SPECIFICITY[b.segments[i].kind] : -1;
    if (left !== right) return right - left;
  }
  return 0;
}

let knownPatterns: readonly RoutePattern[] | null = null;

function routePatterns(): readonly RoutePattern[] {
  knownPatterns ??= [
    ...new Set([
      ...Object.keys(AVAILABILITY_BASELINE.doors),
      ...REGISTERED_DOOR_KEYS,
    ]),
  ]
    .filter((door): door is RouteDoorKey => door.startsWith('route:'))
    .map(toPattern)
    .sort(compareSpecificity);
  return knownPatterns;
}

function normalizePath(href: string): string {
  const path = href.split(/[?#]/u)[0] ?? '';
  return routeDoor(path).slice('route:'.length);
}

/**
 * The route door that serves a concrete pathname (`/blog/my-post` →
 * `route:/blog/[slug]`), or null when no known door serves it.
 */
export function routeDoorForPath(href: string): RouteDoorKey | null {
  const parts = splitPath(normalizePath(href));
  return routePatterns().find(pattern => matches(pattern, parts))?.door ?? null;
}

/**
 * Whether a link to `href` may be listed. Links that are not same-site
 * paths (`https:`, `mailto:`) are not doors and pass; a path no known door
 * serves fails closed.
 */
export function isPathVisible(
  href: string,
  ctx: DoorVisibilityContext = {}
): boolean {
  if (!href.startsWith('/') || href.startsWith('//')) return true;
  const door = routeDoorForPath(href);
  return door !== null && isDoorVisible(door, ctx);
}
