import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as jestDomMatchers from '@testing-library/jest-dom/matchers';
import { describe, expect, it } from 'vitest';
import {
  DOM_OR_REACT_REFERENCE,
  JEST_DOM_MATCHER_CALL,
  withoutComments,
} from '../../node-environment-dom-scan';

const testDir = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(testDir, '..', '..', '..');
const listPath = resolve(webRoot, 'tests/node-environment-files.json');

const listedFiles: unknown = JSON.parse(readFileSync(listPath, 'utf8'));

// Selection heuristic and matcher rules live in tests/node-environment-dom-scan.ts.

function entries(): string[] {
  expect(Array.isArray(listedFiles)).toBe(true);
  return listedFiles as string[];
}

// Mirrors vitest.config.fast.mts: a `dir/` entry selects `dir/**/*.test.ts`.
function testFilesUnder(dir: string): string[] {
  return readdirSync(resolve(webRoot, dir), { recursive: true })
    .map(String)
    .filter(file => file.endsWith('.test.ts') && !file.includes('node_modules'))
    .map(file => relative(webRoot, resolve(webRoot, dir, file)))
    .sort();
}

function isDirectoryEntry(entry: string): boolean {
  return entry.endsWith('/');
}

// Every file the node project selects, with directory entries expanded.
function files(): string[] {
  return entries().flatMap(entry => {
    if (!isDirectoryEntry(entry)) return [entry];
    return existsSync(resolve(webRoot, entry)) ? testFilesUnder(entry) : [];
  });
}

