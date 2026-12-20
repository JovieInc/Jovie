import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { LinearClient } from '../../packages/api-client/linear.ts';
import {
  actions,
  type BreakerEvent,
  deployContains,
  ESCALATE_MS,
  gate,
  metrics,
  QUIET_MS,
  readLedger,
  record,
  reduce,
  validate,
} from './circuit-breaker.mts';
import { fileOrComment, issueIdFromKey } from './linear-incident.mts';

const T0 = Date.parse('2026-12-11T10:00:00.000Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();
const failure = (minutes: number, surface = 'billing-sync'): BreakerEvent => ({
  type: 'failure',
  surface,
  at: at(minutes),
  source: 'sentry_spike',
  env: 'staging',
  fingerprint: 'JOVIE-WEB-11B',
  reason: 'Stripe sync reports billing unavailable',
});

test('first failure opens the surface and asks for exactly one repair', () => {
  const surfaces = reduce([failure(0), failure(1), failure(2)]);
  assert.equal(surfaces['billing-sync'].phase, 'open');
  assert.equal(surfaces['billing-sync'].opens, 1);
  const out = actions(surfaces, at(3));
  assert.deepEqual(
    out.map(a => a.kind),
    ['file_repair']
  );
  const filed = reduce([
    failure(0),
    {
      type: 'repair_filed',
      surface: 'billing-sync',
      at: at(1),
      issue: 'JOV-1',
    },
    failure(2),
  ]);
  assert.deepEqual(actions(filed, at(3)), []);
});

test('a failure on one surface never gates another', () => {
  const surfaces = reduce([failure(0)]);
  assert.equal(gate(surfaces, 'billing-sync').allowed, false);
  assert.equal(gate(surfaces, 'signup').allowed, true);
});

test('closes only after merge, deploy to the tripped env, and a quiet passing probe', () => {
  const base: BreakerEvent[] = [
    failure(0),
    {
      type: 'repair_filed',
      surface: 'billing-sync',
      at: at(1),
      issue: 'JOV-1',
    },
    {
      type: 'repair_merged',
      surface: 'billing-sync',
      at: at(60),
      pr: 'JovieInc/Jovie#1',
      sha: 'abc',
    },
  ];
  let s = reduce(base);
  assert.equal(s['billing-sync'].phase, 'half_open');
  assert.equal(
    gate(s, 'billing-sync', true).allowed,
    false,
    'probe waits for deploy'
  );
  s = reduce([
    ...base,
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(70),
      env: 'production',
      sha: 'abc',
    },
  ]);
  assert.equal(s['billing-sync'].deployedAt, null, 'wrong environment');
  s = reduce([
    ...base,
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(70),
      env: 'staging',
      sha: 'other',
    },
  ]);
  assert.equal(s['billing-sync'].deployedAt, null, 'wrong sha');
  const deployed: BreakerEvent[] = [
    ...base,
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(70),
      env: 'staging',
      sha: 'abc',
    },
  ];
  s = reduce(deployed);
  assert.equal(
    gate(s, 'billing-sync').allowed,
    false,
    'ordinary runs still held'
  );
  assert.equal(
    gate(s, 'billing-sync', true).allowed,
    true,
    'one probe allowed'
  );
  s = reduce([
    ...deployed,
    {
      type: 'probe',
      surface: 'billing-sync',
      at: at(75),
      env: 'staging',
      ok: true,
    },
  ]);
  assert.equal(s['billing-sync'].phase, 'closed');
  assert.equal(s['billing-sync'].closedDurationsMs[0], 75 * 60_000);
  assert.equal(gate(s, 'billing-sync').allowed, true);
});

test('a probe inside the quiet window does not close the breaker', () => {
  const s = reduce([
    failure(0),
    {
      type: 'repair_merged',
      surface: 'billing-sync',
      at: at(10),
      pr: 'p',
      sha: 'abc',
    },
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(11),
      env: 'staging',
      sha: 'abc',
    },
    {
      type: 'probe',
      surface: 'billing-sync',
      at: at(QUIET_MS / 60_000 - 1),
      env: 'staging',
      ok: true,
    },
  ]);
  assert.equal(s['billing-sync'].phase, 'half_open');
});

