import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  decodePng,
  encodePng,
  fillRect,
  solidImage,
} from '../invariants/pen-still-diff-lib.mjs';
import { openPins } from './pins.mjs';
import { proposalServer } from './proposal-server.mjs';
import { reviewFrame } from './run.mjs';
import { recordSweepAttempt, sweepTargets } from './sweep-state.mjs';

const name = 'PROPOSAL / Fixture';
test('a new pin wakes an unchanged frame once across sweep restarts', async t => {
  const { dir, store, review } = setup(t);
  await review();
  const tree = { id: 'F', name, d: 1, w: 320, h: 180 };
  const sweep = () =>
    sweepTargets({
      proposals: store,
      list: () => [tree],
      read: () => [tree],
      statePath: join(dir, 'state.json'),
      queuePath: join(dir, 'queue.json'),
    });
  recordSweepAttempt(sweep(), 'F', { verdict: 'pass' });
  assert.deepEqual(sweep().targets, []);
  store.add('F', {
    id: '00000000-0000-4000-8000-000000000002',
    version: store.latest('F').version,
    element: 'action',
    lasting: false,
    statement,
  });
  const next = sweep();
  assert.equal(
    readFileSync(join(dir, 'private/pin-event'), 'utf8'),
    '00000000-0000-4000-8000-000000000002'
  );
  assert.deepEqual(next.targets, ['F']);
  recordSweepAttempt(next, 'F', { verdict: 'needs-fix' });
  assert.deepEqual(sweep().targets, []);
});
const facts = {
  name,
  w: 320,
  h: 180,
  nodes: [
    {
      id: 'action',
      nm: 'Action',
      t: 'rectangle',
      x: 40,
      y: 40,
      w: 120,
      h: 48,
      d: 1,
    },
  ],
};
const statement = '  Always make this action blue.\n';
function render(state) {
  const image = solidImage(320, 180, [12, 12, 12, 255]);
  fillRect(
    image,
    40,
    40,
    120,
    48,
    state === 'blue' ? [40, 80, 240] : [120, 120, 120]
  );
  if (state === 'unrelated') fillRect(image, 220, 100, 24, 24, [240, 240, 240]);
  return encodePng(image);
}

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pin-review-'));
  const store = openPins(dir);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let state = 'initial';
  const tasks = [];
  const decisions = [];
  async function review(change = 'blue', confirm = true) {
    const receiptsDir = mkdtempSync(join(dir, 'run-'));
    const receipt = await reviewFrame(
      'F',
      { receiptsDir, holder: 'fixture', proposals: store },
      {
        getTrees: () => [{ id: 'F', name, state }],
        getFacts: () => structuredClone(facts),
        renderFrame: async (id, path) => {
          const buf = render(state);
          writeFileSync(path, buf);
          return { path, buf, attempt: 0, guard: [], stable: true };
        },
        fix: prompt => {
          tasks.push(prompt);
          state = change;
          return { status: 0, out: '', err: '' };
        },
        panelFor: async ({ brief }) => {
          decisions.push(brief.decisions);
          return {
            complete: true,
            judges: [],
            gates: {
              status: 'evaluated',
              pass: true,
              schema: 'fixture',
              model: 'fixture',
              profile: 'app',
              surface: name,
              advisory: true,
              certified: false,
            },
          };
        },
        verify: async (pin, before, after) =>
          confirm &&
          pin.statement === statement &&
          decodePng(after).data[(40 * 320 + 40) * 4 + 2] === 240,
        record: () => {},
        rename: () => {},
      }
    );
    return { receipt, folder: join(receiptsDir, 'F') };
  }
  return { dir, store, review, tasks, decisions };
}

test('authenticated pin becomes one scoped task and closes with the certified render pair', async t => {
  const { dir, store, review, tasks, decisions } = setup(t);
  const initial = await review();
  assert.equal(initial.receipt.proposal, '/proposal/F');
  const origin = 'https://review.example';
  const server = proposalServer(store, { origin, login: 'reviewer' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const { port } = address;
  const pin = {
    id: '00000000-0000-4000-8000-000000000001',
    version: store.latest('F').version,
    element: 'action',
    lasting: true,
    statement,
  };
  function post(login = 'reviewer', source = origin) {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/data/F',
          headers: {
            host: 'review.example',
            'tailscale-user-login': login,
            origin: source,
            'content-type': 'application/json',
          },
        },
        res => {
          res.resume();
          resolve(res.statusCode);
        }
      );
      req.on('error', reject);
      req.end(JSON.stringify(pin));
    });
  }
  assert.equal(await post('other'), 403);
  assert.equal(await post('reviewer', 'https://foreign.example'), 403);
  assert.equal(await post(), 201);
  assert.equal(await post(), 201);
  assert.equal(store.list('F').length, 1);
  assert.equal(store.list('other').length, 0);
  assert.equal(
    JSON.parse(
      readFileSync(
        join(dir, 'private/canon/design-rule-candidates.jsonl'),
        'utf8'
      )
    ).statement,
    statement
  );
  const { receipt, folder } = await review();
  assert.equal(receipt.verdict, 'pass');
  assert.equal(tasks.length, 1);
  assert.match(tasks[0], /Frame: F/);
  assert.match(tasks[0], /Nodes: action/);
  assert.ok(tasks[0].includes(JSON.stringify(statement)));
  assert.deepEqual(
    readFileSync(join(folder, receipt.pins[0].before)),
    render('initial')
  );
  assert.deepEqual(
    readFileSync(join(folder, receipt.pins[0].after)),
    render('blue')
  );
  assert.equal(store.list('F')[0].resolved, store.latest('F').version);
  assert.equal(await post(), 409);
  await review();
  assert.equal(tasks.length, 1);
  assert.ok(decisions.at(-1).some(d => d.includes(JSON.stringify(statement))));
});

for (const change of ['initial', 'unrelated', 'unconfirmed']) {
  test(`pin stays open for ${change} evidence`, async t => {
    const { store, review } = setup(t);
    await review();
    const pin = {
      id: '00000000-0000-4000-8000-000000000001',
      version: store.latest('F').version,
      element: 'action',
      lasting: false,
      statement,
    };
    assert.equal(store.add('F', { ...pin, element: 'foreign' }), false);
    assert.equal(store.add('F', pin), true);
    const { receipt } = await review(
      change === 'unconfirmed' ? 'blue' : change,
      change !== 'unconfirmed'
    );
    assert.equal(receipt.verdict, 'needs-fix');
    assert.equal(store.list('F')[0].resolved, null);
    assert.equal(store.latest('F').version, pin.version);
  });
}
