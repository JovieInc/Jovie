import { describe, expect, it } from 'vitest';
import { buildAvailabilityBaseline } from './baseline';
import { CORE_ROUTE_PATHS, isCoreDoor } from './core-doors';
import { commandDoor, navDoor, routeDoor } from './doors';
import type { CertificationLedger } from './ledger';
import { resolveAvailability } from './resolve';
import {
  isDoorVisible,
  isPathVisible,
  routeDoorForPath,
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
      expect(isDoorVisible(door, { baseline: emptyBaseline })).toBe(true);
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
  const baseline = buildAvailabilityBaseline([
    navDoor('sidebar-customer', 'home'),
    commandDoor('go-home'),
  ]);

  it('shows grandfathered doors and hides new ones without a snapshot', () => {
    expect(
      isDoorVisible(navDoor('sidebar-customer', 'home'), { baseline })
    ).toBe(true);
    expect(
      isDoorVisible(navDoor('sidebar-customer', 'new'), { baseline })
    ).toBe(false);
  });

  it('shows a new door once the server snapshot certifies it', () => {
    const door = navDoor('sidebar-customer', 'new');
    expect(isDoorVisible(door, { baseline, snapshot: { [door]: true } })).toBe(
      true
    );
    expect(isDoorVisible(door, { baseline, snapshot: { [door]: false } })).toBe(
      false
    );
  });

  it('fails closed on malformed keys', () => {
    expect(isDoorVisible('home', { snapshot: { home: true } })).toBe(false);
  });

  it('filters nav items, children included, and commands', () => {
    const items = [
      { id: 'home', children: [{ id: 'home' }, { id: 'new' }] },
      { id: 'new' },
    ];
    expect(visibleNavItems('sidebar-customer', items, { baseline })).toEqual([
      { id: 'home', children: [{ id: 'home' }] },
    ]);
    expect(
      visibleCommands([{ id: 'go-home' }, { id: 'go-new' }], { baseline })
    ).toEqual([{ id: 'go-home' }]);
  });
});

describe('routeDoorForPath', () => {
  it.each([
    ['/pricing', 'route:/pricing'],
    ['/pricing/', 'route:/pricing'],
    ['/pricing?plan=pro#faq', 'route:/pricing'],
    ['/blog/my-post', 'route:/blog/[slug]'],
    ['/some-artist', 'route:/[username]'],
    ['/app/admin/wiki/a/b', 'route:/app/admin/wiki/[...slug]'],
  ])('%s is served by %s', (path, door) => {
    expect(routeDoorForPath(path)).toBe(door);
  });

  it('passes off-site links and lists baseline paths', () => {
    expect(isPathVisible('https://example.com/x')).toBe(true);
    expect(isPathVisible('mailto:hi@jov.ie')).toBe(true);
    expect(isPathVisible('/pricing')).toBe(true);
    expect(isPathVisible('/blog/my-post')).toBe(true);
  });
});
