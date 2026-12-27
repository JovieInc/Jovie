import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  decode,
  deferPublication,
  pending,
  receipt,
  save,
  saveDeferral,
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

test('only matching parked receipts replay with --park', async () => {
  const parked = {
    ...growth,
    parked: true,
    body: growth.body.replace('on-green', 'park'),
  };
  const { deps, opened, logs } = harness();
  const record = row(parked);
  for (const edit of [
    { parked: undefined },
    { parked: 'yes' },
    { body: 'Missing marker' },
    { body: growth.body },
  ]) {
    const payload = Buffer.from(
      JSON.stringify({ ...parked, ...edit })
    ).toString('base64url');
    const body = record.body.replace(/`[\w-]+`$/, `\`${payload}\``);
    await retryOne({ actor, rows: [{ ...record, body }] }, deps);
    assert.match(logs.at(-1), /park hold/);
  }
  assert.deepEqual(opened, []);
  await retryOne({ actor, rows: [record] }, deps);
  assert.deepEqual(opened, [parked]);
  const args = retryArgs(opened[0], 'file');
  assert.ok(args.includes('--park') && args.includes('--hosted-draft'));
  assert.ok(!args.includes('--ready') && !args.includes('--on-green'));
  assert.ok(!retryArgs(growth, 'file').includes('--park'));
});

test('recording failures distinguish lost holds, missing keys and rate limits', async () => {
  const logs = [];
  const input = {
    ...growth,
    subject: { ...growth, files: ['other/file'] },
    record: () => {},
    log: message => logs.push(message),
  };
  await deferPublication(
    { ...input, subject: { ...input.subject, parked: true } },
    async () => assert.fail()
  );
  assert.match(logs.pop(), /Restore the park marker/);
  await deferPublication({ ...input, key: '' }, async () => assert.fail());
  assert.match(logs.pop(), /--linear-key/);
  await deferPublication(input, undefined, {
    env: { DOPPLER_TOKEN: 'fixture' },
    run: () => 41,
  });
  assert.match(logs.pop(), /rate limit.*cooldown/);
});

test('only an explicitly provisioned token may invoke Doppler', async () => {
  for (const provisioned of [false, true]) {
    const logs = [],
      calls = [];
    const run = cmd => {
      calls.push(cmd);
      return 0;
    };
    const env = provisioned ? { DOPPLER_TOKEN: 'fixture' } : {};
    const code = await deferPublication(
      {
        ...growth,
        subject: { ...growth, files: ['other/file'] },
        record: () => {},
        log: s => logs.push(s),
      },
      undefined,
      { env, run }
    );
    assert.equal(code, 75);
    assert.deepEqual(calls, provisioned ? ['doppler'] : []);
    assert.match(
      logs.join(''),
      provisioned ? /recorded on JOV-17772/ : /not recorded/
    );
  }
});

test('a missing remote head stays exit 75 without recording a local-only branch', async () => {
  const git = args => ({
    status: args[0] === 'ls-remote' ? 2 : 0,
    stdout:
      {
        branch: growth.branch,
        remote: 'https://github.com/JovieInc/Jovie.git',
        'rev-parse': growth.sha,
      }[args[0]] ?? '',
  });
  const logs = [];
  const code = await saveDeferral(
    {
      a: { base: 'main' },
      git,
      subject: growth,
      wip: { claim: { linearKey: growth.key } },
      record: () => {},
      log: s => logs.push(s),
    },
    async () => assert.fail()
  );
  assert.equal(code, 75);
  assert.match(logs.join(''), /not recorded: the remote branch/);
});

test('duplicate deferrals replace the comment and keep the original head attempt count', async t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const prior = row({ ...growth, tries: 2 });
  const writes = [];
  const request = async (query, variables) => {
    if (query.includes('DeferredIssue'))
      return {
        viewer: { id: actor },
        issue: {
          id: 'issue',
          identifier: growth.key,
          comments: { nodes: [prior], pageInfo: { hasNextPage: false } },
        },
      };
    assert.match(query, /commentUpdate/);
    writes.push(variables);
    return { commentUpdate: { success: true } };
  };
  assert.ok(await save({ ...growth, time: now }, request));
  assert.equal(writes[0].id, prior.id);
  assert.equal(writes[0].body, prior.body);
  const next = { ...growth, sha: 'b'.repeat(40), time: now };
  assert.ok(await save(next, request));
  assert.equal(writes[1].body, receipt(next));
});

test('the 51st record remains eligible behind two pages of finished attempts', async () => {
  const result = await pending(async (_query, { after }) => {
    const done = after === 'second';
    return {
      viewer: { id: actor },
      comments: {
        nodes: done
          ? [row()]
          : Array.from({ length: 25 }, () => row({ ...growth, tries: 3 })),
        pageInfo: { hasNextPage: !done, endCursor: after ? 'second' : 'first' },
      },
    };
  });
  assert.equal(result.rows.length, 51);
  const { opened, deps } = harness();
  await retryOne(result, deps);
  assert.deepEqual(opened, [growth]);
});

test('Growth stays deferred at 9/1, then one unarmed draft opens across two merge wakes', async () => {
  const { deps, opened, attempts } = harness();
  const queue = { actor, rows: [row()] };
  await retryOne(queue, { ...deps, room: () => 'full shared lane' });
  assert.deepEqual(attempts, []);
  assert.deepEqual(opened, []);
  await Promise.all([retryOne(queue, deps), retryOne(queue, deps)]);
  assert.deepEqual(opened, [growth]);
  const args = retryArgs(opened[0], 'body.md');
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
