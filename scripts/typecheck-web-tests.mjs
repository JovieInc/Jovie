#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"apps/web/typecheck-tests-baseline.json","semantic":"unreviewed"}
/** Shrink-only typecheck for the CI-matching web unit graph (JOV-5418). */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WEB_TEST_TYPECHECK_OOM } from './lib/ci-fast-annotations.mjs';
import {
  AUTHORITATIVE_WEB_UNIT_COMMAND,
  ensureMinHeapMb,
  WEB_TEST_TYPECHECK_HEAP_MB,
} from './lib/web-test-selectors.mjs';
import {
  WEB_TEST_BUILDINFO,
  withWebTestTypecheckDiagnostics,
} from './lib/web-test-typecheck-diagnostics.mjs';
import {
  evaluateTypecheckBaseline,
  runTscProject,
} from './typecheck-scripts.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DEFAULT_BASELINE_PATH = resolve(
  ROOT,
  'apps/web/typecheck-tests-baseline.json'
);
export const DEFAULT_TSCONFIG_PATH = resolve(
  ROOT,
  'apps/web/tsconfig.test.json'
);

function baselinePath() {
  return process.env.WEB_TEST_TYPECHECK_BASELINE_PATH
    ? resolve(process.env.WEB_TEST_TYPECHECK_BASELINE_PATH)
    : DEFAULT_BASELINE_PATH;
}

function tsconfigPath() {
  return process.env.WEB_TEST_TYPECHECK_TSCONFIG_PATH
    ? resolve(process.env.WEB_TEST_TYPECHECK_TSCONFIG_PATH)
    : DEFAULT_TSCONFIG_PATH;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tsconfig = tsconfigPath();
  // Observation only: preserve the compiler result and shrink-only verdict.
  const runTsc =
    process.env.WEB_TEST_TYPECHECK_DIAGNOSTICS === '1'
      ? withWebTestTypecheckDiagnostics(
          runTscProject,
          tsconfig === DEFAULT_TSCONFIG_PATH
            ? resolve(ROOT, WEB_TEST_BUILDINFO)
            : null
        )
      : runTscProject;
  evaluateTypecheckBaseline({
    prefix: 'web-test-typecheck',
    baselineFile: baselinePath(),
    tsconfig,
    extraArgs: ['--noEmit', '--incremental'],
    extraBaselineFields: { selector: AUTHORITATIVE_WEB_UNIT_COMMAND },
    pretty: false,
    updateCommand: 'pnpm --filter @jovie/web run typecheck:tests:update',
    tool: 'scripts/typecheck-web-tests.mjs',
    env: ensureMinHeapMb(process.env, WEB_TEST_TYPECHECK_HEAP_MB),
    runTsc(options) {
      const result = runTsc(options);
      if (
        result.signal === 'SIGABRT' &&
        /^FATAL ERROR: .*JavaScript heap out of memory/m.test(result.output)
      ) {
        console.error(WEB_TEST_TYPECHECK_OOM);
        console.error(result.output);
        process.exit(75);
      }
      return result;
    },
  });
}
