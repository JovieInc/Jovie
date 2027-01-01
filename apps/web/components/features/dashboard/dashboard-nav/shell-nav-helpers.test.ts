import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { resolveShellSidebarShipRailItems } from '@/lib/app-shell/sidebar-ia';
import {
  buildDashboardNavSections,
  homeAttentionLabel,
  normalizeTrailingSlash,
} from './shell-nav-helpers';

describe('shell-nav-helpers (JOV-16959)', () => {
  it('normalizes trailing slashes', () => {
    expect(normalizeTrailingSlash('/app/tasks/')).toBe('/app/tasks');
    expect(normalizeTrailingSlash('/')).toBe('/');
  });

  it('formats home attention labels', () => {
    expect(homeAttentionLabel('available', 2)).toBe(
      'Home — 2 Items Need Attention'
    );
    expect(homeAttentionLabel('available', null, 1)).toBe(
      'Home — At least 1 Item Needs Attention'
    );
    expect(homeAttentionLabel('available', 2, 1)).toBe(
      'Home — 2 Items Need Attention'
    );
    expect(homeAttentionLabel('empty', 0)).toBe('Home — all caught up');
    expect(homeAttentionLabel('unknown', 0)).toBe('Home — notifications');
  });

  it('builds a single flat shell section from ship rail items', () => {
    const sections = buildDashboardNavSections({
      shipRailItems: resolveShellSidebarShipRailItems('customer'),
      isInSettings: false,
      isDemo: false,
    });
    expect(sections).toHaveLength(1);
    expect(sections[0]?.key).toBe('shell');
    expect(sections[0]?.label).toBeUndefined();
    expect(sections[0]?.items.map(item => item.id)).toEqual([
      'home',
      'tasks',
      'library',
      'audience',
      'presence',
    ]);
    expect(sections[0]?.items.find(item => item.id === 'tasks')?.href).toBe(
      APP_ROUTES.TASKS
    );
  });

  it('returns no sections in settings', () => {
    expect(
      buildDashboardNavSections({
        shipRailItems: resolveShellSidebarShipRailItems('customer'),
        isInSettings: true,
        isDemo: false,
      })
    ).toEqual([]);
  });

  it('still renders the ship rail in demo mode for intercepted rows', () => {
    const sections = buildDashboardNavSections({
      shipRailItems: resolveShellSidebarShipRailItems('customer'),
      isInSettings: false,
      isDemo: true,
    });
    expect(sections[0]?.items.length).toBeGreaterThan(0);
  });
});
