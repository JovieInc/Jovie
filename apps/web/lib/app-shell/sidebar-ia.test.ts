import { describe, expect, it } from 'vitest';
import {
  resolveShellSidebarCanonicalNavigation,
  resolveShellSidebarFollowUpNavigation,
  resolveShellSidebarShipRailItems,
  SHELL_SIDEBAR_PRIMARY_SLOT_IDS,
  shellSidebarIaStructure,
  shellSidebarIaStructureFingerprint,
} from './sidebar-ia';

describe('shell sidebar IA (JOV-16959)', () => {
  it('uses the same structural fingerprint for customer and OV', () => {
    const customer = shellSidebarIaStructure('customer');
    const ov = shellSidebarIaStructure('ov');

    expect(customer.version).toBe(ov.version);
    expect(customer.primary).toEqual(ov.primary);
    expect(customer.commandItemId).toBe(ov.commandItemId);
    expect(customer.primary).toEqual(SHELL_SIDEBAR_PRIMARY_SLOT_IDS);
    expect(shellSidebarIaStructureFingerprint()).toBe(
      JSON.stringify({
        version: customer.version,
        primary: SHELL_SIDEBAR_PRIMARY_SLOT_IDS,
        followUpSection: 'follow-up',
        command: 'chat',
      })
    );
  });

  it('mirrors primary slot ids and desktop order across workspaces', () => {
    expect(
      resolveShellSidebarCanonicalNavigation('customer').map(item => item.id)
    ).toEqual([...SHELL_SIDEBAR_PRIMARY_SLOT_IDS]);
    expect(
      resolveShellSidebarCanonicalNavigation('ov').map(item => item.id)
    ).toEqual([...SHELL_SIDEBAR_PRIMARY_SLOT_IDS]);
  });

  it('orders ship rail rows Home then follow-up then data slots', () => {
    expect(
      resolveShellSidebarShipRailItems('customer').map(item => item.id)
    ).toEqual(['home', 'tasks', 'library', 'audience', 'presence']);
    expect(resolveShellSidebarShipRailItems('ov').map(item => item.id)).toEqual(
      ['home', 'inbox', 'library', 'audience', 'presence']
    );
  });

  it('resolves workspace-specific follow-up rows without sharing hrefs', () => {
    const customerFollow = resolveShellSidebarFollowUpNavigation('customer');
    const ovFollow = resolveShellSidebarFollowUpNavigation('ov');

    expect(customerFollow.map(item => item.id)).toEqual(['tasks']);
    expect(ovFollow.map(item => item.id)).toEqual(['inbox']);
    expect(customerFollow[0]?.href).not.toBe(ovFollow[0]?.href);
  });
});
