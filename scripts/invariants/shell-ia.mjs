#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/shell-ia.baseline.json","semantic":"combine-safe"}
/**
 * JOV-INV-047: one canonical shell and IA across every Jovie surface.
 *
 * Registry: apps/web/data/surfaceIa/registry.json
 * Contract: docs/design-system/shell-ia.md
 *
 * Checks (all fail closed):
 *   1. primitives    every registered primitive file exists and exports its name.
 *   2. reachability  every registered route reaches its surface shell through
 *                    its layouts and page (reuses the layout-guard import walker
 *                    in scripts/layout-guard-pen-contracts.mjs; no second walker).
 *   3. navigation    every surface navigation source exports its declared symbol,
 *                    and the app rail stays within its root-item cap.
 *   4. ad-hoc chrome raw <nav>/<aside> elements in route and feature code outside
 *                    registered chrome owners are ratcheted per file in
 *                    shell-ia.baseline.json. New files or higher counts fail;
 *                    lower counts pass with a notice; lock them with --update.
 *   5. sub-nav       app routes render RouteSegmentControl with surface='ghost'
 *                    (the one flat sub-navigation treatment). Plate-rail uses
 *                    are ratcheted the same way.
 *   6. app shells    each app declares the three-screen contract; existing
 *                    pane and gesture gaps are ratcheted by app and rule.
 *   7. primary focus registry targets exist in owner sources; route targets
 *                    stay wired in primary-focus-registry.ts (JOV-16975).
 *
 * Usage: node scripts/invariants/shell-ia.mjs [--update] [--json]
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { reaches, routeFiles } from '../layout-guard-pen-contracts.mjs';
import { checkPrimaryFocus } from './shell-ia-primary-focus.mjs';

export const SHELL_IA_INVARIANT_ID = 'JOV-INV-047';
const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
export const REGISTRY_PATH = 'apps/web/data/surfaceIa/registry.json';
export const BASELINE_PATH = 'scripts/invariants/shell-ia.baseline.json';

/** Route and feature code where page chrome must come from registered owners. */
export const CHROME_SCAN_ROOTS = Object.freeze([
  'apps/web/app',
  'apps/web/components/features',
]);
const SKIP_DIRS = new Set([
  'node_modules',
  '.next',
  '__tests__',
  'exp',
  'dev',
  'sandbox',
  'ui',
  'demo',
]);
const isScannable = file =>
  /\.tsx$/.test(file) && !/\.(test|spec|stories)\.tsx$/.test(file);

const RAW_CHROME_RE = /<(nav|aside)[\s>]/g;
const SUBNAV_RE = /<RouteSegmentControl\b([^>]*)>/gs;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (isScannable(full)) out.push(full);
  }
  return out;
}

const posix = (root, abs) => path.relative(root, abs).split(path.sep).join('/');

export function readRegistry(root = DEFAULT_ROOT) {
  return JSON.parse(readFileSync(path.join(root, REGISTRY_PATH), 'utf8'));
}

function exportsName(text, name) {
  const declared = new RegExp(
    `export\\s+(?:default\\s+)?(?:async\\s+)?(?:function|const|class|let)\\s+${name}\\b`
  ).test(text);
  return (
    declared ||
    [...text.matchAll(/\bexport\s*\{([^}]*)\}/g)].some(([, names]) =>
      names.split(',').some(
        entry =>
          entry
            .trim()
            .split(/\s+as\s+/)
            .at(-1) === name
      )
    )
  );
}

const DEBT_KEYS = ['rawChrome', 'plateSubNav', 'threeScreen'];
const REQUIRED_APP_SHELLS = {
  ios: 'apps/ios',
  macos: 'apps/macos',
  ovie: 'apps/ovie',
  desktop: 'apps/desktop',
  'mobile-web': 'apps/web',
};
// Existing internal, documentation, browser-extension and separate product apps.
const NON_SHELL_APPS = new Set([
  'apps/console',
  'apps/docs',
  'apps/eve-pilot',
  'apps/extension',
  'apps/should-i-make',
]);
const IOS_POLICY = 'apps/ios/Jovie/Features/AppShell/AppShellTabBar.swift';
const IOS_UI_TEST = 'apps/ios/JovieUITests/JovieUITests.swift';

