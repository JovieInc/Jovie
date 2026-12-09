import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const MIN_CHANGED_LINE_COVERAGE = 60;
/** Must fail before GitHub merge-queue check_response_timeout_minutes=20. */
export const EXACT_HEAD_COVERAGE_JOB_TIMEOUT_MINUTES = 18;
/** Must stay in lockstep with ci.yml Exact-head Coverage `timeout --kill-after=20s`. */
export const EXACT_HEAD_COVERAGE_STEP_TIMEOUT = '17m';
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const WEB_SOURCE_PREFIX = 'apps/web/';

const SOURCE_PATH = /^apps\/web\/.*\.(?:[cm]?[jt]sx?)$/;
const EXCLUDED_SOURCE_PATH =
  /(?:^|\/)(?:__tests__|__mocks__|tests)(?:\/|$)|\.(?:test|spec|stories)\.[cm]?[jt]sx?$|\.d\.ts$|\.config(?:\.[^./]+)*\.[cm]?[jt]s$|(?:^|\/)types?(?:\/|\.[cm]?ts$)|(?:^|\/)(?:layout|loading|not-found)\.tsx$|(?:^|\/)scripts\/vitest-wrapper\.mjs$/;

const TEST_FILE_PATH = /^apps\/web\/.*\.(?:test|spec)\.[cm]?[jt]sx?$/;
/**
 * Tests that read the source tree (readFileSync/glob) instead of importing
 * what they check, so neither the import graph nor findReferencingTests can
 * select them. Before JOV-6834 they first ran in the merge group and were
 * 44 of 60 sampled merge-group Unit Tests failures (2026-09-26/27); under
 * ALLGREEN each one rebuilt every entry behind it. Run them on every
 * applicable source PR.
 */
export const SOURCE_SCANNER_TESTS = Object.freeze([
  'apps/web/tests/unit/design-system/raw-button-ratchet.test.ts',
  'apps/web/tests/unit/design-system/linear-namespace-ratchet.test.ts',
  'apps/web/tests/unit/dashboard/contacts-surface-evals.test.tsx',
  'apps/web/tests/unit/app/surface-elevation-guardrails.test.ts',
]);
const RESOLVABLE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mts',
  '.cts',
  '.mjs',
  '.cjs',
];
/**
 * Module specifiers a test can use to load a source file. Vitest's `related`
 * module graph only follows edges Vite records during transform, which misses
 * `await import('../page')` inside test bodies and `createRequire(...)` +
 * `require('./rule.js')`. Match those forms (plus static imports, re-exports
 * and vi.mock/importActual paths) textually so the planner can add the tests.
 */
