#!/usr/bin/env node
/**
 * Shared policy for the hard component ship gate (JOV-4421).
 *
 * Surfaces that require test + story + match coverage when changed.
 * Pure utilities, barrels, and generated code are excluded.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..');

/** Discrete coverage roots (no double-count of nested paths). */
export const COVERAGE_ROOTS = Object.freeze([
  'packages/ui/atoms',
  'packages/ui', // non-atom top-level components only
  'apps/web/components/atoms',
  'apps/web/components/molecules',
  'apps/web/components/organisms',
  'apps/web/components/marketing',
  'apps/web/components/site',
  // Closed-world catch-all. The narrower roots above keep their stronger
  // per-layer floors; this additional root prevents feature/shell/provider
  // components from escaping the whole-tree uncovered-count ratchet.
  'apps/web/components',
]);

/** Path prefixes that trigger the diff ship gate when a component source changes. */
export const SHIP_SCOPE_PREFIXES = Object.freeze([
  'packages/ui/',
  'apps/web/components/',
]);

const STORY_RE = /\.stories\.(tsx|ts|jsx|js|mdx)$/i;
const TEST_RE = /\.(test|spec)\.(tsx|ts)$/i;
const SOURCE_TSX_RE = /\.tsx$/i;

/** Basename stems that are never ship surfaces. */
export const EXCLUDE_BASENAMES = new Set([
  'index',
  'common-dropdown-item-renderers',
  'common-dropdown-renderer',
  'common-dropdown-types',
  'common-dropdown-utils',
  'createselectioncolumnfactory',
  // Pure column/render-definition factories — not shippable surfaces.
  'column-renderers',
  'column-definitions',
  'columns',
  'table-config',
  'release-table-renderers',
  'demo-audience-cell-renderers',
  'library-catalog-columns',
]);

const EXCLUDE_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  '.next',
  '__tests__',
  'fixtures',
  'generated',
  '.turbo',
]);

const EXCLUDE_BASENAME_SUFFIXES = [
  '.utils',
  '.types',
  '-types',
  '.styles',
  '-styles',
  '.constants',
  '-constants',
  '.config',
  '.server',
  '.client',
];

const EXCLUDE_BASENAME_PATTERNS = [
  /^use[A-Z]/, // hooks colocated as .tsx are rare; still exclude use*
  /Lazy$/, // dynamic import wrappers, not product compositions
];

export function normalizeRepoPath(filePath) {
  return filePath.replaceAll('\\', '/').replace(/^\.\//, '');
}

export function isStoryFile(name) {
  return STORY_RE.test(name);
}

export function isTestFile(name) {
  return TEST_RE.test(name);
}

export function isExcludedBasename(base) {
  const lower = base.toLowerCase();
  if (EXCLUDE_BASENAMES.has(lower)) return true;
  if (EXCLUDE_BASENAME_SUFFIXES.some(s => lower.endsWith(s))) return true;
  if (EXCLUDE_BASENAME_PATTERNS.some(re => re.test(base))) return true;
  return false;
}

const JSX_NODE_KINDS = new Set([
  ts.SyntaxKind.JsxElement,
  ts.SyntaxKind.JsxSelfClosingElement,
  ts.SyntaxKind.JsxFragment,
]);

/**
 * Does `expr` resolve to JSX once conditional/logical wrappers are peeled
 * off? Handles the common `cond ? <A/> : <B/>` and `cond && <A/>` return
 * shapes, not just a bare JSX literal.
 */
function expressionIsJsxIsh(expr) {
  if (!expr) return false;
  if (JSX_NODE_KINDS.has(expr.kind)) return true;
  if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr)) {
    return expressionIsJsxIsh(expr.expression);
  }
  if (ts.isConditionalExpression(expr)) {
    return (
      expressionIsJsxIsh(expr.whenTrue) || expressionIsJsxIsh(expr.whenFalse)
    );
  }
  if (
    ts.isBinaryExpression(expr) &&
    (expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      expr.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      expr.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
  ) {
    return expressionIsJsxIsh(expr.left) || expressionIsJsxIsh(expr.right);
  }
  return false;
}