describe('tests/node-environment-files.json', () => {
  it('is a non-empty, sorted, duplicate-free list of relative test paths', () => {
    const list = entries();
    expect(list.length).toBeGreaterThan(0);
    for (const entry of list) {
      expect(typeof entry).toBe('string');
      expect(entry).toMatch(/^[^./\\][^\\]*(\.test\.(c|m)?[jt]s|\/)$/);
    }
    expect(new Set(list).size).toBe(list.length);
    expect(list).toEqual([...list].sort());
  });

  it('lists only files and directories that exist', () => {
    const stale = entries().filter(entry => {
      const path = resolve(webRoot, entry);
      if (!existsSync(path)) return true;
      return isDirectoryEntry(entry) !== statSync(path).isDirectory();
    });
    expect(stale).toEqual([]);
  });

  it('keeps directory entries non-empty and file entries uncovered', () => {
    const directories = entries().filter(isDirectoryEntry);
    const empty = directories.filter(
      dir => existsSync(resolve(webRoot, dir)) && !testFilesUnder(dir).length
    );
    expect(empty).toEqual([]);
    const redundant = entries().filter(
      entry =>
        directories.some(dir => dir !== entry && entry.startsWith(dir)) &&
        (isDirectoryEntry(entry) || entry.endsWith('.test.ts'))
    );
    expect(redundant).toEqual([]);
  });

  // One test keeps Vitest and the typechecker from materializing thousands of
  // per-file test templates (it.each expansion) for the node routing manifest.
  it('selects every listed file without browser references or DOM matchers', () => {
    const browserViolations: string[] = [];
    const matcherViolations: string[] = [];
    for (const entry of files()) {
      const path = resolve(webRoot, entry);
      // Missing entries are reported by the stale-list check above.
      if (!existsSync(path)) continue;
      const source = withoutComments(readFileSync(path, 'utf8'));
      const browserReference = source.match(DOM_OR_REACT_REFERENCE);
      const matcherCall = source.match(JEST_DOM_MATCHER_CALL);
      if (browserReference) {
        browserViolations.push(
          `${entry} (references "${browserReference[0]}")`
        );
      }
      if (matcherCall) {
        matcherViolations.push(`${entry} (calls "${matcherCall[1]}")`);
      }
    }
    expect(browserViolations).toEqual([]);
    expect(matcherViolations).toEqual([]);
  }, 120_000);

  it('flags DOM and hook usage but not identifiers that only contain the words', () => {
    for (const domUsage of [
      'window.scrollTo(0, 0);',
      "if (typeof window === 'undefined') return;",
      "document.createElement('textarea');",
      'const origin = globalThis.location?.origin;',
      "new File(['a'], 'a.txt');",
      'const [open, setOpen] = useState(false);',
      "import { createAuthClient } from '@/lib/auth/client';",
      "'use client';",
      "import { Card } from '@/components/molecules/Card';",
      "const { Page } = await import('./Page.tsx');",
      "import { useThing } from '../hooks/useThing';",
      'if (node instanceof Node) return;',
    ]) {
      expect(domUsage).toMatch(DOM_OR_REACT_REFERENCE);
    }
    for (const lookalike of [
      "const windowStart = new Date('2026-01-01');",
      "await request('/api/library/documents');",
      "const source = await readFile('package.json', 'utf8');",
      'vi.useFakeTimers();',
      "const input = { clientTurnId: 'turn-1' };",
      "const source = readSource('components/shell/Card.tsx');",
      "vi.mock('@/lib/stripe/client', () => ({ stripe }));",
      "const redis = createLocalRedisClient('redis://127.0.0.1:6379');",
      'const parser = { ecmaFeatures: { jsx: true } };',
    ]) {
      expect(lookalike).not.toMatch(DOM_OR_REACT_REFERENCE);
    }
  });

  it('ignores browser words in comments while retaining executable references', () => {
    const comments =
      '// Two real gh runs per discovered screen.\n/* window.document; */';
    expect(withoutComments(comments)).not.toMatch(DOM_OR_REACT_REFERENCE);
    for (const code of [
      'window.scrollTo(0, 0);',
      "import { Card } from '@/components/molecules/Card';",
      'screen.getByRole("button");',
    ]) {
      expect(withoutComments(`${comments}\n${code}`)).toMatch(
        DOM_OR_REACT_REFERENCE
      );
    }
    expect(
      withoutComments('const url = "https://screen.example/path";')
    ).toContain('"https://screen.example/path"');
    expect(withoutComments('/* browser */screen.getByRole("button");')).toMatch(
      DOM_OR_REACT_REFERENCE
    );
    expect(
      withoutComments(
        'const value = `proof-${id}`;\n// discovered screen.\nconst pattern = /proof/;'
      )
    ).not.toMatch(DOM_OR_REACT_REFERENCE);
  });

  it('recognizes executable jest-dom calls while ignoring comments', () => {
    expect(Object.keys(jestDomMatchers)).toContain('toBeInTheDocument');
    expect(
      withoutComments('// expect(value).toBeInTheDocument();')
    ).not.toMatch(JEST_DOM_MATCHER_CALL);
    expect(
      withoutComments('expect(value).toBeInTheDocument /* comment */ ();')
    ).toMatch(JEST_DOM_MATCHER_CALL);
  });

  it('loads DOM testing setup only when a DOM exists', () => {
    const setup = readFileSync(
      resolve(webRoot, 'tests/setup-optimized.ts'),
      'utf8'
    );
    // No static import: node-environment files must not pay for jest-dom or
    // React Testing Library at setup time.
    expect(setup).not.toMatch(/^import[^;]*'@testing-library\//m);
    const guard = setup.indexOf("if (typeof window !== 'undefined') {");
    expect(guard).toBeGreaterThanOrEqual(0);
    for (const snippet of [
      "import('@testing-library/jest-dom/matchers')",
      "import('@testing-library/react')",
      'expect.extend(jestDomMatchers);',
      'cleanup();',
    ]) {
      expect(setup.indexOf(snippet)).toBeGreaterThan(guard);
    }
  });

  it('is wired into the unit config as a node-environment project', () => {
    const config = readFileSync(
      resolve(webRoot, 'vitest.config.fast.mts'),
      'utf8'
    );
    expect(config).toContain("'tests/node-environment-files.json'");
    expect(config).toContain("entry.endsWith('/') ? `${literal}**/*.test.ts`");
    // One glob per file costs 10s of path matching at the start of every run.
    expect(config).toContain('const nodeEnvironmentGlobs = groupGlobs(');
    expect(config).toMatch(
      /name: 'node',\s*environment: 'node',\s*include: nodeEnvironmentGlobs/
    );
    expect(config).toContain("'tests/happy-dom-environment-files.json'");
    expect(config).toMatch(
      /name: 'happy-dom',\s*environment: 'happy-dom',\s*include: happyDomEnvironmentGlobs/
    );
    expect(config).toMatch(
      /name: 'jsdom',\s*environment: 'jsdom',\s*exclude: jsdomEnvironmentExclude/
    );
    expect(config).toContain('projects: environmentProjects,');
  });
});

describe('tests/vm-incompatible-files.json', () => {
  const manifest = 'tests/vm-incompatible-files.json';
  const exceptions: string[] = JSON.parse(
    readFileSync(resolve(webRoot, manifest), 'utf8')
  );

  it('lists sorted, unique, existing DOM tests', () => {
    expect(exceptions).toEqual([...new Set(exceptions)].sort());
    const nodeFiles = new Set(files());
    for (const entry of exceptions) {
      expect(entry).toMatch(/^[^./\\][^\\]*\.test\.(c|m)?[jt]sx?$/);
      expect(entry.split('/')).not.toContain('..');
      expect(statSync(resolve(webRoot, entry)).isFile(), entry).toBe(true);
      expect(nodeFiles.has(entry), entry).toBe(false);
    }
  });

  it('only removes exceptions from the base branch', () => {
    // The initial PR and shallow checkouts may lack the base manifest.
    expect(exceptions.length).toBeLessThanOrEqual(141);
    const base = process.env.BASE_SHA || 'origin/main';
    const previous = spawnSync(
      'git',
      ['show', `${base}:apps/web/${manifest}`],
      {
        cwd: webRoot,
        encoding: 'utf8',
      }
    );
    if (previous.status === 0) {
      const allowed = new Set<string>(JSON.parse(previous.stdout));
      expect(exceptions.filter(file => !allowed.has(file))).toEqual([]);
    }
  });
});