function readSource(root, source) {
  if (
    typeof source !== 'string' ||
    !/^apps\/[\w/.-]+\.(?:swift|tsx?)$/.test(source) ||
    source.split('/').includes('..')
  )
    return '';
  const file = path.join(root, source);
  if (!existsSync(file) || !statSync(file).isFile()) return '';
  return readFileSync(file, 'utf8').replace(
    /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
    ''
  );
}

function swiftDeclares(source, symbol) {
  return new RegExp(
    `^\\s*(?:(?:public|internal|package|final)\\s+)*(?:struct|class|enum|actor)\\s+${symbol}\\b`,
    'm'
  ).test(source);
}

function hasMobileWebSwipe(source) {
  // The shell owns the gesture, and the touch-end handler drives both states.
  const handler =
    /\bfunction\s+handleShellSwipeEnd\([^)]*\)[^{]*\{([\s\S]*?)^ {2}\}/m.exec(
      source
    )?.[1] ?? '';
  return (
    /\bonTouchStart\s*=\s*\{\s*handleShellSwipeStart\s*\}/.test(source) &&
    /\bonTouchEnd\s*=\s*\{\s*handleShellSwipeEnd\s*\}/.test(source) &&
    /\bsetOpenMobile\(true\)/.test(handler) &&
    /\bsetOpenMobile\(false\)/.test(handler) &&
    /\bpreviewPanelState\.open\(\)/.test(handler) &&
    /\bpreviewPanelState\.close\(\)/.test(handler)
  );
}