/**
 * Does any function in the file — named or anonymous, exported or a
 * private helper, `function` keyword or arrow — itself return JSX? A file
 * can contain JSX syntax (e.g. icon elements assigned to module-level
 * constants for a menu-item builder) without ever being a component; what
 * matters is whether some function's own return value is JSX-ish, not
 * whether JSX text appears anywhere in the file. Checks explicit `return`
 * statements and an arrow function's implicit expression body.
 */
function declaresJsxReturningFunction(sourceFile) {
  let found = false;
  function visit(node) {
    if (found) return;
    if (ts.isReturnStatement(node) && expressionIsJsxIsh(node.expression)) {
      found = true;
      return;
    }
    if (
      ts.isArrowFunction(node) &&
      !ts.isBlock(node.body) &&
      expressionIsJsxIsh(node.body)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return found;
}

const REACT_HOOK_CALL_RE = /^use[A-Z0-9]/;

/**
 * Does the file call anything shaped like a React hook (`useEffect(...)`,
 * `useContext(...)`, `React.useMemo(...)`, a custom `useThing(...)`)? A
 * renderless side-effect component (`return null`, all its work done via
 * `useEffect`) or a headless hook module backing its own Storybook demo is
 * still a real React surface even though it never itself returns JSX.
 */
function callsReactHook(sourceFile) {
  let found = false;
  function visit(node) {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)
          ? callee.name.text
          : null;
      if (name && REACT_HOOK_CALL_RE.test(name)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return found;
}

/**
 * Is this file nothing but `import`/re-export statements (`export { X }
 * from './y'`, `export type { X } from './y'`, `export * from './y'`)? The
 * "backwards compatibility" barrels in this codebase have zero JSX and zero
 * hook calls of their own — the implementation, and its JSX, lives in the
 * module they forward to.
 */
function isDirectivePrologueStatement(statement) {
  // `'use client'`, `'use server'`, `'use strict'` — a bare string-literal
  // expression statement, not a real declaration.
  return (
    ts.isExpressionStatement(statement) &&
    ts.isStringLiteral(statement.expression)
  );
}

function isPureReexportBarrel(sourceFile) {
  let hasReexport = false;
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement)) continue;
    if (isDirectivePrologueStatement(statement)) continue;
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      hasReexport = true;
      continue;
    }
    return false;
  }
  return hasReexport;
}

/**
 * Real structural check (not a hand-maintained name list): is this .tsx
 * source a React surface worth a Storybook story at all? True when the file
 * declares a function that returns JSX, calls a React hook (covers
 * renderless side-effect components and headless-hook modules with their
 * own demo story), or is a pure re-export barrel forwarding a real
 * component. False for plain server-only query modules and pure data/menu
 * builder functions, which have nothing for a story to render. Parses with
 * the TypeScript compiler (already a project dependency) rather than a
 * regex, so it isn't fooled by JSX-shaped text in comments or strings.
 */
export function sourceHasJsx(source, fileName = 'source.tsx') {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ false,
    ts.ScriptKind.TSX
  );

  return (
    declaresJsxReturningFunction(sourceFile) ||
    callsReactHook(sourceFile) ||
    isPureReexportBarrel(sourceFile)
  );
}

// Repeated discovery calls share source classification by (path, mtime, size),
// so unchanged components do not require another AST parse.
const sourceHasJsxCache = new Map();

function sourceHasJsxCached(absPath) {
  let stat;
  try {
    stat = statSync(absPath);
  } catch {
    return true; // fail open — matches the directory-walk fail-open style
  }
  const cached = sourceHasJsxCache.get(absPath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.result;
  }
  let result = true;
  try {
    result = sourceHasJsx(readFileSync(absPath, 'utf8'), absPath);
  } catch {
    result = true;
  }
  sourceHasJsxCache.set(absPath, {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    result,
  });
  return result;
}

/**
 * packages/ui root should only count top-level components (not atoms/, hooks/, …).
 * Nested roots walk recursively under their prefix.
 */
export function shouldWalkRootRecursively(rootRel) {
  return rootRel !== 'packages/ui';
}

