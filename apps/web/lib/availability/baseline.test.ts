import { describe, expect, it } from 'vitest';
import { buildManifest } from '../../../../scripts/artist-launch-contract.mjs';
import {
  AVAILABILITY_BASELINE,
  AVAILABILITY_BASELINE_SCHEMA,
} from './baseline';
import { capabilityDoor, commandDoor, parseDoorKey, routeDoor } from './doors';
import { collectLiveDoors } from './live-doors';
import { DOOR_REGISTRY } from './registry';
import { resolveAvailability } from './resolve';

// Combine-safe: a door missing from the baseline fails (growth); a stale
// entry for a door that no longer exists passes, so two green PRs combine.
const appPageRoutes = buildManifest().inventory.flatMap(entry =>
  entry.kind === 'page' && entry.route ? [entry.route] : []
);
const liveDoors = collectLiveDoors({ appPageRoutes });

describe('availability baseline', () => {
  it('accounts for every door reachable on main', () => {
    const missing = liveDoors.filter(
      door =>
        !Object.hasOwn(AVAILABILITY_BASELINE.doors, door) &&
        !Object.hasOwn(DOOR_REGISTRY.doors, door)
    );
    expect(
      missing,
      'New doors must be registered in apps/web/data/availability/door-registry.json; the baseline is frozen.'
    ).toEqual([]);
  });

  it('never registers a door the baseline already grandfathers', () => {
    expect(
      Object.keys(DOOR_REGISTRY.doors).filter(door =>
        Object.hasOwn(AVAILABILITY_BASELINE.doors, door)
      )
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
        commandDoor('go-jovie-work'),
      ])
    );
  });

  it('holds only well-formed door keys that resolve available', async () => {
    for (const door of Object.keys(AVAILABILITY_BASELINE.doors)) {
      expect(parseDoorKey(door), door).not.toBeNull();
      const decision = await resolveAvailability(door);
      expect(decision.state, door).toBe('available');
      expect(['core', 'grandfathered']).toContain(decision.reason);
    }
  });
});