test('a failed probe or a new failure reopens without filing a second repair', () => {
  for (const relapse of [
    {
      type: 'probe',
      surface: 'billing-sync',
      at: at(80),
      env: 'staging',
      ok: false,
    } as BreakerEvent,
    failure(80),
  ]) {
    const s = reduce([
      failure(0),
      {
        type: 'repair_filed',
        surface: 'billing-sync',
        at: at(1),
        issue: 'JOV-1',
      },
      {
        type: 'repair_merged',
        surface: 'billing-sync',
        at: at(60),
        pr: 'p',
        sha: 'abc',
      },
      {
        type: 'deployed',
        surface: 'billing-sync',
        at: at(70),
        env: 'staging',
        sha: 'abc',
      },
      relapse,
    ]);
    assert.equal(s['billing-sync'].phase, 'open');
    assert.equal(s['billing-sync'].issue, 'JOV-1');
    assert.equal(s['billing-sync'].opens, 1);
    assert.deepEqual(actions(s, at(81)), []);
  }
});

test('escalates once when open past the limit', () => {
  const events: BreakerEvent[] = [
    failure(0),
    {
      type: 'repair_filed',
      surface: 'billing-sync',
      at: at(1),
      issue: 'JOV-1',
    },
  ];
  const late = new Date(T0 + ESCALATE_MS).toISOString();
  assert.deepEqual(
    actions(reduce(events), late).map(a => a.kind),
    ['escalate']
  );
  events.push({ type: 'escalated', surface: 'billing-sync', at: late });
  assert.deepEqual(actions(reduce(events), late), []);
});

test('rejects malformed events', () => {
  assert.throws(() =>
    validate({
      type: 'failure',
      surface: 'Bad Surface',
      at: at(0),
    } as BreakerEvent)
  );
  assert.throws(() =>
    validate({
      type: 'probe',
      surface: 'x',
      at: at(0),
      env: 'staging',
    } as unknown as BreakerEvent)
  );
  assert.throws(() =>
    validate({
      type: 'nope',
      surface: 'x',
      at: at(0),
    } as unknown as BreakerEvent)
  );
});

test('ledger round-trips and skips torn or foreign rows', () => {
  const path = join(
    mkdtempSync(join(tmpdir(), 'breaker-')),
    'runs',
    'circuit-breaker.jsonl'
  );
  record(path, failure(0));
  appendFileSync(
    path,
    '{"schema": "jovie-circuit-br\n{"schema":"other/v1","event":{}}\n'
  );
  record(path, {
    type: 'run_blocked',
    surface: 'billing-sync',
    at: at(1),
    runner: 'golden-path',
  });
  assert.equal(readLedger(path).length, 2);
});

// Replay eval (JOV-16646 item 7), modeled on JOV-14719: one billing-sync fault, then an internal
// run against the flow every 5 minutes for 12 hours. The planted fix merges at hour 6 and deploys
// at hour 7. With the breaker, every run between trip and close is skipped and exactly one repair
// is filed. Without it (gate removed), every run hits the fault; the eval must tell them apart.
function replay(useBreaker: boolean) {
  const events: BreakerEvent[] = [failure(0)];
  let hits = 0;
  let repairs = 0;
  for (let m = 5; m <= 12 * 60; m += 5) {
    if (m === 6 * 60)
      events.push({
        type: 'repair_merged',
        surface: 'billing-sync',
        at: at(m),
        pr: 'fix',
        sha: 'f1',
      });
    if (m === 7 * 60)
      events.push({
        type: 'deployed',
        surface: 'billing-sync',
        at: at(m),
        env: 'staging',
        sha: 'f1',
      });
    const surfaces = reduce(events);
    for (const a of actions(surfaces, at(m)))
      if (a.kind === 'file_repair') {
        repairs++;
        events.push({
          type: 'repair_filed',
          surface: 'billing-sync',
          at: at(m),
          issue: 'JOV-R',
        });
      }
    const fixed = m >= 7 * 60;
    const phase = surfaces['billing-sync'].phase;
    if (
      useBreaker &&
      phase === 'half_open' &&
      gate(surfaces, 'billing-sync', true).allowed
    ) {
      events.push({
        type: 'probe',
        surface: 'billing-sync',
        at: at(m),
        env: 'staging',
        ok: fixed,
      });
      continue;
    }
    if (useBreaker && !gate(surfaces, 'billing-sync').allowed) {
      events.push({
        type: 'run_blocked',
        surface: 'billing-sync',
        at: at(m),
        runner: 'agent',
      });
      continue;
    }
    if (!fixed) {
      hits++;
      events.push(failure(m));
    }
  }
  return { hits, repairs, surfaces: reduce(events) };
}