export function isUnderShipScope(relPath) {
  const p = normalizeRepoPath(relPath);
  if (!p.endsWith('.tsx')) return false;
  if (isStoryFile(p) || isTestFile(p)) return false;
  if (p.split('/').some(seg => EXCLUDE_DIR_NAMES.has(seg))) return false;
  const base = basename(p).replace(/\.tsx$/i, '');
  if (isExcludedBasename(base)) return false;
  return SHIP_SCOPE_PREFIXES.some(prefix => p.startsWith(prefix));
}

export function coverageRootForPath(relPath) {
  const p = normalizeRepoPath(relPath);
  if (p.startsWith('packages/ui/atoms/')) return 'packages/ui/atoms';
  if (
    p.startsWith('packages/ui/') &&
    !p.slice('packages/ui/'.length).includes('/')
  ) {
    return 'packages/ui';
  }
  for (const root of COVERAGE_ROOTS) {
    if (root === 'packages/ui' || root === 'packages/ui/atoms') continue;
    if (p === root || p.startsWith(`${root}/`)) return root;
  }
  return null;
}

function walkFiles(absDir, recursive, out = []) {
  if (!existsSync(absDir)) return out;
  let entries;
  try {
    entries = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(absDir, entry.name);
    if (entry.isDirectory()) {
      if (!recursive) continue;
      if (EXCLUDE_DIR_NAMES.has(entry.name)) continue;
      walkFiles(full, true, out);
      continue;
    }
    if (entry.isFile()) out.push(full);
  }
  return out;
}

/**
 * @param {boolean} [recursive] Scoped discovery can inspect direct siblings only.
 * @returns {{ component: string, sourceRel: string, sourceAbs: string, dirRel: string, storyRel: string | null, testRel: string | null, covered: boolean, tested: boolean }[]}
 */
export function listComponentsInRoot(
  rootRel,
  repoRoot = REPO_ROOT,
  recursive = shouldWalkRootRecursively(rootRel)
) {
  const absRoot = join(repoRoot, rootRel);
  if (!existsSync(absRoot)) return [];

  const files = walkFiles(absRoot, recursive);
  const byDir = new Map(); // dirAbs -> { stories: Map, tests: Map, sources: [] }

  for (const abs of files) {
    const name = basename(abs);
    const dir = dirname(abs);
    if (!byDir.has(dir)) {
      byDir.set(dir, { stories: new Map(), tests: new Map(), sources: [] });
    }
    const bucket = byDir.get(dir);
    const storyMatch = name.match(/^(.+)\.stories\.(tsx|ts|jsx|js|mdx)$/i);
    if (storyMatch) {
      bucket.stories.set(storyMatch[1].toLowerCase(), abs);
      continue;
    }
    const testMatch = name.match(/^(.+)\.(test|spec)\.(tsx|ts)$/i);
    if (testMatch) {
      bucket.tests.set(testMatch[1].toLowerCase(), abs);
      continue;
    }
    if (!SOURCE_TSX_RE.test(name)) continue;
    const base = name.replace(/\.tsx$/i, '');
    if (isExcludedBasename(base)) continue;
    bucket.sources.push({ base, abs, name });
  }

  const components = [];
  for (const [dirAbs, bucket] of byDir) {
    for (const src of bucket.sources) {
      const storyAbs = bucket.stories.get(src.base.toLowerCase()) ?? null;
      const testAbs = bucket.tests.get(src.base.toLowerCase()) ?? null;
      const sourceRel = normalizeRepoPath(relative(repoRoot, src.abs));
      // For packages/ui root, skip anything that slipped under atoms via misconfig
      if (
        rootRel === 'packages/ui' &&
        sourceRel.startsWith('packages/ui/atoms/')
      ) {
        continue;
      }
      if (
        rootRel !== 'packages/ui' &&
        rootRel !== coverageRootForPath(sourceRel)
      ) {
        // When walking organisms/, keep nested paths under that root only
        if (!sourceRel.startsWith(`${rootRel}/`) && sourceRel !== rootRel) {
          continue;
        }
      }
      // A .tsx file with zero JSX anywhere isn't a React component (e.g. a
      // server-only query module or a pure builder function) — nothing for
      // a story to render. Fail open (keep counting it) if the file can't
      // be read, matching the fail-open style of the directory walk above.
      if (!sourceHasJsxCached(src.abs)) continue;
      components.push({
        component: src.base,
        sourceRel,
        sourceAbs: src.abs,
        dirRel: normalizeRepoPath(relative(repoRoot, dirAbs)),
        storyRel: storyAbs
          ? normalizeRepoPath(relative(repoRoot, storyAbs))
          : null,
        testRel: testAbs
          ? normalizeRepoPath(relative(repoRoot, testAbs))
          : null,
        covered: Boolean(storyAbs),
        tested: Boolean(testAbs),
      });
    }
  }

  components.sort((a, b) => a.sourceRel.localeCompare(b.sourceRel));
  return components;
}

