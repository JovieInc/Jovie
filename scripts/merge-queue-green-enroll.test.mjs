import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createGreenSourceController } from './lib/__tests__/fixtures/green-source-controller.mjs';
import {
  greenChecks,
  listed,
  writerBody,
} from './lib/__tests__/fixtures/green-source-test-helpers.mjs';
import { prNode } from './lib/__tests__/fixtures/lane-admission-nodes.mjs';
import {
  successfulPrWake,
  workflowConcurrency,
} from './lib/__tests__/helpers/green-enroll-concurrency.mjs';
import {
  dequeueFixture,
  heldPR,
  labelEvent,
} from './lib/__tests__/helpers/green-enroll-dequeue.mjs';
import {
  blockedGreen,
  candidate,
  current,
  fixture,
  fullFirstPage,
  greenSourceChecks,
  laterReady,
  mainSha,
  paginatedBlockedWake,
  paginatedOtherRequired,
  paginatedReady,
  requiredGreenWake,
  script,
  sha,
  sourcePage,
  sourceRules,
  withFetch,
  workflow,
} from './lib/__tests__/helpers/green-enroll-fixture.mjs';
import {
  ADMISSION_STEP,
  applyMergeGroupFailure,
} from './merge-group-failure-hold.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
/**
 * Deterministic stand-ins for wall-clock time (JOV-10086). Tests must never
 * assert on how long a run took: a loaded runner turns that into a flake.
 * `recordTimers` captures every delay the script under test asks for, so a
 * "must not sleep" check asserts on the requested delay, not elapsed time.
 * Date-only mock timers advance the sweep budget without delaying the event loop.
 */
async function recordTimers(fn) {
  const realSetTimeout = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = new Proxy(realSetTimeout, {
    apply(target, thisArg, args) {
      delays.push(Number(args[1]) || 0);
      return Reflect.apply(target, thisArg, args);
    },
  });
  try {
    return { value: await fn(), delays };
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
}
test('all native queue mutation clients request repository contents write', () => {
  for (const job of [
    workflow.jobs['hold-failed-revision'],
    workflow.jobs.enroll,
    workflow.jobs['rearm-green-victims'],
  ]) {
    const token = job.steps.find(step => step.id === 'app-token');
    assert.equal(token.with['permission-contents'], 'write');
    assert.equal(token.with['permission-pull-requests'], 'write');
  }
});

test('scans 113 PRs without a multiplied GraphQL query and pins each enqueue head', async () => {
  const roster = Array.from({ length: 113 }, (_, i) => ({
    ...candidate(i + 1),
    draft: i < 110,
  }));
  const result = await fixture({ roster });
  assert.deepEqual(result.reads, [111, 112, 113]);
  assert.deepEqual(
    result.mutations,
    [111, 112, 113].map(n => ({ id: `PR_${n}`, oid: sha }))
  );
});

test('holds before enqueue, deduplicates the exact head status and resumes on a fresh sweep', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 15, 12) });
  const reset = Date.now() / 1000 + 1200;
  const env = {
    ADMISSION_RESOURCES: JSON.stringify({
      core: { remaining: 31, reset },
      graphql: { remaining: 0, reset: reset + 60 },
    }),
  };
  const held = await fixture({ env });
  assert.deepEqual(held.mutations, []);
  assert.deepEqual(held.statusWrites, [
    {
      owner: 'JovieInc',
      repo: 'Jovie',
      sha,
      context: 'jovie-queue-budget/v1',
      state: 'pending',
      description: 'waiting for quota until 12:21 UTC',
    },
  ]);
  const statuses = held.statusWrites;
  assert.deepEqual((await fixture({ statuses, env })).statusWrites, []);
  const resumed = await fixture({ statuses });
  assert.equal(resumed.statusWrites[0].state, 'success');
  assert.deepEqual(resumed.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.deepEqual(
    (await fixture({ env: { ADMISSION_RESOURCES: '' } })).mutations,
    []
  );
});

