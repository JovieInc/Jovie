import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSimulation,
  guardDeployment,
  type Simulation,
} from './relay.mts';

const plan = { mode: 'offline-simulation' };
const slot = 900_000;
function fixture(overrides: Partial<Simulation> = {}) {
  let now = slot;
  let id = 100;
  const signed: Parameters<Simulation['signer']>[0][] = [];
  const posts: Parameters<Simulation['transport']>[0][] = [];
  const sim = createSimulation(
    {
      now: () => now,
      signer: async scope => {
        signed.push(scope);
        return { ...scope, expiresAt: now + 3600000 };
      },
      transport: async request => {
        posts.push(request);
        return { status: 200, runId: ++id };
      },
      ...overrides,
    },
    plan
  );
  return {
    sim,
    relay: sim.connect(sim.binding),
    posts,
    signed,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test('deployment is off by default and the only opt-in is a closed offline plan', () => {
  for (const input of [
    undefined,
    null,
    {},
    true,
    { mode: 'production' },
    { ...plan, cron: true },
    { ...plan, route: '/' },
    { ...plan, secret: 'fixture' },
    Object.create(plan),
  ]) {
    assert.throws(() => guardDeployment(input), /Deployment denied/);
  }
  assert.throws(() => createSimulation({} as Simulation), /Deployment denied/);
  assert.doesNotThrow(() => guardDeployment(plan));
});

test('only a private binding capability connects and neither method accepts input', async () => {
  const { sim, relay, signed, posts } = fixture();
  for (const caller of [
    null,
    undefined,
    {},
    'jovie-cron-hub',
    fixture().sim.binding,
  ])
    assert.throws(() => sim.connect(caller), /Unauthorized/);
  assert.deepEqual(Reflect.ownKeys(relay), ['dispatch', 'watch']);
  assert.equal(Object.getPrototypeOf(relay), null);
  assert.ok(Object.isFrozen(relay));
  for (const arg of [
    undefined,
    null,
    {},
    'main',
    { ref: 'other' },
    { mode: 'force-failure' },
    { inputs: {} },
    { repository: 'other' },
    { path: 'other' },
    { method: 'DELETE' },
    { headers: {} },
    { url: 'https://example.invalid' },
  ]) {
    await assert.rejects(relay.dispatch(arg), /denied/);
    await assert.rejects(relay.watch(arg), /denied/);
  }
  assert.equal(signed.length + posts.length + sim.receipts().length, 0);
});

test('only two fixed POST requests and repository-scoped mock grants', async () => {
  const { relay, posts, signed } = fixture();
  await relay.dispatch();
  await relay.watch();
  assert.deepEqual(posts, [
    {
      method: 'POST',
      path: '/repos/JovieInc/Jovie/actions/workflows/ovie-dispatch.yml/dispatches',
      body: '{"ref":"main","inputs":{"mode":"live"}}',
      redirect: 'error',
    },
    {
      method: 'POST',
      path: '/repos/JovieInc/Jovie/actions/workflows/ovie-watch.yml/dispatches',
      body: '{"ref":"main"}',
      redirect: 'error',
    },
  ]);
  assert.deepEqual(
    signed,
    Array(2).fill({ repository: 'JovieInc/Jovie', actions: 'write' })
  );
});

test('bad signer scope, expired grants and excessive lifetimes never reach transport', async () => {
  for (const bad of [
    { repository: 'other' },
    { actions: 'read' },
    { expiresAt: slot },
    { expiresAt: slot + 3600001 },
    { expiresAt: NaN },
    { contents: 'write' },
  ]) {
    const { relay, posts, sim } = fixture({
      signer: async scope =>
        ({ ...scope, expiresAt: slot + 1, ...bad }) as Awaited<
          ReturnType<Simulation['signer']>
        >,
    });
    await relay.dispatch();
    assert.equal(posts.length, 0);
    assert.equal(sim.receipts().at(-1)?.phase, 'rejected');
  }
});

test('all three sources race on the same operation and slot, in every order', async () => {
  for (const order of ['hgs', 'hsg', 'ghs', 'gsh', 'shg', 'sgh']) {
    const { relay, sim, posts, advance } = fixture();
    const start = (source: string) =>
      source === 'h'
        ? relay.dispatch()
        : sim.backstop(
            source === 'g' ? 'gem' : 'github-schedule',
            'dispatch',
            source === 'g' ? 1 : 2
          );
    const results = await Promise.all([...order.repeat(12)].map(start));
    assert.equal(results.filter(r => r === 'duplicate').length, 35);
    assert.equal(posts.length, order.startsWith('h') ? 1 : 0);
    const winner = sim.receipts().at(-1);
    assert.ok(winner?.runId);
    assert.notEqual(sim.start(winner.runId), 'denied');
    assert.equal(sim.start(winner.runId), 'denied');
    assert.equal(sim.finish(winner.runId, 'succeeded').phase, 'succeeded');
    assert.equal(await relay.dispatch(), 'duplicate');
    assert.notEqual(await relay.watch(), 'duplicate');
    advance(slot - 1);
    assert.equal(sim.backstop('gem', 'dispatch', 3), 'duplicate');
    advance(1);
    assert.notEqual(
      sim.backstop('github-schedule', 'dispatch', 4),
      'duplicate'
    );
    assert.equal(await relay.dispatch(), 'duplicate');
    assert.equal(sim.backstop('gem', 'watch', winner.runId), 'duplicate');
  }
});

test('retry only after definite rejection; no raw signer error leaks', async () => {
  let signs = 0;
  let attempts = 0;
  const { relay, sim } = fixture({
    signer: async scope => {
      if (++signs === 1) throw new Error('sensitive signer failure');
      return { ...scope, expiresAt: slot + 100 };
    },
    transport: async () =>
      ++attempts === 1 ? { status: 403 } : { status: 200, runId: 9 },
  });
  await relay.dispatch();
  await relay.dispatch();
  await Promise.all([relay.dispatch(), relay.dispatch()]);
  assert.equal(attempts, 2);
  assert.equal(signs, 3);
  assert.deepEqual(
    sim.receipts().map(r => r.phase),
    ['reserved', 'rejected', 'reserved', 'rejected', 'reserved', 'accepted']
  );
  assert.doesNotMatch(JSON.stringify(sim.receipts()), /sensitive/);
  assert.throws(() => sim.finish(9, 'succeeded'), /Unmatched/);
  sim.start(9);
  assert.equal(sim.finish(9, 'failed').phase, 'failed');
  assert.equal(sim.backstop('gem', 'dispatch', 12), 'duplicate');
});

test('ambiguous delivery and ID-less acceptance require correlation, not another POST', async () => {
  for (const status of [0, 200, 204, 302, 429, 503]) {
    const { sim, relay } = fixture({
      transport: async () => {
        if (!status) throw new Error('lost response');
        return { status };
      },
    });
    const receipt = await relay.watch();
    if (receipt === 'duplicate') assert.fail();
    assert.equal(receipt.phase, status === 204 ? 'accepted' : 'unknown');
    assert.equal(await relay.watch(), 'duplicate');
    assert.equal(sim.backstop('github-schedule', 'watch', 14), 'duplicate');
    assert.equal(sim.start(14), 'denied');
    const match = {
      key: receipt.key,
      attempt: receipt.attempt,
      ref: 'main',
      runId: 99,
    };
    for (const evidence of [
      [],
      [match, { ...match, runId: 14 }],
      [{ ...match, runId: -1 }],
      [{ ...match, attempt: 2 }],
      [{ ...match, ref: 'other' }],
      [{ ...match, key: 'other' }],
    ]) {
      assert.throws(() => sim.reconcile(receipt, evidence), /Invalid/);
    }
    sim.reconcile(receipt, [match]);
    assert.throws(() => sim.reconcile(receipt, [match]), /Stale/);
    sim.start(99);
    assert.equal(sim.finish(99, 'succeeded').phase, 'succeeded');
    assert.throws(() => sim.finish(99, 'failed'), /Unmatched/);
  }
});

test('a retry storm is bounded without taking away a backstop seat', async () => {
  const { sim, relay, signed } = fixture({
    transport: async () => ({ status: 422 }),
  });
  for (let index = 0; index < 10; index++) await relay.dispatch();
  assert.equal(signed.length, 3);
  assert.notEqual(sim.backstop('github-schedule', 'dispatch', 17), 'duplicate');
  assert.equal(sim.backstop('gem', 'dispatch', 18), 'duplicate');
});

test('an old signer result cannot send after the next UTC slot opens', async () => {
  const { sim, relay, posts, advance } = fixture();
  const old = relay.dispatch();
  advance(slot);
  await relay.dispatch();
  await old;
  assert.equal(posts.length, 1);
  assert.deepEqual(
    sim.receipts().map(r => r.phase),
    ['reserved', 'reserved', 'blocked', 'accepted']
  );
});

test('rollback stops pending signing, not the backstops or previously accepted work', async () => {
  const { sim, relay, posts } = fixture();
  await relay.watch();
  const pending = relay.dispatch();
  sim.rollback();
  await pending;
  assert.equal(posts.length, 1);
  assert.equal(sim.receipts().at(-1)?.phase, 'blocked');
  assert.throws(() => sim.connect(sim.binding), /Unauthorized/);
  await assert.rejects(relay.dispatch(), /denied/);
  assert.notEqual(sim.backstop('gem', 'dispatch', 8), 'duplicate');
  assert.equal(sim.backstop('github-schedule', 'dispatch', 7), 'duplicate');
  sim.start(101);
  assert.equal(sim.finish(101, 'succeeded').phase, 'succeeded');
});

test('a rollback during transport preserves the accepted run and excludes retries', async () => {
  let markSent!: () => void;
  const sent = new Promise<void>(resolve => {
    markSent = resolve;
  });
  let acknowledge!: () => void;
  const { sim, relay } = fixture({
    transport: () =>
      new Promise(resolve => {
        acknowledge = () => resolve({ status: 200, runId: 55 });
        markSent();
      }),
  });
  const pending = relay.dispatch();
  await sent;
  sim.rollback();
  assert.equal(sim.backstop('github-schedule', 'dispatch', 22), 'duplicate');
  acknowledge();
  await pending;
  sim.start(55);
  assert.equal(sim.finish(55, 'succeeded').phase, 'succeeded');
});
