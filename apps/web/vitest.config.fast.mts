import { pathToFileURL } from 'node:url';
import react from '@vitejs/plugin-react';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import {
  defineConfig,
  type TestProjectInlineConfiguration,
} from 'vitest/config';
import DurationShardSequencer from './scripts/vitest-duration-sequencer.mjs';

// Resolve the real filesystem path (handles Windows short-name paths like TIMWHI~1)
// so that Vite's @fs handler can locate files when the path contains spaces.
const realRoot = (() => {
  try {
    return fs.realpathSync(path.resolve(__dirname));
  } catch {
    return path.resolve(__dirname);
  }
})();
const workspaceRoot = realRoot.includes(`${path.sep}.stryker-tmp${path.sep}`)
  ? path.resolve(realRoot, '../../../..')
  : path.resolve(realRoot, '../..');
// Stryker copies the app into a sandbox; shared reporters stay at the workspace root.
const { default: RetryVisibilityReporter } = await import(
  pathToFileURL(
    path.resolve(workspaceRoot, 'scripts/lib/vitest-retry-reporter.mjs')
  ).href
);
const { readCliExcludePatterns } = await import(
  pathToFileURL(
    path.resolve(workspaceRoot, 'scripts/lib/ci-web-vitest-fast-args.mjs')
  ).href
);

// Load environment variables from .env.test if it exists to keep parity with the
// standard configuration while using the optimized defaults locally.
dotenv.config({ path: path.resolve(realRoot, '.env.test') });

// DOM-free unit files that run in Vitest's `node` environment instead of
// paying for a fresh jsdom per file. Entries are literal file paths, or a
// directory (trailing `/`) whose every nested `*.test.ts` file is DOM-free;
// tests/unit/ci/node-environment-files.test.ts expands directories and fails
// when an entry goes stale, unsorted, or any selected file references DOM/React.
const nodeEnvironmentFiles: string[] = JSON.parse(
  fs.readFileSync(
    path.resolve(realRoot, 'tests/node-environment-files.json'),
    'utf8'
  )
);
// Escape glob syntax such as `(marketing)` and `[username]` so each entry
// matches exactly its own file or directory.
const escapeEnvironmentGlob = (entry: string) =>
  entry.replace(/[()[\]{}*?!+@|]/g, '\\$&');

/**
 * Join globs into a few brace patterns. The file walk tests every path against
 * every pattern, so 2,231 separate globs cost 10.5s at the start of every run,
 * even a one-file run; grouped they cost 0.3s and match the same files.
 * Picomatch rejects patterns above 65,536 characters.
 */
function groupGlobs(globs: string[], maxLength = 30_000): string[] {
  const groups: string[][] = [[]];
  let length = 0;
  for (const glob of globs) {
    if (length + glob.length + 1 > maxLength && length > 0) {
      groups.push([]);
      length = 0;
    }
    groups.at(-1)?.push(glob);
    length += glob.length + 1;
  }
  return groups
    .filter(group => group.length > 0)
    .map(group => (group.length === 1 ? group[0] : `{${group.join(',')}}`));
}

const nodeEnvironmentGlobs = groupGlobs(
  nodeEnvironmentFiles.map(entry => {
    const literal = escapeEnvironmentGlob(entry);
    return entry.endsWith('/') ? `${literal}**/*.test.ts` : literal;
  })
);

// DOM tests that pass under happy-dom avoid full jsdom startup; everything
// else stays on jsdom (axe, canvas, layout-sensitive assertions, etc.).
const happyDomEnvironmentFiles: string[] = JSON.parse(
  fs.readFileSync(
    path.resolve(realRoot, 'tests/happy-dom-environment-files.json'),
    'utf8'
  )
);
const happyDomEnvironmentGlobs = happyDomEnvironmentFiles.flatMap(entry => {
  const literal = escapeEnvironmentGlob(entry);
  if (entry.endsWith('/')) {
    return [`${literal}**/*.test.tsx`];
  }
  return [entry];
});
// Files that depend on process globals or same-realm Node objects still
// need an isolated process. Keep them out of both VM projects.
const vmIncompatibleFiles: string[] = JSON.parse(
  fs.readFileSync(
    path.resolve(realRoot, 'tests/vm-incompatible-files.json'),
    'utf8'
  )
);
const forkGlobs = groupGlobs(vmIncompatibleFiles.map(escapeEnvironmentGlob));
const jsdomEnvironmentExclude = [
  ...forkGlobs,
  ...nodeEnvironmentGlobs,
  ...happyDomEnvironmentGlobs,
];

