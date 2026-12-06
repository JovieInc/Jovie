import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  evaluateChangedLineCoverage,
  formatChangedLineCoverage,
  runChangedLineCoverageCheck,
  SOURCE_SCANNER_TESTS,
} from '../changed-test-coverage.mjs';
import {
  COVERAGE_SHARD_SCHEMA,
  runSourceCoverageShardCheck,
} from '../changed-test-coverage-shards.mjs';

const path = 'apps/web/lib/example.ts';

it('requires complete exact-revision shard evidence before applying the floor', () => {
  const repo = mkdtempSync(join(tmpdir(), 'source-coverage-shards-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'ci@example.com');
  git('config', 'user.name', 'CI');
  git('config', 'commit.gpgsign', 'false');

  const selected = [
    { path: SOURCE_SCANNER_TESTS[0], project: 'node' },
    { path: 'apps/web/lib/example.test.ts', project: 'node' },
  ];
  for (const { path: testPath } of selected) {
    mkdirSync(resolve(repo, testPath, '..'), { recursive: true });
    writeFileSync(join(repo, testPath), "void import('@/lib/example');\n");
  }
  const policyPath = 'scripts/lib/changed-test-coverage.mjs';
  const checkerPath = 'scripts/check-changed-test-coverage.mjs';
  mkdirSync(resolve(repo, policyPath, '..'), { recursive: true });
  for (const script of [
    checkerPath,
    policyPath,
    'scripts/lib/changed-test-coverage-shards.mjs',
  ]) {
    copyFileSync(
      resolve(import.meta.dirname, '../../..', script),
      join(repo, script)
    );
  }
  writeFileSync(join(repo, path), 'export {};\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(
    join(repo, path),
    'export {};\nconst a = 1;\nconst b = 2;\nconst c = 3;\n'
  );
  git('commit', '-qam', 'head');
  const head = git('rev-parse', 'HEAD');
  const policy = git('rev-parse', `${head}:${policyPath}`);

  const map = hits => {
    const statements = [2, 3, 4].map(line => ({
      start: { line, column: 0 },
      end: { line, column: 12 },
    }));
    return {
      [path]: {
        path,
        statementMap: Object.fromEntries(statements.entries()),
        s: Object.fromEntries(hits.entries()),
      },
    };
  };
  const shard = (index, hits) => ({
    schema: COVERAGE_SHARD_SCHEMA,
    base,
    head,
    policy,
    count: 2,
    index,
    selected,
    completed: [selected[index - 1]],
    coverage: map(hits),
  });
  const writeReport = (report, index) => {
    const file = join(repo, `report-${index}.json`);
    writeFileSync(file, JSON.stringify(report));
    return file;
  };
  const check = (...reports) =>
    runSourceCoverageShardCheck({
      repoRoot: repo,
      base,
      head,
      shardReportPaths: reports.map(writeReport),
    });
  const baseline = hits =>
    runChangedLineCoverageCheck({
      repoRoot: repo,
      base,
      head,
      coveragePaths: [writeReport(map(hits), 'baseline')],
    });

  const first = shard(1, [1, 0, 0]);
  const second = shard(2, [0, 1, 0]);
  expect(check(second, first)).toEqual(baseline([1, 1, 0]));
  expect(check(first, second)).toMatchObject({ ok: true, percentage: 66.7 });
  const cli = spawnSync(
    process.execPath,
    [
      join(repo, checkerPath),
      '--base',
      base,
      '--head',
      head,
      '--shard-report',
      writeReport(first, 0),
      '--shard-report',
      writeReport(second, 1),
    ],
    { encoding: 'utf8' }
  );
  expect(cli.status, cli.stderr).toBe(0);
  expect(cli.stdout).toContain('2/3 (66.7%; required 60%)');
  const uncovered = check(first, shard(2, [0, 0, 0]));
  expect(uncovered).toEqual(baseline([1, 0, 0]));
  expect(uncovered).toMatchObject({ ok: false, percentage: 33.3 });

  expect(() => check(first)).toThrow(/Exactly 2/);
  expect(() => check(first, first)).toThrow(/duplicate source coverage shard/);
  for (const key of ['base', 'head', 'policy']) {
    expect(() => check(first, { ...second, [key]: 'f'.repeat(40) })).toThrow(
      /foreign/
    );
  }
  expect(() => check(first, { ...second, selected: [selected[1]] })).toThrow(
    /disagree/
  );
  expect(() => check(first, { ...second, completed: [] })).toThrow(
    /Incomplete/
  );
  expect(() => check(first, { ...second, completed: first.completed })).toThrow(
    /duplicate completed/
  );
  const partial = [selected[1]];
  expect(() =>
    check(
      { ...first, selected: partial, completed: [] },
      { ...second, selected: partial }
    )
  ).toThrow(/Incomplete/);
  const badMap = map([0, 1, 0]);
  badMap[path].s[1] = -1;
  expect(() => check(first, { ...second, coverage: badMap })).toThrow(
    /Invalid shard statement/
  );
});

it('identifies the largest uncovered files when patch coverage fails', () => {
  const path = 'apps/web/lib/example.ts';
  const result = evaluateChangedLineCoverage({
    changedLines: new Map([[path, new Set([2, 3, 4])]]),
    coverage: {
      [`/repo/${path}`]: {
        statementMap: {
          0: { start: { line: 2 }, end: { line: 2 } },
          1: { start: { line: 3 }, end: { line: 3 } },
          2: { start: { line: 4 }, end: { line: 4 } },
        },
        s: { 0: 1, 1: 0, 2: 0 },
      },
    },
    repoRoot: '/repo',
  });
  expect(formatChangedLineCoverage(result)).toContain(
    `Uncovered changed lines: ${path} (2/3)`
  );
});
