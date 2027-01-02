import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LinearTransportError } from '../linear-client.mjs';
import { reconcileIssues } from '../reconcile.mjs';
import { assessTriageSweep as sweepWithRealClient } from '../triage-event-assess.mjs';

/** Partial clients are deliberate test doubles; production uses the full Linear module.
 * @param {any} client
 * @param {any} [summer]
 * @param {any} [options]
 * @returns {Promise<any>}
 */
function assessTriageSweep(client, summer, options) {
  return sweepWithRealClient(client, summer, options);
}

const TRIAGE_STATE_ID = '9844cfe6-6cf4-4347-842c-893a68f349b8';
const BASE_NOW = 1_700_000_000_000;

function triageIssue(identifier, index, overrides = {}) {
  const updatedAt = `2026-12-29T0${index}:00:00.000Z`;
  return {
    id: `00000000-0000-4000-8000-00000000000${index}`,
    identifier,
    title: `Triage issue ${identifier}`,
    description: 'Concrete repro details for deterministic triage sweep test.',
    priority: 2,
    createdAt: updatedAt,
    updatedAt,
    archivedAt: null,
    state: { id: TRIAGE_STATE_ID, name: 'Triage', type: 'triage' },
    assignee: null,
    labels: { nodes: [] },
    comments: { nodes: [] },
    parent: null,
    children: { nodes: [] },
    relations: { nodes: [] },
    project: null,
    ...overrides,
  };
}

function summerDecision(decision, issue) {
  return async () => ({
    schema: 'summer.triage-assessment/v1',
    decision,
    linearUpdatedAt: issue.updatedAt,
    assessment: null,
  });
}

test('mid-sweep Linear credential cooldown stops the loop and defers remaining issues cleanly', async () => {
  const issues = [
    triageIssue('JOV-7101', 1),
    triageIssue('JOV-7102', 2),
    triageIssue('JOV-7103', 3),
    triageIssue('JOV-7104', 4),
  ];
  const resetAt = BASE_NOW + 10 * 60_000;
  const fetched = [];
  const client = {
    fetchTeamTriageIssues: async () => [...issues],
    fetchIssue: async identifier => {
      fetched.push(identifier);
      if (identifier === 'JOV-7102') {
        throw new LinearTransportError(
          'Linear GraphQL request failed (rate_limited, attempts=1)',
          {
            code: 'RATE_LIMITED',
            attempts: 1,
            metadata: { retryable: false, resetAt },
          }
        );
      }
      const match = issues.find(row => row.identifier === identifier);
      return {
        ...match,
        state: { id: 'other-state', name: 'Todo', type: 'unstarted' },
      };
    },
  };

  const receipt = await assessTriageSweep(
    client,
    summerDecision('stale-event', issues[0]),
    {
      now: () => BASE_NOW,
    }
  );

  assert.deepEqual(fetched, ['JOV-7101', 'JOV-7102']);
  assert.equal(receipt.triageSweep?.status, 'deferred');
  assert.equal(receipt.triageSweep?.reason, 'RATE_LIMITED');
  assert.equal(receipt.triageSweep?.resetAt, resetAt);
  assert.equal(receipt.triageSweep?.retryAt, new Date(resetAt).toISOString());
  assert.equal(receipt.triageSweep?.inventoryObserved, true);
  assert.equal(receipt.issueCount, 4);
  assert.equal(receipt.assessed, 1);
  assert.equal(receipt.deferred, 3);
  assert.equal(receipt.failed, 0);
  assert.equal(receipt.results.length, 1);
  assert.equal(receipt.results[0].issue, 'JOV-7101');
  assert.equal(receipt.results[0].disposition, 'stale-event');
});

