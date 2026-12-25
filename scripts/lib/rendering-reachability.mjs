/**
 * Which changed files can change rendered output (JOV-5459).
 *
 * The visual router treats everything under `apps/web/lib/**` and
 * `apps/web/components/features/**` as a UI change, so a pure-logic module with
 * no screen above it is reported as an `unsupported-surface` capture gap. That
 * reads a directory filter as if it were a rendered page, and the only remedy
 * available at the router was a human adding the file to an exemption list.
 *
 * A module can only change pixels if some rendering root reaches it. Roots are
 * every Next file convention that can render (`page`, `layout`, `template`,
 * `error`, `not-found`, `loading`, `default`, `route`, `opengraph-image`,
 * `twitter-image`, `icon`, `apple-icon`, `manifest`, `sitemap`, `robots`) plus
 * every `*.stories.tsx`. Reachability is walked by the one static import
 * closure in `component-import-closure.mjs`, so there is no second opinion
 * about what imports what.
 *
 * Fail closed: a file is exempted only when unreachability is positively
 * shown. An unparsed module, an unresolved specifier that could name it, a
 * missing root, or a walk that produced nothing all keep the file a UI change.
 * A false "non-rendering" deletes a screenshot nobody notices is missing, so
 * every ambiguous case routes as UI.
 *
 * This is a source walk, not a bundler. It errs toward more reachable files,
 * never fewer.
 */
