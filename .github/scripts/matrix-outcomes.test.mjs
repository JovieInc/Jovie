import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import MatrixOutcomesReporter from '../../apps/web/tests/e2e/reporters/matrix-outcomes.mjs';
import parsers from './flakiness-report-parsers.js';
import { artifactContainsSecret } from './guard-playwright-artifacts.mjs';

test('matrix report preserves outcomes and measured attempt durations without runtime diagnostics', t => {
  const directory = mkdtempSync(join(tmpdir(), 'matrix-outcomes-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const outputFile = join(directory, 'test-results', 'results.json');
  const reporter = new MatrixOutcomesReporter({ outputFile });
  const secret = 'synthetic-credential-value';
  const tests = [
    ['flaky', 'failed', 137],
    ['unexpected', 'timedOut', -1],
    ['expected', 'passed', 0],
    ['skipped', 'skipped', undefined],
  ].map(([outcome, status, duration]) => ({
    location: { file: join(directory, 'profile.spec.ts') },
    parent: { project: () => ({ name: 'chromium' }) },
    titlePath: () => ['', 'chromium', 'profile.spec.ts', 'profile', outcome],
    outcome: () => outcome,
    results: [
      {
        status,
        retry: 0,
        duration,
        stdout: [secret],
        stderr: [secret],
        error: { message: secret },
        errors: [{ value: secret }],
        env: { SESSION_SECRET: secret },
        url: 'https://example.invalid/runtime-diagnostic',
        attachments: [{ body: Buffer.from(secret) }],
      },
      ...(outcome === 'flaky'
        ? [{ status: 'passed', retry: 1, duration: 62 }]
        : []),
      ...(outcome === 'unexpected'
        ? [NaN, Infinity, -Infinity, '42', null].map((duration, i) => ({
            status: 'failed',
            retry: i + 1,
            duration,
          }))
        : []),
    ],
  }));

  reporter.onBegin(
    { rootDir: directory, metadata: { secret } },
    { allTests: () => tests }
  );
  reporter.onEnd();

  const text = readFileSync(outputFile, 'utf8');
  assert.equal(artifactContainsSecret(text, { SESSION_SECRET: secret }), false);
  const report = JSON.parse(text);
  assert.deepEqual(report, {
    suites: [
      {
        title: 'profile.spec.ts',
        file: 'profile.spec.ts',
        specs: [
          [
            'flaky',
            [
              { status: 'failed', retry: 0, duration: 137 },
              { status: 'passed', retry: 1, duration: 62 },
            ],
          ],
          [
            'unexpected',
            [
              { status: 'timedOut', retry: 0 },
              { status: 'failed', retry: 1 },
              { status: 'failed', retry: 2 },
              { status: 'failed', retry: 3 },
              { status: 'failed', retry: 4 },
              { status: 'failed', retry: 5 },
            ],
          ],
          ['expected', [{ status: 'passed', retry: 0, duration: 0 }]],
          ['skipped', [{ status: 'skipped', retry: 0 }]],
        ].map(([status, results]) => ({
          file: 'profile.spec.ts',
          title: `profile › ${status}`,
          tests: [{ projectName: 'chromium', status, results }],
        })),
      },
    ],
    stats: { expected: 1, skipped: 1, unexpected: 1, flaky: 1 },
  });
  assert.equal(text, JSON.stringify(report));
  assert.deepEqual(
    parsers
      .parsePlaywrightJsonReport(report)
      .map(({ kind, testId }) => [kind, testId]),
    [
      ['flaky-retry', 'profile.spec.ts::[chromium] profile › flaky'],
      ['failure', 'profile.spec.ts::[chromium] profile › unexpected'],
    ]
  );
});