test('reconcileIssues propagates active cooldown only when rethrowCooldown is enabled', async () => {
  const target = triageIssue('JOV-7110', 1);
  const resetAt = BASE_NOW + 5 * 60_000;
  const rateLimitError = new LinearTransportError(
    'Linear GraphQL request failed (rate_limited, attempts=1)',
    {
      code: 'RATE_LIMITED',
      attempts: 1,
      metadata: { retryable: false, resetAt },
    }
  );
  const failingClient = {
    fetchIssue: async () => structuredClone(target),
    addComment: async () => {
      throw rateLimitError;
    },
  };

  const defaultReceipt = await reconcileIssues({
    issues: [target],
    client: failingClient,
    now: () => BASE_NOW,
  });
  assert.equal(defaultReceipt.failed, 1);

  let fetchCalls = 0;
  const sweepClient = {
    fetchTeamTriageIssues: async () => [target, triageIssue('JOV-7111', 2)],
    fetchIssue: async identifier => {
      fetchCalls += 1;
      assert.equal(identifier, 'JOV-7110');
      return structuredClone(target);
    },
    addComment: async () => {
      throw rateLimitError;
    },
  };

  const sweepReceipt = await assessTriageSweep(
    sweepClient,
    summerDecision('existing-intake-reconcile', target),
    { now: () => BASE_NOW }
  );

  assert.equal(fetchCalls, 3);
  assert.equal(sweepReceipt.triageSweep?.status, 'deferred');
  assert.equal(sweepReceipt.triageSweep?.resetAt, resetAt);
  assert.equal(sweepReceipt.triageSweep?.inventoryObserved, true);
  assert.equal(sweepReceipt.assessed, 0);
  assert.equal(sweepReceipt.deferred, 2);
  assert.equal(sweepReceipt.failed, 0);
});

test('mid-sweep cooldown preserves earlier non-cooldown failures and expired/non-cooldown errors still fail', async () => {
  const issues = [
    triageIssue('JOV-7120', 1),
    triageIssue('JOV-7121', 2),
    triageIssue('JOV-7122', 3),
  ];
  const resetAt = BASE_NOW + 10 * 60_000;
  const fetched = [];
  const mixedClient = {
    fetchTeamTriageIssues: async () => [...issues],
    fetchIssue: async identifier => {
      fetched.push(identifier);
      if (identifier === 'JOV-7120') throw new Error('schema drift');
      throw new LinearTransportError(
        'Linear credential budget is cooling down',
        {
          code: 'RATE_LIMITED',
          attempts: 0,
          metadata: { retryable: false, resetAt },
        }
      );
    },
  };

  const mixed = await assessTriageSweep(
    mixedClient,
    summerDecision('stale-event', issues[0]),
    {
      now: () => BASE_NOW,
    }
  );
  assert.deepEqual(fetched, ['JOV-7120', 'JOV-7121']);
  assert.equal(mixed.triageSweep?.status, 'deferred');
  assert.equal(mixed.failed, 1);
  assert.equal(mixed.assessed, 1);
  assert.equal(mixed.deferred, 2);
  assert.equal(mixed.results[0].issue, 'JOV-7120');
  assert.equal(mixed.results[0].disposition, 'assessment-failed');

  for (const error of [
    new LinearTransportError('Linear credential budget is cooling down', {
      code: 'RATE_LIMITED',
      attempts: 0,
      metadata: { retryable: false, resetAt: BASE_NOW - 1_000 },
    }),
    new LinearTransportError(
      'Linear GraphQL request failed (network, attempts=3)',
      {
        code: 'NETWORK',
        attempts: 3,
        metadata: { retryable: false },
      }
    ),
  ]) {
    const receipt = await assessTriageSweep(
      {
        fetchTeamTriageIssues: async () => [triageIssue('JOV-7125', 1)],
        fetchIssue: async () => {
          throw error;
        },
      },
      summerDecision('stale-event', issues[0]),
      { now: () => BASE_NOW }
    );
    assert.equal(receipt.triageSweep, undefined);
    assert.equal(receipt.failed, 1);
    assert.equal(receipt.results[0].disposition, 'assessment-failed');
  }
});

