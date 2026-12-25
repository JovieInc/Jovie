// JOV-17792 — door registration check: a new route, nav item or command with
// no door-registry entry fails, naming the file and the registry; with an
// entry it ships hidden. The baseline only shrinks, and launch/core routes can
// never be registered.
import { describe, expect, it } from 'vitest';
import { CORE_ROUTE_PATHS as TS_CORE_ROUTE_PATHS } from '@/lib/availability/core-doors';
import {
  BASELINE_PATH,
  COMMAND_SOURCE,
  CORE_ROUTE_PATHS,
  checkDoors,
  NAV_SOURCES,
  REGISTRY_PATH,
  snapshotTree,
} from '../../../../../scripts/company-guards/door-registration-check.mjs';

const NAV_CONFIG = NAV_SOURCES[0];
const PAGE = 'apps/web/app/app/(shell)/brand-new/page.tsx';

type Tree = Record<string, string>;

const BASE: Tree = {
  'apps/web/app/app/(shell)/chat/page.tsx': 'export default function Page() {}',
  [NAV_CONFIG]: "export const homeNavItem = { id: 'home' };",
  [COMMAND_SOURCE]: "skill(\n  'generateAlbumArt',\n  'Generate'\n);",
  [BASELINE_PATH]: JSON.stringify({
    doors: {
      'route:/app/chat': 'grandfathered',
      'nav:sidebar-customer:home': 'grandfathered',
      'command:generateAlbumArt': 'grandfathered',
    },
  }),
};

function snapshot(tree: Tree) {
  return snapshotTree({
    files: Object.keys(tree),
    read: (path: string) => tree[path] ?? null,
  });
}

function registry(doors: Record<string, unknown>): Tree {
  return { [REGISTRY_PATH]: JSON.stringify({ doors }) };
}

function check(head: Tree, options = {}) {
  return checkDoors(snapshot(BASE), snapshot({ ...BASE, ...head }), options);
}

describe('door-registration-check', () => {
  it('passes when no door is added (nothing on main fails it)', () => {
    expect(check({})).toEqual([]);
  });

  it('fails a new route with no registry entry, naming the file and registry', () => {
    const [finding, ...rest] = check({ [PAGE]: 'export default 1' });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ file: PAGE, door: 'route:/app/brand-new' });
    expect(finding.message).toContain(REGISTRY_PATH);
  });

  it('passes a registered route that gates on requireDoor', () => {
    expect(
      check({
        [PAGE]: "await requireDoor(routeDoor('/app/brand-new'));",
        ...registry({ 'route:/app/brand-new': { issue: 'JOV-17792' } }),
      })
    ).toEqual([]);
  });

  it('fails a registered route whose page does not call requireDoor', () => {
    expect(
      check({
        [PAGE]: 'export default 1',
        ...registry({ 'route:/app/brand-new': { issue: 'JOV-17792' } }),
      })
    ).toEqual([
      expect.objectContaining({
        file: PAGE,
        message: expect.stringContaining('requireDoor'),
      }),
    ]);
  });

  it('fails a new nav item until any surface registers its id', () => {
    const nav = {
      [NAV_CONFIG]: `${BASE[NAV_CONFIG]}\nexport const x = { id: 'new-place' };`,
    };
    expect(check(nav)).toEqual([
      expect.objectContaining({
        file: NAV_CONFIG,
        message: expect.stringContaining('nav:sidebar-customer:new-place'),
      }),
    ]);
    expect(
      check({
        ...nav,
        ...registry({ 'nav:sidebar-customer:new-place': { issue: 'JOV-1' } }),
      })
    ).toEqual([]);
  });

  it('fails a new command until it is registered', () => {
    const commands = {
      [COMMAND_SOURCE]: `${BASE[COMMAND_SOURCE]}\nnav(\n  'go-new',\n  'New'\n);`,
    };
    expect(check(commands)).toEqual([
      expect.objectContaining({ file: COMMAND_SOURCE, door: 'command:go-new' }),
    ]);
    expect(
      check({
        ...commands,
        ...registry({ 'command:go-new': { issue: 'JOV-1' } }),
      })
    ).toEqual([]);
  });

  it('keeps the baseline frozen, except on the bootstrap PR', () => {
    const grown = {
      [PAGE]: 'export default 1',
      [BASELINE_PATH]: JSON.stringify({
        doors: {
          ...JSON.parse(BASE[BASELINE_PATH]).doors,
          'route:/app/brand-new': 'grandfathered',
        },
      }),
    };
    expect(check(grown)).toEqual([
      expect.objectContaining({
        file: BASELINE_PATH,
        message: expect.stringContaining('frozen'),
      }),
    ]);
    expect(check(grown, { bootstrap: true })).toEqual([]);
  });

  it('never lets a launch/core route be registered (hidden)', () => {
    const findings = check(
      registry({ 'route:/billing/success': { issue: 'JOV-1' } })
    );
    expect(findings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('launch/core'),
      }),
    ]);
  });

  it('requires a tracking issue and no duplicate of a baseline door', () => {
    const findings = check(
      registry({ 'command:generateAlbumArt': { issue: 'someday' } })
    );
    expect(findings.map(finding => finding.message)).toEqual([
      expect.stringContaining('grandfathered'),
      expect.stringContaining('tracking'),
    ]);
  });

  it('mirrors the resolver core route list', () => {
    expect([...CORE_ROUTE_PATHS]).toEqual([...TS_CORE_ROUTE_PATHS]);
  });
});
