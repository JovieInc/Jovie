import { describe, expect, it } from 'vitest';
import { buildManifest } from '../../../../scripts/artist-launch-contract.mjs';
import {
  AVAILABILITY_BASELINE,
  AVAILABILITY_BASELINE_SCHEMA,
} from './baseline';
import { capabilityDoor, parseDoorKey, routeDoor } from './doors';
import { collectLiveDoors } from './live-doors';
import { resolveAvailability } from './resolve';

// Combine-safe: a door missing from the baseline fails (growth); a stale
// entry for a door that no longer exists passes, so two green PRs combine.
const appPageRoutes = buildManifest().inventory.flatMap(entry =>
  entry.kind === 'page' && entry.route ? [entry.route] : []
);
const liveDoors = collectLiveDoors({ appPageRoutes });

describe('availability baseline', () => {
  it('contains every door reachable on main', () => {
    const missing = liveDoors.filter(
      door => !Object.hasOwn(AVAILABILITY_BASELINE.doors, door)
    );
    expect(
      missing,
      'Doors missing from the availability baseline. Run pnpm availability:baseline --write.'
    ).toEqual([]);
  });

  it('is a sorted generated file', () => {
    expect(AVAILABILITY_BASELINE.schema).toBe(AVAILABILITY_BASELINE_SCHEMA);
    const doors = Object.keys(AVAILABILITY_BASELINE.doors);
    expect(doors).toEqual([...doors].sort());
    expect(new Set(Object.values(AVAILABILITY_BASELINE.doors))).toEqual(
      new Set(['grandfathered'])
    );
  });

  it('covers each door source', () => {
    expect(appPageRoutes.length).toBeGreaterThan(100);
    expect(liveDoors).toEqual(
      expect.arrayContaining([
        capabilityDoor('smart-links'),
        routeDoor('/'),
        routeDoor('/app/chat'),
        routeDoor('/smart-links'),
        'nav:sidebar-customer:home',
        'nav:sidebar-ov:inbox',
        'nav:settings-user:billing',
      ])
    );
  });

  it('holds only well-formed door keys that resolve available', async () => {
    for (const door of Object.keys(AVAILABILITY_BASELINE.doors)) {
      expect(parseDoorKey(door), door).not.toBeNull();
      await expect(resolveAvailability(door)).resolves.toMatchObject({
        state: 'available',
        reason: 'grandfathered',
      });
    }
  });
});