test('replay eval: breaker stops internal runs against a failing flow and closes after the fix', () => {
  const on = replay(true);
  const off = replay(false);
  assert.equal(on.hits, 0);
  assert.equal(on.repairs, 1);
  assert.equal(on.surfaces['billing-sync'].phase, 'closed');
  assert.ok(metrics(on.surfaces).internal_runs_avoided > 0);
  assert.equal(
    off.hits,
    7 * 12 - 1,
    'without the gate every pre-fix run hits the fault'
  );
  assert.ok(off.hits > on.hits);
});

// Formal model scripts/formal/models/circuit-breaker.tla.ts: the protocol fixes below.
const merged = (minutes: number, sha = 'abc'): BreakerEvent => ({
  type: 'repair_merged',
  surface: 'billing-sync',
  at: at(minutes),
  pr: 'JovieInc/Jovie#1',
  sha,
});

test('a deploy of a later main commit that contains the repair resumes the flow', () => {
  const later: BreakerEvent = {
    type: 'deployed',
    surface: 'billing-sync',
    at: at(70),
    env: 'staging',
    sha: 'later-main-head',
    includes: ['abc'],
  };
  const s = reduce([failure(0), merged(60), later]);
  assert.equal(s['billing-sync'].deployedAt, at(70));
  assert.equal(gate(s, 'billing-sync', true).allowed, true);
});

test('deployContains fills includes from an ancestry check, keeping the reducer pure', () => {
  const surfaces = reduce([failure(0), merged(60)]);
  const event: BreakerEvent = {
    type: 'deployed',
    surface: 'billing-sync',
    at: at(70),
    env: 'staging',
    sha: 'later-main-head',
  };
  const asked: string[] = [];
  const enriched = deployContains(surfaces, event, (ancestor, descendant) => {
    asked.push(`${ancestor}..${descendant}`);
    return ancestor === 'abc' && descendant === 'later-main-head';
  });
  assert.deepEqual(asked, ['abc..later-main-head']);
  assert.deepEqual((enriched as { includes?: string[] }).includes, ['abc']);
  const unrelated = deployContains(surfaces, event, () => false);
  assert.equal((unrelated as { includes?: string[] }).includes, undefined);
});

test('ledger order, not each host clock, orders the protocol', () => {
  // The deploy host's clock runs two minutes behind the merge host's.
  const skewed: BreakerEvent = {
    type: 'deployed',
    surface: 'billing-sync',
    at: at(58),
    env: 'staging',
    sha: 'abc',
  };
  const s = reduce([failure(0), merged(60), skewed]);
  assert.equal(s['billing-sync'].deployedAt, at(58));
});

test('a late failure never moves the quiet window backwards', () => {
  const s = reduce([failure(0), merged(60), failure(50)]);
  assert.equal(s['billing-sync'].lastFailureAt, at(50));
  const t = reduce([failure(0), failure(30), failure(10)]);
  assert.equal(t['billing-sync'].lastFailureAt, at(30));
});

test('an event written after a torn row is never lost', () => {
  const path = join(
    mkdtempSync(join(tmpdir(), 'breaker-')),
    'runs',
    'circuit-breaker.jsonl'
  );
  record(path, failure(0, 'signup'));
  // A writer died mid-line: no trailing newline.
  appendFileSync(path, '{"schema":"jovie-circuit-breaker/v1","event":{"ty');
  record(path, failure(1));
  const events = readLedger(path);
  assert.deepEqual(
    events.map(e => e.surface),
    ['signup', 'billing-sync']
  );
  assert.equal(reduce(events)['billing-sync'].phase, 'open');
});

