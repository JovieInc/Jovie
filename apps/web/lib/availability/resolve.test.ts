import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY_BASELINE } from './baseline';
import {
  DAY_ZERO_DOORS,
  DAY_ZERO_SERVED_BUILD,
  DAY_ZERO_SHA256,
  dayZeroViolations,
} from './day-zero';
import { CORE_DOORS, collectDoors } from './doors';
import {
  type AvailabilityBaseline,
  type CertificationVerdict,
  type DoorId,
  NO_CERTIFICATION_EVIDENCE,
  resolveAvailability,
  toFlagEvaluation,
} from './resolve';

const baseline = (grandfathered: DoorId[]): AvailabilityBaseline => ({
  schema: 'jovie-availability-baseline/v1',
  servedBuild: 'test',
  generatedAt: '2026-12-22T00:00:00.000Z',
  grandfathered,
});

const source = (verdicts: Record<string, CertificationVerdict>) => ({
  verdict: (door: DoorId) => verdicts[door] ?? 'unknown',
});

describe('resolveAvailability', () => {
  const known = new Set<DoorId>([
    'capability:voice',
    'capability:new-thing',
    'route:/voice',
    'route:/voice-studio',
    'nav:staff-tools',
  ]);

  it('keeps a served-only (baselined) door on its existing access even when certification fails', () => {
    const decision = resolveAvailability('capability:voice', {
      knownDoors: known,
      baseline: baseline(['capability:voice']),
      certification: source({ 'capability:voice': 'not-certified' }),
    });
    expect(decision).toEqual({
      exposure: 'existing-gates',
      reason: 'grandfathered',
    });
  });

  it('does not grandfather a door that exists only on main: hidden until certified', () => {
    const context = {
      knownDoors: known,
      baseline: baseline(['capability:voice']),
      certification: NO_CERTIFICATION_EVIDENCE,
    };
    expect(resolveAvailability('capability:new-thing', context)).toEqual({
      exposure: 'hidden',
      reason: 'certification-unknown',
    });
    expect(
      resolveAvailability('capability:new-thing', {
        ...context,
        certification: source({ 'capability:new-thing': 'not-certified' }),
      })
    ).toEqual({ exposure: 'hidden', reason: 'not-certified' });
  });

  it('treats a new public route to an already-baselined capability as a new door', () => {
    const decision = resolveAvailability('route:/voice-studio', {
      knownDoors: known,
      baseline: baseline(['capability:voice', 'route:/voice']),
      certification: NO_CERTIFICATION_EVIDENCE,
    });
    expect(decision.exposure).toBe('hidden');
  });

  it('never widens access: a certified door is still decided by its existing gates', () => {
    const decision = resolveAvailability('nav:staff-tools', {
      knownDoors: known,
      baseline: baseline([]),
      certification: source({ 'nav:staff-tools': 'certified' }),
    });
    // "existing-gates" means entitlement, publication, indexability and holds
    // still apply; availability adds no access of its own.
    expect(decision).toEqual({
      exposure: 'existing-gates',
      reason: 'certified',
    });
    expect(toFlagEvaluation(decision).flagMetadata.availabilityReason).toBe(
      'certified'
    );
  });

  it('fails closed on an unknown door', () => {
    expect(
      resolveAvailability('route:/nowhere', {
        knownDoors: known,
        baseline: baseline(['route:/nowhere']),
        certification: source({ 'route:/nowhere': 'certified' }),
      })
    ).toEqual({ exposure: 'hidden', reason: 'unknown-door' });
  });

  it('never hides a core door', () => {
    for (const door of CORE_DOORS) {
      expect(
        resolveAvailability(door, {
          knownDoors: new Set(),
          baseline: baseline([]),
          certification: source({ [door]: 'not-certified' }),
          coreDoors: CORE_DOORS,
        })
      ).toEqual({ exposure: 'existing-gates', reason: 'core' });
    }
  });

  it('maps decisions onto an OpenFeature-shaped boolean evaluation', () => {
    expect(
      toFlagEvaluation({ exposure: 'hidden', reason: 'unknown-door' })
    ).toMatchObject({
      value: false,
      reason: 'ERROR',
    });
    expect(
      toFlagEvaluation({ exposure: 'hidden', reason: 'certification-unknown' })
    ).toMatchObject({ value: false, reason: 'DEFAULT' });
    expect(
      toFlagEvaluation({ exposure: 'existing-gates', reason: 'grandfathered' })
    ).toMatchObject({ value: true, reason: 'STATIC' });
  });
});

describe('day-zero baseline', () => {
  it('was taken from a served build and grandfathers every door main can reach today', () => {
    expect(AVAILABILITY_BASELINE.servedBuild).toMatch(/^[0-9a-f]{7,40}$/);
    const grandfathered = new Set(AVAILABILITY_BASELINE.grandfathered);
    // Day zero: served build and main have the same doors, so nothing users
    // can reach today resolves hidden. Later doors are judged by certification.
    const reachableToday = collectDoors().filter(door =>
      grandfathered.has(door)
    );
    expect(reachableToday.length).toBeGreaterThan(0);
    for (const door of reachableToday) {
      expect(
        resolveAvailability(door, {
          knownDoors: new Set(collectDoors()),
          baseline: AVAILABILITY_BASELINE,
          certification: NO_CERTIFICATION_EVIDENCE,
          coreDoors: CORE_DOORS,
        }).exposure
      ).toBe('existing-gates');
    }
  });

  it('only shrinks from the immutable day-zero set, so two green PRs combine and no door is grandfathered later', () => {
    // A door another PR adds is not in this list and resolves hidden; a door
    // another PR removes leaves a stale entry that the intersection above
    // ignores, and removals by two PRs stay a subset together. Growth, or a
    // swap that keeps the count, would grandfather an uncertified door.
    expect(
      createHash('sha256').update(DAY_ZERO_DOORS.join('\n')).digest('hex')
    ).toBe(DAY_ZERO_SHA256);
    expect(AVAILABILITY_BASELINE.servedBuild).toBe(DAY_ZERO_SERVED_BUILD);
    expect(dayZeroViolations(AVAILABILITY_BASELINE.grandfathered)).toEqual([]);
  });

  it('fails a same-count swap and an addition, and passes a removal', () => {
    const [first, ...rest] = DAY_ZERO_DOORS;
    expect(dayZeroViolations([...rest, 'capability:swapped-in'])).toEqual([
      'capability:swapped-in',
    ]);
    expect(dayZeroViolations([...DAY_ZERO_DOORS, 'route:/added'])).toEqual([
      'route:/added',
    ]);
    expect(dayZeroViolations(rest)).toEqual([]);
    expect(dayZeroViolations([first])).toEqual([]);
    expect(dayZeroViolations([])).toEqual([]);
  });

  it('is sorted and free of duplicates so regeneration diffs stay reviewable', () => {
    const list = [...AVAILABILITY_BASELINE.grandfathered];
    expect(list).toEqual([...new Set(list)].sort());
  });
});
