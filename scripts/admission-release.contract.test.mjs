import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGreenSourceController } from './lib/__tests__/fixtures/green-source-controller.mjs';
import {
  greenChecks,
  listed,
  writerBody,
} from './lib/__tests__/fixtures/green-source-test-helpers.mjs';
import { prNode } from './lib/__tests__/fixtures/lane-admission-nodes.mjs';
import {
  candidate,
  fixture,
  sha,
} from './lib/__tests__/helpers/green-enroll-fixture.mjs';

test('releases an admission conversion only after capacity returns and preserves a later human hold', async t => {
  const head = sha;
  const runController = createGreenSourceController({
    repoRoot: process.cwd(),
    head,
    writerBody,
    checks: greenChecks(),
  });
  t.after(() => runController.cleanup());
  const ready = { TARGET_PR: '20874', TARGET_HEAD: head, DRY_RUN: '0' };
  const converted = {
    __typename: 'ConvertToDraftEvent',
    createdAt: '2026-12-20T17:00:00Z',
    actor: { __typename: 'Bot', login: 'github-actions' },
  };
  const parked = listed({
    labels: [{ name: 'open-pr-cap' }],
    timeline: [converted],
  });
  const lane = [prNode(20874, { isDraft: true })];
  const full = await runController([parked], {
    ...ready,
    FAKE_LANE_OPEN: JSON.stringify([
      ...lane,
      prNode(2, { labels: ['lane-fix-red'] }),
    ]),
  });
  assert.match(full.stdout, /lane-budget:/);
  const released = await runController([parked], {
    ...ready,
    FAKE_LANE_OPEN: JSON.stringify(lane),
  });
  assert.match(released.stdout, /marked #20874 ready/);
  const queued = await fixture({
    eventName: 'pull_request_target',
    payload: { action: 'ready_for_review', pull_request: candidate(20874) },
  });
  assert.deepEqual(queued.mutations, [{ id: 'PR_20874', oid: head }]);
  const held = await runController(
    [
      {
        ...parked,
        timeline: [
          converted,
          {
            ...converted,
            createdAt: '2026-12-20T18:00:00Z',
            actor: { __typename: 'User', login: 'itstimwhite' },
          },
        ],
      },
    ],
    ready
  );
  assert.match(held.stdout, /parked-draft/);
});
