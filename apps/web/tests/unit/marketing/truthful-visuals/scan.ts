import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

/**
 * Truthful marketing visuals: static scan.
 *
 * For every public marketing route this walks the import graph from page.tsx
 * (minus whatever the root/marketing/home layouts already import: header,
 * footer, chrome) and classifies each product visual it can reach:
 *
 * - registry-image: a screenshot-catalog scenario id (captured from a real
 *   app route; provenance is validated in provenance.ts)
 * - real-component: a file that renders a production app component
 * - invented: hand-built UI that imitates the app (a Mock/Fake component, a
 *   *Demo mock, a fixture-driven fake dashboard, an "Illustrative" capture)
 *
 * Detection is textual and deterministic: no rendering, no network, no clock.
 */

export type Kind = 'registry-image' | 'real-component' | 'invented';

export interface Finding {
  readonly route: string;
  readonly file: string;
  readonly kind: Kind;
  readonly reason: string;
}

export interface RegistryRef {
  readonly route: string;
  readonly file: string;
  readonly id: string;
}

export interface ScanResult {
  readonly findings: readonly Finding[];
  readonly registryRefs: readonly RegistryRef[];
  readonly routes: readonly string[];
}

const ROUTE_ROOTS = ['app/(marketing)', 'app/(home)'];
const LAYOUTS = [
  'app/layout.tsx',
  'app/(marketing)/layout.tsx',
  'app/(home)/layout.tsx',
];
/** Internal capture and review surfaces, not public marketing pages. */
const EXCLUDED_ROUTE_PREFIXES = ['/renders', '/engineering/preview'];
/** Production app modules: rendering one with fixture data is truthful. */
const PRODUCTION_APP_ROOTS = [
  'components/features/profile/',
  'components/features/release/',
  'components/features/dashboard/',
  'components/features/link-analytics/',
  'components/features/settings/',
  'components/features/library/',
  'components/organisms/table/',
];
const IMPORT_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ['@/features/', 'components/features/'],
  ['@/atoms/', 'components/atoms/'],
  ['@/molecules/', 'components/molecules/'],
  ['@/organisms/', 'components/organisms/'],
  ['@/', ''],
];
const SKIP_FILE = /\.(?:test|spec|stories|states\.stories)\.[cm]?[jt]sx?$/;

/** What makes a file hand-built product UI. Extend when a new pattern shows up. */
const INVENTED_DETECTORS: ReadonlyArray<{
  readonly name: string;
  readonly test: (file: string, code: string, imports: string[]) => boolean;
}> = [
  {
    name: 'mock-named component or identifier',
    test: (file, code) =>
      /(?:Mock|Fake)/.test(basename(file)) ||
      /\b(?:function|const)\s+(?:Mock[A-Z]\w*|\w+Mockup)\b/.test(code),
  },
  {
    name: 'demo component that is not a production surface',
    test: file => /(?:Demo|DemoVisual|ProfilePhone)\.tsx$/.test(file),
  },
  {
    name: 'fixture-driven imitation of the app shell (homepage product UI)',
    test: (_file, _code, imports) =>
      imports.some(i =>
        /^(?:data\/homepageProductUi|components\/homepage\/v3\/home-spec)\.tsx?$/.test(
          i
        )
      ),
  },
  {
    name: 'illustrative capture or notification card drawn in JSX',
    test: (file, code) =>
      /(?:CaptureVisual|GlassModule|FloatingCard)\w*\.tsx$/.test(file) ||
      /Illustrative opt-in/.test(code),
  },
];

