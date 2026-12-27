import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  decode,
  deferPublication,
  receipt,
  validIntent,
} from '../lib/pr-deferrals.mjs';
import { branchStatuses, retryArgs, retryOne } from './retry-publications.mjs';

const now = Date.parse('2026-12-22T10:00:00Z');
const actor = 'writer';
const growth = {
  branch: 'capy/jov-17772-growth-idea-queue',
  sha: '4c6c760cad89b809773227c49d1fbb46491f8311',
  key: 'JOV-17772',
  lane: 'shared',
  time: now - 86400000,
  tries: 0,
  session: 'JOVI-123',
  title: 'feat(growth): queue ideas',
  body: 'Ready.\n<!-- jovie-auto-ready: on-green -->',
  labels: [],
};
function row(r = growth) {
  return {
    id: 'record',
    createdAt: new Date(r.time).toISOString(),
    body: receipt(r),
    user: { id: actor },
    issue: {
      identifier: r.key,
      state: { type: 'started' },
      labels: { pageInfo: { hasNextPage: false }, nodes: [] },
    },
  };
}

function harness() {
  const logs = [],
    opened = [],
    attempts = [];
  const deps = {
    now,
    log: s => logs.push(s),
    inspect: records =>
      records.map(() => (opened.length ? 'existing PR' : null)),
    room: () => null,
    claim: async (id, r) => {
      attempts.push(id);
      return r.tries < 3;
    },
    open: r => {
      opened.push(r);
      return 'draft created';
    },
  };
  return { logs, opened, attempts, deps };
}

test('Growth stays deferred at 9/1, then one unarmed draft opens across two merge wakes', async () => {
  const { deps, opened, attempts } = harness();
  const queue = { actor, rows: [row()] };
  await retryOne(queue, { ...deps, room: () => 'full shared lane' });
  assert.deepEqual(attempts, []);
  assert.deepEqual(opened, []);
  await Promise.all([retryOne(queue, deps), retryOne(queue, deps)]);
  assert.deepEqual(opened, [growth]);
  const args = retryArgs(opened[0], '/tmp/body.md');
  for (const value of ['--no-push', '--hosted-draft', growth.sha, growth.key])
    assert.ok(args.includes(value));
  for (const value of [
    '--wait-for-lane',
    '--auto-merge',
    '--ready',
    '--wip-override',
  ])
    assert.ok(!args.includes(value));
  const workflow = readFileSync(
    new URL('../../.github/workflows/summer-pr-no-stall.yml', import.meta.url),
    'utf8'
  );
  assert.match(workflow, /group: summer-pr-no-stall-.*'global'/);
  assert.match(
    workflow,
    /Retry one deferred branch after a merge\n +if: .*github.event_name == 'push'/
  );
  assert.doesNotMatch(workflow, /^\s*schedule:/m);
});

test('foreign, stale, held, malformed and inactive records cannot trigger publication', async () => {
  const { deps, opened, logs } = harness();
  const closed = row();
  closed.issue.state.type = 'completed';
  const held = row();
  held.issue.labels.nodes.push({ name: 'do-not-ready' });
  const rows = [
    closed,
    held,
    { ...row(), user: { id: 'forged' } },
    { ...row(), body: 'not a receipt' },
    row({ ...growth, tries: 3 }),
    row({ ...growth, time: now - 8 * 86400000 }),
  ];
  await retryOne({ actor, rows }, deps);
  assert.deepEqual(opened, []);
  assert.equal(logs.length, rows.length);
  assert.ok(logs.some(s => s.includes('foreign author')));
  assert.ok(!logs.join('').includes(growth.title));
  assert.equal(decode(row(), actor, now).session, growth.session);
  for (const branch of [
    'main',
    'capy/../main',
    'fork:capy/branch',
    'capy/$(touch file)',
    '--help',
  ])
    assert.equal(validIntent({ ...growth, branch }), false);
  assert.equal(
    validIntent({ ...growth, body: '<!-- jovie-auto-ready: park -->' }),
    false
  );
  assert.equal(validIntent({ ...growth, labels: ['do-not-ready'] }), false);
  assert.equal(validIntent({ ...growth, body: 'Call 202-555-0123' }), false);
});

test('a changed SHA, unreadable GitHub data or a previous PR stops the retry', async () => {
  for (const repository of [
    { head0: { target: { oid: 'b'.repeat(40) } }, prs0: { totalCount: 0 } },
    { head0: { target: { oid: growth.sha } }, prs0: { totalCount: 1 } },
    {},
  ]) {
    const { deps, opened, attempts } = harness();
    const inspect = records =>
      branchStatuses(records, () => ({ data: { repository } }));
    await retryOne({ actor, rows: [row()] }, { ...deps, inspect });
    assert.deepEqual(opened, []);
    assert.deepEqual(attempts, []);
  }
});

test('at most one draft per merge; oldest first and the title is a single literal argument', async () => {
  const { deps, opened } = harness();
  const title = 'feat: $(exit 42); `false` "quoted"';
  const oldest = { ...growth, title };
  await retryOne(
    {
      actor,
      rows: [
        row({ ...growth, branch: 'other/change', time: now }),
        row(oldest),
      ],
    },
    deps
  );
  assert.deepEqual(opened, [oldest]);
  const args = retryArgs(oldest, 'file');
  assert.equal(args[args.indexOf('--title') + 1], title);
});

test('Linear write failure remains exit 75 and names the missing retry without logging the body', async () => {
  const logs = [];
  const result = await deferPublication(
    {
      ...growth,
      subject: { ...growth, files: ['other/file'] },
      record: () => {},
      log: s => logs.push(s),
    },
    async () => {
      throw new Error('offline');
    }
  );
  assert.equal(result, 75);
  assert.match(logs.join(''), /not recorded/);
  assert.ok(!logs.join('').includes(growth.body));
});
