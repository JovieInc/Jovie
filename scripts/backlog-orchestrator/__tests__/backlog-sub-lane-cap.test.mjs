import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  codeSubLane,
  laneOf,
  SUB_LANE_DEPTH,
} from '../../lanes/lane-rules.mjs';
import { admitWithinSubLane, todoInSubLane } from '../backlog-sub-lane-cap.mjs';

const CASES = JSON.parse(
  readFileSync(
    new URL('../../tests/fixtures/lane-rules-cases.json', import.meta.url),
    'utf8'
  )
).cases;
const issue = (title, labels) => ({
  title,
  labels: { nodes: labels.map(name => ({ name })) },
});
const admitted = {
  disposition: 'Todo',
  reason: 'guarded-backlog-admission',
  mutations: 1,
};

test('lane-rules.mjs classifies the shared cases exactly as work_lane.py does', () => {
  for (const row of CASES) {
    assert.equal(laneOf(issue(row.title, row.labels)), row.lane, row.title);
    assert.equal(
      codeSubLane({ title: row.title, labels: row.labels }),
      row.subLane,
      row.title
    );
  }
  assert.deepEqual(SUB_LANE_DEPTH, {
    activation: 3,
    remediation: 3,
    small: 2,
    infra: 2,
    marketing: 0,
    design: 0,
    product: 2,
  });
});

test('a full code sub-lane holds the Urgent event; room or another lane admits it', async () => {
  const calls = [];
  const admit = async (...args) => (calls.push(args), admitted);
  const at = todo => admitWithinSubLane(admit, { countTodo: async () => todo });
  const urgent = issue('[ci] Unit tests failing', []);

  const held = await at(3)('delivery', urgent, 'receipt', 'client', 'summer');
  assert.equal(held.reason, 'code-sub-lane-at-depth');
  assert.deepEqual(
    [held.subLane, held.depth, held.todo, held.mutations],
    ['remediation', 3, 3, 0]
  );
  assert.equal(held.authorizesTransition, false);
  assert.equal(calls.length, 0);

  assert.deepEqual(
    await at(2)('delivery', urgent, 'receipt', 'client', 'summer', 'deps'),
    admitted
  );
  assert.deepEqual(calls[0], [
    'delivery',
    urgent,
    'receipt',
    'client',
    'summer',
    'deps',
  ]);

  const speed = issue('Faster preflight', ['compounding']);
  assert.deepEqual(await at(99)('d', speed, 'r', 'c', 's'), admitted);

  const unreadable = admitWithinSubLane(admit, {
    countTodo: async () => {
      throw new Error('linear down');
    },
  });
  const failed = await unreadable('d', urgent, 'r', 'c', 's');
  assert.equal(failed.reason, 'code-sub-lane-depth-unavailable');
  assert.equal(calls.length, 2);
});

test('todoInSubLane pages Todo and counts only ordinary code in that sub-lane', async () => {
  const pages = [
    {
      nodes: [
        issue('[ci] a', []),
        issue('[sentry] b', ['lane:speed']),
        issue('Pen draft for approval: x', []),
      ],
      pageInfo: { hasNextPage: true, endCursor: 'c1' },
    },
    {
      nodes: [issue('c', ['ci-nightly']), issue('d', ['fleet'])],
      pageInfo: { hasNextPage: false },
    },
  ];
  const seen = [];
  const client = {
    async graphql(_query, variables) {
      seen.push(variables);
      return { issues: pages[seen.length - 1] };
    },
  };
  assert.equal(await todoInSubLane(client, 'remediation'), 2);
  assert.deepEqual(
    seen.map(v => v.after),
    [null, 'c1']
  );
  assert.equal(seen[0].state, 'c6c00506-dc9f-4910-8ff7-3874dd77174c');
  await assert.rejects(
    todoInSubLane({ graphql: async () => ({}) }, 'remediation'),
    /sub-lane-todo-read-invalid/
  );
  const endless = {
    graphql: async () => ({
      issues: { nodes: [], pageInfo: { hasNextPage: true, endCursor: 'x' } },
    }),
  };
  await assert.rejects(
    todoInSubLane(endless, 'small'),
    /sub-lane-todo-read-unbounded/
  );
});