test('a proven admission-quota ejection authorizes one unchanged-head retry without a source hold', async () => {
  const statuses = [];
  const runId = 789;
  const failedRun = {
    id: runId,
    workflow_id: 178737329,
    run_attempt: 1,
    event: 'merge_group',
    status: 'completed',
    conclusion: 'failure',
    path: '.github/workflows/ci.yml',
    head_branch: `gh-readonly-queue/main/pr-1-${mainSha}`,
    head_sha: 'd'.repeat(40),
    created_at: '2026-10-02T12:55:00Z',
    updated_at: '2026-10-02T13:00:01Z',
    html_url: `https://github.com/JovieInc/Jovie/actions/runs/${runId}`,
    repository: { full_name: 'JovieInc/Jovie' },
    head_repository: { full_name: 'JovieInc/Jovie' },
  };
  const policy = await applyMergeGroupFailure(
    {
      repository: 'JovieInc/Jovie',
      run: failedRun,
      timeline: [
        { __typename: 'PullRequestCommit', commit: { oid: sha } },
        {
          __typename: 'AddedToMergeQueueEvent',
          createdAt: '2026-10-02T12:54:00Z',
        },
        {
          __typename: 'RemovedFromMergeQueueEvent',
          createdAt: '2026-10-02T13:00:00Z',
        },
      ],
      failedSteps: [ADMISSION_STEP, 'Evaluate combined-head checks'],
      admissionText:
        'live merge queue GraphQL returned errors: API rate limit already exceeded for site ID installation.',
      statuses: [],
    },
    {
      writeStatus: async status =>
        statuses.push({
          ...status,
          creator: { type: 'Bot', login: 'jovie-bot[bot]' },
        }),
      readPullRequest: async () => current(1),
      dequeuePullRequest: async () => assert.fail('quota must not dequeue'),
      disableAutoMerge: async () =>
        assert.fail('quota must not clear merge intent'),
    }
  );
  const overrides = {
    1: {
      autoMergeRequest: { enabledAt: '2026-10-02T12:50:00Z' },
      timelineItems: { nodes: [{ createdAt: '2026-10-02T13:00:00Z' }] },
    },
  };
  const recovered = await fixture({
    statuses,
    overrides,
    eventName: 'push',
  });
  assert.deepEqual(recovered.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.equal(
    statuses.some(status => status.context === 'jovie-queue-failure-hold/v1'),
    false
  );
  assert.deepEqual(
    recovered.statusWrites.map(status => status.description),
    ['spent:run=789;try=1']
  );
  const spent = {
    ...recovered.statusWrites[0],
    creator: { type: 'Bot', login: 'jovie-bot[bot]' },
  };
  assert.deepEqual(
    (await fixture({ statuses: [spent, ...statuses], overrides })).mutations,
    []
  );
  assert.deepEqual(
    (
      await fixture({
        statuses,
        overrides: { 1: { ...overrides[1], autoMergeRequest: null } },
      })
    ).mutations,
    []
  );
  assert.deepEqual(
    (
      await fixture({
        statuses,
        overrides: {
          1: {
            ...overrides[1],
            timelineItems: { nodes: [{ createdAt: '2026-10-02T13:01:00Z' }] },
          },
        },
      })
    ).mutations,
    []
  );
  const forged = statuses.map(status => ({
    ...status,
    creator: { type: 'User', login: 'jovie-bot[bot]' },
  }));
  assert.deepEqual(
    (await fixture({ statuses: forged, overrides })).mutations,
    []
  );
  const foreign = statuses.map(status => ({
    ...status,
    targetUrl: 'https://github.com/other/repo/actions/runs/789',
  }));
  assert.deepEqual(
    (await fixture({ statuses: foreign, overrides })).mutations,
    []
  );
  const sourceFailure = {
    context: 'jovie-queue-failure-hold/v1',
    state: 'success',
    creator: { type: 'Bot', login: 'jovie-bot[bot]' },
    description: 'class=deterministic-source;n=1;run=456;try=1',
    target_url: 'https://github.com/JovieInc/Jovie/actions/runs/456',
  };
  assert.deepEqual(
    (await fixture({ statuses: [sourceFailure, ...statuses], overrides }))
      .mutations,
    []
  );
  const rejected = await fixture({
    statuses,
    overrides,
    mutationError: Object.assign(new Error('rejected'), {
      data: { enqueuePullRequest: null },
      errors: [{ type: 'UNPROCESSABLE', path: ['enqueuePullRequest'] }],
    }),
  });
  assert.deepEqual(
    rejected.statusWrites.map(status => status.description),
    ['spent:run=789;try=1', 'released:run=789;try=1']
  );
  const uncertain = await fixture({ statuses, overrides, failMutation: true });
  assert.deepEqual(
    uncertain.statusWrites.map(status => status.description),
    ['spent:run=789;try=1']
  );
  const direct = await fixture({
    overrides,
    admissionRecoveryReceipt: JSON.stringify(policy.admissionRecoveryReceipt),
    eventName: 'workflow_run',
    payload: { workflow_run: failedRun },
    associatedPages: [],
  });
  assert.deepEqual(direct.gets, [1]);
  assert.deepEqual(direct.mutations, recovered.mutations);
  const otherPr = await fixture({
    statuses,
    roster: [candidate(2)],
    overrides: { 2: overrides[1] },
  });
  assert.deepEqual(otherPr.mutations, []);
});

test('preserves live holds, rejected heads, conflicts, drafts, queue membership and source leases', async () => {
  const roster = Array.from({ length: 11 }, (_, i) => candidate(i + 1));
  roster[0].labels = [{ name: 'hold' }];
  roster[1].head.repo.full_name = 'external/Jovie';
  const overrides = {
    3: {
      labels: {
        pageInfo: { hasNextPage: false },
        nodes: [{ name: 'QUEUE-POISON' }],
      },
    },
    4: { labels: { pageInfo: { hasNextPage: true }, nodes: [] } },
    5: { isInMergeQueue: true },
    6: { isDraft: true },
    7: { mergeStateStatus: 'DIRTY' },
    8: { headRefOid: 'b'.repeat(40) },
    9: { baseRefName: 'feature' },
    10: { state: 'CLOSED' },
    11: { timelineItems: { nodes: [{ createdAt: '2026-10-02T13:00:00Z' }] } },
  };
  // Membership is proved against the live queue, so entry 5 is really there.
  const queueEntries = [
    {
      id: 'MQE_5',
      state: 'QUEUED',
      position: 1,
      enqueuedAt: new Date(Date.now() - 60000).toISOString(),
      pullRequest: { number: 5, labels: { nodes: [] } },
    },
  ];
  assert.deepEqual(
    (await fixture({ roster, overrides, queueEntries })).mutations,
    []
  );
});

test('admits every required-green merge state and refuses blocked or conflicting ones', async () => {
  // Live 2026-10-11: #21202 and #20203 sat UNSTABLE for a day with all four
  // required checks green; only lane jovie-execution receipts were pending.
  const states = [
    'CLEAN',
    'HAS_HOOKS',
    'UNSTABLE',
    'BLOCKED',
    'BEHIND',
    'DIRTY',
    'DRAFT',
  ];
  const roster = states.map((_, i) => candidate(i + 1));
  const overrides = Object.fromEntries(
    states.map((mergeStateStatus, i) => [i + 1, { mergeStateStatus }])
  );
  const result = await fixture({ roster, overrides, eventName: 'push' });
  assert.deepEqual(
    result.mutations.map(mutation => mutation.id),
    ['PR_1', 'PR_2', 'PR_3']
  );
});

test('an UNKNOWN merge state after main moves is re-read instead of dropping the wake', async () => {
  // Live 2026-10-11 18:57Z: every open PR read UNKNOWN right after main moved
  // and settled within seconds; a single read skipped the PR until the next
  // (throttled) sweep.
  const wake = {
    eventName: 'pull_request_target',
    payload: { pull_request: { number: 1 } },
  };
  const settles = await fixture({
    ...wake,
    readCurrentSnapshot: (number, readCount) => ({
      ...current(number),
      mergeStateStatus: readCount < 3 ? 'UNKNOWN' : 'CLEAN',
    }),
  });
  assert.deepEqual(settles.reads, [1, 1, 1]);
  assert.deepEqual(settles.mutations, [{ id: 'PR_1', oid: sha }]);
  const never = await fixture({
    ...wake,
    readCurrentSnapshot: number => ({
      ...current(number),
      mergeStateStatus: 'UNKNOWN',
    }),
  });
  assert.deepEqual(never.reads, [1, 1, 1]);
  assert.deepEqual(never.mutations, []);
  const settled = await fixture({
    ...wake,
    readSourceEvidence: () => null,
    overrides: { 1: { mergeStateStatus: 'BLOCKED' } },
  });
  assert.deepEqual(settled.reads, [1]);
});

test('a required-green BLOCKED head is re-read and, if it stays BLOCKED, dispatched once', async () => {
  // 2026-10-22: enroll 39795233391 skipped #22618 BLOCKED at 14:23Z, nine
  // minutes after PR Ready. The state later flipped to CLEAN with no new wake.
  // JOV-12529: the same retry applies with five required checks green and
  // a cancelled optional Fleet Rules Evidence check making the rollup red.
  const settles = await withFetch(() =>
    fixture({
      ...requiredGreenWake,
      env: { RECHECK_TOKEN: 'ghs_test' },
      readCurrentSnapshot: (number, readCount) => ({
        ...current(number),
        mergeStateStatus: readCount < 2 ? 'BLOCKED' : 'CLEAN',
      }),
    })
  );
  assert.deepEqual(settles.result.reads, [1, 1]);
  assert.deepEqual(settles.result.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.deepEqual(settles.calls, []);
  const third = await withFetch(() =>
    fixture({
      ...requiredGreenWake,
      env: { RECHECK_TOKEN: 'ghs_test' },
      readCurrentSnapshot: (number, readCount) => ({
        ...current(number),
        mergeStateStatus: readCount < 3 ? 'BLOCKED' : 'CLEAN',
      }),
    })
  );
  assert.deepEqual(third.result.reads, [1, 1, 1]);
  assert.deepEqual(third.result.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.deepEqual(third.calls, []);
  const stays = await withFetch(() =>
    fixture({
      ...requiredGreenWake,
      env: { RECHECK_TOKEN: 'ghs_test' },
      overrides: blockedGreen(),
    })
  );
  assert.deepEqual(stays.result.reads, [1, 1, 1]);
  assert.deepEqual(stays.result.mutations, []);
  assert.equal(stays.calls.length, 1);
  const [url, init] = stays.calls[0];
  assert.equal(
    url,
    'https://api.github.com/repos/JovieInc/Jovie/actions/workflows/merge-queue-green-enroll.yml/dispatches'
  );
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer ghs_test');
  assert.deepEqual(JSON.parse(init.body), {
    ref: 'main',
    inputs: { dry_run: 'false', pr_number: '1', blocked_recheck: '1' },
  });
  const followUp = await withFetch(() =>
    fixture({
      eventName: 'workflow_dispatch',
      env: {
        DISPATCH_PR_NUMBER: '1',
        BLOCKED_RECHECK: '2',
        RECHECK_TOKEN: 'ghs_test',
      },
      overrides: blockedGreen(),
    })
  );
  assert.equal(followUp.calls.length, 1);
  assert.equal(
    JSON.parse(followUp.calls[0][1].body).inputs.blocked_recheck,
    '3'
  );
  assert.deepEqual(followUp.result.mutations, []);
});

test('a BLOCKED head needs complete current evidence from each required check', async () => {
  const [ready, ...otherChecks] = greenSourceChecks;
  const extraRequiredRule = {
    type: 'required_status_checks',
    parameters: { required_status_checks: [{ context: 'New required check' }] },
  };
  const scenario =
    (nodes, overrides = {}) =>
    () => ({
      oid: sha,
      statusCheckRollup: {
        state: 'SUCCESS',
        contexts: {
          nodes,
          totalCount: nodes.length,
          pageInfo: { hasNextPage: false },
          ...overrides,
        },
      },
    });
  const cases = {
    'required failure after an earlier success': {
      readSourceEvidence: scenario([
        ...greenSourceChecks,
        {
          ...ready,
          databaseId: 20,
          startedAt: '2026-11-14T03:49:00Z',
          completedAt: '2026-11-14T03:50:00Z',
          conclusion: 'FAILURE',
        },
      ]),
    },
    'pending required rerun': {
      readSourceEvidence: scenario([
        ...greenSourceChecks,
        {
          ...ready,
          databaseId: 20,
          startedAt: null,
          completedAt: null,
          status: 'QUEUED',
          conclusion: null,
        },
      ]),
    },
    'missing required result': { readSourceEvidence: scenario(otherChecks) },
    'wrong app': {
      readSourceEvidence: scenario([
        { ...ready, checkSuite: { app: { databaseId: 123 } } },
        ...otherChecks,
      ]),
    },
    'new live requirement': {
      requiredRules: [...sourceRules, extraRequiredRule],
    },
    'unreadable rules': { requiredRules: null },
    'unreadable source evidence': {
      readSourceEvidence: () => {
        throw new Error('unavailable');
      },
    },
    'truncated source evidence': {
      readSourceEvidence: scenario(greenSourceChecks, {
        pageInfo: { hasNextPage: true },
      }),
    },
    'wrong source revision': {
      readSourceEvidence: () => ({
        ...scenario(greenSourceChecks)(),
        oid: mainSha,
      }),
    },
    'conflicting head': {
      overrides: blockedGreen({ mergeable: 'CONFLICTING' }),
    },
    'changed head': { overrides: blockedGreen({ headRefOid: mainSha }) },
  };
  for (const [name, options] of Object.entries(cases)) {
    const result = await withFetch(() =>
      fixture({
        ...requiredGreenWake,
        env: { RECHECK_TOKEN: 'ghs_test' },
        overrides: blockedGreen(),
        ...options,
      })
    );
    assert.deepEqual(result.result.reads, [1], name);
    assert.deepEqual(result.result.mutations, [], name);
    assert.deepEqual(result.calls, [], name);
  }
});

test('a BLOCKED head rechecks when all required checks are green across more than 100 contexts', async () => {
  const firstPageWithoutReady = [
    ...paginatedOtherRequired,
    ...fullFirstPage.slice(greenSourceChecks.length),
    { ...laterReady, name: 'Another optional check' },
  ];
  const { result, calls, cursors } = await paginatedBlockedWake(
    after =>
      after == null
        ? sourcePage(firstPageWithoutReady, { endCursor: 'second-page' })
        : sourcePage([{ ...laterReady, databaseId: 2001 }]),
    {
      readCurrentSnapshot: (number, readCount) => ({
        ...current(number),
        mergeStateStatus: readCount === 1 ? 'BLOCKED' : 'CLEAN',
      }),
    }
  );
  assert.deepEqual(result.reads, [1, 1]);
  assert.deepEqual(cursors, [null, 'second-page']);
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.deepEqual(calls, []);
});

test('a BLOCKED head does not recheck from red, missing, or incomplete later source pages', async () => {
  /** @type {[string, ReturnType<typeof sourcePage> | null, number?][]} */
  const cases = [
    [
      'latest required rerun failed',
      sourcePage([{ ...laterReady, conclusion: 'FAILURE' }]),
    ],
    [
      'latest required rerun queued',
      sourcePage([
        {
          ...laterReady,
          status: 'QUEUED',
          startedAt: null,
          completedAt: null,
          conclusion: null,
        },
      ]),
    ],
    ['missing page', null],
    ['missing pageInfo', sourcePage([laterReady], { pageInfo: null })],
    ['truncated final page', sourcePage([])],
    ['changed total', sourcePage([laterReady], { totalCount: 102 })],
    [
      'wrong revision on later page',
      { ...sourcePage([laterReady]), oid: mainSha },
    ],
    ['duplicate context hiding a missing result', sourcePage([paginatedReady])],
    [
      'non-progressing cursor',
      sourcePage([laterReady], { endCursor: 'second-page' }),
      102,
    ],
  ];
  for (const [name, laterPage, totalCount = 101] of cases) {
    const { result, calls, cursors } = await paginatedBlockedWake(after =>
      after === null
        ? sourcePage(fullFirstPage, { totalCount, endCursor: 'second-page' })
        : laterPage
    );
    assert.deepEqual(cursors, [null, 'second-page'], name);
    assert.deepEqual(result.reads, [1], name);
    assert.deepEqual(result.mutations, [], name);
    assert.deepEqual(calls, [], name);
  }
});

test('a BLOCKED head never fetches a sixth source page', async () => {
  const { result, calls, cursors } = await paginatedBlockedWake(after => {
    const page = Number(after ?? 0) + 1;
    return sourcePage(
      Array.from({ length: 99 }, (_, i) => ({
        ...paginatedReady,
        databaseId: page * 100 + i,
      })),
      { totalCount: 500, endCursor: String(page) }
    );
  });
  assert.deepEqual(cursors, [null, '1', '2', '3', '4']);
  assert.deepEqual(result.reads, [1]);
  assert.deepEqual(result.mutations, []);
  assert.deepEqual(calls, []);
});

test('a BLOCKED re-read checks fresh source pages before dispatching', async () => {
  let snapshots = 0;
  const { result, calls, cursors } = await paginatedBlockedWake(after => {
    if (after === null) {
      snapshots += 1;
      return sourcePage(fullFirstPage, { endCursor: 'second-page' });
    }
    return sourcePage([
      snapshots < 3 ? laterReady : { ...laterReady, conclusion: 'FAILURE' },
    ]);
  });
  assert.deepEqual(cursors, [
    null,
    'second-page',
    null,
    'second-page',
    null,
    'second-page',
  ]);
  assert.deepEqual(result.reads, [1, 1, 1]);
  assert.deepEqual(result.mutations, []);
  assert.deepEqual(calls, []);
});

test('a required-green BLOCKED recheck stops at four follow-ups and ignores drafts, holds, and sweeps', async () => {
  const exhausted = await withFetch(() =>
    fixture({
      eventName: 'workflow_dispatch',
      env: {
        DISPATCH_PR_NUMBER: '1',
        BLOCKED_RECHECK: '4',
        RECHECK_TOKEN: 'ghs_test',
      },
      overrides: blockedGreen(),
    })
  );
  assert.deepEqual(exhausted.calls, []);
  assert.deepEqual(exhausted.result.mutations, []);
  assert.ok(
    exhausted.result.warnings.some(
      warning =>
        warning.includes('stayed BLOCKED') && warning.includes('exhausted')
    )
  );
  const drafted = await withFetch(() =>
    fixture({
      ...requiredGreenWake,
      env: { RECHECK_TOKEN: 'ghs_test' },
      overrides: blockedGreen({ isDraft: true }),
    })
  );
  assert.deepEqual(drafted.result.reads, [1]);
  assert.deepEqual(drafted.calls, []);
  const held = await withFetch(() =>
    fixture({
      ...requiredGreenWake,
      env: { RECHECK_TOKEN: 'ghs_test' },
      overrides: blockedGreen({
        labels: {
          pageInfo: { hasNextPage: false },
          nodes: [{ name: 'lane-fix-red' }],
        },
      }),
    })
  );
  assert.deepEqual(held.result.reads, [1]);
  assert.deepEqual(held.calls, []);
  const { value: sweep, delays } = await recordTimers(() =>
    withFetch(() =>
      fixture({
        eventName: 'push',
        env: { MERGE_STATE_RETRY_MS: '5000', RECHECK_TOKEN: 'ghs_test' },
        overrides: blockedGreen(),
      })
    )
  );
  assert.deepEqual(
    delays.filter(ms => ms >= 1000),
    [],
    'a sweep must not sleep on BLOCKED'
  );
  assert.deepEqual(sweep.result.reads, [1]);
  assert.deepEqual(sweep.result.mutations, []);
  assert.deepEqual(sweep.calls, []);
});

test('the BLOCKED follow-up uses the job token, not the Jovie Bot app token', () => {
  const enroll = workflow.jobs.enroll;
  assert.equal(enroll.permissions.actions, 'write');
  assert.equal(enroll.permissions.contents, 'read');
  assert.equal(
    workflow.on.workflow_dispatch.inputs.blocked_recheck.default,
    '0'
  );
  const wait = enroll.steps.find(
    step => step.name === 'Wait for a stale BLOCKED merge state to settle'
  );
  assert.match(String(wait.if), /workflow_dispatch/);
  assert.match(String(wait.if), /blocked_recheck == '1'/);
  assert.match(wait.run, /1\) sleep 60/);
  assert.match(wait.run, /2\) sleep 120/);
  assert.match(wait.run, /3\|4\) sleep 180/);
  assert.equal(wait.env.BLOCKED_RECHECK, '${{ inputs.blocked_recheck }}');
  const step = enroll.steps.find(item => item.with?.script);
  assert.equal(
    step.env.BLOCKED_RECHECK,
    "${{ inputs.blocked_recheck || '0' }}"
  );
  assert.equal(step.env.RECHECK_TOKEN, '${{ github.token }}');
  assert.equal(
    step.with['github-token'],
    '${{ steps.app-token.outputs.token }}'
  );
  const token = enroll.steps.find(item => item.id === 'app-token');
  assert.equal(token.with['permission-actions'], undefined);
  assert.equal(token.with['permission-merge-queues'], undefined);
  assert.equal(token.with['permission-workflows'], 'write');
  assert.equal(script.includes('actions.createWorkflowDispatch'), false);
  assert.equal(script.includes('blocked-recheck-exhausted'), true);
  const uses = enroll.steps.filter(item =>
    String(item.uses ?? '').includes('actions/github-script@')
  );
  assert.equal(uses.length, 1);
});

