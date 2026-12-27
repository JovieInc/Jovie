// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/marketing-product-parts-app-usage.baseline.json","semantic":"shrink-only","id":"marketing-product-parts-app-usage","check":"pnpm --filter @jovie/web exec vitest run --config vitest.config.fast.mts tests/unit/marketing/marketing-product-parts-app-usage.test.ts"}
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A marketing page must show product parts the app itself uses (JOV-17951).
 *
 * /product/utm-links mounted UtmBuilderDialog, a builder nothing in the app
 * opened, so the page sold a surface no customer could reach. This contract
 * walks every module under app/(marketing) plus the marketing-local modules
 * it imports (components/marketing, other marketing files) and collects each
 * product component (.tsx under components/ or app/, outside marketing) they
 * import. Each one needs an importer outside marketing, stories and tests;
 * a barrel counts only when the barrel itself has such an importer.
 *
 * Parts that already broke the rule when it landed are listed in the
 * shrink-only baseline beside this file. A new part fails; a listed part that
 * gains an app importer or leaves marketing fails until it is removed from
 * the list, so the list can only get shorter.
 */

const WEB_ROOT = process.cwd();
const BASELINE_PATH = resolve(
  WEB_ROOT,
  'tests/unit/marketing/marketing-product-parts-app-usage.baseline.json'
);
const SCANNED_ROOTS = ['app', 'components', 'lib', 'hooks', 'data', 'content'];
const SOURCE_FILE = /\.(?:ts|tsx|js|jsx|mjs)$/;
const NON_APP_FILE = /\.(?:test|spec|stories|states\.stories)\.[jt]sx?$/;
const IMPORT_PATTERN =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
const ALIASES: readonly (readonly [string, readonly string[]])[] = [
  ['@/components/', ['components/']],
  ['@/atoms/', ['components/atoms/']],
  ['@/molecules/', ['components/molecules/']],
  ['@/organisms/', ['components/organisms/']],
  ['@/features/', ['components/features/']],
  ['@/app/', ['app/', 'app/app/']],
  ['@/', ['']],
];
const EXTENSIONS = [
  '',
  '.tsx',
  '.ts',
  '.jsx',
  '.js',
  '/index.tsx',
  '/index.ts',
];

function toRelative(file: string): string {
  return relative(WEB_ROOT, file).split('\\').join('/');
}

function listSources(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) listSources(path, out);
    else if (SOURCE_FILE.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

function resolveFile(base: string): string | null {
  for (const extension of EXTENSIONS) {
    const candidate = base + extension;
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return toRelative(candidate);
    }
  }
  return null;
}

function resolveImport(fromFile: string, specifier: string): string | null {
  if (specifier.startsWith('.')) {
    return resolveFile(resolve(WEB_ROOT, dirname(fromFile), specifier));
  }
  for (const [prefix, targets] of ALIASES) {
    if (!specifier.startsWith(prefix)) continue;
    for (const target of targets) {
      const file = resolveFile(
        resolve(WEB_ROOT, target + specifier.slice(prefix.length))
      );
      if (file) return file;
    }
    return null;
  }
  return null;
}

export function isMarketingModule(file: string): boolean {
  return (
    file.startsWith('app/(marketing)/') ||
    file.startsWith('components/marketing/')
  );
}

function isTestOrStory(file: string): boolean {
  return NON_APP_FILE.test(file) || file.includes('/__tests__/');
}

function isProductComponent(file: string): boolean {
  return (
    file.endsWith('.tsx') &&
    (file.startsWith('components/') || file.startsWith('app/')) &&
    !isMarketingModule(file) &&
    !isTestOrStory(file)
  );
}

function isBarrel(file: string): boolean {
  return /(?:^|\/)index\.[jt]sx?$/.test(file);
}

interface ImportGraph {
  readonly imports: ReadonlyMap<string, readonly string[]>;
  readonly importers: ReadonlyMap<string, readonly string[]>;
}