export function measureRootCoverage(rootRel, repoRoot = REPO_ROOT) {
  const components = listComponentsInRoot(rootRel, repoRoot);
  const total = components.length;
  const covered = components.filter(c => c.covered).length;
  const tested = components.filter(c => c.tested).length;
  const percent =
    total === 0 ? 100 : Math.round((covered / total) * 10000) / 100;
  return {
    root: rootRel,
    total,
    covered,
    tested,
    uncovered: total - covered,
    percent,
    uncoveredComponents: components
      .filter(c => !c.covered)
      .map(c => c.sourceRel),
    untestedComponents: components.filter(c => !c.tested).map(c => c.sourceRel),
    components,
  };
}

export function measureAllRoots(repoRoot = REPO_ROOT) {
  const roots = {};
  for (const root of COVERAGE_ROOTS) {
    roots[root] = measureRootCoverage(root, repoRoot);
  }
  return {
    schemaVersion: 2,
    measuredAt: new Date().toISOString(),
    roots,
  };
}

/**
 * Find the interface/type block(s) that describe a component's own props.
 * Heuristic static parse — not a full TS checker.
 *
 * When `primaryNames` (the file's exported component name(s)) is given,
 * prefers an exact `${Name}Props` interface/type for one of those names —
 * this is what actually declares the story's required-prop and state-matrix
 * surface. Without an exact match (or when no names are given), falls back
 * to the old broad behavior: every interface/type whose name contains
 * "Props" anywhere in the file, which can also pick up an unrelated,
 * non-exported helper's own `*Props` interface in the same file (JOV-6773
 * false positives on MatchConfidenceBreakdown's internal ScoreRowProps,
 * SettingsAdPixelsSection's internal PlatformSectionProps, etc).
 * @returns {string[]} matched interface/type body text, one per block.
 */
export function findComponentPropsBlocks(sourceText, primaryNames = []) {
  const blockRe =
    /(?:interface|type)\s+(\w*Props\w*)\s*(?:=\s*)?\{([\s\S]*?)\}/g;
  const exact = [];
  const broad = [];
  let block;
  while ((block = blockRe.exec(sourceText)) !== null) {
    const [, interfaceName, body] = block;
    broad.push(body);
    if (primaryNames.includes(interfaceName.replace(/Props$/, ''))) {
      exact.push(body);
    }
  }
  return exact.length > 0 ? exact : broad;
}

/**
 * Extract required (non-optional) prop names from a component source.
 * See findComponentPropsBlocks for the interface-selection heuristic.
 */
export function extractRequiredPropNames(sourceText, primaryNames = []) {
  const props = new Set();
  for (const body of findComponentPropsBlocks(sourceText, primaryNames)) {
    for (const line of body.split('\n')) {
      const m = line.match(/^\s*(?:readonly\s+)?([A-Za-z_][\w]*)(\??)\s*:/);
      if (!m) continue;
      const [, name, optional] = m;
      if (optional === '?') continue;
      if (name === 'children' || name === 'className' || name === 'key')
        continue;
      props.add(name);
    }
  }
  return [...props];
}

/**
 * Extract primary component export name(s) from source.
 */
