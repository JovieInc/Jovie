import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidRemediationKey } from '../linear-issue-intake.mjs';
import {
  ALERT_REMEDIATION_KEY,
  alertDescription,
  collectRuns,
  evaluateHostedStreak,
  resolveRoutes,
  routeFromAnnotations,
} from '../unit-route-hosted-alert.mjs';

const policy = {
  fixedRunnerLabel: 'jovie-runner',
  hostedRunnerLabel: 'ubuntu-24.04',
};
const now = Date.UTC(2026, 11, 19, 18, 0);
const at = minutesAgo => new Date(now - minutesAgo * 60_000).toISOString();
const sha = digit => digit.repeat(40);

test('parses the route notice and ignores unrelated annotations', () => {
  assert.equal(
    routeFromAnnotations(
      ['Unit runner route: ubuntu-24.04 (max-parallel=120) — pending'],
      policy
    ),
    'hosted'
  );
  assert.equal(
    routeFromAnnotations(
      ['noise', 'Unit runner route: jovie-runner (max-parallel=10)'],
      policy
    ),
    'fixed'
  );
  assert.equal(
    routeFromAnnotations(['Unit runner route: other-label'], policy),
    'unknown'
  );
  assert.equal(routeFromAnnotations([], policy), 'unknown');
});

test('alerts only when every evidenced run in an active hour stayed hosted', () => {
  const runs = [
    { id: 1, createdAt: at(55), route: 'hosted' },
    { id: 2, createdAt: at(30), route: 'hosted' },
    { id: 3, createdAt: at(10), route: 'unknown' },
    { id: 4, createdAt: at(2), route: 'hosted' },
  ];
  const result = evaluateHostedStreak({ runs, now });
  assert.equal(result.alert, true);
  assert.equal(result.hosted, 3);
  assert.equal(result.total, 4);
  assert.match(result.evidence, /3 of 4 merge-group CI runs/);
});

test('one Gem-routed run in the window suppresses the alert', () => {
  const runs = [
    { id: 1, createdAt: at(55), route: 'hosted' },
    { id: 2, createdAt: at(30), route: 'fixed' },
    { id: 3, createdAt: at(10), route: 'hosted' },
  ];
  assert.equal(evaluateHostedStreak({ runs, now }).alert, false);
});

test('a quiet queue is not an alert', () => {
  const short = [
    { id: 1, createdAt: at(20), route: 'hosted' },
    { id: 2, createdAt: at(10), route: 'hosted' },
    { id: 3, createdAt: at(1), route: 'hosted' },
  ];
  const result = evaluateHostedStreak({ runs: short, now });
  assert.equal(result.active, false);
  assert.equal(result.alert, false);
  const stale = [{ id: 1, createdAt: at(90), route: 'hosted' }];
  assert.equal(evaluateHostedStreak({ runs: stale, now }).alert, false);
});

test('reads merge-group runs and their routes with two API calls', () => {
  const calls = [];
  const read = args => {
    calls.push(args);
    if (args[0] === 'graphql') {
      return {
        data: {
          repository: {
            c0: {
              checkSuites: {
                nodes: [
                  {
                    workflowRun: { databaseId: 999 },
                    checkRuns: { nodes: [] },
                  },
                  {
                    workflowRun: { databaseId: 11 },
                    checkRuns: {
                      nodes: [
                        {
                          annotations: {
                            nodes: [
                              {
                                message:
                                  'Unit runner route: ubuntu-24.04 (max-parallel=120)',
                              },
                            ],
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            },
            c1: null,
          },
        },
      };
    }
    return {
      workflow_runs: [
        { id: 11, head_sha: sha('a'), created_at: at(40) },
        { id: 12, head_sha: sha('b'), created_at: at(5) },
        { id: 13, head_sha: 'not-a-sha', created_at: at(5) },
      ],
    };
  };
  const runs = collectRuns({ repo: 'JovieInc/Jovie', now, read });
  assert.deepEqual(
    runs.map(run => run.id),
    [11, 12]
  );
  assert.match(
    calls[0][2],
    /event=merge_group&created=%3E%3D2026-12-19T17:00:00.000Z/
  );
  const routed = resolveRoutes({ repo: 'JovieInc/Jovie', runs, policy, read });
  assert.deepEqual(
    routed.map(run => run.route),
    ['hosted', 'unknown']
  );
  assert.equal(calls.length, 2);
  assert.match(calls[1][2], /c0: object\(oid: "a{40}"\)/);
});

test('files under a stable remediation key with an hourly observation marker', () => {
  assert.equal(isValidRemediationKey(ALERT_REMEDIATION_KEY), true);
  const body = alertDescription({
    evidence: 'e',
    runUrl: 'https://example.test/run',
    hourBucket: '2026-12-19T18',
  });
  assert.match(body, /Observation: unit-route-hosted:2026-12-19T18/);
  assert.match(body, /JOV-17653/);
});