test('a 70-PR sweep with UNKNOWN entries reads in parallel, never sleeps, and stays inside its budget', async () => {
  // 2026-10-12 22:31Z onward: every push-to-main sweep (45-70 PRs, ~3 s per
  // read, 3 s + 6 s UNKNOWN re-read sleeps) was cancelled at the 5-minute
  // timeout and re-armed nothing.
  const roster = Array.from({ length: 70 }, (_, i) => ({
    ...candidate(i + 1),
    updated_at: `2026-10-12T${String(10 + (i % 10)).padStart(2, '0')}:00:00Z`,
  }));
  let inFlight = 0;
  let peak = 0;
  const { value: result, delays: sweepDelays } = await recordTimers(() =>
    fixture({
      roster,
      eventName: 'push',
      // A sleep would request a 600 s timer; asserted below via the delays.
      env: { MERGE_STATE_RETRY_MS: '600000' },
      readCurrentSnapshot: async (number, readCount) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        // Yield to the event loop so reads can overlap, without a timer.
        await new Promise(resolve => setImmediate(resolve));
        inFlight -= 1;
        // Every PR reads UNKNOWN first (main just moved); a third stay BLOCKED,
        // a third settle CLEAN on the second read, a third stay UNKNOWN.
        const firstRead = readCount <= 70;
        const state =
          number % 3 === 0
            ? 'BLOCKED'
            : firstRead || number % 3 === 2
              ? 'UNKNOWN'
              : 'CLEAN';
        return { ...current(number), mergeStateStatus: state };
      },
    })
  );
  assert.deepEqual(
    sweepDelays.filter(ms => ms >= 1000),
    [],
    'a sweep must never sleep on UNKNOWN or BLOCKED'
  );
  assert.ok(
    peak > 1 && peak <= 6,
    `reads overlap instead of running serially (prefetch concurrency ${peak})`
  );
  // One prefetch per PR plus one fresh read per UNKNOWN; no retry loop.
  assert.equal(result.reads.length, 70 + 70 - 23);
  const cleanNumbers = roster.map(pr => pr.number).filter(n => n % 3 === 1);
  assert.deepEqual(
    result.mutations.map(m => m.id).sort(),
    cleanNumbers.map(n => `PR_${n}`).sort()
  );
});

test('a sweep goes longest-waiting first and stops at its budget', async context => {
  const roster = [
    { ...candidate(3), updated_at: '2026-10-12T12:00:00Z' },
    { ...candidate(1), updated_at: '2026-10-12T10:00:00Z' },
    { ...candidate(2), updated_at: '2026-10-12T11:00:00Z' },
  ];
  const ordered = await fixture({ roster, eventName: 'push' });
  assert.deepEqual(
    ordered.mutations.map(m => m.id),
    ['PR_1', 'PR_2', 'PR_3']
  );
  // Each read "takes" 600 ms of fake time, so the budget is spent
  // deterministically regardless of runner load.
  context.mock.timers.enable({
    apis: ['Date'],
    now: Date.parse('2026-10-12T12:00:00Z'),
  });
  const spent = await fixture({
    roster,
    eventName: 'push',
    env: { SWEEP_BUDGET_MS: '1000', SWEEP_READ_CONCURRENCY: '1' },
    readCurrentSnapshot: async number => {
      context.mock.timers.tick(600);
      return current(number);
    },
  });
  // Prefetch stops at half the budget; the loop reads PR 2 itself, then stops.
  assert.deepEqual(
    spent.mutations.map(m => m.id),
    ['PR_1', 'PR_2']
  );
  assert.ok(
    spent.warnings.some(w => w.includes('sweep budget spent after 2/3'))
  );
});

test('a queue-breaker dequeue is re-admitted after the freeze and its marker removed', async () => {
  // 2026-10-13: four quota storms each ended with queue-watch restoring every
  // circuit-breaker dequeue by hand (manual removal, unchanged head).
  const breaker = (
    reason,
    labels = ['queue-breaker'],
    markedAt = '2026-10-02T13:01:00Z'
  ) => {
    const removal = {
      __typename: 'RemovedFromMergeQueueEvent',
      createdAt: '2026-10-02T13:00:00Z',
      reason,
    };
    const marker = markedAt
      ? {
          __typename: 'LabeledEvent',
          createdAt: markedAt,
          label: { name: 'queue-breaker' },
        }
      : null;
    return {
      timelineItems: { nodes: [removal] },
      breakerEvents: {
        nodes: marker
          ? markedAt < removal.createdAt
            ? [marker, removal]
            : [removal, marker]
          : [removal],
      },
      labels: {
        pageInfo: { hasNextPage: false },
        nodes: labels.map(name => ({ name })),
      },
    };
  };
  const marked = await fixture({
    overrides: { 1: breaker('MANUAL') },
    eventName: 'push',
  });
  assert.deepEqual(marked.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.deepEqual(marked.labelRemovals, [
    {
      owner: 'JovieInc',
      repo: 'Jovie',
      issue_number: 1,
      name: 'queue-breaker',
    },
  ]);
  const equalTimestamps = await fixture({
    overrides: {
      1: breaker('MANUAL', ['queue-breaker'], '2026-10-02T13:00:00Z'),
    },
    eventName: 'push',
  });
  assert.deepEqual(
    equalTimestamps.mutations,
    [{ id: 'PR_1', oid: sha }],
    'combined timeline order proves a marker added in the same timestamp tick'
  );
  const staleSameTickState = breaker(
    'MANUAL',
    ['queue-breaker'],
    '2026-10-02T13:00:00Z'
  );
  staleSameTickState.breakerEvents.nodes.reverse();
  const staleSameTick = await fixture({
    overrides: { 1: staleSameTickState },
    eventName: 'push',
  });
  assert.deepEqual(
    staleSameTick.mutations,
    [],
    'a same-timestamp marker before the removal cannot authorize restoration'
  );
  const plain = await fixture({
    overrides: { 1: breaker('MANUAL', []) },
    eventName: 'push',
  });
  assert.deepEqual(
    plain.mutations,
    [],
    "a plain manual dequeue keeps today's behavior"
  );
  const failed = await fixture({
    overrides: { 1: breaker('FAILED_CHECKS') },
    statuses: [
      {
        context: 'jovie-queue-failure-hold/v1',
        state: 'success',
        creator: { type: 'Bot', login: 'jovie-bot[bot]' },
        description: 'class=deterministic-source;n=1;run=456;try=1',
        target_url: 'https://github.com/JovieInc/Jovie/actions/runs/456',
      },
    ],
    eventName: 'push',
  });
  assert.deepEqual(
    failed.mutations,
    [],
    'the marker never bypasses a recorded source failure'
  );
  const notGreen = await fixture({
    overrides: { 1: { ...breaker('MANUAL'), mergeStateStatus: 'BLOCKED' } },
    eventName: 'push',
  });
  assert.deepEqual(notGreen.mutations, []);
  assert.deepEqual(
    notGreen.labelRemovals,
    [],
    'the marker stays until the head is green'
  );
  const cleanupDenied = await fixture({
    overrides: { 1: breaker('MANUAL') },
    eventName: 'push',
    labelRemovalError: new Error('secondary rate limit'),
  });
  assert.deepEqual(
    cleanupDenied.mutations,
    [],
    'a marker that cannot be consumed never authorizes enqueue'
  );
  assert.ok(
    cleanupDenied.warnings.some(message =>
      message.includes('queue-breaker not consumed: secondary rate limit')
    )
  );
  const enqueueDenied = await fixture({
    overrides: { 1: breaker('MANUAL') },
    eventName: 'push',
    failMutation: true,
  });
  assert.deepEqual(
    enqueueDenied.labelRemovals,
    marked.labelRemovals,
    'the one-shot marker is consumed before an enqueue attempt'
  );
  const staleMarker = await fixture({
    overrides: {
      1: breaker('MANUAL', ['queue-breaker'], '2026-10-02T12:59:00Z'),
    },
    eventName: 'push',
  });
  assert.deepEqual(
    staleMarker.mutations,
    [],
    'a marker created before the latest dequeue cannot authorize restoration'
  );
  assert.deepEqual(staleMarker.labelRemovals, []);
  const repairedHead = await fixture({
    overrides: {
      1: {
        ...breaker('MANUAL'),
        commits: {
          nodes: [{ commit: { committedDate: '2026-10-02T13:02:00Z' } }],
        },
      },
    },
    eventName: 'push',
  });
  assert.deepEqual(
    repairedHead.mutations,
    [{ id: 'PR_1', oid: sha }],
    'head movement uses normal admission instead of stale breaker restore'
  );
  assert.deepEqual(
    repairedHead.labelRemovals,
    marked.labelRemovals,
    'normal admission clears the stale breaker marker after enqueue'
  );
});

test('a queue-breaker restore is fenced against revocation and a new hold', async () => {
  const runRace = async labels => {
    const live = {
      ...current(1),
      timelineItems: {
        nodes: [
          {
            __typename: 'RemovedFromMergeQueueEvent',
            createdAt: '2026-10-02T13:00:00Z',
            reason: 'MANUAL',
          },
        ],
      },
      breakerEvents: {
        nodes: [
          {
            __typename: 'RemovedFromMergeQueueEvent',
            createdAt: '2026-10-02T13:00:00Z',
            reason: 'MANUAL',
          },
          {
            __typename: 'LabeledEvent',
            createdAt: '2026-10-02T13:01:00Z',
            label: { name: 'queue-breaker' },
          },
        ],
      },
      labels: {
        pageInfo: { hasNextPage: false },
        nodes: [{ name: 'queue-breaker' }],
      },
    };
    let changed = false;
    return fixture({
      eventName: 'push',
      readCurrentSnapshot: () => live,
      beforeStatusResponse: () => {
        if (changed) return;
        changed = true;
        live.labels.nodes = labels.map(name => ({ name }));
      },
    });
  };
  const revoked = await runRace([]);
  assert.deepEqual(revoked.mutations, []);
  assert.deepEqual(revoked.labelRemovals, []);
  const held = await runRace(['queue-breaker', 'hold']);
  assert.deepEqual(held.mutations, []);
  assert.deepEqual(held.labelRemovals, []);
});

test('does not remove lane-fix-red and does not enroll while the label remains', async () => {
  for (const mergeStateStatus of [
    'CLEAN',
    'HAS_HOOKS',
    'UNSTABLE',
    'BLOCKED',
  ]) {
    const result = await fixture({
      roster: [{ ...candidate(1), labels: [{ name: 'lane-fix-red' }] }],
      readCurrentSnapshot: () => ({
        ...current(1),
        mergeStateStatus,
        labels: {
          pageInfo: { hasNextPage: false },
          nodes: [{ name: 'lane-fix-red' }],
        },
      }),
    });
    assert.deepEqual(result.labelRemovals, [], mergeStateStatus);
    assert.deepEqual(result.mutations, [], mergeStateStatus);
  }
});

test('a skip behind a blocking label names the label, not the CLEAN merge state', async () => {
  const labeled = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'lane-fix-red' }],
  };
  const result = await fixture({
    roster: [{ ...candidate(1), labels: [] }],
    readCurrentSnapshot: () => ({ ...current(1), labels: labeled }),
  });
  assert.deepEqual(result.mutations, []);
  const stale = await fixture({
    roster: [candidate(1)],
    readCurrentSnapshot: () => ({ ...current(1), headRefOid: 'b'.repeat(40) }),
  });
  assert.deepEqual(stale.mutations, []);
  assert.ok(script.includes('blocking-label:'));
  assert.ok(script.includes('head-moved:'));
  assert.ok(script.includes('merge-state-not-admissible:'));
  assert.ok(!script.includes('`mergeStateStatus=${pr.mergeStateStatus}`'));
});