export function buildImportGraph(): ImportGraph {
  const imports = new Map<string, string[]>();
  const importers = new Map<string, string[]>();
  for (const root of SCANNED_ROOTS) {
    for (const path of listSources(resolve(WEB_ROOT, root))) {
      const file = toRelative(path);
      const source = readFileSync(path, 'utf8');
      const targets = new Set<string>();
      for (const match of source.matchAll(IMPORT_PATTERN)) {
        const target = resolveImport(file, match[1] ?? match[2] ?? match[3]);
        if (target && target !== file) targets.add(target);
      }
      imports.set(file, [...targets]);
      for (const target of targets) {
        const list = importers.get(target) ?? [];
        list.push(file);
        importers.set(target, list);
      }
    }
  }
  return { imports, importers };
}

/** Whether something outside marketing, stories and tests imports `file`. */
function hasAppImporter(
  graph: ImportGraph,
  file: string,
  seen = new Set<string>()
): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  return (graph.importers.get(file) ?? []).some(importer => {
    if (isMarketingModule(importer) || isTestOrStory(importer)) return false;
    return isBarrel(importer) ? hasAppImporter(graph, importer, seen) : true;
  });
}

/** Product components marketing mounts that the app never imports. */
export function findMarketingOnlyProductParts(graph: ImportGraph) {
  const queue = [...graph.imports.keys()].filter(
    file => file.startsWith('app/(marketing)/') && !isTestOrStory(file)
  );
  const visited = new Set(queue);
  const mounted = new Map<string, string>();
  while (queue.length > 0) {
    const file = queue.shift() as string;
    for (const target of graph.imports.get(file) ?? []) {
      if (isProductComponent(target)) {
        if (!mounted.has(target)) mounted.set(target, file);
      } else if (
        isMarketingModule(target) &&
        !isTestOrStory(target) &&
        !visited.has(target)
      ) {
        visited.add(target);
        queue.push(target);
      }
    }
  }
  return [...mounted]
    .filter(([part]) => !hasAppImporter(graph, part))
    .map(([part, mountedBy]) => ({ part, mountedBy }))
    .sort((a, b) => a.part.localeCompare(b.part));
}

function readBaseline(): readonly string[] {
  return (
    JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      readonly parts: readonly string[];
    }
  ).parts;
}

describe('marketing pages mount only product parts the app uses', () => {
  const graph = buildImportGraph();

  it('finds the marketing route modules', () => {
    expect(
      graph.imports.has('app/(marketing)/product/utm-links/page.tsx')
    ).toBe(true);
  });

  it('has an app importer for every product component marketing mounts', () => {
    const baseline = new Set(readBaseline());
    const added = findMarketingOnlyProductParts(graph)
      .filter(({ part }) => !baseline.has(part))
      .map(({ part, mountedBy }) => `${part} (mounted by ${mountedBy})`);
    expect(added).toEqual([]);
  });

  it('only shrinks the baseline of parts that broke the rule before', () => {
    const current = new Set(
      findMarketingOnlyProductParts(graph).map(({ part }) => part)
    );
    const fixed = readBaseline().filter(part => !current.has(part));
    expect(fixed, 'remove fixed parts from the baseline').toEqual([]);
  });

  it('flags a product part only marketing mounts', () => {
    const fixture: ImportGraph = {
      imports: new Map([
        ['app/(marketing)/product/x/page.tsx', ['components/marketing/X.tsx']],
        ['components/marketing/X.tsx', ['components/features/x/Fake.tsx']],
        ['components/features/x/index.ts', ['components/features/x/Fake.tsx']],
        [
          'app/(marketing)/product/y/page.tsx',
          ['components/features/y/Real.tsx'],
        ],
        ['app/app/(shell)/y/page.tsx', ['components/features/y/Real.tsx']],
      ]),
      importers: new Map([
        [
          'components/features/x/Fake.tsx',
          [
            'components/marketing/X.tsx',
            'components/features/x/index.ts',
            'components/features/x/Fake.stories.tsx',
          ],
        ],
        [
          'components/features/y/Real.tsx',
          ['app/(marketing)/product/y/page.tsx', 'app/app/(shell)/y/page.tsx'],
        ],
      ]),
    };
    expect(findMarketingOnlyProductParts(fixture)).toEqual([
      {
        part: 'components/features/x/Fake.tsx',
        mountedBy: 'components/marketing/X.tsx',
      },
    ]);
  });
});
