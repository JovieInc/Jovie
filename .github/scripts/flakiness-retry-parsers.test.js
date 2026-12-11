// Retry evidence parsers behind the Test Flakiness Report: the JUnit and
// Playwright JSON reports that carry a retried pass (JOV-12621).
// Split from flakiness-retry-evidence.test.js to stay under the size-500 guard.
const test = require('node:test');
const assert = require('node:assert/strict');

const flakiness = require('./analyze-test-flakiness');
const { clusterFailureRecords, parseJunitXml, parsePlaywrightJsonReport } =
  flakiness;

// Playwright's JUnit reporter writes <flakyFailure> only with includeRetries
// (PLAYWRIGHT_JUNIT_INCLUDE_RETRIES); by default a retried pass is a plain
// passing <testcase>. Its JSON reporter always records status "flaky".
test('parsePlaywrightJsonReport counts Playwright flaky statuses as retried passes', () => {
  const report = {
    config: { rootDir: '/w/apps/web/tests/e2e' },
    stats: { expected: 1, unexpected: 1, flaky: 1, skipped: 0 },
    suites: [
      {
        title: 'profile.spec.ts',
        file: 'profile.spec.ts',
        specs: [],
        suites: [
          {
            title: 'profile',
            file: 'profile.spec.ts',
            specs: [
              {
                title: 'renders',
                file: 'profile.spec.ts',
                tests: [
                  {
                    projectName: 'chromium',
                    status: 'flaky',
                    results: [
                      {
                        retry: 0,
                        status: 'timedOut',
                        errors: [{ message: 'Timeout 30000ms exceeded.' }],
                      },
                      { retry: 1, status: 'passed', errors: [] },
                    ],
                  },
                ],
              },
              {
                title: 'stable',
                file: 'profile.spec.ts',
                tests: [
                  {
                    projectName: 'chromium',
                    status: 'expected',
                    results: [{ retry: 0, status: 'passed', errors: [] }],
                  },
                ],
              },
              {
                title: 'broken',
                file: 'profile.spec.ts',
                tests: [
                  {
                    projectName: 'chromium',
                    status: 'unexpected',
                    results: [
                      {
                        retry: 0,
                        status: 'failed',
                        errors: [{ message: 'expected visible' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const records = parsePlaywrightJsonReport(report);
  assert.deepEqual(
    records.map(r => [r.kind, r.testId]),
    [
      ['flaky-retry', 'profile.spec.ts::[chromium] profile › renders'],
      ['failure', 'profile.spec.ts::[chromium] profile › broken'],
    ]
  );
  assert.equal(records[0].error, 'Timeout 30000ms exceeded.');
  // Anything that is not a Playwright JSON report is ignored.
  assert.deepEqual(
    parsePlaywrightJsonReport({ schemaVersion: 2, flaky: [] }),
    []
  );
  assert.deepEqual(parsePlaywrightJsonReport(null), []);
  // Clustered, a flaky status counts as a successful retry.
  const [cluster] = clusterRecords(records.slice(0, 1));
  assert.equal(cluster.flakyRetries, 1);
});

function clusterRecords(records) {
  const now = Date.parse('2026-11-14T12:00:00Z');
  return clusterFailureRecords(
    records.map(r => ({
      ...r,
      runId: 1,
      runAttempt: 1,
      runUrl: 'u',
      runEvent: 'push',
      runAt: '2026-11-14T11:00:00Z',
    })),
    now
  );
}

test('parseJunitXml counts Playwright flakyError retries too', () => {
  const xml =
    '<testsuite><testcase name="t" classname="e2e/a.spec.ts"><flakyError message="net"><stackTrace>Error: net::ERR</stackTrace></flakyError></testcase></testsuite>';
  assert.deepEqual(
    parseJunitXml(xml).map(r => r.kind),
    ['flaky-retry']
  );
});