test('enrolls a required-green head once lane-fix-red is gone', async () => {
  const result = await fixture({
    roster: [{ ...candidate(1), labels: [] }],
    readCurrentSnapshot: () => ({
      ...current(1),
      mergeStateStatus: 'CLEAN',
      labels: { pageInfo: { hasNextPage: false }, nodes: [] },
    }),
  });
  assert.deepEqual(result.labelRemovals, []);
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('a released manual dequeue and unheld automatic ejection re-enroll; source failure holds block', async () => {
  const removal = reason => ({
    timelineItems: { nodes: [{ createdAt: '2026-10-02T13:00:00Z', reason }] },
  });
  const release = (name, createdAt = '2026-10-02T13:05:00Z') => ({
    releases: { nodes: [{ createdAt, label: { name } }] },
  });
  const enqueued = async override =>
    (await fixture({ overrides: { 1: override }, eventName: 'push' })).mutations
      .length;
  assert.equal(await enqueued({ ...removal('MANUAL'), ...release('hold') }), 1);
  assert.equal(
    await enqueued({ ...removal('manual'), ...release('Queue-Poison') }),
    1
  );
  assert.equal(await enqueued(removal('manual')), 0);
  // lane-fix-red is a machine block, so removing it after a manual dequeue
  // is an explicit release of that same head.
  assert.equal(
    await enqueued({ ...removal('manual'), ...release('lane-fix-red') }),
    1
  );
  assert.equal(
    await enqueued({ ...removal('FAILED_CHECKS'), ...release('lane-fix-red') }),
    1
  );
  assert.equal(
    await enqueued({
      ...removal('manual'),
      ...release('hold', '2026-10-02T12:59:00Z'),
    }),
    0
  );
  assert.equal(
    await enqueued({ ...removal('FAILED_CHECKS'), ...release('hold') }),
    1
  );
  assert.equal(
    await enqueued({ ...removal(undefined), ...release('hold') }),
    0
  );
  const sourceFailure = {
    context: 'jovie-queue-failure-hold/v1',
    state: 'success',
    creator: { type: 'Bot', login: 'jovie-bot[bot]' },
    description: 'class=deterministic-source;n=1;run=456;try=1',
    target_url: 'https://github.com/JovieInc/Jovie/actions/runs/456',
  };
  const held = await fixture({
    statuses: [sourceFailure],
    overrides: { 1: { ...removal('manual'), ...release('hold') } },
  });
  assert.deepEqual(held.mutations, []);
});

test('ejection re-enrollment admits bots within bounds and preserves human dequeues', async () => {
  const removal = {
    createdAt: new Date(Date.now() - 600_000).toISOString(),
    reason: 'manual',
    actor: { __typename: 'Bot', login: 'jovie-bot[bot]' },
  };
  /** @type {Array<[typeof removal, number, number]>} */
  const cases = [
    [removal, 1, 1],
    [{ ...removal, actor: { __typename: 'User', login: 'tim' } }, 1, 0],
    [removal, 3, 0],
    [{ ...removal, createdAt: new Date().toISOString() }, 1, 0],
  ];
  for (const [event, count, expected] of cases) {
    const result = await fixture({
      overrides: {
        1: {
          timelineItems: { nodes: [event] },
          breakerEvents: {
            nodes: Array.from({ length: count }, () => ({
              ...event,
              __typename: 'RemovedFromMergeQueueEvent',
            })),
          },
        },
      },
    });
    assert.equal(
      result.mutations.length,
      expected,
      JSON.stringify({ event, count })
    );
  }
});

test('main is read only to resolve a held candidate, never on an ineligible wake', async () => {
  // 2026-10-11: ~47 enroll runs/h; most wakes land before the head is green.
  const blocked = await fixture({
    eventName: 'pull_request_target',
    payload: { pull_request: { number: 1 } },
    readSourceEvidence: () => null,
    overrides: { 1: { mergeStateStatus: 'BLOCKED' } },
  });
  assert.deepEqual(blocked.mainReads, []);
  assert.deepEqual(blocked.reads, [1]);
  const clean = await fixture({ roster: [candidate(1), candidate(2)] });
  assert.deepEqual(clean.mainReads, []);
  assert.equal(clean.mutations.length, 2);
  const held = await fixture({
    statuses: [
      {
        context: 'jovie-queue-failure-hold/v1',
        state: 'success',
        creator: { type: 'Bot', login: 'jovie-bot[bot]' },
        description: `class=base-branch;n=1;run=456;try=1;main=${'e'.repeat(40)}`,
        target_url: 'https://github.com/JovieInc/Jovie/actions/runs/456',
      },
    ],
    roster: [candidate(1), candidate(2)],
  });
  assert.deepEqual(held.mainReads, ['heads/main']);
});

test('queue mutation tokens can act on heads that edit workflow files', () => {
  for (const job of ['enroll', 'rearm-green-victims']) {
    const token = workflow.jobs[job].steps.find(
      step => step.id === 'app-token'
    );
    assert.equal(token.with['permission-workflows'], 'write', job);
  }
});

test('permits a repaired head committed after rejection, and dry runs never mutate', async () => {
  const overrides = {
    1: { timelineItems: { nodes: [{ createdAt: '2026-10-02T11:00:00Z' }] } },
  };
  assert.equal((await fixture({ overrides })).mutations.length, 1);
  assert.deepEqual((await fixture({ overrides, dry: true })).mutations, []);
});

test('read failures abort without enqueue and a raced mutation does not stop the next PR', async () => {
  await assert.rejects(fixture({ failRead: true }), /Resource limits/);
  const result = await fixture({
    roster: [candidate(1), candidate(2)],
    failMutation: true,
  });
  assert.equal(result.mutations.length, 2);
  assert.equal(result.warnings.length, 2);
});

test('no create-github-app-token step requests merge-queue permission', () => {
  for (const [jobId, job] of Object.entries(workflow.jobs)) {
    for (const step of job.steps ?? []) {
      if (!String(step.uses ?? '').includes('create-github-app-token@'))
        continue;
      assert.equal(
        step.with?.['permission-merge-queues'],
        undefined,
        `${jobId} app-token must not request permission-merge-queues (422 when installation lacks grant)`
      );
    }
  }
});

test('failure-hold dequeue uses the CI lane app token without a merge-queue grant', () => {
  const hold = workflow.jobs['hold-failed-revision'];
  const token = hold.steps.find(step => step.id === 'app-token');
  const persist = hold.steps.find(step => step.id === 'failure-hold');
  assert.equal(
    String(token.uses).startsWith('actions/create-github-app-token@'),
    true
  );
  assert.equal(token.with['app-id'], '${{ vars.CI_APP_ID }}');
  assert.equal(token.with['permission-actions'], 'read');
  assert.equal(token.with['permission-contents'], 'write');
  assert.equal(token.with['permission-pull-requests'], 'write');
  assert.equal(token.with['permission-statuses'], 'write');
  assert.equal(token.with['permission-merge-queues'], undefined);
  assert.equal(token.with['permission-administration'], undefined);
  assert.equal(persist.env.GH_TOKEN, '${{ steps.app-token.outputs.token }}');
});

test('a blocking label on a queued PR dequeues only that PR', () => {
  const job = workflow.jobs['dequeue-held'];
  assert.match(job.if, /github\.event\.action == 'labeled'/);
  for (const label of [
    'hold',
    'gated',
    'incident',
    'queue-poison',
    'lane-fix-red',
  ]) {
    assert.ok(job.if.includes(`"${label}"`), label);
  }
  assert.deepEqual(job.permissions, {});
  const [token, dequeue] = job.steps;
  assert.equal(token.with['permission-pull-requests'], 'write');
  assert.equal(
    dequeue.with['github-token'],
    '${{ steps.app-token.outputs.token }}'
  );
  assert.match(dequeue.with.script, /isInMergeQueue/);
  assert.match(dequeue.with.script, /dequeuePullRequest/);
  assert.doesNotMatch(
    dequeue.with.script,
    /enqueuePullRequest|disablePullRequestAutoMerge/
  );
});

test('wakes on completed Source Validation and on the push-to-main reconciliation sweep', () => {
  assert.ok(workflow.on.workflow_run.workflows.includes('Source Validation'));
  assert.deepEqual(workflow.on.workflow_run.types, ['completed']);
  assert.deepEqual(workflow.on.pull_request_target.types, [
    'converted_to_draft',
    'labeled',
    'unlabeled',
    'reopened',
    'ready_for_review',
  ]);
  assert.ok(!workflow.on.pull_request_target.types.includes('synchronize'));
  // A label is never an enroll wake; only a blocking one dequeues its PR.
  assert.match(workflow.jobs.enroll.if, /github\.event\.action != 'labeled'/);
  // Leaving draft is the only wake for an already-green head (JOV-INV-029);
  // draft events never boot the enroll runner.
  assert.match(
    workflow.jobs.enroll.if,
    /github\.event_name != 'pull_request_target' \|\| github\.event\.pull_request\.draft == false/
  );
  // JOV-7589: a dequeue while checks are already green emits no completion
  // event, so every landing on main runs the full-roster sweep.
  assert.deepEqual(workflow.on.push, { branches: ['main'] });
  assert.match(workflow.jobs.enroll.if, /conclusion == 'success'/);
  const ready = load(
    readFileSync('.github/workflows/auto-ready-agent-drafts.yml', 'utf8')
  );
  assert.ok(ready.on.workflow_run.workflows.includes('Source Validation'));
  assert.match(ready.jobs['green-source'].if, /source-validation\.yml/);
});

test('draft cleanup stays with the admission owner and trusted exact-head backend', () => {
  const job = workflow.jobs['dequeue-draft'];
  assert.match(job.if, /converted_to_draft/);
  assert.doesNotMatch(job.if, /QUEUE_FREEZE/);
  const checkout = job.steps.find(step =>
    step.uses?.startsWith('actions/checkout@')
  );
  assert.equal(
    checkout.with.ref,
    '${{ github.event.repository.default_branch }}'
  );
  const cleanup = job.steps.find(step =>
    step.run?.includes('reconcileDraftQueueEntry')
  );
  assert.equal(cleanup.env.GH_TOKEN, '${{ steps.app-token.outputs.token }}');
  assert.match(cleanup.run, /GITHUB_EVENT_PATH/);
  assert.doesNotMatch(
    cleanup.run,
    /enqueuePullRequest|pr ready|enablePullRequestAutoMerge/
  );
  const token = job.steps.find(step => step.id === 'app-token');
  assert.equal(token.with['permission-pull-requests'], 'write');
  assert.equal(token.with['permission-merge-queues'], undefined);
});

const retryFailure = {
  context: 'jovie-queue-failure-hold/v1',
  state: 'success',
  creator: { login: 'jovie-bot[bot]', type: 'Bot' },
  description: 'class=transient-infrastructure;n=1;run=123;try=1',
  target_url: 'https://github.com/JovieInc/Jovie/actions/runs/123',
};
test('trusted job receipt prevents enrollment while status replication is empty', async () => {
  const receipt = {
    schema: 'jovie-merge-group-failure-hold/v1',
    repository: 'JovieInc/Jovie',
    prNumber: 1,
    sourceHeadSha: sha,
    classification: 'deterministic-source',
    failureNumber: 1,
    workflowRunId: 123,
    workflowRunAttempt: 1,
  };
  const held = await fixture({ failureReceipt: JSON.stringify(receipt) });
  assert.deepEqual(held.mutations, []);
  const retry = await fixture({
    failureReceipt: JSON.stringify({
      ...receipt,
      classification: 'transient-infrastructure',
    }),
    eventName: 'workflow_run',
    payload: {
      workflow_run: {
        event: 'merge_group',
        head_sha: 'b'.repeat(40),
        head_branch: `gh-readonly-queue/main/pr-1-${sha}`,
        pull_requests: [],
      },
    },
  });
  assert.deepEqual(retry.gets, [1]);
  assert.equal(retry.mutations.length, 1);
  assert.deepEqual(
    retry.statusWrites.map(item => item.description),
    ['spent:run=123;try=1']
  );
  assert.deepEqual(retry.inventories, []);
  const changed = await fixture({
    failureReceipt: JSON.stringify({
      ...receipt,
      sourceHeadSha: 'b'.repeat(40),
    }),
  });
  assert.equal(changed.mutations.length, 1);
  await assert.rejects(fixture({ failureReceipt: 'malformed' }));
  assert.equal(
    workflow.jobs['hold-failed-revision'].outputs.failure_receipt,
    '${{ steps.failure-hold.outputs.failure_receipt }}'
  );
  assert.match(
    workflow.jobs.enroll.steps.find(step => step.with?.script).env
      .FAILURE_HOLD_RECEIPT,
    /needs.hold-failed-revision.outputs.failure_receipt/
  );
});
test('definitive rejected mutation releases retry while ambiguous errors preserve its reservation', async () => {
  const error = Object.assign(new Error('rejected'), {
    data: { enqueuePullRequest: null },
    errors: [{ type: 'UNPROCESSABLE', path: ['enqueuePullRequest'] }],
  });
  const rejected = await fixture({
    statuses: [retryFailure],
    mutationError: error,
  });
  assert.deepEqual(
    rejected.statusWrites.map(item => item.description),
    ['spent:run=123;try=1', 'released:run=123;try=1']
  );
  const uncertain = await fixture({
    statuses: [retryFailure],
    failMutation: true,
  });
  assert.deepEqual(
    uncertain.statusWrites.map(item => item.description),
    ['spent:run=123;try=1']
  );
  const success = await fixture({ statuses: [retryFailure] });
  assert.deepEqual(
    success.statusWrites.map(item => item.description),
    ['spent:run=123;try=1']
  );
});

test('a moved base permits one reserved enqueue and only explicit rejection releases it', async () => {
  const recordedMainSha = 'd'.repeat(40);
  const baseHold = {
    ...retryFailure,
    description: `class=base-branch;n=1;run=123;try=1;main=${recordedMainSha}`,
  };
  const retry = await fixture({ statuses: [baseHold] });
  assert.deepEqual(retry.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.deepEqual(retry.statusWrites, [
    {
      owner: 'JovieInc',
      repo: 'Jovie',
      sha,
      state: 'success',
      context: 'jovie-queue-failure-retry/v1',
      description: 'spent:run=123;try=1',
      target_url: baseHold.target_url,
    },
  ]);
  const spent = { ...retry.statusWrites[0], creator: baseHold.creator };
  const blocked = await fixture({ statuses: [spent, baseHold] });
  assert.deepEqual(blocked.mutations, []);
  assert.deepEqual(blocked.statusWrites, []);

  const rejected = await fixture({
    statuses: [baseHold],
    mutationError: Object.assign(new Error('rejected'), {
      data: { enqueuePullRequest: null },
      errors: [{ type: 'UNPROCESSABLE', path: ['enqueuePullRequest'] }],
    }),
  });
  assert.deepEqual(rejected.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.deepEqual(
    rejected.statusWrites.map(item => item.description),
    ['spent:run=123;try=1', 'released:run=123;try=1']
  );
  const released = {
    ...rejected.statusWrites[1],
    creator: baseHold.creator,
  };
  const reattempt = await fixture({ statuses: [released, spent, baseHold] });
  assert.deepEqual(reattempt.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.deepEqual(reattempt.statusWrites, retry.statusWrites);

  for (const currentMainSha of [recordedMainSha, '', 'unknown']) {
    const held = await fixture({
      statuses: [released, spent, baseHold],
      currentMainSha,
    });
    assert.deepEqual(held.mutations, []);
    assert.deepEqual(held.statusWrites, []);
  }
});

test('a PR wake reads only its current candidate instead of rescanning the whole queue', async () => {
  const roster = Array.from({ length: 113 }, (_, i) => candidate(i + 1));
  for (const { eventName, payload } of [
    {
      eventName: 'pull_request_target',
      payload: { pull_request: { number: 7 } },
    },
    {
      eventName: 'workflow_run',
      payload: { workflow_run: { pull_requests: [{ number: 7 }] } },
    },
  ]) {
    const result = await fixture({ roster, eventName, payload });
    assert.deepEqual(result.inventories, []);
    assert.deepEqual(result.gets, [7]);
    assert.deepEqual(result.reads, [7]);
    assert.equal(result.mutations.length, 1);
  }
});

test('a push-to-main sweep re-enqueues a dequeued PR whose repaired head turned green', async () => {
  // JOV-7589 regression: after a merge-queue ejection the lane pushes a newer
  // head and the checks go green without a wake. The sweep must find and
  // re-enroll it; a still-removed head stays blocked without a bounded retry.
  const overrides = {
    1: { timelineItems: { nodes: [{ createdAt: '2026-10-02T11:00:00Z' }] } },
    2: {
      timelineItems: { nodes: [{ createdAt: '2026-10-02T13:00:00Z' }] },
    },
  };
  const result = await fixture({
    roster: [candidate(1), candidate(2)],
    overrides,
    eventName: 'push',
  });
  assert.equal(result.inventories.length, 1);
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('an unattributable automatic wake cannot authorize a global queue scan', async () => {
  for (const { eventName, payload } of [
    {
      eventName: 'workflow_run',
      payload: { workflow_run: { head_sha: 'bad', pull_requests: [] } },
    },
    { eventName: 'pull_request_target', payload: {} },
    { eventName: 'unknown', payload: {} },
  ]) {
    const result = await fixture({ eventName, payload });
    assert.deepEqual(result.inventories, []);
    assert.deepEqual(result.reads, []);
    assert.deepEqual(result.mutations, []);
  }
});

test('PR-target workflow receipts resolve only an exact same-repo source association', async () => {
  const valid = {
    ...candidate(7),
    state: 'open',
    base: { ref: 'main' },
    head: { ...candidate(7).head, ref: 'codex/source' },
  };
  const roster = [
    null,
    { state: 'open' },
    valid,
    { ...valid, number: 8, head: { ...valid.head, sha: 'b'.repeat(40) } },
    { ...valid, number: 9, head: { ...valid.head, ref: 'other' } },
    {
      ...valid,
      number: 10,
      head: { ...valid.head, repo: { full_name: 'fork/Jovie' } },
    },
    { ...valid, number: 11, state: 'closed' },
    { ...valid, number: 12, base: { ref: 'feature' } },
  ];
  const result = await fixture({
    roster,
    eventName: 'workflow_run',
    payload: {
      workflow_run: {
        head_sha: sha,
        head_branch: 'codex/source',
        pull_requests: [],
      },
    },
  });
  assert.equal(result.inventories.length, 1);
  assert.deepEqual(result.gets, []);
  assert.deepEqual(result.reads, [7]);
  assert.equal(result.mutations.length, 1);
});

test('commit association uses the repos route and tolerates an empty page', async () => {
  assert.match(
    script,
    /github\.paginate\(github\.rest\.repos\.listPullRequestsAssociatedWithCommit/
  );
  assert.doesNotMatch(
    script,
    /github\.rest\.commits\.listPullRequestsAssociatedWithCommit/
  );
  const payload = {
    workflow_run: {
      head_sha: sha,
      head_branch: 'codex/source',
      pull_requests: [],
    },
  };
  for (const associatedPages of [[], null, { data: [] }]) {
    const result = await fixture({
      associatedPages,
      eventName: 'workflow_run',
      payload,
    });
    assert.equal(result.inventories.length, 1);
    assert.deepEqual(result.gets, []);
    assert.deepEqual(result.reads, []);
    assert.deepEqual(result.mutations, []);
  }
});

test('paginated commit associations enqueue each exact open main PR once', async () => {
  const head = {
    sha,
    ref: 'codex/source',
    repo: { full_name: 'JovieInc/Jovie' },
  };
  const row = number => ({
    ...candidate(number),
    state: 'open',
    base: { ref: 'main' },
    head,
  });
  const result = await fixture({
    associatedPages: [row(7), row(7), row(8)],
    eventName: 'workflow_run',
    payload: {
      workflow_run: {
        head_sha: sha,
        head_branch: 'codex/source',
        pull_requests: [],
      },
    },
  });
  assert.equal(result.inventories.length, 1);
  assert.deepEqual(result.gets, []);
  assert.deepEqual(result.reads, [7, 8]);
  assert.equal(result.mutations.length, 2);
});

test('a green wake that already carries the head skips pulls.get', async () => {
  const result = await fixture({
    eventName: 'workflow_run',
    payload: {
      workflow_run: {
        event: 'pull_request',
        head_sha: sha,
        pull_requests: [{ number: 7 }],
      },
    },
  });
  assert.deepEqual(result.gets, []);
  assert.deepEqual(result.reads, [7]);
  assert.equal(result.mutations.length, 1);
  const mismatch = await fixture({
    eventName: 'workflow_run',
    payload: {
      workflow_run: {
        event: 'pull_request',
        head_sha: 'b'.repeat(40),
        pull_requests: [{ number: 7 }],
      },
    },
  });
  assert.deepEqual(mismatch.gets, []);
  assert.deepEqual(mismatch.reads, [7]);
  assert.deepEqual(mismatch.mutations, []);
});

test('duplicated automatic PR associations do not multiply live reads or enqueue mutations', async () => {
  const result = await fixture({
    eventName: 'workflow_run',
    payload: {
      workflow_run: {
        pull_requests: [{ number: 7 }, { number: 7 }, { number: -1 }],
      },
    },
  });
  assert.deepEqual(result.gets, [7]);
  assert.deepEqual(result.reads, [7]);
  assert.equal(result.mutations.length, 1);
});

// GitHub keeps only one pending run per concurrency group. Evaluate the
// actual YAML expression so a repository-wide group cannot silently replace
// another PR's final wake.
const { concurrencyGroup, cancelInProgress } = workflowConcurrency(workflow);

const wake = (number, id) => ({
  event_name: 'workflow_run',
  event: { workflow_run: { id, pull_requests: number ? [{ number }] : [] } },
  run_id: id + 1000,
});

for (const slot of ['running', 'pending']) {
  test(`a late old-head success cannot replace the current ${slot} admission wake`, async () => {
    const currentWake = successfulPrWake(sha, 101);
    const staleWake = successfulPrWake('b'.repeat(40), 102, 7, 'PR Size Guard');
    const survivors = new Map([[concurrencyGroup(currentWake), currentWake]]);
    // The pending slot always replaces its predecessor. Running slots replace
    // only when the incoming event has cancel-in-progress enabled.
    if (slot === 'running' && cancelInProgress(staleWake))
      survivors.delete(concurrencyGroup(staleWake));
    survivors.set(concurrencyGroup(staleWake), staleWake);

    const mutations = [];
    for (const event of survivors.values()) {
      const result = await fixture({
        eventName: event.event_name,
        payload: event.event,
      });
      mutations.push(...result.mutations);
    }
    assert.deepEqual(mutations, [{ id: 'PR_7', oid: sha }]);
  });
}

test('success wake identity coalesces only the same PR and exact source head', () => {
  const current = successfulPrWake(sha, 101);
  assert.equal(
    concurrencyGroup(current),
    concurrencyGroup(successfulPrWake(sha, 102, 7, 'PR Size Guard'))
  );
  for (const independent of [
    successfulPrWake('b'.repeat(40), 103),
    successfulPrWake(sha, 104, 8),
    successfulPrWake('', 105),
  ])
    assert.notEqual(concurrencyGroup(current), concurrencyGroup(independent));
  assert.notEqual(
    concurrencyGroup(successfulPrWake('', 105)),
    concurrencyGroup(successfulPrWake('', 106))
  );
});

test('independent PR wakes survive replacement of GitHub pending runs', async () => {
  const pending = new Map();
  for (const event of [wake(7, 101), wake(8, 102)]) {
    pending.set(concurrencyGroup(event), event);
  }
  const reads = [];
  for (const event of pending.values()) {
    const result = await fixture({
      eventName: event.event_name,
      payload: event.event,
    });
    reads.push(...result.gets);
    assert.equal(result.mutations.length, 1);
  }
  assert.deepEqual(reads.sort(), [7, 8]);
});

test('same-PR wakes coalesce while unattributed receipts and manual reconciliation stay isolated', () => {
  assert.equal(concurrencyGroup(wake(7, 101)), concurrencyGroup(wake(7, 102)));
  assert.notEqual(
    concurrencyGroup(wake(null, 101)),
    concurrencyGroup(wake(null, 102))
  );
  const manual = id => ({
    event_name: 'workflow_dispatch',
    event: {},
    inputs: { pr_number: '' },
    run_id: id,
  });
  assert.equal(concurrencyGroup(manual(1)), concurrencyGroup(manual(2)));
  assert.notEqual(concurrencyGroup(manual(1)), concurrencyGroup(wake(7, 101)));
  const label = {
    event_name: 'pull_request_target',
    event: { pull_request: { number: 7 } },
    run_id: 1,
  };
  assert.equal(concurrencyGroup(label), concurrencyGroup(wake(7, 101)));
  assert.equal(cancelInProgress(label), false);
  assert.equal(cancelInProgress(wake(7, 101)), false);
  assert.equal(workflow.jobs.enroll['timeout-minutes'], 5);
  const sameHead = (id, name) => ({
    event_name: 'workflow_run',
    event: {
      workflow_run: {
        id,
        name,
        head_sha: 'a'.repeat(40),
        pull_requests: [],
      },
    },
    run_id: id + 1000,
  });
  assert.equal(
    concurrencyGroup(sameHead(101, 'CI')),
    concurrencyGroup(sameHead(102, 'CI'))
  );
  assert.notEqual(
    concurrencyGroup(sameHead(101, 'CI')),
    concurrencyGroup(sameHead(102, 'PR Size Guard'))
  );
  const green = (id, name, number) => ({
    event_name: 'workflow_run',
    event: {
      workflow_run: {
        id,
        name,
        conclusion: 'success',
        event: 'pull_request',
        head_sha: 'a'.repeat(40),
        pull_requests: number ? [{ number }] : [],
      },
    },
    run_id: id + 1000,
  });
  assert.equal(
    concurrencyGroup(green(101, 'CI', 7)),
    concurrencyGroup(green(102, 'PR Size Guard', 7))
  );
  assert.equal(
    concurrencyGroup(green(101, 'CI')),
    concurrencyGroup(green(102, 'Fork PR Gate'))
  );
  assert.notEqual(
    concurrencyGroup(green(101, 'CI', 7)),
    concurrencyGroup(label)
  );
  assert.notEqual(
    concurrencyGroup(green(101, 'CI', 7)),
    concurrencyGroup(green(102, 'CI', 8))
  );
  assert.equal(cancelInProgress(green(101, 'CI', 7)), true);
  assert.equal(cancelInProgress(green(101, 'CI')), true);
  const mergeGroup = conclusion => ({
    event_name: 'workflow_run',
    event: {
      workflow_run: {
        id: 50,
        name: 'CI',
        conclusion,
        event: 'merge_group',
        head_sha: 'b'.repeat(40),
        pull_requests: [],
      },
    },
    run_id: 9,
  });
  assert.equal(cancelInProgress(mergeGroup('failure')), false);
  assert.equal(cancelInProgress(mergeGroup('success')), false);
  assert.notEqual(
    concurrencyGroup(green(101, 'CI', 7)),
    concurrencyGroup(mergeGroup('failure'))
  );
});

function recoveryDeferred() {
  /** @type {() => void} */
  let resolve = () => {};
  /** @type {Promise<void>} */
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
}

async function exerciseRecoveryBoundary(boundary, change) {
  const reached = recoveryDeferred();
  const released = recoveryDeferred();
  /** @type {ReturnType<typeof current> & { autoMergeRequest: { enabledAt: string } | null }} */
  const live = {
    ...current(1),
    autoMergeRequest: { enabledAt: '2026-10-02T12:50:00Z' },
    timelineItems: { nodes: [{ createdAt: '2026-10-02T13:00:00Z' }] },
  };
  const recovery = {
    context: 'jovie-queue-admission-recovery/v1',
    state: 'success',
    creator: { type: 'Bot', login: 'jovie-bot[bot]' },
    description: `pr=1;run=789;try=1;at=${Date.parse('2026-10-02T13:00:01Z')}`,
    target_url: 'https://github.com/JovieInc/Jovie/actions/runs/789',
  };
  /** @type {{ mutations: { id: string, oid: string }[], notices: string[],
   * warnings: string[], statusWrites: { description: string }[] }} */
  const effects = {
    mutations: [],
    notices: [],
    warnings: [],
    statusWrites: [],
  };
  const readError = new Error('current recovery read denied');
  let failFreshRead = false;
  let paused = false;
  async function pause(point) {
    if (point !== boundary || paused) return;
    paused = true;
    reached.resolve();
    await released.promise;
  }
  const pending = fixture({
    eventName: 'push',
    statuses: [recovery],
    effectSink: effects,
    beforeStatusResponse: () => pause('statuses'),
    afterStatusWrite: () => pause('reservation'),
    readCurrentSnapshot: () => {
      if (failFreshRead) throw readError;
      return live;
    },
  });
  // Capture rejection immediately; either workflow-level or per-PR read failure
  // is acceptable provided it cannot authorize enqueue or refund a reservation.
  const settled = pending.then(
    result => ({ result, error: undefined }),
    error => ({ result: undefined, error })
  );
  try {
    const didReach = await Promise.race([
      reached.promise.then(() => true),
      settled.then(() => false),
    ]);
    assert.equal(
      didReach,
      true,
      'fixture must reach its held recovery boundary'
    );
    assert.deepEqual(effects.mutations, []);
    if (change === 'intent-cleared') live.autoMergeRequest = null;
    if (change === 'newer-removal') {
      live.timelineItems.nodes = [{ createdAt: '2026-10-02T13:01:00Z' }];
    }
    if (change === 'replacement-head') live.headRefOid = 'b'.repeat(40);
    if (change === 'blocking-label') live.labels.nodes = [{ name: 'hold' }];
    if (change === 'read-failure') failFreshRead = true;
    released.resolve();
    const completion = await settled;
    return { ...effects, error: completion.error, readError };
  } finally {
    released.resolve();
    await Promise.allSettled([pending]);
  }
}

function assertNoRecoveryEnqueue(result, boundary) {
  assert.deepEqual(result.mutations, []);
  assert.deepEqual(
    result.notices.filter(message => message.startsWith('ENQUEUED ')),
    []
  );
  assert.deepEqual(
    result.statusWrites.map(status => status.description),
    boundary === 'reservation' ? ['spent:run=789;try=1'] : []
  );
}

for (const boundary of ['statuses', 'reservation']) {
  test(`unchanged recovery survives the awaited ${boundary} boundary`, async () => {
    const result = await exerciseRecoveryBoundary(boundary, 'unchanged');
    assert.equal(result.error, undefined);
    assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
    assert.deepEqual(
      result.statusWrites.map(status => status.description),
      ['spent:run=789;try=1']
    );
    assert.deepEqual(result.warnings, []);
    assert.equal(
      result.notices.filter(message => message.startsWith('ENQUEUED ')).length,
      1
    );
  });

  for (const change of [
    'intent-cleared',
    'newer-removal',
    'replacement-head',
    'blocking-label',
  ]) {
    test(`recovery fences ${change} during awaited ${boundary}`, async () => {
      const result = await exerciseRecoveryBoundary(boundary, change);
      assert.equal(result.error, undefined);
      assertNoRecoveryEnqueue(result, boundary);
      assert.deepEqual(result.warnings, []);
    });
  }

  test(`a fresh read failure after ${boundary} cannot enqueue or refund`, async () => {
    const result = await exerciseRecoveryBoundary(boundary, 'read-failure');
    assertNoRecoveryEnqueue(result, boundary);
    assert.ok(
      result.error === result.readError ||
        result.warnings.some(message =>
          message.includes(result.readError.message)
        ),
      'the fresh read failure must remain visible'
    );
  });
}

for (const label of [
  'hold',
  'gated',
  'incident',
  'queue-poison',
  'lane-fix-red',
]) {
  test(`dequeues the unchanged queued head while ${label} is still present`, async () => {
    const result = await dequeueFixture({
      payload: labelEvent(label),
      currentPR: heldPR({
        labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: label }] },
      }),
    });
    assert.equal(result.reads.length, 1);
    assert.deepEqual(result.mutations, [{ id: 'PR_7' }]);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.notices, [
      `DEQUEUED #7: labeled ${label} while queued`,
    ]);
    // The queue timeline only says "manual"; the reason is recorded on the PR.
    assert.equal(result.comments.length, 1);
    assert.equal(result.comments[0].issue_number, 7);
    assert.match(
      result.comments[0].body,
      new RegExp(`\\\`${label}\\\` was added by @some-agent`)
    );
    assert.match(result.comments[0].body, /<!-- queue-dequeue \{"code":"hold"/);
  });
}

test('an old labeled event cannot dequeue the same head after its label is removed', async () => {
  const result = await dequeueFixture({
    currentPR: heldPR({
      labels: { pageInfo: { hasNextPage: false }, nodes: [] },
    }),
  });
  assert.equal(result.reads.length, 1);
  assert.deepEqual(result.mutations, []);
});

test('an old labeled event cannot dequeue a replacement head even if it is still held', async () => {
  const result = await dequeueFixture({
    currentPR: heldPR({ headRefOid: 'b'.repeat(40) }),
  });
  assert.equal(result.reads.length, 1);
  assert.deepEqual(result.mutations, []);
});

test('a different remaining blocking label does not revive the removed event label', async () => {
  const result = await dequeueFixture({
    currentPR: heldPR({
      labels: {
        pageInfo: { hasNextPage: false },
        nodes: [{ name: 'incident' }],
      },
    }),
  });
  assert.deepEqual(result.mutations, []);
});

test('incomplete historical label events make no API calls', async () => {
  for (const payload of [
    {},
    { ...labelEvent(), pull_request: { number: 0, head: { sha } } },
    { ...labelEvent(), pull_request: { number: 7, head: { sha: 'unknown' } } },
    { ...labelEvent(), pull_request: { number: 7, head: { sha: [sha] } } },
    labelEvent('enhancement'),
  ]) {
    const result = await dequeueFixture({ payload });
    assert.deepEqual(result.reads, []);
    assert.deepEqual(result.mutations, []);
  }
});

test('incomplete, unqueued or closed current PR evidence cannot authorize a dequeue', async () => {
  for (const currentPR of [
    null,
    heldPR({ id: null }),
    heldPR({ state: 'CLOSED' }),
    heldPR({ isInMergeQueue: false }),
    heldPR({ isInMergeQueue: 'true' }),
    heldPR({ labels: null }),
    heldPR({ labels: { nodes: [{ name: 'hold' }] } }),
    heldPR({
      labels: { pageInfo: { hasNextPage: true }, nodes: [{ name: 'hold' }] },
    }),
    heldPR({ labels: { pageInfo: { hasNextPage: false }, nodes: null } }),
    heldPR({ labels: { pageInfo: { hasNextPage: false }, nodes: [null] } }),
    heldPR({
      labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: 1 }] },
    }),
  ]) {
    const result = await dequeueFixture({ currentPR });
    assert.equal(result.reads.length, 1);
    assert.deepEqual(result.mutations, []);
  }
});

test('current-state read failure rejects and dequeue denial preserves warning behavior', async () => {
  const readError = new Error('read denied');
  await assert.rejects(
    dequeueFixture({ readError }),
    error => error === readError
  );
  const result = await dequeueFixture({
    mutationError: new Error('dequeue denied'),
  });
  assert.equal(result.reads.length, 1);
  assert.deepEqual(result.mutations, [{ id: 'PR_7' }]);
  assert.deepEqual(result.warnings, [
    'dequeue of held #7 failed: dequeue denied',
  ]);
  assert.deepEqual(result.notices, []);
});

test('blocking label matching preserves GitHub case-insensitive event semantics', async () => {
  const result = await dequeueFixture({
    payload: labelEvent('HOLD'),
    currentPR: heldPR({
      labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: 'Hold' }] },
    }),
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_7' }]);
  assert.deepEqual(result.notices, ['DEQUEUED #7: labeled HOLD while queued']);
});

test('a deferred current-state read cannot dequeue a repaired head after its hold is removed', async () => {
  /** @type {() => void} */
  let signalRead = () => {};
  /** @type {() => void} */
  let releaseRead = () => {};
  /** @type {Promise<void>} */
  const readStarted = new Promise(resolve => {
    signalRead = resolve;
  });
  /** @type {Promise<void>} */
  const readGate = new Promise(resolve => {
    releaseRead = resolve;
  });
  const currentPR = heldPR();
  const pending = dequeueFixture({
    currentPR,
    beforeReadResponse: async () => {
      signalRead();
      await readGate;
    },
  });
  try {
    // A settled invocation must not make a regressed/missing read hang the test.
    await Promise.race([readStarted, pending]);
    currentPR.headRefOid = 'b'.repeat(40);
    currentPR.labels.nodes = [];
    releaseRead();
    const result = await pending;
    assert.equal(result.reads.length, 1);
    assert.deepEqual(result.mutations, []);
    assert.deepEqual(result.notices, []);
  } finally {
    releaseRead();
    await Promise.allSettled([pending]);
  }
});

test('a landing on main reconciles the full roster and the hold contract without a timer', async () => {
  // Tim 2026-10-12: no time-based loops. The push wake replaces the */15 sweep.
  assert.deepEqual(workflow.on.push, { branches: ['main'] });
  assert.match(workflow.concurrency.group, /'push'/);
  assert.equal(
    concurrencyGroup({ event_name: 'push', event: {}, run_id: 1 }),
    concurrencyGroup({ event_name: 'push', event: {}, run_id: 2 })
  );
  const effects = await fixture({ eventName: 'push', roster: [candidate(1)] });
  // One paginated pulls.list inventory, as for a manual dispatch.
  assert.equal(effects.inventories.length, 1);
  assert.deepEqual(effects.reads, [1]);
  assert.equal(effects.mutations.length, 1);
  const contract = workflow.jobs['enforce-hold-contract'].if;
  assert.equal(workflow.on.schedule, undefined);
  for (const event of ['push', 'pull_request_target', 'workflow_dispatch']) {
    assert.match(contract, new RegExp(`"${event}"`));
  }
  assert.match(contract, /workflow_run\.event == 'merge_group'/);
});

test('a dispatch naming one PR takes the per-PR path and coalesces with its wakes', async () => {
  const roster = Array.from({ length: 40 }, (_, i) => candidate(i + 1));
  const one = await fixture({ roster, env: { DISPATCH_PR_NUMBER: '7' } });
  assert.deepEqual(one.inventories, []);
  assert.deepEqual(one.gets, [7]);
  assert.deepEqual(one.reads, [7]);
  assert.equal(one.mutations.length, 1);
  for (const unnamed of ['', '0', 'abc']) {
    const sweep = await fixture({
      roster,
      env: { DISPATCH_PR_NUMBER: unnamed },
    });
    assert.equal(sweep.inventories.length, 1, `unnamed ${unnamed} sweeps`);
    assert.deepEqual(sweep.gets, []);
  }
  const dispatched = {
    event_name: 'workflow_dispatch',
    event: {},
    inputs: { pr_number: '7' },
    run_id: 1,
  };
  assert.equal(concurrencyGroup(dispatched), concurrencyGroup(wake(7, 101)));
  assert.ok(workflow.on.workflow_dispatch.inputs.pr_number);
});

// QUEUE_FREEZE=1 (repo variable) is the one-flip queue freeze: every job that
// can enqueue or arm admits nothing, while holds and dequeues keep running.
const FREEZE_GUARD = "vars.QUEUE_FREEZE != '1'";
const QUEUE_WRITE =
  /\benqueuePullRequest\b|\benablePullRequestAutoMerge\b|merge-group-victim-rearm|auto-ready-agent-drafts\.sh|--auto\b/;
test('QUEUE_FREEZE gates every job that can enqueue or arm, and nothing else', () => {
  const writers = [];
  for (const file of [
    'merge-queue-green-enroll.yml',
    'auto-ready-agent-drafts.yml',
  ]) {
    const jobs = load(readFileSync(`.github/workflows/${file}`, 'utf8')).jobs;
    for (const [name, job] of Object.entries(jobs)) {
      const steps = JSON.stringify(job.steps ?? []).replace(
        /--disable-auto/g,
        ''
      );
      const guarded = String(job.if ?? '').includes(FREEZE_GUARD);
      if (QUEUE_WRITE.test(steps)) {
        writers.push(`${file}#${name}`);
        assert.ok(
          guarded,
          `${file}#${name} writes the queue without the freeze guard`
        );
      } else {
        assert.ok(
          !guarded,
          `${file}#${name} must keep running during a freeze`
        );
      }
    }
  }
  assert.deepEqual(writers.sort(), [
    'auto-ready-agent-drafts.yml#auto-ready',
    'merge-queue-green-enroll.yml#enroll',
    'merge-queue-green-enroll.yml#rearm-green-victims',
  ]);
});

// JOV-6620 replay of #22280 (2026-10-20): the merge group failed at the source
// head (run 39455689721, retryable-product: UnifiedTable rendered 10,000 rows).
// The old one-retry allowance re-enqueued that head on the next push sweep
// (run 39458246113) after Tim had dequeued it, and jovie-bot then lifted the
// queue-poison label he added. A failed head waits for a new head or a person.
const failedHoldStatus = classification => ({
  context: 'jovie-queue-failure-hold/v1',
  state: 'success',
  creator: { type: 'Bot', login: 'jovie-bot[bot]' },
  description: `class=${classification};n=1;run=39455689721;try=1`,
  target_url: 'https://github.com/JovieInc/Jovie/actions/runs/39455689721',
});
const ejected = (actor = undefined, reason = 'failed_checks') => ({
  1: {
    commits: { nodes: [{ commit: { committedDate: '2026-10-20T11:18:16Z' } }] },
    timelineItems: {
      nodes: [{ createdAt: '2026-10-20T16:27:33Z', reason, actor }],
    },
  },
});
const unlabeledBy = (sender, label = 'queue-poison') => ({
  action: 'unlabeled',
  label: { name: label },
  sender,
  pull_request: {
    number: 1,
    state: 'open',
    draft: false,
    head: { sha },
    updated_at: '2026-10-20T16:39:08Z',
  },
});

test('a merge-group failure at a head blocks every automatic re-enrollment of that head (#22280)', async () => {
  const statuses = [failedHoldStatus('retryable-product')];
  for (const run of [
    { eventName: 'push' },
    { eventName: 'workflow_dispatch' },
    // jovie-bot (lanes) lifting queue-poison is not a release.
    {
      eventName: 'pull_request_target',
      payload: unlabeledBy({ login: 'jovie-bot[bot]', type: 'Bot' }),
    },
  ]) {
    const result = await fixture({ statuses, overrides: ejected(), ...run });
    assert.deepEqual(result.mutations, [], run.eventName);
    assert.deepEqual(result.statusWrites, [], run.eventName);
  }
  // The failure-hold job's own receipt blocks the same head immediately.
  const direct = await fixture({
    eventName: 'workflow_dispatch',
    overrides: ejected(),
    failureReceipt: JSON.stringify({
      schema: 'jovie-merge-group-failure-hold/v1',
      repository: 'JovieInc/Jovie',
      prNumber: 1,
      sourceHeadSha: sha,
      classification: 'retryable-product',
      failureNumber: 1,
      workflowRunId: 39455689721,
      workflowRunAttempt: 1,
      retryDisposition: 'blocked-until-new-source-head',
    }),
  });
  assert.deepEqual(direct.mutations, []);
});

test('a person removing queue-poison or hold releases the failed head exactly once (#22280)', async () => {
  const statuses = [failedHoldStatus('retryable-product')];
  for (const label of ['queue-poison', 'hold']) {
    const released = await fixture({
      statuses,
      overrides: ejected(
        { __typename: 'User', login: 'itstimwhite' },
        'manual'
      ),
      eventName: 'pull_request_target',
      payload: unlabeledBy({ login: 'itstimwhite', type: 'User' }, label),
    });
    assert.deepEqual(released.mutations, [{ id: 'PR_1', oid: sha }], label);
    assert.deepEqual(
      released.statusWrites.map(status => status.description),
      ['spent:run=39455689721;try=1'],
      label
    );
  }
  // A release names its exact head; a moved head is a new revision instead.
  const stale = await fixture({
    statuses,
    overrides: ejected(),
    eventName: 'pull_request_target',
    payload: {
      ...unlabeledBy({ login: 'itstimwhite', type: 'User' }),
      pull_request: {
        ...unlabeledBy({}).pull_request,
        head: { sha: 'f'.repeat(40) },
      },
    },
  });
  assert.deepEqual(stale.mutations, []);
});

test('a person dequeuing a head withdraws its automatic infrastructure retry', async () => {
  const statuses = [failedHoldStatus('transient-infrastructure')];
  // Without a manual removal the one infrastructure retry still runs.
  const retried = await fixture({
    statuses,
    overrides: ejected(),
    eventName: 'push',
  });
  assert.deepEqual(retried.mutations, [{ id: 'PR_1', oid: sha }]);
  const human = await fixture({
    statuses,
    overrides: ejected({ __typename: 'User', login: 'itstimwhite' }, 'manual'),
    eventName: 'push',
  });
  assert.deepEqual(human.mutations, []);
  // jovie-bot's own dequeue during a failure hold is not a human withdrawal.
  const bot = await fixture({
    statuses,
    overrides: ejected({ __typename: 'Bot', login: 'jovie-bot' }, 'manual'),
    eventName: 'push',
  });
  assert.deepEqual(bot.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('every enroll decision on a ready PR leaves a receipt (pr, head, reason)', () => {
  const script = workflow.jobs.enroll.steps.find(
    step => step.name === 'Enqueue green PRs'
  ).with.script;
  for (const decision of [
    "receipt(pr, 'skip', why)",
    "receipt(pr, 'skip', 'blocked-recheck-exhausted')",
    "receipt(pr, 'recheck', `blocked-recheck=",
    "receipt(pr, 'held', failure.reason)",
    "receipt(pr, 'skip', `head-unchanged-since-removal:",
    "receipt(pr, 'enqueued',",
    "receipt(pr, 'skip', 'already-enqueued:position-preserved')",
    "receipt(pr, 'error',",
  ])
    assert.ok(script.includes(decision), decision);
  assert.ok(
    script.includes('core.info(`enroll-receipts ${JSON.stringify(receipts)}`)')
  );
  assert.ok(script.includes("addHeading('Enroll decisions', 3)"));
  // The receipt script carries no expressions, so it never counts toward the 21k expression budget.
  assert.ok(!script.includes('${{'));
});

const stableQueueEntry = (
  number,
  position,
  state = 'AWAITING_CHECKS',
  secondsAgo = 60,
  labels = []
) => ({
  id: `MQE_${number}`,
  state,
  position,
  enqueuedAt: new Date(Date.now() - secondsAgo * 1000).toISOString(),
  pullRequest: { number, labels: { nodes: labels.map(name => ({ name })) } },
});

for (const priorityLabel of ['priority:marketing']) {
  const labels = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: priorityLabel }],
  };
  test(`stable queue: fresh ${priorityLabel} admission never resets young or older building groups`, async () => {
    for (const age of [0, 60, 299, 300, 900]) {
      const result = await fixture({
        overrides: { 1: { labels } },
        queueEntries: [stableQueueEntry(31, 1, 'AWAITING_CHECKS', age)],
      });
      assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
      assert.ok(!result.mutations.some(m => m.jump));
    }
  });

  test(`stable queue: relabeling queued or building ${priorityLabel} preserves every existing entry`, async () => {
    for (const state of ['QUEUED', 'AWAITING_CHECKS', 'MERGEABLE']) {
      for (const eventName of ['workflow_dispatch', 'pull_request_target']) {
        for (const queueEntries of [
          [stableQueueEntry(8, 1), stableQueueEntry(1, 2, state)],
          [stableQueueEntry(8, 1, 'QUEUED'), stableQueueEntry(1, 2, state)],
          [stableQueueEntry(1, 1, state)],
        ]) {
          const result = await fixture({
            overrides: { 1: { labels, isInMergeQueue: true } },
            queueEntries,
            eventName,
            payload:
              eventName === 'pull_request_target'
                ? {
                    action: 'labeled',
                    number: 1,
                    pull_request: candidate(1),
                    label: { name: priorityLabel },
                  }
                : {},
          });
          assert.deepEqual(result.mutations, []);
        }
      }
    }
  });

  test(`stable queue: ${priorityLabel} admits normally in empty or nonbuilding queues`, async () => {
    for (const queueEntries of [
      [],
      [stableQueueEntry(8, 1, 'QUEUED')],
      [stableQueueEntry(8, 1, 'MERGEABLE')],
    ]) {
      const result = await fixture({
        overrides: { 1: { labels } },
        queueEntries,
      });
      assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
      assert.deepEqual(
        (
          await fixture({
            overrides: { 1: { labels } },
            queueEntries,
            dry: true,
          })
        ).mutations,
        []
      );
    }
  });

  test(`stable queue: repeated ${priorityLabel} events do not replay accepted admission`, async () => {
    const queueEntries = [stableQueueEntry(8, 1), stableQueueEntry(1, 2)];
    for (let event = 0; event < 3; event++) {
      const result = await fixture({
        overrides: { 1: { labels, isInMergeQueue: true } },
        queueEntries,
      });
      assert.deepEqual(result.mutations, []);
    }
  });
}

test('bounded compounding jump uses jump:true on an empty queue', async () => {
  const labels = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'compounding' }],
  };
  const result = await fixture({
    overrides: { 1: { labels } },
    queueEntries: [],
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha, jump: true }]);
});

