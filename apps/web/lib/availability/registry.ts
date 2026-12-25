import committedRegistry from '@/data/availability/door-registry.json';
import { type DoorKey, parseDoorKey } from './doors';

/**
 * Door registry (JOV-17792): the one hand-edited list of doors that are not in
 * the frozen baseline. A route, nav item or command added after the baseline
 * froze ships with an entry here and stays hidden until the certification
 * ledger certifies it. `scripts/company-guards/door-registration-check.mjs`
 * fails a PR that adds a door with no entry.
 *
 * `withheldListings` are grandfathered marketing routes held out of navigation
 * and the sitemap; `data/marketing/withheldRoutes.ts` is generated from them.
 */
export const DOOR_REGISTRY_SCHEMA = 'jovie.door-registry/v1';
export const DOOR_REGISTRY_PATH =
  'apps/web/data/availability/door-registry.json';

export interface RegisteredDoor {
  /** Tracking issue that certifies the door, e.g. `JOV-123`. */
  readonly issue: string;
  readonly note?: string;
}

export interface WithheldListing {
  readonly reason: string;
  readonly returnsWhen: string;
  readonly note: string;
  readonly redirectsTo?: string;
}

export interface DoorRegistry {
  readonly doors: Readonly<Record<DoorKey, RegisteredDoor>>;
  readonly withheldListings: Readonly<Record<DoorKey, WithheldListing>>;
}

interface RawDoorRegistry {
  readonly schema: string;
  readonly doors: Readonly<Record<string, RegisteredDoor>>;
  readonly withheldListings: Readonly<Record<string, WithheldListing>>;
}

function wellFormed<T>(
  entries: Readonly<Record<string, T>>
): Record<DoorKey, T> {
  return Object.fromEntries(
    Object.entries(entries).filter(([door]) => parseDoorKey(door) !== null)
  ) as Record<DoorKey, T>;
}

/** An unknown schema registers nothing, so every non-baseline door stays hidden. */
export function readDoorRegistry(raw: RawDoorRegistry): DoorRegistry {
  if (raw.schema !== DOOR_REGISTRY_SCHEMA) {
    return { doors: {}, withheldListings: {} };
  }
  return {
    doors: wellFormed(raw.doors),
    withheldListings: wellFormed(raw.withheldListings),
  };
}

export const DOOR_REGISTRY = readDoorRegistry(committedRegistry);

export const REGISTERED_DOOR_KEYS: readonly DoorKey[] = Object.freeze(
  Object.keys(DOOR_REGISTRY.doors).sort() as DoorKey[]
);
