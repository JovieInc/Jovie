import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { LinearClient } from '../../packages/api-client/linear.ts';
import { type Decision, emptyState } from './captain-watchdog.mts';
import {
  act,
  type CapyThread,
  capyClient,
  charterOf,
  due,
  type Effects,
  gather,
  rollupText,
  toCaptain,
} from './captain-watchdog-run.mts';

const replay = JSON.parse(
  readFileSync(
    new URL('./captain-watchdog.replay.json', import.meta.url),
    'utf8'
  )
) as {
  runs: {
    at: string;
    captains: number;
    decisions: {
      captain: string;
      thread: string;
      outcome: string;
      action: string;
      reason: string;
      recheck: string | null;
      llm: string;
    }[];
  }[];
};

const thread = (over: Partial<CapyThread> = {}): CapyThread => ({
  status: 'idle',
  archived: false,
  lastModelId: 'openai/gpt-6.2-sol',
  queuedAt: null,
  updatedAt: '2026-12-18T10:00:00.000Z',
  ...over,
});
const none = { open: 0, next: null, movedAt: null };

function recorder(statuses: Record<string, string> = {}) {
  const calls: string[] = [];
  const effects: Effects = {
    send: async (t, _text, key) => void calls.push(`send ${t} ${key}`),
    status: async t => statuses[t] ?? 'idle',
    incident: async title => {
      calls.push(`incident ${title}`);
      return 'JOV-1';
    },
    comment: async (issue, body) =>
      void calls.push(`comment ${issue} ${body.split('\n')[0]}`),
  };
  return { calls, effects };
}

const asDecision = (
  d: (typeof replay.runs)[number]['decisions'][number]
): Decision => ({
  captain: d.captain,
  thread: d.thread,
  charter: null,
  outcome: d.outcome as Decision['outcome'],
  kind: 'idle_with_work',
  action: d.action as Decision['action'],
  reason: d.reason,
  message:
    d.action === 'steer' || d.action === 'retry' ? 'Watchdog steer' : null,
  line: '',
});

test('replay: every LLM-run watchdog action from Dec 18 is reproduced by code, and nothing more', async () => {
  let sends = 0;
  let skips = 0;
  let alerts = 0;
  for (const run of replay.runs) {
    const statuses = Object.fromEntries(
      run.decisions
        .filter(d => d.recheck)
        .map(d => [d.thread, d.recheck as string])
    );
    const { calls, effects } = recorder(statuses);
    const done = await act(
      run.decisions.map(asDecision),
      { now: run.at, breakerTripped: false, rollup: null, models: {} },
      effects
    );
    for (const d of run.decisions) {
      const sent = calls.some(c => c.startsWith(`send ${d.thread} `));
      const filed = calls.some(c => c.includes(`(${d.thread}) not recovering`));
      const skipped = done.some(
        l => l.startsWith(`${d.thread}: `) && l.includes('skipped')
      );
      assert.equal(sent, d.llm === 'sent', `${run.at} ${d.thread} send`);
      assert.equal(filed, d.llm === 'filed', `${run.at} ${d.thread} alert`);
      assert.equal(skipped, d.llm === 'skipped', `${run.at} ${d.thread} skip`);
      sends += Number(sent);
      skips += Number(skipped);
      alerts += Number(filed);
    }
  }
  assert.equal(replay.runs.length, 15);
  assert.ok(replay.runs.every(r => r.captains === 10));
  assert.deepEqual({ sends, skips, alerts }, { sends: 5, skips: 1, alerts: 1 });
});

test('a retry or steer is only sent while the thread is still failed or idle, with a dedupe key', async () => {
  const steer = asDecision({
    captain: 'Links',
    thread: 'JOVI-305',
    outcome: 'steered',
    action: 'steer',
    reason: '',
    recheck: null,
    llm: '',
  });
  const retry = {
    ...steer,
    action: 'retry' as const,
    outcome: 'fixed' as const,
  };
  const { calls, effects } = recorder({ 'JOVI-305': 'failed' });
  const done = await act(
    [steer, retry],
    {
      now: '2026-12-18T10:00:00.000Z',
      breakerTripped: false,
      rollup: null,
      models: {},
    },
    effects
  );
  assert.deepEqual(done, [
    'JOVI-305: steer skipped, status changed to failed',
    'JOVI-305: retry sent',
  ]);
  assert.deepEqual(calls, [
    'send JOVI-305 watchdog-JOVI-305-2026-12-18T10:00:00.000Z',
  ]);
});

test('breaker and roll-up file one incident and one comment', async () => {
  const { calls, effects } = recorder();
  await act(
    [],
    {
      now: '2026-12-18T10:00:00.000Z',
      breakerTripped: true,
      rollup: 'Captain watchdog daily roll-up for x',
      models: {},
    },
    effects
  );
  assert.deepEqual(calls, [
    'incident Captain watchdog: retry breaker tripped',
    'comment JOV-17329 Captain watchdog daily roll-up for x',
  ]);
});

