import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateChangedLineCoverage,
  MIN_CHANGED_LINE_COVERAGE,
} from './lib/changed-test-coverage.mjs';
import { exactHeadCoverageRun } from './preflight-changed.mjs';

const sourcePath = 'apps/web/lib/example.ts';

function coverage(hits) {
  return {
    [`/repo/${sourcePath}`]: {
      statementMap: {
        0: { start: { line: 2 }, end: { line: 2 } },
        1: { start: { line: 3 }, end: { line: 3 } },
        2: { start: { line: 4 }, end: { line: 4 } },
      },
      s: { 0: hits[0], 1: hits[1], 2: hits[2] },
    },
  };
}

test('local preflight passes the same source coverage cap as PR Source Validation', () => {
  const run = exactHeadCoverageRun({
    childEnv: { PATH: '/usr/bin' },
    plan: {
      coverageInclude: ['lib/example.ts'],
      relatedTests: ['lib/example.test.ts'],
    },
    mergeBase: 'abc123',
    head: 'def456',
  });
  assert.equal(run.env.PATH, '/usr/bin');
  assert.equal(run.env.JOVIE_COVERAGE_INCLUDE, 'lib/example.ts');
  assert.equal(run.env.JOVIE_COVERAGE_RELATED_TESTS, 'lib/example.test.ts');
  assert.equal(run.env.JOVIE_SOURCE_COVERAGE_CAP, 'true');
  assert.match(
    run.command,
    /pnpm --filter @jovie\/web test:coverage --changed abc123 --bail 1 --testTimeout=60000 --retry=1 && node scripts\/check-changed-test-coverage\.mjs --base abc123 --head def456 --coverage apps\/web\/coverage\/coverage-final\.json/
  );
  assert.equal(run.timeoutMs, 900_000);
});

test('a changed file under 60% still fails while the source coverage cap is set', () => {
  const run = exactHeadCoverageRun({
    childEnv: {},
    plan: {
      coverageInclude: ['lib/example.ts'],
      relatedTests: ['lib/example.test.ts'],
    },
    mergeBase: 'abc123',
    head: 'def456',
  });
  assert.equal(run.env.JOVIE_SOURCE_COVERAGE_CAP, 'true');
  assert.match(run.command, /check-changed-test-coverage\.mjs/);
  assert.equal(MIN_CHANGED_LINE_COVERAGE, 60);
  const previous = process.env.JOVIE_SOURCE_COVERAGE_CAP;
  process.env.JOVIE_SOURCE_COVERAGE_CAP = run.env.JOVIE_SOURCE_COVERAGE_CAP;
  try {
    const belowFloor = evaluateChangedLineCoverage({
      changedLines: new Map([[sourcePath, new Set([2, 3, 4])]]),
      coverage: coverage([1, 0, 0]),
      repoRoot: '/repo',
    });
    assert.equal(belowFloor.ok, false);
    assert.equal(belowFloor.minimum, 60);
    assert.equal(belowFloor.percentage, 33.3);
    const missing = evaluateChangedLineCoverage({
      changedLines: new Map([[sourcePath, new Set([2])]]),
      coverage: {},
      repoRoot: '/repo',
    });
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.missingFiles, [sourcePath]);
  } finally {
    if (previous === undefined) delete process.env.JOVIE_SOURCE_COVERAGE_CAP;
    else process.env.JOVIE_SOURCE_COVERAGE_CAP = previous;
  }
});