export function checkThreeScreen({ root, registry }) {
  const findings = [];
  const debt = {};
  const shells = registry.appShells ?? {};
  const declaredApps = new Set();
  for (const [id, app] of Object.entries(REQUIRED_APP_SHELLS)) {
    if (shells[id]?.app !== app)
      findings.push({
        kind: 'missing-app-shell',
        detail: `${app} requires registry entry ${id}`,
      });
  }
  for (const [id, shell] of Object.entries(shells)) {
    const app = shell?.app;
    if (
      typeof app !== 'string' ||
      !/^apps\/[\w-]+$/.test(app) ||
      declaredApps.has(app) ||
      !statSync(path.join(root, app), { throwIfNoEntry: false })?.isDirectory()
    ) {
      findings.push({ kind: 'invalid-app-shell', detail: id });
      continue;
    }
    declaredApps.add(app);
    if (shell.launch !== 'main') debt[`${id}:launch-main`] = 1;
    for (const pane of ['sidebar', 'main', 'rail']) {
      const owner = shell.panes?.[pane];
      const symbol = owner?.export;
      const source = readSource(root, owner?.source);
      if (owner && (typeof owner.opens !== 'string' || !owner.opens.trim()))
        debt[`${id}:${pane}-opening-model`] = 1;
      if (
        !source ||
        typeof symbol !== 'string' ||
        !/^[A-Za-z_]\w*$/.test(symbol) ||
        !(owner.source.endsWith('.swift')
          ? swiftDeclares(source, symbol)
          : exportsName(source, symbol))
      ) {
        debt[`${id}:${pane}-owner`] = 1;
      }
    }
  }
  for (const entry of readdirSync(path.join(root, 'apps'), {
    withFileTypes: true,
  })) {
    const app = `apps/${entry.name}`;
    if (
      entry.isDirectory() &&
      !declaredApps.has(app) &&
      !NON_SHELL_APPS.has(app)
    )
      findings.push({ kind: 'missing-app-shell', detail: app });
  }

  const policy = /\benum AppShellGesturePolicy\s*\{([\s\S]*?)^\}/m.exec(
    readSource(root, IOS_POLICY)
  )?.[1];
  if (!policy || /\b(?:AppShellTab|selectedTab)\b/.test(policy))
    debt['ios:tab-independent-swipe'] = 1;
  if (
    !/^\s*func test(?:ThreeScreenSwipe|RootSurfacesOpenOnMainAndSwipeToBothPanes)[\w]*\s*\(/m.test(
      readSource(root, IOS_UI_TEST)
    )
  )
    debt['ios:three-screen-ui-test'] = 1;
  const webShell = registry.surfaces.find(
    surface => surface.id === 'app'
  )?.shell;
  const webOwner = registry.primitives[webShell]?.source;
  if (!webOwner || !hasMobileWebSwipe(readSource(root, `apps/web/${webOwner}`)))
    debt['mobile-web:swipe-both-panes'] = 1;

  return { findings, debt };
}

export function checkPrimitives({ root, registry }) {
  const webDir = path.join(root, 'apps', 'web');
  const findings = [];
  const refs = [
    ...Object.entries(registry.primitives).map(([id, p]) => [
      `primitive ${id}`,
      p,
    ]),
    ...Object.entries(registry.northStar?.motionGrammar ?? {}).map(
      ([id, p]) => [`motion ${id}`, p]
    ),
    ...registry.surfaces
      .filter(s => s.navigation)
      .map(s => [`navigation ${s.id}`, s.navigation]),
  ];
  for (const [label, ref] of refs) {
    const file = path.resolve(webDir, ref.source);
    if (!existsSync(file)) {
      findings.push({
        kind: 'missing-source',
        detail: `${label}: ${ref.source}`,
      });
      continue;
    }
    if (!exportsName(readFileSync(file, 'utf8'), ref.export)) {
      findings.push({
        kind: 'missing-export',
        detail: `${label}: ${ref.source} does not export ${ref.export}`,
      });
    }
  }
  for (const surface of registry.surfaces) {
    for (const key of ['shell', 'header']) {
      const id = surface[key];
      if (id && !registry.primitives[id]) {
        findings.push({
          kind: 'unknown-primitive',
          detail: `${surface.id}.${key} -> ${id}`,
        });
      }
    }
  }
  return findings;
}

export function checkReachability({ root, registry }) {
  const webDir = path.join(root, 'apps', 'web');
  const appDir = path.join(webDir, 'app');
  const findings = [];
  for (const surface of registry.surfaces) {
    const shell = registry.primitives[surface.shell];
    if (!shell) continue;
    const emitter = {
      file: path.resolve(webDir, shell.source),
      names: [shell.export],
    };
    for (const route of surface.routes) {
      const roots = routeFiles(appDir, route);
      if (roots.length === 0) {
        findings.push({
          kind: 'unresolved-route',
          detail: `${surface.id}: ${route} has no page`,
        });
        continue;
      }
      if (!reaches({ roots, webDir, emitters: [emitter] })) {
        findings.push({
          kind: 'shell-unreachable',
          detail: `${surface.id}: ${route} does not render ${shell.export} through its layouts`,
        });
      }
    }
  }
  return findings;
}

export function checkNavigationCaps({ root, registry }) {
  const findings = [];
  const app = registry.surfaces.find(s => s.id === 'app');
  if (!app?.navigation?.maxRootItems) return findings;
  const file = path.join(root, 'apps', 'web', app.navigation.source);
  const text = readFileSync(file, 'utf8');
  const match = new RegExp(
    `export const ${app.navigation.export}\\s*=\\s*\\[([^\\]]*)\\]`,
    's'
  ).exec(text);
  if (!match) {
    findings.push({
      kind: 'navigation-unparseable',
      detail: `${app.navigation.export} is not a literal tuple`,
    });
    return findings;
  }
  const items = match[1]
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (items.length > app.navigation.maxRootItems) {
    findings.push({
      kind: 'navigation-over-cap',
      detail: `${app.navigation.export} has ${items.length} root items (cap ${app.navigation.maxRootItems}); new destinations are pinned canvas views`,
    });
  }
  return findings;
}

/** Per-file counts of ad-hoc chrome and plate-rail sub-navigation. */
export function measureDebt({ root, registry }) {
  const owners = registry.chromeOwners.map(o => `apps/web/${o}`);
  const rawChrome = {};
  const plateSubNav = {};
  for (const scanRoot of CHROME_SCAN_ROOTS) {
    for (const abs of walk(path.join(root, scanRoot))) {
      const rel = posix(root, abs);
      const text = readFileSync(abs, 'utf8');
      if (!owners.some(o => rel.startsWith(o))) {
        const count = [...text.matchAll(RAW_CHROME_RE)].length;
        if (count) rawChrome[rel] = count;
      }
      if (rel.startsWith('apps/web/app/app/')) {
        const plates = [...text.matchAll(SUBNAV_RE)].filter(
          m => !/surface=['"{]+ghost/.test(m[1])
        ).length;
        if (plates) plateSubNav[rel] = plates;
      }
    }
  }
  return { rawChrome, plateSubNav };
}

/**
 * Growth fails; a shrink passes with a notice (same policy as the other
 * shrink-only ratchets, #23659). Lock a shrink with --update.
 */
export function compareDebt(current, baseline, notices = []) {
  const findings = [];
  for (const key of DEBT_KEYS) {
    const now = current[key] ?? {};
    const base = baseline[key] ?? {};
    for (const [file, count] of Object.entries(now)) {
      if (!(file in base))
        findings.push({ kind: `${key}-new`, detail: `${file} (${count})` });
      else if (count > base[file])
        findings.push({
          kind: `${key}-grew`,
          detail: `${file} ${base[file]} -> ${count}`,
        });
    }
    for (const [file, count] of Object.entries(base)) {
      if ((now[file] ?? 0) < count) {
        notices.push({
          kind: `${key}-shrank`,
          detail: `${file} ${count} -> ${now[file] ?? 0}; run pnpm design:shell-ia:update to lock the shrink`,
        });
      }
    }
  }
  return findings;
}

export function readBaseline(root = DEFAULT_ROOT) {
  const file = path.join(root, BASELINE_PATH);
  return existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : { rawChrome: {}, plateSubNav: {} };
}

export function validateShellIa({
  root = DEFAULT_ROOT,
  registry = readRegistry(root),
  baseline = readBaseline(root),
} = {}) {
  const threeScreen = checkThreeScreen({ root, registry });
  const debt = {
    ...measureDebt({ root, registry }),
    threeScreen: threeScreen.debt,
  };
  const notices = [];
  const findings = [
    ...checkPrimitives({ root, registry }),
    ...checkReachability({ root, registry }),
    ...checkNavigationCaps({ root, registry }),
    ...threeScreen.findings,
    ...checkPrimaryFocus({ root, registry }),
    ...compareDebt(debt, baseline, notices),
  ];
  return { ok: findings.length === 0, findings, notices, debt };
}

function sorted(record) {
  return Object.fromEntries(
    Object.entries(record).sort(([a], [b]) => a.localeCompare(b))
  );
}

export function main(
  argv = process.argv.slice(2),
  root = DEFAULT_ROOT,
  log = console.log
) {
  const result = validateShellIa({ root });
  if (argv.includes('--update') && result.ok) {
    const baseline = {
      ...readBaseline(root),
      ...Object.fromEntries(
        DEBT_KEYS.map(key => [key, sorted(result.debt[key])])
      ),
    };
    writeFileSync(
      path.join(root, BASELINE_PATH),
      `${JSON.stringify(baseline, null, 2)}\n`
    );
    log(`${SHELL_IA_INVARIANT_ID}: baseline written`);
    return 0;
  }
  if (argv.includes('--json')) log(JSON.stringify(result, null, 2));
  else if (result.ok) {
    for (const n of result.notices)
      log(`::notice::${SHELL_IA_INVARIANT_ID} ${n.kind}: ${n.detail}`);
    log(`${SHELL_IA_INVARIANT_ID}: shell and IA registry holds`);
  } else
    for (const f of result.findings)
      log(`${SHELL_IA_INVARIANT_ID} ${f.kind}: ${f.detail}`);
  return result.ok ? 0 : 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main();
}