// Merge-time pilot (Nov 2026): VITEST_ISOLATE=false opts a single CI shard into
// shared-worker mode (isolate: false). The default — and every unset/other-value
// environment — keeps per-file isolation. With isolation off, every test file in
// a fork shares one module registry, so each test file MUST unwind its own
// global state: restore spies, unstub env/globals, use real timers, and not leak
// DOM/storage/global singletons. Rollback = unset VITEST_ISOLATE (or revert).
//
// The RESOLVED setting is authoritative: a CLI --isolate/--no-isolate flag wins
// over the env string, so the resolved value is computed here and injected into
// test.env as VITEST_ISOLATION_OFF for the setup file to gate on — the raw env
// string can never desync from what Vitest actually does.
const cliIsolateFlag = (() => {
  for (const arg of process.argv) {
    if (arg === '--no-isolate') return false;
    if (arg === '--isolate') return true;
    if (arg.startsWith('--isolate=')) {
      return arg.slice('--isolate='.length) !== 'false';
    }
  }
  return null;
})();
const isolate = cliIsolateFlag ?? process.env.VITEST_ISOLATE !== 'false';

// Detect CI environment
const isCI = process.env.CI === 'true';
const isChangedRun = process.argv.includes('--changed');
const isCoverageRun = process.argv.includes('--coverage');
const coverageInclude = (process.env.JOVIE_COVERAGE_INCLUDE ?? '')
  .split('\n')
  .map(entry => entry.trim())
  .filter(Boolean);
// The wrapper rewrites planned --changed coverage to `related`, removing
// --changed. Preserve exact-head parallelism and bounded reporters in both forms.
const isExactHeadCoverageRun =
  isCoverageRun &&
  (isChangedRun ||
    (process.argv.includes('related') && coverageInclude.length > 0));

// Vitest 4: the junit reporter's per-reporter outputFile OVERRIDES the CLI
// --outputFile flag, so sharded CI runs (the workflow passes a shard-specific
// --outputFile) all wrote the same default name that the artifact-upload glob
// never matched — failing shards uploaded no junit at all (repo #17071).
// Derive the shard path from argv the same way --changed is detected;
// VITEST_JUNIT_OUTPUT_FILE remains an explicit override for other lanes.
const shardArgv = (() => {
  const eq = process.argv.find(a => a.startsWith('--shard='));
  if (eq) return eq.slice('--shard='.length);
  const i = process.argv.indexOf('--shard');
  const next = i !== -1 ? process.argv[i + 1] : undefined;
  return next && !next.startsWith('--') ? next : null;
})();
// In the web shard matrix, only Node files share forks. Browser projects
// retain per-file globals. An explicit CLI isolation flag still wins.
const shareNode = !isolate && cliIsolateFlag === null && shardArgv !== null;
const rootIsolate = shareNode || isolate;

// Four projects over one file set. All extend the root config below (setup
// files, aliases, excludes, timeouts); node and happy-dom narrow to manifests;
// jsdom takes the rest. `--shard` partitions resolved files
// (DurationShardSequencer below), so each file lands in exactly one CI shard.
const environmentProjects: TestProjectInlineConfiguration[] = [
  {
    extends: true,
    test: {
      name: 'node',
      environment: 'node',
      include: nodeEnvironmentGlobs,
      ...(shareNode ? { isolate, env: { VITEST_ISOLATION_OFF: 'true' } } : {}),
    },
  },
  {
    extends: true,
    test: {
      name: 'happy-dom',
      environment: 'happy-dom',
      include: happyDomEnvironmentGlobs,
      exclude: forkGlobs,
      pool: 'vmForks',
    },
  },
  {
    extends: true,
    test: {
      name: 'jsdom',
      environment: 'jsdom',
      exclude: jsdomEnvironmentExclude,
      pool: 'vmForks',
    },
  },
  {
    extends: true,
    test: {
      name: 'jsdom-forks',
      environment: 'jsdom',
      include: forkGlobs,
      pool: 'forks',
    },
  },
];

