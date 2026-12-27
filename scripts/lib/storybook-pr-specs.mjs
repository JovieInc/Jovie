#!/usr/bin/env node
/**
 * Queue Storybook specs a pull request touches, so Source Validation runs
 * them before the merge queue does (JOV-18056).
 *
 * The Storybook Surface Matrix runs only in the merge queue and on main.
 * Jovie#29670 edited tests/e2e/storybook-marketing-h1.spec.ts, broke it, and
 * merged: the queue lane is advisory, and main's release gate then failed.
 *
 * The spec list is the one ci.yml's ci-storybook-surfaces step runs, read
 * from the workflow so the PR and queue lists cannot drift. A spec is
 * selected when the PR changes:
 *   - the spec file itself;
 *   - a story file, deleted ones included, whose title slug is the prefix of a story id the spec
 *     names (`'marketing-sections-marketingposterhero--overlong-headline'`);
 *   - a module that story file imports (relative, `@/` or `@jovie/ui`),
 *     one level deep;
 *   - a module the spec itself imports, one level deep;
 *   - the queue list, by adding the spec to it. A spec that joins the queue
 *     has to have run once before the queue meets it.
 *
 * Usage: node scripts/lib/storybook-pr-specs.mjs [changed paths...]
 * Without paths it reads `git diff --name-only $BASE_SHA...HEAD`.
 * Prints the selected specs relative to apps/web, one per line.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WEB = 'apps/web';
const STORY_ROOTS = ['apps/web', 'apps/web/.storybook/stories', 'packages/ui'];
const EXTENSIONS = [
  '',
  '.tsx',
  '.ts',
  '.jsx',
  '.js',
  '.css',
  '/index.tsx',
  '/index.ts',
];

/** Specs (relative to apps/web) in ci.yml's Storybook Surface Matrix step. */
export function queueStorybookSpecs(ciYaml) {
  const start = ciYaml.indexOf('\n  ci-storybook-surfaces:\n');
  if (start === -1) throw new Error('ci.yml has no ci-storybook-surfaces job');
  const next = ciYaml.slice(start + 1).search(/\n {2}[a-z0-9-]+:\n/);
  const job =
    next === -1 ? ciYaml.slice(start) : ciYaml.slice(start, start + 1 + next);
  const specs = [
    ...job.matchAll(/\btests\/e2e\/storybook-[\w.-]+\.spec\.ts\b/g),
  ].map(match => match[0]);
  if (specs.length === 0)
    throw new Error('ci-storybook-surfaces names no specs');
  return [...new Set(specs)];
}

/** Storybook's id slug for a title or story name. */
export function storySlug(title) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Kebab-case runs a spec names that could be a story id prefix: the part
 * before `--` in `'ui-atoms-badge--tones'`, `id=organisms-x--${story}`, or a
 * `STORY_PREFIX = 'features-onboarding-onboardingprofilerail'` constant.
 * Only runs equal to a story title slug select anything.
 */
export function storyIdPrefixes(specSource) {
  return [
    ...new Set(
      [...specSource.matchAll(/[a-z0-9]+(?:-[a-z0-9]+)+/g)].map(
        match => match[0]
      )
    ),
  ];
}

function walk(directory, found = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) walk(path, found);
    else if (/\.stories\.[jt]sx?$/.test(entry.name)) found.push(path);
  }
  return found;
}

