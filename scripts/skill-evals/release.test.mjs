import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { affected, requireReceipts } from './changed.mjs';
import { coveredSkills } from './coverage.mjs';
import { runRelay } from './live.mjs';
import { green, proxyPass } from './proxy.mjs';
import {
  changedModels,
  inventory,
  pins,
  rank,
  runRelease,
} from './release.mjs';

const catalog = [
  { name: 'example', paths: ['scripts/skill-evals/coverage.mjs'] },
];
const skills = coveredSkills(catalog, [], {
  example: ['design', 'Which behavior?', 'correct'],
});
const rows = rank(skills, {}, []);
const model = 'openai/gpt-example';
const plan = {
  model,
  rows,
  history: [],
  transport: null,
  save: () => assert.fail('unexpected save'),
  now: () => '2026-01-01T00:00:00Z',
};

test('scheduled and ranked skill evals refuse the metered relay before inference', async () => {
  await assert.rejects(
    runRelay({ prompt: 'test', model }),
    /covered inference required/
  );
  await assert.rejects(
    proxyPass({ rows, head: 'test', limit: 6, file: 'unused' }),
    /covered inference required/
  );
});

test('skill and local references trip the gate without global debt blocking unrelated work', () => {
  const path = 'skills/example/SKILL.md';
  const text = '[guide](../../guide.md) and `docs/check.md`';
  for (const changed of [
    path,
    'skills/example/helpers/run.sh',
    'guide.md',
    'docs/check.md',
  ])
    assert.ok(affected(path, text, [changed]));
  assert.equal(affected(path, text, ['other.md']), false);
});

test('proxy receipts require an exact head, complete pairs, positive performance and nonnegative lift', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const args = {
    rows,
    head: 'head',
    limit: 6,
    file: join(dir, 'receipts'),
    now: plan.now,
  };
  const run = async () => ({ text: 'correct', costUsd: 0 });
  await assert.rejects(proxyPass({ ...args, limit: 5, run }), /cap/);
  const receipts = await proxyPass({ ...args, run });
  requireReceipts(rows, receipts, 'head');
  assert.throws(() => requireReceipts(rows, [], 'head'), /Missing/);
  assert.throws(() => requireReceipts(rows, receipts, 'other'), /red/);
  assert.equal(
    green({ ...receipts[0], results: receipts[0].results.slice(1) }),
    false
  );
  const red = await proxyPass({
    ...args,
    run: async ({ prompt }) => ({
      text: prompt.includes('<skill>') ? 'wrong' : 'correct',
      costUsd: 0,
    }),
  });
  assert.equal(red[0].job, 'repair');
  assert.throws(() => requireReceipts(rows, red, 'head'), /red/);
  await assert.rejects(
    proxyPass({
      ...args,
      run: async () => {
        throw new Error('402');
      },
    }),
    /funding/
  );
});

test('main push covers every pin source including nested agent models', () => {
  const workflow = readFileSync(
    '.github/workflows/skill-evals-live.yml',
    'utf8'
  );
  const push = workflow.split('  push:')[1].split('  workflow_dispatch:')[0];
  for (const file of pins) assert.ok(push.includes(file), file);
  assert.deepEqual(
    changedModels(
      { models: [{ id: 'agent', model: 'old' }] },
      { models: [{ id: 'agent', model: 'new' }] }
    ),
    ['new']
  );
});

test('routing and ungraded cases cannot stand in for behavioral coverage', () => {
  for (const cases of [
    [],
    [{ skill: 'example', tasks: [] }],
    [
      {
        skill: 'example',
        tasks: [{ id: 'a', prompt: 'a', expect: [{ skillInvoked: true }] }],
      },
    ],
  ])
    assert.throws(
      () => coveredSkills(catalog, cases, {}),
      /missing|incomplete/
    );
  assert.throws(
    () => coveredSkills(catalog, [], { example: ['core', 'prompt', '.*'] }),
    /invalid/
  );
});

test('ranking uses observed usage and cold-start impact; dry runs never replace results', () => {
  const history = [
    {
      skill: 'example',
      status: 'executed',
      ranAt: '2026-01-01',
      verdict: 'no-lift',
    },
    { skill: 'example', status: 'dry-run', ranAt: '2026-01-02' },
  ];
  const output = inventory(
    rank(
      [...skills, { ...skills[0], name: 'other', impact: 1 }],
      { other: 5 },
      history
    )
  );
  assert.deepEqual(
    output.map(row => row.score),
    [6, 5]
  );
  assert.equal(output[1].verdict, 'no-lift');
  assert.ok(!('path' in output[0]) && !('tasks' in output[0]));
});

test('changed pins include existing fallback promoted to primary, not metadata', () => {
  assert.deepEqual(
    changedModels(
      { models: ['a', 'b'], note: 'a' },
      {
        models: ['b'],
        note: 'c',
        agent: { model: 'b' },
        family: { latest: 'd' },
      }
    ),
    ['b', 'd']
  );
  assert.deepEqual(
    changedModels({ model: 'a' }, { model: 'a', note: 'b' }),
    []
  );
});

test('dry run does not spend, insufficient coverage files an ask before inference', async () => {
  assert.equal((await runRelease(plan)).status, 'dry-run');
  const records = [];
  await runRelease({
    ...plan,
    transport: {
      reserve: async input => ({ ...input, calls: 5, overage: false }),
    },
    save: r => records.push(r),
  });
  assert.equal(records[0].status, 'spending-ask');
});

test('negative lift queues repair and saves no prompt or response', async () => {
  const records = [];
  const transport = {
    reserve: async input => ({ ...input, overage: false }),
    answer: async ({ budget, prompt }) => ({
      ...budget,
      text: prompt.includes('<skill>') ? 'wrong' : 'correct',
    }),
  };
  await runRelease({ ...plan, transport, save: r => records.push(r) });
  assert.equal(records[0].job, 'repair');
  assert.equal(records[0].summary.lift, -1);
  assert.doesNotMatch(JSON.stringify(records), /wrong|correct|<skill>/);
  transport.answer = async () => ({ model: 'fallback' });
  await assert.rejects(runRelease({ ...plan, transport }), /Unverified/);
});