test('roll-up counts the previous Los Angeles day per captain', () => {
  const rows = [
    {
      at: '2026-12-18T07:00:00.000Z',
      captain: 'Links',
      thread: 'JOVI-305',
      outcome: 'ok',
      action: 'none',
    },
    {
      at: '2026-12-18T06:00:00.000Z',
      captain: 'Links',
      thread: 'JOVI-305',
      outcome: 'steered',
      action: 'steer',
    },
    {
      at: '2026-12-17T07:00:00.000Z',
      captain: 'Links',
      thread: 'JOVI-305',
      outcome: 'alerted',
      action: 'alert',
    },
  ];
  const text = rollupText(rows, '2026-12-17') ?? '';
  assert.match(text, /^Captain watchdog daily roll-up for 2026-12-17/);
  assert.match(
    text,
    /Links \(JOVI-305\): ok 1, stalled 0, fixed 0, steered 1, alerted 0/
  );
  assert.match(text, /2 run\(s\)/);
  assert.equal(rollupText(rows, '2026-12-01'), null);
});

test('public thread fields map onto the snapshot without inventing failure text', () => {
  assert.equal(
    toCaptain({ name: 'L', thread: 'T', charter: null }, null, null, none)
      .status,
    'missing'
  );
  assert.equal(
    toCaptain(
      { name: 'L', thread: 'T', charter: null },
      thread({ archived: true }),
      null,
      none
    ).status,
    'archived'
  );
  const failed = toCaptain(
    { name: 'L', thread: 'T', charter: null },
    thread({ status: 'failed', needsYou: true, queuedAt: 'x' }),
    '2026-12-18T09:00:00.000Z',
    { open: 2, next: 'JOV-2 Next', movedAt: '2026-12-18T09:30:00.000Z' }
  );
  assert.equal(
    failed.failure,
    null,
    'the public API has no failure text, so failures alert instead of retrying'
  );
  assert.equal(failed.openAsks, 1);
  assert.equal(failed.needsYou, true);
  assert.equal(failed.queued, true);
  assert.equal(failed.lastMovementAt, '2026-12-18T09:30:00.000Z');
});

test('blue-note steer sends while a thread is waiting', async () => {
  const steer: Decision = {
    captain: 'Worker',
    thread: 'JOVI-9',
    charter: null,
    outcome: 'steered',
    kind: 'blue_routine',
    action: 'steer',
    reason: 'routine',
    message: 'Capy blue-note steer',
    line: '',
  };
  const { calls, effects } = recorder({ 'JOVI-9': 'waiting' });
  const done = await act(
    [steer],
    {
      now: '2026-12-18T10:00:00.000Z',
      breakerTripped: false,
      rollup: null,
      models: {},
    },
    effects
  );
  assert.deepEqual(done, ['JOVI-9: steer sent']);
  assert.equal(calls.length, 1);
});

test('factory_failure action delegates to the effect seam', async () => {
  const emitted: string[] = [];
  const decision: Decision = {
    captain: 'Worker',
    thread: 'JOVI-9',
    charter: null,
    outcome: 'waiting_on_tim',
    kind: 'blue_tim_stop',
    action: 'factory_failure',
    reason: 'paid credits',
    message: null,
    factoryFailure: {
      fingerprint: 'ovie-factory-blue-JOVI-9-credits',
      detail: 'detail',
      needsTim: true,
      severity: 'P0',
    },
    line: '',
  };
  const state = emptyState();
  state.captains[decision.thread] = {
    key: 'blue:stop:credits',
    runs: 1,
    tries: 0,
    lastTryAt: null,
    alerted: false,
  };
  const done = await act(
    [decision],
    {
      now: '2026-12-18T10:00:00.000Z',
      breakerTripped: false,
      rollup: null,
      models: {},
    },
    {
      ...recorder().effects,
      factoryFailure: async d => {
        emitted.push(d.factoryFailure?.fingerprint ?? '');
        return { ok: true, action: 'updated', id: 'mock-issue' };
      },
    },
    state
  );
  assert.deepEqual(done, ['JOVI-9: factory_failure emitted']);
  assert.deepEqual(emitted, ['ovie-factory-blue-JOVI-9-credits']);
  assert.equal(state.captains[decision.thread].alerted, true);
});

