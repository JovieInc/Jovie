import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from 'js-yaml';
import { withVerifiedDraftPush } from '../auto-ready-green-drafts.mjs';
import { capAdmission, cli } from '../open-pr-cap.mjs';
import {
  failed,
  NOW,
  prNode,
  snapshotGraphql,
} from './fixtures/lane-admission-nodes.mjs';

test('slot changes wake the existing sweep and only the installation runs redraft', () => {
  const workflow = name =>
    /** @type {{on: {pull_request_target: {types: string[]}}, jobs: Record<string, {if: string, concurrency: Record<string, boolean>, steps: Array<{id: string, with: Record<string, string>, env: Record<string, string>, run: string}>}>}} */ (
      load(
        readFileSync(
          new URL(`../../../.github/workflows/${name}.yml`, import.meta.url),
          'utf8'
        )
      )
    );
  const cap = workflow('open-pr-cap');
  const green = workflow('merge-queue-green-enroll');
  const release = workflow('summer-pr-no-stall');
  assert.ok(green.on.pull_request_target.types.includes('converted_to_draft'));
  assert.match(green.jobs['release-blocked-slot'].if, /converted_to_draft/);
  assert.deepEqual(release.on.pull_request_target.types, ['closed']);
  assert.match(
    release.jobs.reclaim.if,
    /github.event_name != 'pull_request_target'/
  );
  assert.match(
    release.jobs['lane-room'].if,
    /!github.event.pull_request.merged && !github.event.pull_request.draft/
  );
  for (const job of [
    release.jobs['lane-room'],
    green.jobs['release-blocked-slot'],
  ]) {
    assert.equal(job.steps[0].with.ref, 'main');
    assert.match(
      job.steps.at(-1).run,
      /apiclient gh --priority merge .*event_type=clock_auto_ready_green_drafts/
    );
    assert.equal(job.concurrency['cancel-in-progress'], false);
  }
  const steps = cap.jobs.backstop.steps;
  const token = steps.find(step => step.id === 'app-token');
  assert.equal(token.with['permission-pull-requests'], 'write');
  assert.equal(token.with['app-id'], '${{ vars.CI_APP_ID }}');
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(token.with).filter(([key]) =>
        key.startsWith('permission-')
      )
    ),
    {
      'permission-contents': 'read',
      'permission-checks': 'read',
      'permission-statuses': 'read',
      'permission-pull-requests': 'write',
    }
  );
  assert.equal(
    steps.at(-1).env.GH_TOKEN,
    '${{ steps.app-token.outputs.token }}'
  );
  assert.match(steps.at(-1).run, /open-pr-cap.mjs backstop$/);
});

test('recognizes only a matching installation conversion and fresh cap label', () => {
  const actor = { __typename: 'Bot', login: 'ci-app' };
  const state = {
    parkedDraft: true,
    head: 'a'.repeat(40),
    branch: 'topic',
    labels: ['open-pr-cap'],
    parkedAt: '2026-12-28T04:30:00Z',
    parkedBy: actor,
    capEvent: { actor, createdAt: '2026-12-28T04:30:02Z' },
  };
  const verify = overrides =>
    withVerifiedDraftPush({
      state: { ...state, ...overrides },
      capWriter: actor.login,
    }).parkedDraft;
  assert.equal(verify({}), false);
  for (const overrides of [
    { labels: [] },
    { parkedBy: { ...actor, __typename: 'User' } },
    { parkedBy: { ...actor, login: 'other-app' } },
    { parkedAt: '2026-12-28T04:31:00Z' },
    { parkedAt: '2026-12-28T04:00:00Z' },
    { capEvent: null },
    { capEvent: { ...state.capEvent, actor: null } },
  ])
    assert.equal(verify(overrides), true);
});

test('the workflow exits nonzero when conversion was denied, even after reporting it', () => {
  const calls = [];
  const live = {
    number: 7,
    state: 'OPEN',
    isDraft: false,
    labels: [],
    title: 'fix: cart',
  };
  const open = Array.from({ length: 21 }, (_, i) => ({
    number: 30 + i,
    isDraft: false,
  }));
  const run = args => {
    calls.push(args);
    if (args[1] === 'ready')
      return {
        status: 1,
        stdout: '',
        stderr:
          'Resource not accessible by integration (convertPullRequestToDraft)',
      };
    const payload =
      args[1] === 'graphql'
        ? snapshotGraphql({ open })(args[3], {})
        : args[1] === 'view'
          ? live
          : 0;
    return { status: 0, stdout: JSON.stringify(payload), stderr: '' };
  };
  const code = cli(
    ['backstop'],
    run,
    () => {},
    undefined,
    () => ({ pull_request: live })
  );
  assert.equal(code, 1);
  assert.ok(calls.some(args => args.includes('--undo')));
  assert.ok(!calls.some(args => args.includes('close')));
});

test('a failed, held, conflicted or ejected head cannot occupy the final slot', () => {
  const open = [
    failed(1, 'web', 2),
    prNode(2, { labels: ['hold'] }),
    { ...prNode(3), mergeable: 'CONFLICTING' },
    { ...prNode(4), reviewDecision: 'CHANGES_REQUESTED' },
    { ...prNode(5), mergeStateStatus: 'BLOCKED' },
  ];
  open[4].commits.nodes[0].commit.statusCheckRollup = { state: 'FAILURE' };
  const admit = nodes =>
    capAdmission(
      { files: ['apps/web/lib/a.ts'] },
      snapshotGraphql({ open: nodes }),
      { now: NOW }
    );
  assert.equal(admit(open).allowed, true);
  assert.equal(admit(open).cap, 1);
  for (const next of [
    prNode(6),
    prNode(6, { inQueue: true, labels: ['hold'] }),
    { ...prNode(6), mergeable: 'UNKNOWN' },
  ]) {
    assert.equal(admit([...open, next]).allowed, false);
  }
});