const IMPORT_RE =
  /(?:^|\n)\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function stripComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function resolveSpec(root: string, from: string, spec: string): string | null {
  let base: string | null = null;
  if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else {
    const alias = IMPORT_ALIASES.find(([prefix]) => spec.startsWith(prefix));
    if (alias) base = join(root, alias[1] + spec.slice(alias[0].length));
  }
  if (!base) return null;
  for (const candidate of [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}/index.tsx`,
    `${base}/index.ts`,
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function importedNames(clause: string): string[] | '*' {
  const named = /\{([^}]*)\}/.exec(clause);
  const names = named
    ? named[1]
        .split(',')
        .map(part =>
          part
            .trim()
            .split(/\s+as\s+/)[0]
            .replace(/^type\s+/, '')
        )
        .filter(Boolean)
    : [];
  const rest = clause.replace(/\{[^}]*\}/, '').replace(/[,\s]/g, '');
  return rest ? '*' : names;
}

/** Files a source file pulls in. A barrel only forwards the names asked for. */
function dependenciesOf(root: string, file: string): string[] {
  const code = readFileSync(file, 'utf8');
  const out: string[] = [];
  for (const match of code.matchAll(IMPORT_RE)) {
    if (match[2]) continue;
    const spec = match[4] ?? match[5];
    const target = resolveSpec(root, file, spec);
    if (!target || SKIP_FILE.test(target)) continue;
    const wanted = match[3] === undefined ? '*' : importedNames(match[3]);
    if (/^index\.tsx?$/.test(basename(target))) {
      out.push(...barrelTargets(root, target, wanted));
    } else {
      out.push(target);
    }
  }
  return out;
}

function barrelTargets(
  root: string,
  barrel: string,
  wanted: string[] | '*'
): string[] {
  const code = readFileSync(barrel, 'utf8');
  const out: string[] = [];
  for (const match of code.matchAll(IMPORT_RE)) {
    if (match[1] !== 'export' || match[2]) continue;
    const exported = match[3].trim().startsWith('*')
      ? '*'
      : importedNames(match[3]);
    const hit =
      wanted === '*' ||
      exported === '*' ||
      exported.some(name => wanted.includes(name));
    const target = hit ? resolveSpec(root, barrel, match[4]) : null;
    if (target && !SKIP_FILE.test(target)) out.push(target);
  }
  return out;
}

export function closureOf(
  root: string,
  entries: readonly string[]
): Set<string> {
  const seen = new Set<string>();
  const stack = entries.map(entry => resolve(root, entry));
  while (stack.length > 0) {
    const file = stack.pop() as string;
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    stack.push(...dependenciesOf(root, file));
  }
  return seen;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

export function listMarketingRoutes(root: string) {
  const routes: Array<{ route: string; page: string }> = [];
  for (const routeRoot of ROUTE_ROOTS) {
    for (const file of walk(join(root, routeRoot))) {
      if (basename(file) !== 'page.tsx') continue;
      const segments = relative(join(root, routeRoot), dirname(file))
        .split('/')
        .filter(Boolean);
      const route = `/${segments.join('/')}`;
      if (EXCLUDED_ROUTE_PREFIXES.some(prefix => route.startsWith(prefix))) {
        continue;
      }
      routes.push({ route, page: relative(root, file) });
    }
  }
  return routes.sort((a, b) => a.route.localeCompare(b.route));
}

const SCENARIO_ID_RE =
  /getMarketingExportImage\(\s*['"]([^'"]+)['"]|scenarioId\s*[=:]\s*['"]([^'"]+)['"]/g;

const STATIC_SHOT_RE =
  /['"`](\/(?:product-screenshots|product-shots)\/[^'"`\s]+)['"`]/g;

export interface ScanOptions {
  /** Catalog scenario ids tagged marketing-export. */
  readonly scenarioIds: ReadonlySet<string>;
  /** Public paths the capture pipeline wrote (catalog exports, product shots). */
  readonly backedImagePaths: ReadonlySet<string>;
}

export function scanMarketingVisuals(
  root: string,
  { scenarioIds: knownScenarioIds, backedImagePaths }: ScanOptions
): ScanResult {
  const chrome = closureOf(root, LAYOUTS);
  const findings: Finding[] = [];
  const registryRefs: RegistryRef[] = [];
  const routes = listMarketingRoutes(root);
  for (const { route, page } of routes) {
    for (const file of closureOf(root, [page])) {
      if (chrome.has(file)) continue;
      const rel = relative(root, file);
      if (!/^(?:app|components|data|content)\//.test(rel)) continue;
      const raw = readFileSync(file, 'utf8');
      const code = stripComments(raw);
      const deps = dependenciesOf(root, file).map(dep => relative(root, dep));
      const ids = new Set<string>();
      for (const match of raw.matchAll(SCENARIO_ID_RE)) {
        ids.add(match[1] ?? match[2]);
      }
      for (const id of knownScenarioIds) {
        if (new RegExp(`['"\`]${id}['"\`]`).test(code)) ids.add(id);
      }
      for (const id of ids) registryRefs.push({ route, file: rel, id });
      const strayImage = [...code.matchAll(STATIC_SHOT_RE)].find(
        match => !backedImagePaths.has(match[1])
      );
      if (strayImage) {
        findings.push({
          route,
          file: rel,
          kind: 'invented',
          reason: `static image outside the capture pipeline (${strayImage[1]})`,
        });
      }
      const detector = INVENTED_DETECTORS.find(d => d.test(rel, code, deps));
      const rendersProduction = deps.some(dep =>
        PRODUCTION_APP_ROOTS.some(prefix => dep.startsWith(prefix))
      );
      if (detector && !rendersProduction && ids.size === 0) {
        findings.push({
          route,
          file: rel,
          kind: 'invented',
          reason: detector.name,
        });
      } else if (detector && rendersProduction) {
        findings.push({
          route,
          file: rel,
          kind: 'real-component',
          reason: 'renders a production app component with fixture data',
        });
      } else if (ids.size > 0) {
        findings.push({
          route,
          file: rel,
          kind: 'registry-image',
          reason: [...ids].sort().join(', '),
        });
      }
    }
  }
  return { findings, registryRefs, routes: routes.map(r => r.route) };
}