export function extractExportedComponentNames(sourceText) {
  const names = [];
  const re =
    /export\s+(?:default\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9_]*)/g;
  let m;
  while ((m = re.exec(sourceText)) !== null) {
    names.push(m[1]);
  }
  // export { Foo as Bar }
  const named = sourceText.matchAll(/export\s*\{([^}]+)\}/g);
  for (const block of named) {
    for (const part of block[1].split(',')) {
      const bit = part.trim();
      if (!bit) continue;
      const asMatch = bit.match(/(\w+)\s+as\s+(\w+)/);
      const name = asMatch ? asMatch[2] : bit.split(/\s+/)[0];
      if (name && /^[A-Z]/.test(name)) names.push(name);
    }
  }
  return [...new Set(names)];
}

/**
 * Parse story allowlist: parameters.jovie.uncoveredProps
 */
/**
 * Whether a story deliberately sets a matrix prop (args, JSX, or data-state) —
 * not a Tailwind `disabled:` variant or comment mention (JOV-6773, JOV-14425).
 */
export function storyExercisesMatrixProp(storySource, prop) {
  const text = storySource ?? '';
  if (new RegExp(`\\bargs\\s*:\\s*\\{[^}]*\\b${prop}\\b`, 's').test(text))
    return true;
  if (new RegExp(`\\b${prop}\\s*:\\s*(true|false|null)`).test(text)) return true;
  if (new RegExp(`data-state=["']${prop}["']`).test(text)) return true;
  if (new RegExp(`\\b${prop}\\s*=\\s*\\{?(true|false)`).test(text)) return true;
  if (new RegExp(`<[^>]+\\b${prop}\\b`).test(text)) return true;
  return false;
}

export function extractUncoveredPropsAllowlist(storyText) {
  const out = new Set();
  // parameters: { jovie: { uncoveredProps: ['a', "b"] } }
  const re = /uncoveredProps\s*:\s*\[([^\]]*)\]/g;
  let m;
  while ((m = re.exec(storyText)) !== null) {
    for (const raw of m[1].split(',')) {
      const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
      if (cleaned) out.add(cleaned);
    }
  }
  return out;
}

/**
 * Match checks: story imports component, covers required props (minus allowlist).
 * @returns {{ ok: boolean, findings: { rule: string, detail: string }[] }}
 */
