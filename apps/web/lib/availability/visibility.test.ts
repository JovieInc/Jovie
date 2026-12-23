import { describe, expect, it } from 'vitest';
import { buildAvailabilityBaseline } from './baseline';
import { CORE_ROUTE_PATHS, isCoreDoor } from './core-doors';
import { commandDoor, navDoor, routeDoor } from './doors';
import type { CertificationLedger } from './ledger';
import { resolveAvailability } from './resolve';
import {
  isDoorVisible,
  isPathVisible,
  registeredRouteDoorForPath,
  visibleCommands,
  visibleNavItems,
} from './visibility';

const emptyBaseline = buildAvailabilityBaseline([]);
const failingLedger: CertificationLedger = {
  isCertified: () => {
    throw new Error('ledger down');
  },
};

describe('core doors', () => {
  it.each([...CORE_ROUTE_PATHS, '/billing/success', '/app/settings/billing'])(
    '%s can never resolve hidden',
    async path => {
      const door = routeDoor(path);
      expect(isCoreDoor(door)).toBe(true);
      expect(
        isDoorVisible(door, { registry: { [door]: { issue: 'JOV-1' } } })
      ).toBe(true);
      await expect(
        resolveAvailability(door, {
          baseline: emptyBaseline,
          ledger: failingLedger,
        })
      ).resolves.toMatchObject({ state: 'available', reason: 'core' });
    }
  );

  it('does not treat a lookalike prefix as core', () => {
    expect(isCoreDoor(routeDoor('/signup-later'))).toBe(false);
    expect(isCoreDoor(navDoor('settings-user', 'billing'))).toBe(false);
  });
});

describe('isDoorVisible', () => {
  const registry = {
    [navDoor('sidebar-customer', 'new')]: { issue: 'JOV-1' },
    [commandDoor('go-new')]: { issue: 'JOV-1' },
    [routeDoor('/app/new/[id]')]: { issue: 'JOV-1' },
  };

  it('shows unregistered doors and hides registered ones without a snapshot', () => {
    expect(
      isDoorVisible(navDoor('sidebar-customer', 'home'), { registry })
    ).toBe(true);
    expect(
      isDoorVisible(navDoor('sidebar-customer', 'new'), { registry })
    ).toBe(false);
  });

  it('shows a registered door once the server snapshot certifies it', () => {
    const door = navDoor('sidebar-customer', 'new');
    expect(isDoorVisible(door, { registry, snapshot: { [door]: true } })).toBe(
      true
    );
    expect(isDoorVisible(door, { registry, snapshot: { [door]: false } })).toBe(
      false
    );
  });

  it('never hides a core door, even when registered', () => {
    const door = routeDoor('/signup');
    expect(
      isDoorVisible(door, { registry: { [door]: { issue: 'JOV-1' } } })
    ).toBe(true);
  });

  it('fails closed on malformed keys', () => {
    expect(isDoorVisible('home', { snapshot: { home: true } })).toBe(false);
  });

  it('filters nav items, children included, and commands', () => {
    const items = [
      { id: 'home', children: [{ id: 'home' }, { id: 'new' }] },
      { id: 'new' },
    ];
    expect(visibleNavItems('sidebar-customer', items, { registry })).toEqual([
      { id: 'home', children: [{ id: 'home' }] },
    ]);
    expect(
      visibleCommands([{ id: 'go-home' }, { id: 'go-new' }], { registry })
    ).toEqual([{ id: 'go-home' }]);
  });

  it('maps a concrete path to the registered route door that serves it', () => {
    expect(registeredRouteDoorForPath('/app/new/42?x=1', { registry })).toBe(
      'route:/app/new/[id]'
    );
    expect(registeredRouteDoorForPath('/app/new', { registry })).toBeNull();
    expect(isPathVisible('/app/new/42', { registry })).toBe(false);
    expect(
      isPathVisible('/app/new/42', {
        registry,
        snapshot: { 'route:/app/new/[id]': true },
      })
    ).toBe(true);
  });

  it('passes off-site links and unregistered paths', () => {
    expect(isPathVisible('https://example.com/x', { registry })).toBe(true);
    expect(isPathVisible('mailto:hi@jov.ie', { registry })).toBe(true);
    expect(isPathVisible('/pricing', { registry })).toBe(true);
  });
});