test('compounding defers jump across young building groups and tail-admits', async () => {
  const labels = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'compounding' }],
  };
  const result = await fixture({
    overrides: { 1: { labels } },
    queueEntries: [stableQueueEntry(31, 1, 'AWAITING_CHECKS', 60)],
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
});

test('main-red compounding_jump re-enrolls an already-queued compounding PR', async () => {
  const labels = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'compounding' }, { name: 'main-red-revert' }],
  };
  const result = await fixture({
    overrides: { 1: { labels, isInMergeQueue: true } },
    queueEntries: [
      stableQueueEntry(31, 1, 'AWAITING_CHECKS', 1200),
      stableQueueEntry(1, 2, 'QUEUED', 30, ['compounding', 'main-red-revert']),
    ],
    env: { COMPOUNDING_JUMP: 'true' },
  });
  assert.deepEqual(result.mutations, [
    { id: 'MQE_1', dequeue: true },
    { id: 'PR_1', oid: sha, jump: true },
  ]);
});

test('stable queue: mixed priorities and infrastructure paths make independent progress without jumps', async () => {
  const marketing = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'priority:marketing' }],
  };
  const compounding = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'compounding' }],
  };
  const result = await fixture({
    roster: [
      candidate(1),
      { ...candidate(2), labels: compounding.nodes },
      { ...candidate(3), labels: marketing.nodes },
    ],
    overrides: { 2: { labels: compounding }, 3: { labels: marketing } },
    queueEntries: [stableQueueEntry(31, 1)],
    files: [{ filename: 'scripts/lanes/autoscale.py' }],
  });
  assert.deepEqual(result.mutations, [
    { id: 'PR_2', oid: sha },
    { id: 'PR_3', oid: sha },
    { id: 'PR_1', oid: sha },
  ]);
});