test('Triage catch-up retries a single transient Summer TimeoutError once and fails closed on persistent timeouts or caller aborts', async () => {
  const target = triageIssue('JOV-7130', 1);
  const client = {
    fetchTeamTriageIssues: async () => [target],
    fetchIssue: async () => target,
  };
  let elapsed = 0;
  const options = {
    now: () => BASE_NOW + elapsed,
    waitForRetry: async ms => {
      elapsed += ms;
    },
  };

  const deliveries = [];
  const recovered = await assessTriageSweep(
    client,
    async delivery => {
      deliveries.push(delivery);
      if (deliveries.length === 1) {
        throw new DOMException(
          'The operation was aborted due to timeout',
          'TimeoutError'
        );
      }
      return {
        schema: 'summer.triage-assessment/v1',
        decision: 'stale-event',
        linearUpdatedAt: target.updatedAt,
        assessment: null,
      };
    },
    options
  );
  assert.equal(recovered.failed, 0);
  assert.equal(recovered.results[0].disposition, 'stale-event');
  assert.equal(deliveries.length, 2);
  assert.deepEqual(deliveries[0], deliveries[1]);
  assert.equal(elapsed, 5_000);

  // Persistent TimeoutError fails closed after exactly 2 attempts.
  let timeoutCalls = 0;
  elapsed = 0;
  const persistentTimeout = await assessTriageSweep(
    client,
    async () => {
      timeoutCalls += 1;
      throw new DOMException(
        'The operation was aborted due to timeout',
        'TimeoutError'
      );
    },
    options
  );
  assert.equal(persistentTimeout.failed, 1);
  assert.equal(timeoutCalls, 2);
  assert.equal(elapsed, 5_000);
  assert.match(persistentTimeout.results[0].error, /timeout/i);

  // Caller AbortError and custom abort errors must never retry.
  for (const error of [
    new DOMException('This operation was aborted', 'AbortError'),
    new Error('owned-guard-expired'),
  ]) {
    let calls = 0;
    elapsed = 0;
    const aborted = await assessTriageSweep(
      client,
      async () => {
        calls += 1;
        throw error;
      },
      options
    );
    assert.equal(aborted.failed, 1);
    assert.equal(calls, 1);
    assert.equal(elapsed, 0);
  }
});

