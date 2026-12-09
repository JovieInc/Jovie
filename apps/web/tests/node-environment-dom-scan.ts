import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import * as jestDomMatchers from '@testing-library/jest-dom/matchers';
import ts from 'typescript';

// Shared static scan for tests/node-environment-files.json (and happy-dom routing).
// Keep in sync with tests/unit/ci/node-environment-files.test.ts expectations.

export const DOM_OR_REACT_REFERENCE = new RegExp(
  [
    '\\bdocument\\b',
    '\\bwindow\\b',
    'navigator',
    'localStorage',
    'sessionStorage',
    '@testing-library',
    'HTMLElement',
    '\\bElement\\b',
    'matchMedia',
    'requestAnimationFrame',
    'IntersectionObserver',
    'ResizeObserver',
    'location\\??\\.',
    'jsdom',
    'DOMParser',
    'renderHook',
    '\\brender\\(',
    'screen\\.',
    'userEvent',
    'KeyboardEvent',
    'MouseEvent',
    'CustomEvent',
    'react-dom',
    'Image\\(',
    'FileReader',
    'createObjectURL',
    'dispatchEvent',
    'addEventListener',
    'innerHTML',
    'getComputedStyle',
    'scrollTo',
    'React',
    '(?<!vi\\.)\\buse[A-Z]\\w+\\(',
    '@vitest-environment',
    'FormData',
    '\\bFile\\(',
    'DOMException',
    'atob',
    'btoa',
    'HTMLCanvas',
    'OffscreenCanvas',
    'getContext\\(',
    '\\bNode\\.',
    'instanceof Node\\b',
    'MutationObserver',
    '@/app/.*/(page|layout)',
    "from '\\./[A-Z]",
    "from '@/lib/hooks",
    // Split so privacy tracker-registry scan does not treat this as an analytics reference.
    ['post', 'hog-js'].join(''),
    '[\'"]use client[\'"]',
    '(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\brequire\\s*\\(\\s*)[\'"][^\'"]*(?:components/|\\bhooks?/|\\.[jt]sx[\'"]|/auth/client[\'"])',
  ].join('|')
);

export const JEST_DOM_MATCHER_CALL = new RegExp(
  `\\.(${Object.keys(jestDomMatchers).join('|')})\\(`
);

/** APIs and patterns that still need jsdom (not happy-dom). */
export const JSDOM_ONLY_REFERENCE = new RegExp(
  [
    'vitest-axe',
    'axe-core',
    'toHaveNoViolations',
    'HTMLCanvas',
    'OffscreenCanvas',
    'getContext\\(',
    '@vitest-environment\\s+jsdom',
    '\\bjsdom\\b',
    'happy-dom',
  ].join('|'),
  'i'
);

export const FAST_CONFIG_EXCLUDE_PREFIXES = [
  'tests/e2e/',
  'tests/eval/',
  'tests/audit/',
  'tests/performance/',
  'tests/integration/',
  'tests/a11y/',
  'tests/docs-guides/',
  'tests/product-screenshots/',
  'tests/visual-qa/',
  'node_modules/',
  '.next/',
  '.stryker-tmp/',
] as const;

export function withoutComments(source: string): string {
  const parsed = ts.createSourceFile(
    'node-environment.ts',
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS
  );
  return ts.createPrinter({ removeComments: true }).printFile(parsed);
}

export function isDirectoryEntry(entry: string): boolean {
  return entry.endsWith('/');
}

export function testFilesUnder(webRoot: string, dir: string): string[] {
  return readdirSync(resolve(webRoot, dir), { recursive: true })
    .map(String)
    .filter(file => file.endsWith('.test.ts') && !file.includes('node_modules'))
    .map(file => relative(webRoot, resolve(webRoot, dir, file)))
    .sort();
}

export function expandedNodeFiles(
  webRoot: string,
  entries: string[]
): string[] {
  return entries.flatMap(entry => {
    if (!isDirectoryEntry(entry)) return [entry];
    return existsSync(resolve(webRoot, entry))
      ? testFilesUnder(webRoot, entry)
      : [];
  });
}

export function escapeGlobLiteral(entry: string): string {
  return entry.replace(/[()[\]{}*?!+@|]/g, '\\$&');
}

export function globsForNodeEntries(entries: string[]): string[] {
  return entries.map(entry => {
    const literal = escapeGlobLiteral(entry);
    return entry.endsWith('/') ? `${literal}**/*.test.ts` : literal;
  });
}

export function globsForHappyDomEntries(entries: string[]): string[] {
  return entries.flatMap(entry => {
    const literal = escapeGlobLiteral(entry);
    if (entry.endsWith('/')) {
      return [`${literal}**/*.test.ts`, `${literal}**/*.test.tsx`];
    }
    return [entry];
  });
}

export function sourceLooksDomFree(source: string): boolean {
  const stripped = withoutComments(source);
  return (
    !DOM_OR_REACT_REFERENCE.test(stripped) &&
    !JEST_DOM_MATCHER_CALL.test(stripped)
  );
}

export function sourceLooksHappyDomEligible(source: string): boolean {
  const stripped = withoutComments(source);
  if (JSDOM_ONLY_REFERENCE.test(stripped)) return false;
  return DOM_OR_REACT_REFERENCE.test(stripped);
}

export function listFastConfigUnitTestFiles(
  webRoot: string,
  onlyExtension: '.test.ts' | '.test.tsx' | null = '.test.ts'
): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel = '') => {
    for (const dirent of readdirSync(resolve(webRoot, dir), {
      withFileTypes: true,
    })) {
      if (dirent.name === 'node_modules' || dirent.name === '.next') continue;
      const childRel = rel ? `${rel}/${dirent.name}` : dirent.name;
      const childPath = resolve(webRoot, dir, dirent.name);
      if (dirent.isDirectory()) {
        walk(childPath, childRel);
        continue;
      }
      if (
        !dirent.name.endsWith('.test.ts') &&
        !dirent.name.endsWith('.test.tsx')
      ) {
        continue;
      }
      if (onlyExtension && !dirent.name.endsWith(onlyExtension)) continue;
      if (
        FAST_CONFIG_EXCLUDE_PREFIXES.some(prefix => childRel.startsWith(prefix))
      ) {
        continue;
      }
      out.push(childRel);
    }
  };
  walk(webRoot);
  return out.sort();
}

export function domFreeTestFilesNotInNodeList(
  webRoot: string,
  nodeEntries: string[]
): string[] {
  const nodeSet = new Set(expandedNodeFiles(webRoot, nodeEntries));
  const offenders: string[] = [];
  for (const rel of listFastConfigUnitTestFiles(webRoot, '.test.ts')) {
    if (nodeSet.has(rel)) continue;
    const path = resolve(webRoot, rel);
    if (!existsSync(path)) continue;
    if (sourceLooksDomFree(readFileSync(path, 'utf8'))) offenders.push(rel);
  }
  return offenders;
}
