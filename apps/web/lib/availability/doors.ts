/**
 * Door keys for the availability resolver (JOV-17788).
 *
 * A door is anything a user can reach: a product capability, a route, or a
 * navigation item. Keys are strings so the baseline, the certification ledger
 * and client snapshots all speak the same vocabulary:
 * - `capability:<id>` for `PRODUCT_CAPABILITIES` ids.
 * - `route:<path>` for App Router and marketing routes (`/app/chat`).
 * - `nav:<surface>:<id>` for navigation items (`nav:sidebar-customer:home`).
 */

export const DOOR_KINDS = ['capability', 'route', 'nav'] as const;
export type DoorKind = (typeof DOOR_KINDS)[number];

export type CapabilityDoorKey = `capability:${string}`;
export type RouteDoorKey = `route:${string}`;
export type NavDoorKey = `nav:${string}:${string}`;
export type DoorKey = CapabilityDoorKey | RouteDoorKey | NavDoorKey;

export interface ParsedDoor {
  readonly kind: DoorKind;
  readonly id: string;
}

const CAPABILITY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const NAV_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const ROUTE_PATH = /^\/[^\s?#]*$/u;

export function capabilityDoor(capabilityId: string): CapabilityDoorKey {
  return `capability:${capabilityId}`;
}

export function routeDoor(path: string): RouteDoorKey {
  const trimmed = path.replace(/\/+$/u, '');
  return `route:${trimmed === '' ? '/' : trimmed}`;
}

export function navDoor(surface: string, itemId: string): NavDoorKey {
  return `nav:${surface}:${itemId}`;
}

/** Parse a door key; malformed keys return null so callers fail closed. */
export function parseDoorKey(
  key: string | null | undefined
): ParsedDoor | null {
  if (!key) return null;
  const separator = key.indexOf(':');
  if (separator <= 0) return null;
  const kind = key.slice(0, separator);
  const id = key.slice(separator + 1);
  if (kind === 'capability' && CAPABILITY_ID.test(id)) return { kind, id };
  if (kind === 'route' && ROUTE_PATH.test(id)) return { kind, id };
  if (kind === 'nav' && NAV_ID.test(id)) return { kind, id };
  return null;
}

/** Serializable door → visible map handed to client components. */
export type AvailabilitySnapshot = Readonly<Record<string, boolean>>;