test('each repair or escalation carries one idempotency key per trip', () => {
  const surfaces = reduce([failure(0)]);
  const [repair] = actions(surfaces, at(1));
  assert.equal(
    repair.idempotencyKey,
    `circuit-breaker:billing-sync:${at(0)}:file_repair`
  );
  // A second act run on the same ledger asks for the same key.
  assert.equal(
    actions(reduce([failure(0)]), at(2))[0].idempotencyKey,
    repair.idempotencyKey
  );
  // A later trip is a new incident.
  const reopened = reduce([
    failure(0),
    merged(60),
    {
      type: 'deployed',
      surface: 'billing-sync',
      at: at(61),
      env: 'staging',
      sha: 'abc',
    },
    {
      type: 'probe',
      surface: 'billing-sync',
      at: at(80),
      env: 'staging',
      ok: true,
    },
    failure(90),
  ]);
  assert.notEqual(
    actions(reopened, at(91))[0].idempotencyKey,
    repair.idempotencyKey
  );
});

// The breaker's repair and escalation filings (linear-incident.mts): one
// idempotency key per trip files exactly one Linear issue.
/** A fake Linear: issue ids are unique, like the real IssueCreateInput.id. */
function fakeLinear() {
  const issues = new Map<
    string,
    { id: string; identifier: string; title: string }
  >();
  const writes: string[] = [];
  let searchGate: Promise<void> = Promise.resolve();
  let n = 0;
  const graphql = async (
    query: string,
    variables: Record<string, unknown> = {}
  ) => {
    if (query.includes('query Find')) {
      await searchGate;
      const hit = [...issues.values()].find(i => i.title === variables.title);
      return {
        issues: { nodes: hit ? [hit] : [] },
        teams: { nodes: [{ id: 'team' }] },
      };
    }
    if (query.includes('query ById')) {
      const hit = issues.get(String(variables.id));
      return { issue: hit ? { identifier: hit.identifier } : null };
    }
    if (query.includes('mutation Create')) {
      const input = variables.input as { id?: string; title: string };
      const id = input.id ?? `generated-${++n}`;
      if (issues.has(id)) throw new Error('Entity already exists');
      const issue = {
        id,
        identifier: `JOV-${100 + issues.size}`,
        title: input.title,
      };
      issues.set(id, issue);
      writes.push(`create ${issue.identifier}`);
      return { created: { success: true, issue } };
    }
    if (query.includes('mutation Comment')) {
      writes.push('comment');
      return { comment: { success: true } };
    }
    return { issueRelationCreate: { success: true } };
  };
  return {
    client: { graphql } as unknown as LinearClient,
    issues,
    writes,
    holdSearches(until: Promise<void>) {
      searchGate = until;
    },
  };
}

test('two concurrent act runs with one idempotency key file exactly one issue', async () => {
  const linear = fakeLinear();
  let open!: () => void;
  // Both runs search before either creates: the search-then-create race.
  linear.holdSearches(new Promise<void>(resolve => (open = resolve)));
  const input = {
    title: 'Circuit breaker: repair billing-sync (JOVIE-WEB-11B)',
    body: 'Surface: billing-sync',
    idempotencyKey:
      'circuit-breaker:billing-sync:2026-12-11T10:00:00.000Z:file_repair',
  };
  const runs = Promise.all([
    fileOrComment(linear.client, input),
    fileOrComment(linear.client, input),
  ]);
  open();
  const [a, b] = await runs;
  assert.equal(linear.issues.size, 1);
  assert.equal(a.identifier, b.identifier);
  assert.deepEqual([a.created, b.created].sort(), [false, true]);
});

test('the key maps to a stable v4-format issue id', () => {
  const id = issueIdFromKey('circuit-breaker:billing-sync:x:file_repair');
  assert.match(
    id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  );
  assert.equal(
    id,
    issueIdFromKey('circuit-breaker:billing-sync:x:file_repair')
  );
  assert.notEqual(
    id,
    issueIdFromKey('circuit-breaker:billing-sync:y:file_repair')
  );
});

test('a create rejected for another reason still fails loudly', async () => {
  const linear = fakeLinear();
  const failing = {
    graphql: async (query: string, variables?: Record<string, unknown>) => {
      if (query.includes('mutation Create')) throw new Error('Linear is down');
      return (
        linear.client.graphql as (
          q: string,
          v?: Record<string, unknown>
        ) => Promise<unknown>
      )(query, variables);
    },
  } as unknown as LinearClient;
  await assert.rejects(
    fileOrComment(failing, { title: 't', body: 'b', idempotencyKey: 'k' }),
    /Linear is down/
  );
});