/** A story file's meta title. Story args can carry a `title`; ours is a path. */
export function storyTitle(source) {
  const titles = [...source.matchAll(/\btitle:\s*(['"`])([^'"`]+)\1/g)].map(
    match => match[2]
  );
  return titles.find(value => value.includes('/')) ?? titles[0];
}

/** Story files keyed by their title slug. */
export function storyFilesBySlug(root = ROOT) {
  const bySlug = new Map();
  for (const storyRoot of STORY_ROOTS) {
    const directory = join(root, storyRoot);
    if (!existsSync(directory)) continue;
    for (const file of walk(directory)) {
      const title = storyTitle(readFileSync(file, 'utf8'));
      if (!title) continue;
      const slug = storySlug(title);
      const files = bySlug.get(slug) ?? [];
      files.push(relative(root, file));
      bySlug.set(slug, files);
    }
  }
  return bySlug;
}

function resolveImport(fromFile, specifier, root) {
  let base;
  if (specifier.startsWith('.')) base = join(dirname(fromFile), specifier);
  else if (specifier.startsWith('@/')) base = join(WEB, specifier.slice(2));
  else if (specifier === '@jovie/ui') base = 'packages/ui';
  else if (specifier.startsWith('@jovie/ui/'))
    base = join('packages/ui', specifier.slice('@jovie/ui/'.length));
  else return null;
  for (const extension of EXTENSIONS) {
    const candidate = base + extension;
    const absolute = join(root, candidate);
    if (existsSync(absolute) && statSync(absolute).isFile()) return candidate;
  }
  return null;
}

/** A story or spec file and the modules it imports, one level deep. */
export function storyKeys(storyFile, root = ROOT) {
  const source = readFileSync(join(root, storyFile), 'utf8');
  const keys = new Set([storyFile]);
  for (const match of source.matchAll(
    /^\s*import\s+(?:type\s+)?(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm
  )) {
    if (/^import\s+type\b/.test(match[0].trim())) continue;
    const resolved = resolveImport(storyFile, match[1], root);
    if (resolved) keys.add(resolved);
  }
  return keys;
}

/**
 * Selected specs (relative to apps/web) for a list of changed repo paths.
 * @param {string[]} changed
 * @param {{ root?: string, ciYaml?: string, baseCiYaml?: string, deletedStories?: string[] }} [options]
 */
export function selectStorybookSpecs(
  changed,
  { root = ROOT, ciYaml, baseCiYaml, deletedStories = [] } = {}
) {
  const specs = queueStorybookSpecs(
    ciYaml ?? readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
  );
  const changedSet = new Set(changed);
  const queuedBefore = baseCiYaml
    ? new Set(queueStorybookSpecs(baseCiYaml))
    : null;
  const bySlug = storyFilesBySlug(root);
  const deleted = new Set(
    deletedStories.map(source => storySlug(storyTitle(source) ?? ''))
  );
  return specs.filter(spec => {
    const specPath = join(WEB, spec);
    if (changedSet.has(specPath)) return true;
    const absolute = join(root, specPath);
    if (!existsSync(absolute)) return false;
    if (queuedBefore && !queuedBefore.has(spec)) return true;
    for (const key of storyKeys(specPath, root))
      if (changedSet.has(key)) return true;
    for (const prefix of storyIdPrefixes(readFileSync(absolute, 'utf8'))) {
      if (deleted.has(prefix)) return true;
      for (const storyFile of bySlug.get(prefix) ?? [])
        for (const key of storyKeys(storyFile, root))
          if (changedSet.has(key)) return true;
    }
    return false;
  });
}

function git(...args) {
  const result = spawnSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(`git ${args[0]} failed: ${result.stderr}`);
  return result.stdout;
}

function selectFromGit() {
  const base = process.env.BASE_SHA;
  if (!base) throw new Error('BASE_SHA is required without changed paths');
  const paths = (...flags) =>
    git('diff', '--no-renames', '--name-only', ...flags, `${base}...HEAD`)
      .split('\n')
      .filter(Boolean);
  const changed = paths();
  // The checkout may lack the base's file contents. A read that fails must not
  // fail someone's pull request: say so, and the merge queue still runs them all.
  const atBase = path => {
    for (let attempt = 1; ; attempt++) {
      try {
        return git('show', `${base}:${path}`);
      } catch (error) {
        if (attempt < 3) continue;
        console.error(
          `::warning title=Storybook spec selection::${path} at the merge base could not be read, so specs it adds or removes run in the merge queue only. ${error.message.split('\n')[0]}`
        );
        return undefined;
      }
    }
  };
  const ci = '.github/workflows/ci.yml';
  return selectStorybookSpecs(changed, {
    baseCiYaml: changed.includes(ci) ? atBase(ci) : undefined,
    deletedStories: paths('--diff-filter=D')
      .filter(path => /\.stories\.[jt]sx?$/.test(path))
      .map(atBase)
      .filter(source => source !== undefined),
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const selected = args.length ? selectStorybookSpecs(args) : selectFromGit();
  if (selected.length) process.stdout.write(`${selected.join('\n')}\n`);
}