// Vitest runs thresholds even with the blob reporter. A coverage shard owns
// collection only: the complete nightly merge runs the existing full floors.
const isShardedCoverageBlob =
  isCoverageRun &&
  shardArgv !== null &&
  process.argv.includes('--reporter=blob');
const partialCoverageRun = isExactHeadCoverageRun || isShardedCoverageBlob;
const junitOutputFile =
  process.env.VITEST_JUNIT_OUTPUT_FILE ??
  (isCI && shardArgv
    ? `test-report.${shardArgv.replace(/\//g, '-')}.junit.xml`
    : 'test-report.junit.xml');
// Retried-then-passed tests are invisible under --retry; this sidecar JSON
// (next to the junit file) feeds the nightly Test Flakiness Report.
const flakyOutputFile = junitOutputFile.replace(
  /\.junit\.xml$|$/,
  '.flaky.json'
);

// Vitest drops CLI `--exclude` for `test.projects` (it only reaches the root
// config), so the quarantine ledger's `--exclude=<path>` flags stopped
// excluding anything once the node/jsdom projects landed and quarantined files
// ran blocking in the sharded unit run. Fold them into the root exclude that
// both projects inherit (`extends: true`).
const cliExcludePatterns = readCliExcludePatterns(process.argv);

// Changed-suite runs can fan out many short-lived workers on parity branches,
// which increases startup churn and causes timeout cascades under aggregate load.
// Keep this mode deterministic by running in a single long-lived fork with
// slightly higher global timeouts so only genuinely slow tests fail.
// Exact-head V8 coverage must stay parallel: the serial fork cannot finish
// inside GitHub merge-queue check_response_timeout_minutes=20.
const changedSuiteStabilityConfig =
  isChangedRun && !isCoverageRun
    ? {
        fileParallelism: false,
        maxWorkers: 1,
        minWorkers: 1,
        maxConcurrency: 1,
        testTimeout: 12_000,
        hookTimeout: 12_000,
        teardownTimeout: 12_000,
      }
    : {};

/**
 * Optimized Vitest Configuration for Fast Test Execution
 *
 * Configured for sub-200ms p95 performance with minimal overhead.
 * Uses optimized setup file and aggressive performance settings.
 */
