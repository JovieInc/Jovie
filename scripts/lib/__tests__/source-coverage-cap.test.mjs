import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  evaluateChangedLineCoverage,
  formatChangedLineCoverage,
  planChangedLineCoverage,
} from '../changed-test-coverage.mjs';
import {
  emitSourceCoverageCapNotice,
  MAX_SOURCE_COVERAGE_TEST_FILES,
  selectSourceCoverageTests,
} from '../source-coverage-cap.mjs';

const routes = 'apps/web/constants/routes.ts';
const directTest = 'tests/unit/constants/routes.test.ts';

function hubPlan() {
  const affected = Array.from(
    { length: 1660 },
    (_, i) => `tests/affected-${String(i).padStart(4, '0')}.test.ts`
  );
  const files = [routes, 'apps/web/lib/another.ts'];
  const plan = planChangedLineCoverage({
    files,
    testFiles: [
      ...affected.map(path => ({
        path: `apps/web/${path}`,
        source: "import '@/constants/routes';",
      })),
      {
        path: `apps/web/${directTest}`,
        source: "import '@/constants/routes';",
      },
    ],
  });
  const selection = selectSourceCoverageTests({
    affectedTests: [directTest, ...affected.reverse(), directTest],
    relatedTests: plan.relatedTests,
    coverageSources: plan.coverageInclude,
  });
  return { plan, selection };
}

test('bounds a hub diff after discovery and retains its dedicated test', () => {
  const { plan, selection } = hubPlan();
  assert.equal(selection.tests.length, MAX_SOURCE_COVERAGE_TEST_FILES);
  assert.equal(new Set(selection.tests).size, selection.tests.length);
  assert.equal(selection.tests[0], directTest);
  assert.deepEqual(plan.coverageInclude, [
    'constants/routes.ts',
    'lib/another.ts',
  ]);

  const affectedTests = selection.tests;
  assert.deepEqual(
    selectSourceCoverageTests({
      affectedTests,
      relatedTests: ['tests/not-affected.test.ts'],
    }),
    { tests: [...affectedTests].sort(), notice: null }
  );
});

test('records the cap and full-suite deferral in log and job summary', () => {
  const { selection } = hubPlan();
  const root = mkdtempSync(join(tmpdir(), 'source-coverage-cap-'));
  try {
    const summaryPath = join(root, 'summary');
    const logLines = [];
    const log = line => logLines.push(line);
    emitSourceCoverageCapNotice(null, { log, summaryPath });
    emitSourceCoverageCapNotice(selection.notice, { log, summaryPath });
    assert.equal(logLines.length, 1);
    assert.deepEqual(JSON.parse(logLines[0]), {
      schema: 'jovie.source-coverage-cap/v1',
      maxTestFiles: MAX_SOURCE_COVERAGE_TEST_FILES,
      affectedTestFiles: 1661,
      selectedTestFiles: MAX_SOURCE_COVERAGE_TEST_FILES,
      fullCoverage: 'main/nightly',
    });
    const summary = readFileSync(summaryPath, 'utf8');
    assert.match(summary, /Full suite coverage runs on main\/nightly/);
    assert.ok(summary.includes(logLines[0]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('still fails the patch ratchet on an uncovered changed line after capping', () => {
  const { plan, selection } = hubPlan();
  assert.ok(selection.notice);
  const changedLines = new Map(plan.files.map(path => [path, new Set([1])]));
  const coverage = Object.fromEntries(
    plan.files.map(path => [
      path,
      {
        statementMap: { 0: { start: { line: 1 }, end: { line: 1 } } },
        s: { 0: Number(path === routes) },
      },
    ])
  );
  const result = evaluateChangedLineCoverage({ changedLines, coverage });
  assert.equal(result.ok, false);
  assert.equal(result.percentage, 50);
  assert.match(formatChangedLineCoverage(result), /lib\/another\.ts \(1\/1\)/);
});