test('the real sweep CLI defers cleanly when Linear trips rate_limited mid-sweep and still exits 1 if an earlier row failed', () => {
  const runScenario = ({ failFirstIssue }) => {
    const directory = mkdtempSync(join(tmpdir(), 'triage-mid-sweep-cooldown-'));
    const cacheFile = join(directory, 'cache.json');
    const callsFile = join(directory, 'calls.jsonl');
    const bootstrap = join(directory, 'bootstrap.mjs');
    const triageNodes = [
      triageIssue('JOV-7201', 1),
      triageIssue('JOV-7202', 2),
      triageIssue('JOV-7203', 3),
    ];
    writeFileSync(
      bootstrap,
      `
      import { appendFileSync } from 'node:fs';
      const triageNodes = ${JSON.stringify(triageNodes)};
      const failFirst = ${JSON.stringify(failFirstIssue)};
      globalThis.fetch = async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const vars = body.variables ?? {};
        const query = String(body.query ?? '');
        appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify({ url: String(url), vars, query: query.slice(0, 60) }) + '\\n');
        if (query.includes('team(id:')) {
          return new Response(
            JSON.stringify({ data: { team: { issues: { nodes: triageNodes, pageInfo: { hasNextPage: false, endCursor: null } } } } }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (vars.teamKey === 'JOV' && vars.number === 7201) {
          if (failFirst) {
            return new Response(
              JSON.stringify({ data: { issues: { nodes: [{ ...triageNodes[0], id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }] } } }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({ data: { issues: { nodes: [{ ...triageNodes[0], state: { id: 'todo', name: 'Todo', type: 'unstarted' } }] } } }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (vars.teamKey === 'JOV' && vars.number === 7202) {
          return new Response(
            JSON.stringify({ errors: [{ message: 'Rate limit exceeded', extensions: { code: 'RATELIMITED' } }] }),
            {
              status: 429,
              headers: {
                'content-type': 'application/json',
                'retry-after': '600',
              },
            }
          );
        }
        throw new Error('unexpected-fetch-after-mid-sweep-cooldown:' + JSON.stringify(vars));
      };
      `
    );
    try {
      const child = spawnSync(
        process.execPath,
        [
          '--import',
          bootstrap,
          new URL('../triage-event-assess.mjs', import.meta.url).pathname,
          '--sweep',
        ],
        {
          encoding: 'utf8',
          timeout: 15_000,
          env: {
            ...process.env,
            HOME: directory,
            LINEAR_API_KEY: 'fixture-mid-sweep-key',
            JOVIE_ORCHESTRATOR_CACHE: cacheFile,
            LINEAR_COOLDOWN_STATE_DIR: join(directory, 'cooldown'),
            LINEAR_BACKOFF_STATE_DIR: join(directory, 'legacy-cooldown'),
          },
        }
      );
      const calls = existsSync(callsFile)
        ? readFileSync(callsFile, 'utf8')
            .trim()
            .split('\n')
            .filter(Boolean)
            .map(line => JSON.parse(line))
        : [];
      return {
        status: child.status,
        stdout: child.stdout,
        stderr: child.stderr,
        calls,
        cacheExists: existsSync(cacheFile),
      };
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  };

  // Clean partial sweep followed by mid-sweep 429 defers with exit 0 and skips Backlog.
  const clean = runScenario({ failFirstIssue: false });
  assert.equal(clean.status, 0, clean.stderr);
  const cleanReceipt = JSON.parse(clean.stdout);
  assert.equal(cleanReceipt.triageSweep?.status, 'deferred');
  assert.equal(cleanReceipt.triageSweep?.reason, 'RATE_LIMITED');
  assert.equal(cleanReceipt.triageSweep?.inventoryObserved, true);
  assert.equal(
    cleanReceipt.triageSweep?.retryAt,
    new Date(cleanReceipt.triageSweep?.resetAt).toISOString()
  );
  assert.equal(cleanReceipt.issueCount, 3);
  assert.equal(cleanReceipt.assessed, 1);
  assert.equal(cleanReceipt.deferred, 2);
  assert.equal(cleanReceipt.failed, 0);
  assert.ok(!('backlog' in cleanReceipt));
  assert.equal(clean.cacheExists, false);
  assert.ok(
    clean.stderr.includes('::warning title=Triage catch-up deferred::')
  );
  // Only 3 GraphQL calls: fetchTeamTriageIssues, JOV-7201, JOV-7202 (never JOV-7203 or Backlog).
  assert.equal(clean.calls.length, 3);

  // Earlier real failure + mid-sweep 429 still fails closed (exit 1) and skips Backlog.
  const mixed = runScenario({ failFirstIssue: true });
  assert.equal(mixed.status, 1, mixed.stderr);
  const mixedReceipt = JSON.parse(mixed.stdout);
  assert.equal(mixedReceipt.triageSweep?.status, 'deferred');
  assert.equal(mixedReceipt.failed, 1);
  assert.equal(mixedReceipt.results[0].issue, 'JOV-7201');
  assert.equal(mixedReceipt.results[0].disposition, 'assessment-failed');
  assert.ok(!('backlog' in mixedReceipt));
  assert.equal(mixed.cacheExists, false);
  assert.ok(
    mixed.stderr.includes('::warning title=Triage catch-up deferred::')
  );
  assert.ok(
    mixed.stderr.includes('::error title=Triage assessment failed::JOV-7201')
  );
  assert.equal(mixed.calls.length, 3);
});