test('stable queue: priority cannot admit stale heads or exact-head failure holds', async () => {
  const labels = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'compounding' }],
  };
  const held = {
    context: 'jovie-queue-failure-hold/v1',
    state: 'success',
    creator: { type: 'Bot', login: 'jovie-bot[bot]' },
    description: 'class=deterministic-source;n=1;run=456;try=1',
    target_url: 'https://github.com/JovieInc/Jovie/actions/runs/456',
  };
  for (const options of [
    { overrides: { 1: { labels, headRefOid: 'b'.repeat(40) } } },
    { overrides: { 1: { labels } }, statuses: [held] },
  ]) {
    assert.deepEqual(
      (await fixture({ ...options, queueEntries: [stableQueueEntry(31, 1)] }))
        .mutations,
      []
    );
  }
});

test('marketing priority never bypasses draft, stale head, failure state or hold labels', async () => {
  const marketing = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'priority:marketing' }],
  };
  for (const override of [
    { isDraft: true },
    { headRefOid: 'b'.repeat(40) },
    { mergeStateStatus: 'DIRTY' },
    { labels: { ...marketing, nodes: [...marketing.nodes, { name: 'hold' }] } },
    { labels: { ...marketing, pageInfo: { hasNextPage: true } } },
  ]) {
    const result = await fixture({
      overrides: { 1: { labels: marketing, ...override } },
    });
    assert.deepEqual(result.mutations, []);
  }
});