import { existsSync, readdirSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import { importClosure } from './component-import-closure.mjs';

const SOURCE_FILE = /\.(?:tsx?|jsx?|mjs)$/u;
const SNAPSHOT_FILE = /\.snap$/u;

/** Next file conventions that render, so nothing under them can be exempt. */
export const RENDERING_CONVENTION =
  /(?:^|\/)(?:page|layout|template|error|global-error|not-found|loading|default|route|opengraph-image|twitter-image|icon|apple-icon|manifest|sitemap|robots)\.(?:tsx?|jsx?|mjs|json)$/u;

/** A story is a capture surface in its own right. */
export const RENDERING_STORY = /\.stories\.tsx$/u;

const SKIP_DIR =
  /(?:^|\/)(?:node_modules|\.next|\.turbo|dist|build|coverage)(?:\/|$)/u;

function walk(root, rel) {
  const abs = join(root, rel);
  if (!existsSync(abs)) return [];
  let entries;
  try {
    entries = readdirSync(abs, { recursive: true, withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const normalized = join(
      rel,
      relative(abs, join(entry.parentPath, entry.name))
    );
    if (SKIP_DIR.test(normalized)) continue;
    out.push(normalized);
  }
  return out;
}

/** Every file that can render a screen, as repo-relative paths. */
export function renderingRoots(root) {
  const roots = new Set();
  for (const rel of walk(root, 'apps/web/app'))
    if (RENDERING_CONVENTION.test(rel)) roots.add(rel);
  for (const dir of ['apps/web', 'packages/ui'])
    for (const rel of walk(root, dir))
      if (RENDERING_STORY.test(rel)) roots.add(rel);
  return [...roots].sort((a, b) => a.localeCompare(b));
}

function stripModulePath(specifier) {
  return specifier.replace(/^[^>]*-> /u, '').trim();
}

/**
 * A specifier we failed to resolve could have been naming `file`. Comparing the
 * last one or two segments is deliberately generous: any doubt keeps the file a
 * UI change.
 */
function couldName(file, unresolvedSpecifiers) {
  const module = basename(file, extname(file));
  if (!module) return true;
  for (const specifier of unresolvedSpecifiers) {
    const bare = stripModulePath(specifier).replace(/[/\\]+$/u, '');
    const tail = basename(bare, extname(bare));
    if (tail === module || bare.endsWith(`/${module}`)) return true;
  }
  return false;
}

/**
 * Split `files` into those provably unable to change rendered output and those
 * that must still be treated as UI. `kept` carries the reason, so a caller can
 * log why a file stayed a UI change instead of silently deciding.
 *
 * @param {string} root repo root
 * @param {string[]} files repo-relative changed files
 * @returns {{exempt: string[], kept: {file: string, reason: string}[], reachable: number, roots: number}}
 */
export function classifyNonRendering(root, files) {
  const roots = renderingRoots(root);
  const kept = [];
  if (!files.length)
    return { exempt: [], kept, reachable: 0, roots: roots.length };
  if (!roots.length) {
    // A walk that finds no root proves nothing about any file.
    return {
      exempt: [],
      kept: files.map(file => ({ file, reason: 'no-rendering-roots' })),
      reachable: 0,
      roots: 0,
    };
  }
  const closure = importClosure(root, roots);
  const reachable = new Set(closure.files);
  const unresolved = closure.unresolved;
  const incomplete = unresolved.some(entry =>
    entry.startsWith('missing entry ')
  );
  if (reachable.size === 0) {
    return {
      exempt: [],
      kept: files.map(file => ({ file, reason: 'empty-closure' })),
      reachable: 0,
      roots: roots.length,
    };
  }
  const exempt = [];
  for (const file of files) {
    if (SNAPSHOT_FILE.test(file)) {
      exempt.push(file);
      continue;
    }
    if (!SOURCE_FILE.test(file) || !existsSync(join(root, file))) {
      kept.push({ file, reason: 'not-a-source-module' });
      continue;
    }
    if (reachable.has(file)) {
      kept.push({ file, reason: 'reachable-from-a-rendering-root' });
      continue;
    }
    if (incomplete) {
      kept.push({ file, reason: 'incomplete-import-walk' });
      continue;
    }
    if (couldName(file, unresolved)) {
      kept.push({ file, reason: 'unresolved-specifier-could-name-it' });
      continue;
    }
    exempt.push(file);
  }
  return {
    exempt: exempt.sort((a, b) => a.localeCompare(b)),
    kept,
    reachable: reachable.size,
    roots: roots.length,
  };
}

/**
 * Apply the rule to a router `missingCoverage` list. Only `unsupported-surface`
 * gaps are eligible: a missing state producer is a real gap in a surface we
 * know renders, not a classification question.
 *
 * @param {string} root repo root
 * @param {{file: string, reason: string}[]} missingCoverage
 * @returns {{gaps: {file: string, reason: string}[], nonRendering: string[]}}
 */
export function exemptNonRenderingGaps(root, missingCoverage) {
  const candidates = missingCoverage
    .filter(entry => entry.reason === 'unsupported-surface')
    .map(entry => entry.file);
  if (!root || !candidates.length)
    return { gaps: missingCoverage, nonRendering: [] };
  const { exempt } = classifyNonRendering(root, candidates);
  const skip = new Set(exempt);
  return {
    gaps: missingCoverage.filter(entry => !skip.has(entry.file)),
    nonRendering: exempt,
  };
}

export function renderingReviewPlan(
  root,
  missingCoverage,
  routes,
  nativeScreens
) {
  const { gaps, nonRendering } = exemptNonRenderingGaps(root, missingCoverage);
  const nonRenderingField = nonRendering.length ? { nonRendering } : {};
  if (!routes.size && !gaps.length && !nativeScreens.size)
    return {
      shouldReview: false,
      routes: [],
      reason: 'no-rendering-surface',
      review_status: 'skipped',
      ...nonRenderingField,
    };
  return {
    shouldReview: true,
    routes: [...routes].sort((a, b) => a.localeCompare(b)),
    ...(nativeScreens.size ? { nativeScreens: [...nativeScreens].sort() } : {}),
    reason: 'ui-change',
    review_status: gaps.length ? 'unavailable' : 'advisory',
    ...(gaps.length ? { missingCoverage: gaps } : {}),
    ...nonRenderingField,
  };
}