test('capy client reads threads, newest assistant message and sends queued messages', async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    if (url.endsWith('/threads/GONE'))
      return new Response('{}', { status: 404 });
    if (url.includes('/messages'))
      return Response.json({
        items: [
          { source: 'assistant', createdAt: '2026-12-18T09:00:00Z' },
          { source: 'user', createdAt: '2026-12-18T10:00:00Z' },
          { source: 'assistant', createdAt: '2026-12-18T08:00:00Z' },
        ],
      });
    if (url.endsWith('/message')) return Response.json({ ok: true });
    return Response.json(thread());
  }) as typeof fetch;
  const capy = capyClient('k', fake, 'https://capy.test');
  assert.equal(await capy.thread('GONE'), null);
  assert.equal((await capy.thread('JOVI-1'))?.status, 'idle');
  assert.equal(await capy.lastAssistantAt('JOVI-1'), '2026-12-18T09:00:00Z');
  await capy.send('JOVI-1', 'hi', 'x'.repeat(80));
  const body = JSON.parse(String(seen.at(-1)?.init.body));
  assert.deepEqual(body, {
    text: 'hi',
    delivery: 'queue',
    clientKey: 'x'.repeat(64),
  });
  assert.equal(
    (seen[0].init.headers as Record<string, string>).authorization,
    'Bearer k'
  );
  const broken = capyClient(
    'k',
    (async () => new Response('', { status: 500 })) as unknown as typeof fetch
  );
  await assert.rejects(broken.thread('JOVI-1'), /500/);
});

test('charter work: open related lanes by priority, skipping other charters and watchdog comments', async () => {
  const issue = (identifier: string, priority: number, type = 'started') => ({
    identifier,
    title: `t ${identifier}`,
    priority,
    state: { type },
  });
  const client = {
    graphql: async () => ({
      issue: {
        ...issue('JOV-C', 2),
        relations: {
          nodes: [
            { type: 'related', relatedIssue: issue('JOV-A', 3) },
            { type: 'related', relatedIssue: issue('JOV-OTHER', 1) },
            { type: 'blocks', relatedIssue: issue('JOV-X', 1) },
          ],
        },
        inverseRelations: {
          nodes: [
            { type: 'related', issue: issue('JOV-B', 1) },
            { type: 'related', issue: issue('JOV-D', 1, 'completed') },
          ],
        },
        comments: {
          nodes: [
            {
              body: 'Captain watchdog daily roll-up',
              createdAt: '2026-12-18T12:00:00Z',
            },
            { body: 'progress', createdAt: '2026-12-18T11:00:00Z' },
          ],
        },
      },
    }),
  } as unknown as LinearClient;
  const c = await charterOf(client, 'JOV-C', new Set(['JOV-OTHER']));
  assert.deepEqual(c, {
    open: 2,
    next: 'JOV-B t JOV-B',
    movedAt: '2026-12-18T11:00:00Z',
  });
  assert.deepEqual(await charterOf(client, null, new Set()), {
    open: 0,
    next: null,
    movedAt: null,
  });
});

test('charterOf skips an issue another captain has claimed', async () => {
  const issue = (id: string, priority: number) => ({
    identifier: id,
    title: `t ${id}`,
    priority,
    state: { type: 'started' },
  });
  const claimed = (id: string, claim: string) => ({
    ...issue(id, 1),
    comments: { nodes: [{ body: `captain=${claim}\n\nrouting note` }] },
  });
  const client = {
    graphql: async () => ({
      issue: {
        ...issue('JOV-C', 3),
        relations: {
          nodes: [
            { type: 'related', relatedIssue: claimed('JOV-P', 'Presence') },
            { type: 'related', relatedIssue: claimed('JOV-M', 'Profiles') },
            { type: 'related', relatedIssue: issue('JOV-U', 2) },
          ],
        },
        inverseRelations: { nodes: [] },
        comments: { nodes: [] },
      },
    }),
  } as unknown as LinearClient;
  const c = await charterOf(client, 'JOV-C', new Set(), 'Profiles');
  assert.equal(c.open, 2);
  assert.equal(c.next, 'JOV-M t JOV-M');
});

test('gather skips message reads for missing threads', async () => {
  const reads: string[] = [];
  const capy = {
    thread: async (id: string) => (id === 'GONE' ? null : thread()),
    lastAssistantAt: async (id: string) => {
      reads.push(id);
      return null;
    },
    lastAskText: async () => null,
    send: async () => {},
  };
  const snap = await gather(
    [
      { name: 'A', thread: 'GONE', charter: null },
      { name: 'B', thread: 'JOVI-1', charter: null },
    ],
    capy,
    {} as LinearClient,
    '2026-12-18T10:00:00.000Z'
  );
  assert.deepEqual(
    snap.captains.map(c => c.status),
    ['missing', 'idle']
  );
  assert.deepEqual(reads, ['JOVI-1']);
});

test('the heartbeat clock wakes it every 10 minutes, but it acts at most once an hour', () => {
  assert.equal(due(null, '2026-12-18T10:00:00.000Z'), true);
  assert.equal(
    due('2026-12-18T09:10:00.000Z', '2026-12-18T10:00:00.000Z'),
    false
  );
  assert.equal(
    due('2026-12-18T09:05:00.000Z', '2026-12-18T10:00:00.000Z'),
    true
  );
  assert.equal(
    due('2026-12-18T09:59:00.000Z', '2026-12-18T10:00:00.000Z', true),
    true
  );
});