export default defineConfig({
  root: realRoot,
  plugins: [react()],
  // Allow Vite's @fs handler to serve files from the real path (handles
  // Windows short-name paths like TIMWHI~1 that contain spaces when expanded).
  server: {
    fs: {
      allow: [realRoot, workspaceRoot, '..', 'C:/'],
      strict: false,
    },
  },
  test: {
    // Use optimized setup file (resolved to real path for Windows compatibility)
    setupFiles: [path.resolve(realRoot, 'tests/setup-optimized.ts')],

    // Optimized environment settings
    environment: 'jsdom',

    // Listed DOM-free files run in `node`; everything else keeps jsdom.
    projects: environmentProjects,

    // CI `--shard=n/14` balances files by measured cost
    // (tests/unit-shard-durations.json) instead of equal file counts, so no
    // single shard collects the heavy files and gates the matrix. Unsharded
    // runs keep Vitest's default ordering.
    sequence: { sequencer: DurationShardSequencer },

    // Environment variables for tests
    env: {
      // Set a test encryption key to enable proper encryption tests
      URL_ENCRYPTION_KEY: 'test-encryption-key-32-chars!!',
      // Ensure tests run in test mode
      NODE_ENV: 'test',
      // Merge-time pilot: the setup file gates its isolate-off unwind on the
      // RESOLVED isolation setting, injected here so the raw VITEST_ISOLATE
      // string (or a CLI override) cannot desync from actual behavior.
      ...(rootIsolate ? {} : { VITEST_ISOLATION_OFF: 'true' }),
    },

    // Exclude slow test categories
    exclude: [
      // These suites use Node's built-in test runner and are exercised by the
      // repository's Node test lane, not Vitest's browser-oriented pipeline.
      'scripts/atomic-issue-output.test.mjs',
      'scripts/design-verify-output.test.mjs',
      'tests/e2e/**',
      'tests/eval/**',
      'tests/audit/**',
      'tests/performance/**',
      'tests/integration/**',
      'tests/**/*.nightly.test.ts',
      // Playwright specs own these directories; they fail under Vitest's runner.
      'tests/a11y/**',
      'tests/docs-guides/**',
      'tests/product-screenshots/**',
      'tests/visual-qa/**',
      // Temp Playwright comparison trees created by the artifact-secret guard.
      '.artifact-comparison-*/**',
      'node_modules/**',
      '.next/**',
      '.stryker-tmp/**',
      // Coverage runs instrument product code; this spec launches Chromium and
      // was failing the nightly heatmap for months (no browsers on that job).
      ...(isCoverageRun
        ? ['tests/unit/ci/playwright-artifact-secrets.test.ts']
        : []),
      ...cliExcludePatterns,
    ],

    // Performance optimizations
    // Use forks by default for Node and VM-incompatible tests.
    // Recycle VM workers between files well below the CI heap ceiling.
    vmMemoryLimit: '768MiB',
    // isolate is VITEST_ISOLATE-gated: see the comment at the top of the file.
    pool: 'forks',
    isolate: rootIsolate,
    singleFork: isChangedRun && !isCoverageRun,
    // CI stability: reduce memory pressure. Exact-head coverage is a single
    // merge-queue job and must use the runner instead of the serial changed
    // suite, or V8 collection overruns the 20-minute check budget.
    maxWorkers: isExactHeadCoverageRun
      ? isCI
        ? 4
        : undefined
      : isCI
        ? 2
        : undefined,
    minWorkers: 1,
    fileParallelism: isExactHeadCoverageRun ? true : !isCI,
    maxConcurrency: isExactHeadCoverageRun
      ? isCI
        ? 4
        : undefined
      : isCI
        ? 1
        : undefined,
    bail: isExactHeadCoverageRun ? 1 : 0,

    // Timeouts
    // Serial CI runs trade fan-out for determinism, so allow the same bounded
    // headroom as changed-suite runs while preserving fast local feedback.
    testTimeout: isCI ? 12_000 : 5000,
    hookTimeout: isCI ? 12_000 : 5000,
    teardownTimeout: isCI ? 12_000 : 5000,

    ...changedSuiteStabilityConfig,

    // Coverage disabled by default for speed (enable with --coverage flag).
    // Standard unit shards stay coverage-off; the separate Exact-head Coverage
    // gate and nightly heatmap own collection. Per-glob floors are the last
    // measured snapshot (2026-05-10)
    // minus 3pp so `vitest --coverage` can fail closed on critical-surface
    // decay. Register targets (90/95/85) remain the ratchet destination.
    coverage: {
      enabled: false,
      provider: 'v8',
      reporter: isExactHeadCoverageRun
        ? ['text', 'json']
        : isShardedCoverageBlob
          ? []
          : ['text', 'json', 'html', 'lcov'],
      reportsDirectory: './coverage',
      ...(coverageInclude.length > 0
        ? { include: coverageInclude, all: true }
        : {}),
      exclude: [
        'node_modules/**',
        // Only the exact planned evidence producer opts into test-tree coverage.
        ...(coverageInclude.includes(
          'tests/e2e/utils/performance-test-utils.ts'
        )
          ? []
          : ['tests/**']),
        '**/*.d.ts',
        '**/*.config.*',
        '**/coverage/**',
        '.next/**',
        'dist/**',
        '**/__generated__/**',
        '**/*.gen.ts',
        'app/**/layout.tsx',
        'app/**/loading.tsx',
        'app/**/not-found.tsx',
      ],
      // Global floors stay 0: the fast config is the merge-queue unit path
      // and must not collect coverage. Per-glob floors apply when `--coverage`
      // is passed (nightly `test:coverage`). Exact-head changed-line coverage
      // uses the 60% patch ratchet instead of those full-suite glob floors.
      thresholds: partialCoverageRun
        ? {
            lines: 0,
            branches: 0,
            functions: 0,
            statements: 0,
            perFile: false,
          }
        : {
            lines: 0,
            branches: 0,
            functions: 0,
            statements: 0,
            perFile: false,
            'lib/entitlements/**/*.ts': { branches: 68, lines: 71 },
            'app/api/stripe/webhooks/**/*.ts': { branches: 79, lines: 79 },
            'app/api/webhooks/**/*.ts': { branches: 42, lines: 48 },
            'app/api/dev/test-auth/**/*.ts': { branches: 74, lines: 85 },
            'lib/auth/test-mode.ts': { branches: 74, lines: 85 },
            'app/api/internal/ovie/summer-bottleneck/route.ts': {
              branches: 95,
              lines: 100,
            },
            'lib/ovie/summer-admissions.ts': { branches: 95, lines: 100 },
            'lib/ovie/summer-ci-audit.ts': { branches: 100, lines: 100 },
            'lib/ovie/summer-task-admissions.ts': {
              branches: 100,
              lines: 100,
            },
            'lib/ovie/summer-product-paths.ts': { branches: 100, lines: 100 },
            'lib/ovie/summer-shadow-client.ts': { branches: 100, lines: 100 },
          },
    },

    // Reduce reporter overhead - basic was removed in vitest 4, use default with summary:false
    // JUnit reporter in CI for Codecov Test Analytics ingestion.
    // Per-reporter outputFile wins over CLI --outputFile in Vitest 4, so the
    // shard path is derived above (--shard argv / VITEST_JUNIT_OUTPUT_FILE).
    reporters: isCI
      ? [
          ['default', { summary: false }],
          ['junit', { outputFile: junitOutputFile }],
          new RetryVisibilityReporter({
            outputFile: flakyOutputFile,
            label: shardArgv ? `shard ${shardArgv}` : '',
          }),
        ]
      : ['default'],

    // Optimize file watching
    watch: false,

    // Disable unnecessary features for speed
    globals: false,

    // Optimize dependency handling
    server: {
      deps: {
        // Inline dependencies for faster loading
        inline: ['@testing-library/react', '@testing-library/jest-dom'],
      },
    },
  },

  resolve: {
    alias: [
      {
        find: /^@\/app\/app\//,
        replacement: `${path.resolve(__dirname, './app/app')}/`,
      },
      {
        find: /^@\/app\/api\//,
        replacement: `${path.resolve(__dirname, './app/api')}/`,
      },
      {
        find: /^@\/app\/\(marketing\)\//,
        replacement: `${path.resolve(__dirname, './app/(marketing)')}/`,
      },
      {
        find: /^@\/app\/\(shell\)\//,
        replacement: `${path.resolve(__dirname, './app/app/(shell)')}/`,
      },
      {
        find: /^@\/app\//,
        replacement: `${path.resolve(__dirname, './app')}/`,
      },
      {
        find: /^@\/features\//,
        replacement: `${path.resolve(__dirname, './components/features')}/`,
      },
      {
        find: /^@\//,
        replacement: `${path.resolve(__dirname, './')}/`,
      },
      {
        find: /^@jovie\/auth-routing$/,
        replacement: path.resolve(workspaceRoot, 'packages/auth-routing'),
      },
      {
        find: /^@jovie\/auth-routing\//,
        replacement: `${path.resolve(workspaceRoot, 'packages/auth-routing')}/`,
      },
      {
        find: /^@jovie\/ui\//,
        replacement: `${path.resolve(workspaceRoot, 'packages/ui')}/`,
      },
      {
        find: /^@jovie\/ui$/,
        replacement: path.resolve(workspaceRoot, 'packages/ui'),
      },
    ],
  },

  // Build optimizations for test files
  esbuild: {
    target: 'esnext',
    format: 'esm',
  },

  // Optimize dependency pre-bundling
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      '@testing-library/react',
      '@testing-library/jest-dom',
    ],
  },
});
