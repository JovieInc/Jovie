import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardFindings,
  cardFingerprint,
  dispatcherFindings,
  envFindings,
  envProblemLines,
  heartbeat,
  isDispatcherErrorLine,
  issueBody,
  issueFingerprint,
  issueTitle,
  syncPlan,
} from './rae-kanban-health-core.mjs';

const NOW = 1_797_880_000;

const stranded = {
  task_id: 't_6b35807b',
  status: 'ready',
  title: 'Private personal title',
  diagnostics: [
    {
      kind: 'stranded_in_ready',
      severity: 'critical',
      title: 'Ready but unclaimed',
      detail: 'private detail',
      data: { ready_since: NOW - 7200, age_seconds: 7200 },
    },
  ],
};

const failing = {
  task_id: 't_98014afa',
  status: 'blocked',
  diagnostics: [
    {
      kind: 'repeated_failures',
      severity: 'error',
      first_seen_at: NOW - 60,
      data: {
        most_recent_outcome: 'crashed',
        last_error: 'secret-ish provider text',
      },
    },
  ],
};

test('one finding per card and rule, with blocked cards that have no diagnostic', () => {
  const findings = boardFindings({
    board: 'personal',
    diagnostics: [stranded, failing],
    blocked: [
      { id: 't_98014afa', status: 'blocked', created_at: NOW - 100 },
      { id: 't_ee69193c', status: 'blocked', created_at: NOW - 30 },
    ],
    nowSeconds: NOW,
  });
  assert.deepEqual(
    findings.map(f => f.fingerprint),
    [
      'rae-kanban:personal:t_6b35807b:stranded_in_ready',
      'rae-kanban:personal:t_98014afa:repeated_failures',
      'rae-kanban:personal:t_ee69193c:blocked',
    ]
  );
  assert.equal(findings[0].ageSeconds, 7200);
  assert.equal(findings[1].outcome, 'crashed');
  assert.equal(findings[2].ageSeconds, 30);
});

test('severity floor drops warnings when asked', () => {
  const warning = {
    task_id: 't_1',
    status: 'running',
    diagnostics: [{ kind: 'stale_heartbeat', severity: 'warning' }],
  };
  assert.equal(
    boardFindings({
      board: 'b',
      diagnostics: [warning],
      nowSeconds: NOW,
      minSeverity: 'error',
    }).length,
    0
  );
  assert.equal(
    boardFindings({ board: 'b', diagnostics: [warning], nowSeconds: NOW })
      .length,
    1
  );
});

test('issue text never carries card titles, details or error text', () => {
  const findings = boardFindings({
    board: 'personal',
    diagnostics: [stranded, failing],
    nowSeconds: NOW,
  });
  for (const finding of findings) {
    const text = issueTitle(finding) + issueBody(finding);
    assert.ok(!text.includes('Private personal title'));
    assert.ok(!text.includes('private detail'));
    assert.ok(!text.includes('secret-ish provider text'));
    assert.match(text, /Definition of done/);
  }
  assert.equal(
    issueTitle(findings[0]),
    'Rae board card stuck (stranded_in_ready, 2h): rae-kanban:personal:t_6b35807b:stranded_in_ready'
  );
});

test('titles round-trip to their fingerprint', () => {
  const finding = boardFindings({
    board: 'gem-verify',
    diagnostics: [failing],
    nowSeconds: NOW,
  })[0];
  assert.equal(issueFingerprint(issueTitle(finding)), finding.fingerprint);
  const host = dispatcherFindings({ enabled: false })[0];
  assert.equal(
    issueFingerprint(issueTitle(host)),
    'rae-kanban:gem:dispatcher-disabled'
  );
  assert.equal(issueFingerprint('Unrelated issue title'), null);
});

test('sync opens new findings and closes cleared ones', () => {
  const keep = cardFingerprint('personal', 't_a', 'blocked');
  const fresh = cardFingerprint('personal', 't_b', 'blocked');
  const gone = cardFingerprint('personal', 't_c', 'blocked');
  const plan = syncPlan(
    [{ fingerprint: keep }, { fingerprint: fresh }],
    [
      {
        id: '1',
        identifier: 'JOV-1',
        title: `Rae board card stuck (blocked, 1h): ${keep}`,
      },
      {
        id: '2',
        identifier: 'JOV-2',
        title: `Rae board card stuck (blocked, 3h): ${gone}`,
      },
      { id: '3', identifier: 'JOV-3', title: 'Someone else' },
    ]
  );
  assert.deepEqual(
    plan.open.map(f => f.fingerprint),
    [fresh]
  );
  assert.deepEqual(
    plan.close.map(i => i.identifier),
    ['JOV-2']
  );
});

test('a disabled dispatcher is critical; errors stay open for an hour', () => {
  assert.deepEqual(dispatcherFindings({ enabled: true }), []);
  assert.equal(dispatcherFindings({ enabled: false })[0].severity, 'critical');
  assert.equal(
    dispatcherFindings({ enabled: true, lastErrorAgeSeconds: 120 })[0].kind,
    'dispatcher-error'
  );
  assert.deepEqual(
    dispatcherFindings({ enabled: true, lastErrorAgeSeconds: 7200 }),
    []
  );
  assert.ok(
    isDispatcherErrorLine(
      '2026-12-21 ERROR gateway.run: kanban dispatcher tick failed'
    )
  );
  assert.ok(
    !isDispatcherErrorLine(
      '2026-12-21 INFO gateway.run: kanban dispatcher: started'
    )
  );
});

test('env check reports line numbers only, catching a broken token line', () => {
  const env = [
    '# comment',
    'AI_GATEWAY_API_KEY=abc',
    'export LINEAR_API_KEY="quoted value"',
    'OP_SERVICE_ACCOUNT_TOKEN="ops_unterminated',
    'ops_pasted_without_a_name',
    'BROKEN=two words',
    'TRAILING=value # comment',
    '',
  ].join('\n');
  assert.deepEqual(envProblemLines(env), [4, 5, 6]);
  const [finding] = envFindings([4, 5, 6]);
  assert.ok(!issueBody(finding).includes('ops_'));
  assert.deepEqual(envFindings([]), []);
});

test('lastHealthyAt only moves on a healthy tick', () => {
  const healthy = heartbeat({
    nowIso: '2026-12-21T19:00:00.000Z',
    gatewayUp: true,
    dispatcherEnabled: true,
    checkOk: true,
    findings: [{}],
  });
  assert.equal(healthy.healthy, true);
  assert.equal(healthy.lastHealthyAt, '2026-12-21T19:00:00.000Z');
  const down = heartbeat({
    nowIso: '2026-12-21T19:10:00.000Z',
    previous: healthy,
    gatewayUp: false,
    dispatcherEnabled: true,
    checkOk: true,
    findings: [],
  });
  assert.equal(down.healthy, false);
  assert.equal(down.lastHealthyAt, '2026-12-21T19:00:00.000Z');
  assert.equal(down.at, '2026-12-21T19:10:00.000Z');
});