test('marketing retains intake order while existing entries keep their positions', async () => {
  const marketing = {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: 'priority:marketing' }],
  };
  const entry = (number, name) => ({
    state: 'QUEUED',
    enqueuedAt: new Date(Date.now() - 3600000).toISOString(),
    pullRequest: { number, labels: { nodes: [{ name }] } },
  });
  const capped = await fixture({
    overrides: { 1: { labels: marketing } },
    queueEntries: [entry(8, 'compounding'), entry(9, 'priority:marketing')],
  });
  assert.deepEqual(capped.mutations, [{ id: 'PR_1', oid: sha }]);
  const sweep = await fixture({
    roster: [candidate(1), { ...candidate(2), labels: marketing.nodes }],
    overrides: { 2: { labels: marketing } },
  });
  assert.deepEqual(
    sweep.mutations.map(m => m.id),
    ['PR_2', 'PR_1']
  );
});

test('a stale isInMergeQueue receipt is corrected against the live queue', async () => {
  // #28739, 2026-12-10: the PR was ejected, `isInMergeQueue` stayed true, and
  // every sweep skipped it as `already-enqueued:position-preserved` for six
  // hours while the queue held no entry. The flag is a receipt; the live queue
  // is the proof.
  const result = await fixture({
    overrides: { 1: { isInMergeQueue: true } },
    queueEntries: [],
  });
  assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
  assert.ok(
    result.warnings.some(w => w.includes('absent from the live merge queue')),
    'the disagreement is logged'
  );
});

test('a live queue entry past the first page still preserves its position', async () => {
  // The queue ran 65 deep on 2026-12-10 while the read asked for 50, so a real
  // entry past the page boundary looked absent and its head was re-admitted.
  const page = (from, count) =>
    Array.from({ length: count }, (_, i) =>
      stableQueueEntry(from + i, from + i - 100)
    );
  const result = await fixture({
    overrides: { 1: { isInMergeQueue: true } },
    queuePages: [page(101, 100), [stableQueueEntry(1, 201)]],
  });
  assert.deepEqual(result.mutations, []);
  assert.equal(
    result.queueReads.length,
    2,
    'the read follows the end cursor past the first page'
  );
});

test('a homepage read that fails admits the head and the sweep still enqueues (JOV-18042)', async () => {
  const previous = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async url => {
    seen.push(String(url));
    throw new Error('api-client unavailable');
  };
  try {
    const result = await fixture({
      ...requiredGreenWake,
      env: { RECHECK_TOKEN: 'ghs_test' },
    });
    assert.deepEqual(result.mutations, [{ id: 'PR_1', oid: sha }]);
    assert.ok(seen.some(url => url.includes('check_name=Homepage')));
  } finally {
    globalThis.fetch = previous;
  }
});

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
