import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  BASELINE_PATH,
  compareDebt,
  main,
  measureDebt,
  REGISTRY_PATH,
  readBaseline,
  readRegistry,
  validateShellIa,
} from './shell-ia.mjs';

function write(root, rel, text) {
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** Minimal repo: one app route mounting the shell through its layout. */
function fixture(
  t,
  { layoutRendersShell = true, pageChrome = '', navItems = 'a, b' } = {}
) {
  const root = mkdtempSync(path.join(tmpdir(), 'shell-ia-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const swiftPane = 'apps/ios/ShellView.swift';
  write(root, swiftPane, 'struct ShellView: View {}');
  write(
    root,
    IOS_POLICY,
    'enum AppShellGesturePolicy {\n  static func allowed() -> Bool { true }\n}'
  );
  write(root, IOS_UI_TEST, '  func testThreeScreenSwipeOpensBothPanes() {}');
  const pane = {
    source: swiftPane,
    export: 'ShellView',
    opens: 'Shell control',
  };
  const appShells = Object.fromEntries(
    Object.entries({
      ios: 'ios',
      macos: 'macos',
      ovie: 'ovie',
      desktop: 'desktop',
      'mobile-web': 'web',
    }).map(([id, app]) => {
      mkdirSync(path.join(root, 'apps', app), { recursive: true });
      return [
        id,
        {
          app: `apps/${app}`,
          launch: 'main',
          panes: { sidebar: pane, main: pane, rail: pane },
        },
      ];
    })
  );
  write(
    root,
    'apps/web/components/organisms/Shell.tsx',
    `export function Shell({ children }) {
  function handleShellSwipeStart() {}
  function handleShellSwipeEnd() {
    if (delta > 0 && !sidebarOpen) setOpenMobile(true);
    if (delta < 0 && sidebarOpen) setOpenMobile(false);
    if (delta < 0 && !railOpen) previewPanelState.open();
    if (delta > 0 && railOpen) previewPanelState.close();
  }
  return <div onTouchStart={handleShellSwipeStart} onTouchEnd={handleShellSwipeEnd}>{children}</div>;
}`
  );
  write(
    root,
    'apps/web/components/organisms/Header.tsx',
    'export function Header() { return null; }\n'
  );
  write(
    root,
    'apps/web/nav.ts',
    `export const primaryNavigation = [${navItems}];\n`
  );
  write(
    root,
    'apps/web/app/app/layout.tsx',
    layoutRendersShell
      ? "import { Shell } from '@/components/organisms/Shell';\nexport default function L({ children }) { return <Shell>{children}</Shell>; }\n"
      : 'export default function L({ children }) { return <main>{children}</main>; }\n'
  );
  write(
    root,
    'apps/web/app/app/page.tsx',
    `export default function P() { return <div>${pageChrome}</div>; }\n`
  );
  write(
    root,
    'apps/web/tests/fixtures/shell-ia-primary-focus-owner.ts',
    'export const x = { "data-primary-focus-target": "fixture-primary" };\n'
  );
  write(
    root,
    'apps/web/lib/app-shell/primary-focus-registry.ts',
    'export const APP_SHELL_PRIMARY_FOCUS_TARGETS = { fixturePrimary: "fixture-primary" } as const;\n'
  );
  const registry = {
    appShells,
    primaryFocus: {
      targets: {
        'fixture-primary': {
          owner: 'apps/web/tests/fixtures/shell-ia-primary-focus-owner.ts',
        },
      },
      routes: [{ path: '/app', primaryFocusTarget: 'fixture-primary' }],
    },
    primitives: {
      appShell: { source: 'components/organisms/Shell.tsx', export: 'Shell' },
      pageHeader: {
        source: 'components/organisms/Header.tsx',
        export: 'Header',
      },
    },
    surfaces: [
      {
        id: 'app',
        shell: 'appShell',
        header: 'pageHeader',
        navigation: {
          source: 'nav.ts',
          export: 'primaryNavigation',
          maxRootItems: 4,
        },
        routes: ['/app'],
      },
    ],
    chromeOwners: ['components/organisms/'],
  };
  return { root, registry };
}

const IOS_POLICY = 'apps/ios/Jovie/Features/AppShell/AppShellTabBar.swift';
const IOS_UI_TEST = 'apps/ios/JovieUITests/JovieUITests.swift';
const EMPTY = { rawChrome: {}, plateSubNav: {} };

test('accepts a route that mounts its surface shell through the layout', t => {
  const { root, registry } = fixture(t);
  const result = validateShellIa({ root, registry, baseline: EMPTY });
  assert.deepEqual(result.findings, []);
  assert.equal(result.ok, true);
});

test('deliberate red: rejects a route whose layout skips the surface shell', t => {
  const { root, registry } = fixture(t, { layoutRendersShell: false });
  const result = validateShellIa({ root, registry, baseline: EMPTY });
  assert.equal(result.ok, false);
  assert.ok(result.findings.some(f => f.kind === 'shell-unreachable'));
});

test('deliberate red: rejects new ad-hoc nav chrome in route code', t => {
  const { root, registry } = fixture(t, {
    pageChrome: '<nav aria-label="x"></nav>',
  });
  const result = validateShellIa({ root, registry, baseline: EMPTY });
  assert.ok(result.findings.some(f => f.kind === 'rawChrome-new'));
});

test('deliberate red: rejects a plate-rail sub-navigation in an app route', t => {
  const { root, registry } = fixture(t, {
    pageChrome: '<RouteSegmentControl value="a" options={[]} />',
  });
  const result = validateShellIa({ root, registry, baseline: EMPTY });
  assert.ok(result.findings.some(f => f.kind === 'plateSubNav-new'));
});

test('accepts the flat ghost sub-navigation treatment', t => {
  const { root, registry } = fixture(t, {
    pageChrome:
      '<RouteSegmentControl surface=\'ghost\' value="a" options={[]} />',
  });
  assert.deepEqual(measureDebt({ root, registry }).plateSubNav, {});
});

test('deliberate red: rejects a fifth root navigation item', t => {
  const { root, registry } = fixture(t, { navItems: 'a, b, c, d, e' });
  const result = validateShellIa({ root, registry, baseline: EMPTY });
  assert.ok(result.findings.some(f => f.kind === 'navigation-over-cap'));
});

test('deliberate red: rejects a primitive that no longer exports its name', t => {
  const { root, registry } = fixture(t);
  registry.primitives.pageHeader.export = 'Missing';
  const result = validateShellIa({ root, registry, baseline: EMPTY });
  assert.ok(result.findings.some(f => f.kind === 'missing-export'));
});

test('deliberate red: ratchet fails growth and only notes a shrink', () => {
  const notices = [];
  const findings = compareDebt(
    { rawChrome: { a: 2 }, plateSubNav: {} },
    { rawChrome: { a: 1, b: 1 }, plateSubNav: {} },
    notices
  );
  assert.deepEqual(
    findings.map(f => f.kind),
    ['rawChrome-grew']
  );
  assert.deepEqual(
    notices.map(n => n.kind),
    ['rawChrome-shrank']
  );
});

test('the committed registry and baseline hold on this checkout', () => {
  const result = validateShellIa({
    registry: readRegistry(),
    baseline: readBaseline(),
  });
  assert.deepEqual(result.findings, []);
});

/** @type {Array<[string, string, (root: string, registry: ReturnType<typeof fixture>["registry"]) => void]>} */
const threeScreenCases = [
  [
    'missing pane owner',
    'macos:rail-owner',
    (_root, registry) => {
      delete registry.appShells.macos.panes.rail;
    },
  ],
  [
    'missing pane export',
    'desktop:sidebar-owner',
    (_root, registry) => {
      registry.appShells.desktop.panes.sidebar = {
        ...registry.appShells.desktop.panes.sidebar,
        export: 'Undeclared',
      };
    },
  ],
  [
    'missing opening model',
    'ovie:rail-opening-model',
    (_root, registry) => {
      registry.appShells.ovie.panes.rail = {
        ...registry.appShells.ovie.panes.rail,
        opens: '',
      };
    },
  ],
  [
    'launch into a side pane',
    'ios:launch-main',
    (_root, registry) => {
      registry.appShells.ios.launch = 'sidebar';
    },
  ],
  [
    'per-tab iOS gesture gate',
    'ios:tab-independent-swipe',
    root => {
      write(
        root,
        IOS_POLICY,
        'enum AppShellGesturePolicy {\n  static func allowed(tab: AppShellTab) -> Bool { tab == .chat }\n}'
      );
    },
  ],
  [
    'missing iOS UI test',
    'ios:three-screen-ui-test',
    root => {
      write(
        root,
        IOS_UI_TEST,
        '// func testThreeScreenSwipeOpensBothPanes() {}'
      );
    },
  ],
  [
    'disconnected mobile swipe handler',
    'mobile-web:swipe-both-panes',
    (root, registry) => {
      const file = `apps/web/${registry.primitives.appShell.source}`;
      const source = readFileSync(path.join(root, file), 'utf8');
      write(root, file, source.replace('onTouchEnd={handleShellSwipeEnd}', ''));
    },
  ],
  [
    'missing mobile rail close action',
    'mobile-web:swipe-both-panes',
    (root, registry) => {
      const file = `apps/web/${registry.primitives.appShell.source}`;
      const source = readFileSync(path.join(root, file), 'utf8');
      write(root, file, source.replace('previewPanelState.close();', '{}'));
    },
  ],
];

for (const [label, key, mutate] of threeScreenCases) {
  test(`three-screen contract rejects ${label} without a baseline entry`, t => {
    const { root, registry } = fixture(t);
    mutate(root, registry);
    assert.deepEqual(
      validateShellIa({ root, registry, baseline: EMPTY }).findings,
      [{ kind: 'threeScreen-new', detail: `${key} (1)` }]
    );
    const baseline = { ...EMPTY, threeScreen: { [key]: 1 } };
    assert.equal(validateShellIa({ root, registry, baseline }).ok, true);
  });
}

test('a new app directory and a missing required entry both fail', t => {
  const { root, registry } = fixture(t);
  delete registry.appShells.ios;
  mkdirSync(path.join(root, 'apps', 'new-app'));
  const { findings } = validateShellIa({ root, registry, baseline: EMPTY });
  assert.ok(
    findings.some(
      f => f.kind === 'missing-app-shell' && f.detail.includes('apps/ios')
    )
  );
  assert.ok(
    findings.some(
      f => f.kind === 'missing-app-shell' && f.detail === 'apps/new-app'
    )
  );
});

test('updating locks a three-screen shrink and refuses to record new debt', t => {
  const { root, registry } = fixture(t);
  const baseline = { ...EMPTY, threeScreen: { 'ios:launch-main': 1 } };
  write(root, REGISTRY_PATH, JSON.stringify(registry));
  write(root, BASELINE_PATH, JSON.stringify(baseline));
  assert.equal(
    validateShellIa({ root }).notices[0]?.kind,
    'threeScreen-shrank'
  );
  assert.equal(
    main(['--update'], root, () => {}),
    0
  );
  assert.deepEqual(readBaseline(root).threeScreen, {});

  registry.appShells.ios.launch = 'sidebar';
  write(root, REGISTRY_PATH, JSON.stringify(registry));
  assert.equal(
    main(['--update'], root, () => {}),
    1
  );
  assert.deepEqual(readBaseline(root).threeScreen, {});
});