export function checkStoryMatchesComponent({
  componentSource,
  storySource,
  componentRel,
  storyRel,
}) {
  const findings = [];
  const componentBase = basename(componentRel).replace(/\.tsx$/i, '');
  const exportNames = extractExportedComponentNames(componentSource);
  const primaryNames =
    exportNames.length > 0
      ? exportNames
      : [componentBase.replace(/(^|-)(\w)/g, (_, _a, c) => c.toUpperCase())];

  // Import must reference the component module (not a hand-rolled fork).
  const importOk =
    new RegExp(`from\\s+['"][^'"]*${escapeRegExp(componentBase)}['"]`).test(
      storySource
    ) ||
    primaryNames.some(name =>
      new RegExp(
        `import\\s*\\{[^}]*\\b${escapeRegExp(name)}\\b[^}]*\\}\\s*from`
      ).test(storySource)
    ) ||
    primaryNames.some(name =>
      new RegExp(`import\\s+${escapeRegExp(name)}\\s+from`).test(storySource)
    );

  if (!importOk) {
    findings.push({
      rule: 'story-must-import-component',
      detail: `${storyRel} must import the component module for ${componentRel}`,
    });
  }

  // Story must reference the component (meta.component or JSX).
  const usedInStory = primaryNames.some(
    name =>
      storySource.includes(`component: ${name}`) ||
      storySource.includes(`component:${name}`) ||
      new RegExp(`<${escapeRegExp(name)}[\\s/>]`).test(storySource) ||
      storySource.includes(`typeof ${name}`)
  );
  if (!usedInStory) {
    findings.push({
      rule: 'story-must-render-component',
      detail: `${storyRel} must set meta.component or render <${primaryNames[0] ?? componentBase} />`,
    });
  }

  const requiredProps = extractRequiredPropNames(componentSource, primaryNames);
  const allowlist = extractUncoveredPropsAllowlist(storySource);
  const missingProps = requiredProps.filter(prop => {
    if (allowlist.has(prop)) return false;
    // Prop appears as args key, JSX attr, or string in story source
    return !new RegExp(`\\b${escapeRegExp(prop)}\\b`).test(storySource);
  });
  if (missingProps.length > 0) {
    findings.push({
      rule: 'story-must-cover-required-props',
      detail: `${storyRel} missing required props in stories: ${missingProps.join(', ')}. Add them to args/JSX or list under parameters.jovie.uncoveredProps.`,
    });
  }

  // Lightweight state matrix: if the component's own props interface
  // declares one of these, require a mention. Line-anchored (like
  // extractRequiredPropNames) so a Tailwind variant such as
  // `disabled:opacity-50` in a className string can't match — a bare
  // `\bdisabled\b` substring search over the whole file would (JOV-6773).
  const matrixHints = [
    { prop: 'disabled', label: 'disabled' },
    { prop: 'loading', label: 'loading' },
    { prop: 'isLoading', label: 'loading' },
  ];
  const propsBlocks = findComponentPropsBlocks(componentSource, primaryNames);
  for (const hint of matrixHints) {
    const hasProp = propsBlocks.some(body =>
      body
        .split('\n')
        .some(line =>
          new RegExp(`^\\s*(?:readonly\\s+)?${hint.prop}\\??\\s*:`).test(line)
        )
    );
    if (!hasProp) continue;
    if (allowlist.has(hint.prop)) continue;
    if (!storyExercisesMatrixProp(storySource, hint.prop)) {
      findings.push({
        rule: 'story-state-matrix',
        detail: `${storyRel} should exercise the ${hint.label} state (prop \`${hint.prop}\` via args, JSX, or data-state) or allowlist it via parameters.jovie.uncoveredProps.`,
      });
    }
  }

  return { ok: findings.length === 0, findings };
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Resolve @coverage-via directive from component source.
 * Format: // @coverage-via path/relative/to/repo/or/colocated
 */
export function parseCoverageVia(componentSource) {
  const m = componentSource.match(/@coverage-via\s+([^\s*]+)/);
  return m ? m[1].trim() : null;
}

export function resolveCoverageViaPath(
  via,
  componentRel,
  repoRoot = REPO_ROOT
) {
  if (!via) return null;
  if (via.startsWith('.')) {
    return normalizeRepoPath(join(dirname(componentRel), via));
  }
  return normalizeRepoPath(via);
}

/**
 * Verify a coverage-via target exists and contains executable evidence:
 * an exact module import plus use of the imported binding as a JSX tag,
 * a direct call/construct, or argument zero of an explicitly imported
 * React/test renderer; or an asserted node:fs read of the exact component
 * source from readFileSync argument zero. Comments, mocks without a real
 * import, same-name text, void/assignment/metadata mentions, local fake
 * renderers, wrong-argument paths, and unasserted reads fail closed.
 */
export function verifyCoverageVia({
  viaRel,
  componentRel,
  componentBase,
  repoRoot = REPO_ROOT,
  componentSource,
  hasExecutableEvidence,
}) {
  const abs = join(repoRoot, viaRel);
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    return {
      ok: false,
      detail: `@coverage-via target missing: ${viaRel}`,
    };
  }
  const text = readFileSync(abs, 'utf8');
  const executable =
    typeof hasExecutableEvidence === 'function' &&
    Boolean(componentSource) &&
    hasExecutableEvidence({
      testSource: text,
      testRel: viaRel,
      sourceRel: componentRel,
      componentSource,
    });
  if (!executable) {
    return {
      ok: false,
      detail: `@coverage-via ${viaRel} must import ${componentRel} (${componentBase}) and use the imported binding as a JSX tag, call/construct it, or pass it as argument zero to an imported React/test renderer, or assert an exact node:fs read of that source from readFileSync argument zero`,
    };
  }
  return { ok: true, detail: null };
}

export function readText(rel, repoRoot = REPO_ROOT) {
  return readFileSync(join(repoRoot, rel), 'utf8');
}