const SPECIFIER_PATTERN =
  /(?:\bfrom|\bimport|\brequire(?:\.resolve)?|\bvi\.(?:mock|doMock|unmock|doUnmock|importActual|importMock))\s*\(?\s*(['"])([^'"\r\n]+)\1/g;

export function isCoverageSourcePath(path) {
  // This evidence producer must fail the same patch-coverage gate as product code.
  return (
    path === 'apps/web/tests/e2e/utils/performance-test-utils.ts' ||
    (SOURCE_PATH.test(path) && !EXCLUDED_SOURCE_PATH.test(path))
  );
}

export function toWebCoverageIncludePaths(files) {
  return files.map(filePath => {
    if (!isCoverageSourcePath(filePath)) {
      throw new Error(`Not a coverable web product path: ${filePath}`);
    }
    if (!filePath.startsWith(WEB_SOURCE_PREFIX)) {
      throw new Error(`Coverage source is not under apps/web: ${filePath}`);
    }
    const relativePath = filePath.slice(WEB_SOURCE_PREFIX.length);
    if (
      relativePath.length === 0 ||
      relativePath.startsWith('/') ||
      relativePath.split('/').includes('..')
    ) {
      throw new Error(`Invalid coverage include path: ${filePath}`);
    }
    // Vitest consumes coverage.include entries as glob patterns, but these are
    // literal repo paths. Route-group segments like "app/app/(shell)/..."
    // would otherwise be read as glob groups and match nothing, silently
    // dropping the file from the V8 report. Backslash-escape every glob
    // metacharacter so each entry matches exactly its own path.
    return relativePath.replace(/[^A-Za-z0-9/._-]/g, ch => `\\${ch}`);
  });
}

export function parseChangedLines(diff) {
  const changed = new Map();
  let currentPath = null;

  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const value = line.slice(4).trim();
      currentPath =
        value === '/dev/null'
          ? null
          : value.startsWith('b/')
            ? value.slice(2)
            : value;
      continue;
    }

    if (!currentPath || !line.startsWith('@@ ')) continue;
    const match = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (!match) continue;
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    if (count === 0) continue;

    const lines = changed.get(currentPath) ?? new Set();
    for (let offset = 0; offset < count; offset += 1) {
      lines.add(start + offset);
    }
    changed.set(currentPath, lines);
  }

  return changed;
}

function normalizeCoveragePath(path, repoRoot) {
  if (path.startsWith(repoRoot)) {
    return relative(repoRoot, path).replaceAll('\\', '/');
  }
  const marker = '/apps/web/';
  const markerIndex = path.replaceAll('\\', '/').indexOf(marker);
  return markerIndex >= 0
    ? path.replaceAll('\\', '/').slice(markerIndex + 1)
    : path.replaceAll('\\', '/');
}

function assertExactShas({ base, head, repoRoot }) {
  if (!SHA_PATTERN.test(base) || !SHA_PATTERN.test(head)) {
    throw new Error('Exact base and head must be full lowercase Git SHAs.');
  }
  const actualHead = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim();
  if (actualHead !== head) {
    throw new Error(
      `Coverage head mismatch: expected ${head}, checked out ${actualHead}.`
    );
  }
  execFileSync('git', ['cat-file', '-e', `${base}^{commit}`], {
    maxBuffer: 256 * 1024 * 1024,
    cwd: repoRoot,
    stdio: 'ignore',
  });
}

function readExactWebDiff({ base, head, repoRoot }) {
  assertExactShas({ base, head, repoRoot });
  return execFileSync(
    'git',
    [
      'diff',
      '--unified=0',
      '--diff-filter=ACMR',
      '--no-renames',
      `${base}...${head}`,
      '--',
      'apps/web',
    ],
    { cwd: repoRoot, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
}

export function evaluateChangedLineCoverage({
  changedLines,
  coverage,
  repoRoot = REPO_ROOT,
  minimum = MIN_CHANGED_LINE_COVERAGE,
}) {
  const sourceChanges = [...changedLines.entries()].filter(([path]) =>
    isCoverageSourcePath(path)
  );
  if (sourceChanges.length === 0) {
    return {
      ok: true,
      applicable: false,
      minimum,
      coveredLines: 0,
      coverableLines: 0,
      percentage: null,
      files: [],
      missingFiles: [],
    };
  }

  const coverageByPath = new Map(
    Object.entries(coverage).map(([path, value]) => [
      normalizeCoveragePath(path, repoRoot),
      value,
    ])
  );
  const files = [];
  const missingFiles = [];
  let coveredLines = 0;
  let coverableLines = 0;

  for (const [path, lines] of sourceChanges) {
    const fileCoverage = coverageByPath.get(path);
    if (!fileCoverage) {
      missingFiles.push(path);
      continue;
    }

    const statements = Object.entries(fileCoverage.statementMap ?? {});
    let fileCovered = 0;
    let fileCoverable = 0;
    for (const line of lines) {
      const statementIds = statements
        .filter(([, location]) => {
          const start = location?.start?.line;
          const end = location?.end?.line;
          return Number.isInteger(start) && Number.isInteger(end)
            ? start <= line && line <= end
            : false;
        })
        .map(([id]) => id);
      if (statementIds.length === 0) continue;

      fileCoverable += 1;
      if (statementIds.some(id => Number(fileCoverage.s?.[id] ?? 0) > 0)) {
        fileCovered += 1;
      }
    }

    coveredLines += fileCovered;
    coverableLines += fileCoverable;
    files.push({
      path,
      coveredLines: fileCovered,
      coverableLines: fileCoverable,
    });
  }

  const percentage =
    coverableLines === 0
      ? null
      : Math.round((coveredLines / coverableLines) * 1000) / 10;
  const ok =
    missingFiles.length === 0 && (percentage === null || percentage >= minimum);

  return {
    ok,
    applicable: true,
    minimum,
    coveredLines,
    coverableLines,
    percentage,
    files,
    missingFiles,
  };
}

export function formatChangedLineCoverage(result) {
  if (!result.applicable) {
    return 'No changed web product source requires patch coverage.';
  }
  if (result.missingFiles.length > 0) {
    return `Changed web source missing from V8 coverage: ${result.missingFiles.join(', ')}`;
  }
  if (result.percentage === null) {
    return 'Changed web source contains no coverable statement lines.';
  }
  const summary = `Changed-line coverage: ${result.coveredLines}/${result.coverableLines} (${result.percentage}%; required ${result.minimum}%).`;
  if (result.ok) return summary;
  const uncovered = result.files
    .filter(file => file.coveredLines < file.coverableLines)
    .sort(
      (a, b) =>
        b.coverableLines -
          b.coveredLines -
          (a.coverableLines - a.coveredLines) || a.path.localeCompare(b.path)
    )
    .slice(0, 10)
    .map(
      file =>
        `${file.path} (${file.coverableLines - file.coveredLines}/${file.coverableLines})`
    );
  return uncovered.length
    ? `${summary}\nUncovered changed lines: ${uncovered.join(', ')}`
    : summary;
}

function coverageIncludeFromFiles(files) {
  const coverageInclude = toWebCoverageIncludePaths(files);
  return Array.isArray(coverageInclude) ? coverageInclude : [];
}

/**
 * Candidate repo paths a specifier can resolve to from a test file, mirroring
 * the apps/web Vitest aliases for `@/` (see vitest.config.fast.mts).
 */
export function resolveTestSpecifierCandidates(testPath, specifier) {
  let bases;
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    bases = [posix.join(posix.dirname(testPath), specifier)];
  } else if (specifier.startsWith('@/')) {
    const rest = specifier.slice(2);
    bases = [`${WEB_SOURCE_PREFIX}${rest}`];
    if (rest.startsWith('features/')) {
      bases.push(`${WEB_SOURCE_PREFIX}components/${rest}`);
    }
    if (rest.startsWith('app/')) {
      bases.push(`${WEB_SOURCE_PREFIX}app/${rest}`);
    }
  } else {
    return [];
  }
  const candidates = new Set();
  for (const base of bases) {
    if (!base.startsWith(WEB_SOURCE_PREFIX)) continue;
    candidates.add(base);
    const jsExtension = base.match(/\.([cm]?)jsx?$/);
    if (jsExtension) {
      const stem = base.slice(0, -jsExtension[0].length);
      candidates.add(`${stem}.${jsExtension[1]}ts`);
      candidates.add(`${stem}.${jsExtension[1]}tsx`);
    }
    for (const extension of RESOLVABLE_EXTENSIONS) {
      candidates.add(`${base}${extension}`);
      candidates.add(`${base}/index${extension}`);
    }
  }
  return [...candidates];
}

/**
 * Tests that reference a changed source by a resolvable relative or `@/`
 * specifier (static/dynamic import, require, vi.mock). Returned paths are
 * apps/web-relative so they can be passed straight to `vitest related`.
 *
 * @param {{ changedFiles: string[], testFiles: { path: string, source: string }[] }} options
 */
export function findReferencingTests({ changedFiles, testFiles }) {
  const changed = new Set(changedFiles);
  const selected = new Set();
  for (const { path, source } of testFiles) {
    if (!TEST_FILE_PATH.test(path)) continue;
    for (const match of source.matchAll(SPECIFIER_PATTERN)) {
      const candidates = resolveTestSpecifierCandidates(path, match[2]);
      if (candidates.some(candidate => changed.has(candidate))) {
        selected.add(path.slice(WEB_SOURCE_PREFIX.length));
        break;
      }
    }
  }
  return [...selected].sort();
}

function readWebTestFiles(repoRoot) {
  return execFileSync('git', ['ls-files', '-z', '--', 'apps/web'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  })
    .split('\0')
    .filter(path => TEST_FILE_PATH.test(path))
    .map(path => ({
      path,
      source: readFileSync(resolve(repoRoot, path), 'utf8'),
    }));
}

/** @param {*} [options] */
export function planChangedLineCoverage({
  base,
  head,
  repoRoot = REPO_ROOT,
  files: providedFiles,
  testFiles: providedTestFiles,
} = {}) {
  const files =
    providedFiles ??
    [
      ...parseChangedLines(readExactWebDiff({ base, head, repoRoot })).keys(),
    ].filter(path => isCoverageSourcePath(path));
  const applicable = files.length > 0;
  return {
    applicable,
    files,
    coverageInclude: coverageIncludeFromFiles(files),
    relatedTests: applicable
      ? relatedTestsFor(files, providedTestFiles ?? readWebTestFiles(repoRoot))
      : [],
  };
}

/** Referencing tests plus the source scanners that exist in this tree. */
function relatedTestsFor(changedFiles, testFiles) {
  const present = new Set(testFiles.map(({ path }) => path));
  const scanners = SOURCE_SCANNER_TESTS.filter(path => present.has(path)).map(
    path => path.slice(WEB_SOURCE_PREFIX.length)
  );
  return [
    ...new Set([
      ...findReferencingTests({ changedFiles, testFiles }),
      ...scanners,
    ]),
  ].sort();
}

function statementLocationKey(location, id) {
  const { start, end } = location ?? {};
  if (!Number.isInteger(start?.line) || !Number.isInteger(end?.line)) {
    // No usable location to key on: keep each such statement distinct by its
    // id (shards of one run share the statement map) instead of collapsing.
    return `unmapped:${id}`;
  }
  return `${start.line}:${start.column}-${end.line}:${end.column}`;
}

/**
 * Merge Istanbul `coverage-final.json` maps from `vitest --shard` runs into
 * the map one unsharded run would report. Statements are keyed by source
 * location and their hit counts summed, as Istanbul's FileCoverage.merge (and
 * therefore `vitest --merge-reports`) does, so a changed line is covered iff
 * some shard executed a statement spanning it. Only the statement data the
 * changed-line ratchet reads is carried; a file is present when any shard
 * reported it.
 *
 * @param {Record<string, any>[]} coverages
 */
export function mergeCoverageMaps(coverages) {
  if (!Array.isArray(coverages) || coverages.length === 0) {
    throw new Error('At least one coverage map is required.');
  }
  const merged = new Map();
  for (const coverage of coverages) {
    if (!coverage || typeof coverage !== 'object' || Array.isArray(coverage)) {
      throw new Error('Coverage maps must be Istanbul coverage-final objects.');
    }
    for (const [path, fileCoverage] of Object.entries(coverage)) {
      const file = merged.get(path) ?? new Map();
      for (const [id, location] of Object.entries(
        fileCoverage?.statementMap ?? {}
      )) {
        const key = statementLocationKey(location, id);
        const hits = Number(fileCoverage.s?.[id] ?? 0);
        const entry = file.get(key);
        if (entry) {
          entry.hits += hits;
        } else {
          file.set(key, { location, hits });
        }
      }
      merged.set(path, file);
    }
  }
  return Object.fromEntries(
    [...merged].map(([path, file]) => {
      const statements = [...file.values()];
      return [
        path,
        {
          path,
          statementMap: Object.fromEntries(
            statements.map(({ location }, index) => [index, location])
          ),
          s: Object.fromEntries(
            statements.map(({ hits }, index) => [index, hits])
          ),
        },
      ];
    })
  );
}

/** @param {*} options */
export function runChangedLineCoverageCheck({
  base,
  head,
  coveragePath = resolve(REPO_ROOT, 'apps/web/coverage/coverage-final.json'),
  coveragePaths = [coveragePath],
  coverageMaps,
  repoRoot = REPO_ROOT,
}) {
  const coverage = mergeCoverageMaps(
    coverageMaps ??
      coveragePaths.map(path => JSON.parse(readFileSync(path, 'utf8')))
  );
  return evaluateChangedLineCoverage({
    changedLines: parseChangedLines(readExactWebDiff({ base, head, repoRoot })),
    coverage,
    repoRoot,
  });
}
