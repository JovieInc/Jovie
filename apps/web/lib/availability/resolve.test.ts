import { describe, expect, it } from 'vitest';
import { ENTITLEMENT_REGISTRY } from '@/lib/entitlements/registry';
import {
  buildAvailabilityBaseline,
  readAvailabilityBaseline,
} from './baseline';
import { capabilityDoor, navDoor, routeDoor } from './doors';
import type { CertificationLedger } from './ledger';
import { createAvailabilityProvider } from './provider';
import { resolveAvailability } from './resolve';

const failingLedger: CertificationLedger = {
  isCertified: () => {
    throw new Error('ledger down');
  },
};
const denyingLedger: CertificationLedger = { isCertified: () => false };
const certifyingLedger = (...doors: string[]): CertificationLedger => ({
  isCertified: door => doors.includes(door),
});

const baseline = buildAvailabilityBaseline([
  capabilityDoor('smart-links'),
  routeDoor('/app/chat'),
  navDoor('sidebar-customer', 'home'),
]);

const freeEntitlements = {
  ...ENTITLEMENT_REGISTRY.free.booleans,
  ...ENTITLEMENT_REGISTRY.free.limits,
  plan: 'free',
};

describe('resolveAvailability', () => {
  it('opens only the approved claim addresses in the release ledger', async () => {
    for (const path of ['/you', '/u', '/claim/why']) {
      await expect(resolveAvailability(routeDoor(path))).resolves.toMatchObject(
        { state: 'available', reason: 'certified' }
      );
      await expect(
        resolveAvailability(routeDoor(path), { ledger: denyingLedger })
      ).resolves.toMatchObject({ state: 'hidden' });
    }
    await expect(
      resolveAvailability(routeDoor('/you/other'))
    ).resolves.toMatchObject({ state: 'hidden' });
  });

  it('keeps grandfathered doors available when the ledger fails', async () => {
    for (const door of Object.keys(baseline.doors)) {
      await expect(
        resolveAvailability(door, { baseline, ledger: failingLedger })
      ).resolves.toEqual({ door, state: 'available', reason: 'grandfathered' });
      await expect(
        resolveAvailability(door, { baseline, ledger: denyingLedger })
      ).resolves.toMatchObject({ state: 'available' });
    }
  });

  it('hides a new door until the ledger certifies it', async () => {
    const door = routeDoor('/app/brand-new-surface');
    await expect(resolveAvailability(door, { baseline })).resolves.toEqual({
      door,
      state: 'hidden',
      reason: 'not-certified',
    });
    await expect(
      resolveAvailability(door, { baseline, ledger: certifyingLedger(door) })
    ).resolves.toEqual({ door, state: 'available', reason: 'certified' });
  });

  it('hides a new door when the ledger cannot be read', async () => {
    const door = navDoor('sidebar-customer', 'new-place');
    await expect(
      resolveAvailability(door, { baseline, ledger: failingLedger })
    ).resolves.toEqual({ door, state: 'hidden', reason: 'ledger-unavailable' });
  });

  it.each([
    'capability:not-a-real-capability',
    'smart-links',
    'route:no-leading-slash',
    'nav:missing-surface',
    'feature:smart-links',
    '',
  ])('fails closed on unknown door %j, even when certified', async door => {
    await expect(
      resolveAvailability(door, { baseline, ledger: certifyingLedger(door) })
    ).resolves.toEqual({ door, state: 'hidden', reason: 'unknown-door' });
  });

  it('never grants a plan feature: entitlements apply on top', async () => {
    const door = capabilityDoor('smart-links');
    const locked = await resolveAvailability(door, {
      baseline,
      entitlement: {
        entitlements: { ...freeEntitlements, canAccessPreSave: false },
        key: 'canAccessPreSave',
      },
    });
    expect(locked).toMatchObject({
      state: 'locked',
      reason: 'entitlement-denied',
      entitlement: { allowed: false, code: 'ENTITLEMENT_REQUIRED' },
    });

    const granted = await resolveAvailability(door, {
      baseline,
      entitlement: {
        entitlements: { ...freeEntitlements, canAccessPreSave: true },
        key: 'canAccessPreSave',
      },
    });
    expect(granted).toMatchObject({
      state: 'available',
      reason: 'grandfathered',
      entitlement: { allowed: true },
    });
  });

  it('does not let an entitlement reveal a hidden door', async () => {
    const door = routeDoor('/app/brand-new-surface');
    await expect(
      resolveAvailability(door, {
        baseline,
        entitlement: {
          entitlements: { ...freeEntitlements, canAccessPreSave: true },
          key: 'canAccessPreSave',
        },
      })
    ).resolves.toMatchObject({ state: 'hidden', reason: 'not-certified' });
  });
});

describe('readAvailabilityBaseline', () => {
  it('grandfathers nothing from an unknown schema or status', () => {
    const door = capabilityDoor('smart-links');
    expect(
      readAvailabilityBaseline({
        schema: 'jovie.availability-baseline/v0',
        generatedBy: '',
        note: '',
        doors: { [door]: 'grandfathered' },
      }).doors
    ).toEqual({});
    expect(
      readAvailabilityBaseline({ ...baseline, doors: { [door]: 'certified' } })
        .doors
    ).toEqual({});
  });
});

describe('createAvailabilityProvider', () => {
  const provider = createAvailabilityProvider({ baseline });

  it('reports grandfathered doors as a static true resolution', async () => {
    await expect(
      provider.resolveBooleanEvaluation(capabilityDoor('smart-links'), false)
    ).resolves.toEqual({
      value: true,
      variant: 'available',
      reason: 'STATIC',
      flagMetadata: { availabilityReason: 'grandfathered' },
    });
  });

  it('fails closed instead of returning the caller default', async () => {
    await expect(
      provider.resolveBooleanEvaluation('capability:nope', true)
    ).resolves.toEqual({
      value: false,
      variant: 'hidden',
      reason: 'ERROR',
      errorCode: 'FLAG_NOT_FOUND',
      flagMetadata: { availabilityReason: 'unknown-door' },
    });
    await expect(
      provider.resolveBooleanEvaluation(routeDoor('/app/new'), true, {
        ledger: failingLedger,
      })
    ).resolves.toMatchObject({ value: false, errorCode: 'GENERAL' });
  });
});
