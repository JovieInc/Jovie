import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { afterAll, expect, it } from 'vitest';
import {
  failureReceiptStatus,
  revisionFailureDisposition,
} from '../../merge-group-failure-hold.mjs';
import * as evidence from '../merge-group-evidence-read.mjs';
import {
  cleanupFailureHoldCli,
  runFailureHoldCli,
} from './fixtures/failure-hold-cli.mjs';

afterAll(cleanupFailureHoldCli);

const repository = 'JovieInc/Jovie';
const source = 'b'.repeat(40);
const failed = (id, name, step) => ({
  id,
  name,
  conclusion: 'failure',
  steps: [{ name: step, conclusion: 'failure' }],
});
const storybook = failed(
  159989149944,
  'Storybook Surface Matrix (combined) (2)',
  'Run surface elevation matrix (Storybook)'
);
const ready = failed(159994332279, 'PR Ready', 'Evaluate combined-head checks');
const receipt = failed(
  159994196364,
  'Product Lane Receipt',
  'Join exact lane results'
);
const unit = failed(
  159989149988,
  'Unit Tests (packages/ui)',
  'Checkout hosted merge-group inputs'
);
const checkout =
  '##[error][queue-checkout] selected-blobs failed after 2 attempt(s); refusing to validate incomplete inputs.\n##[error]Process completed with exit code 124.';

async function replay(id, jobs, logs = {}, prNumber = 29810) {
  const createdAt = '2026-12-25T08:00:00Z';
  const result = await runFailureHoldCli({
    repository,
    source,
    jobs,
    logs,
    timeline: [
      { __typename: 'PullRequestCommit', commit: { oid: source } },
      { __typename: 'AddedToMergeQueueEvent', createdAt },
    ],
    run: {
      id,
      workflow_id: 178737329,
      run_attempt: 1,
      event: 'merge_group',
      status: 'completed',
      conclusion: 'failure',
      path: '.github/workflows/ci.yml',
      head_branch: `gh-readonly-queue/main/pr-${prNumber}-` + 'a'.repeat(40),
      head_sha: 'c'.repeat(40),
      created_at: createdAt,
      html_url: 'https://github.com/JovieInc/Jovie/actions/runs/' + id,
      repository: { full_name: repository },
      head_repository: { full_name: repository },
    },
  });
  expect(result.status, result.stderr).toBe(0);
  const status = failureReceiptStatus(JSON.stringify(result.receipt), {
    repository,
    prNumber,
    headSha: source,
  });
  expect(status).toBeTruthy();
  const disposition = revisionFailureDisposition({
    statuses: [status],
    repository,
  });
  const comment = result.calls.flat().find(arg => arg.startsWith('body='));
  return { ...result.receipt, action: disposition.action, comment };
}

it('re-enrolls #29810 run 51752379123 after the unit checkout alone failed the receipt', async () => {
  const result = await replay(51752379123, [storybook, unit, receipt, ready], {
    [unit.id]: checkout,
  });
  expect(result.classification).toBe('transient-infrastructure');
  expect(result.retryDisposition).toBe('one-queue-authority-retry');
  expect(result.action).toBe('retry-once');
  expect(result.autoMergeDisabled).toBe(false);
  expect(result.comment).toBeUndefined();
});

it('names the layout shift blocker for #29810 run 51758710870', async () => {
  const marketing = failed(
    160012212481,
    'Visual Snapshot Compare (marketing routes) (1)',
    'Capture exact marketing routes (marketing-routes.spec.ts)'
  );
  const result = await replay(
    51758710870,
    [
      { ...storybook, id: 160010358354 },
      marketing,
      { ...ready, id: 160016679942 },
    ],
    {
      [marketing.id]:
        'Error: web-marketing-route-product-utm-links-desktop cumulative layout shift 0.0670 > 0.05',
    }
  );
  expect(result.action).toBe('block');
  expect(result.comment).toContain('Failing job: ' + marketing.name);
  expect(result.comment).not.toContain('Storybook');
});

it('names Storybook shard 2 through the combined lane for #29819 run 51763715865', async () => {
  const cross = failed(
    160030915105,
    'Cross-Product Integration (combined)',
    'Require every affected product lane'
  );
  const result = await replay(
    51763715865,
    [
      { ...ready, id: 160031305124 },
      { ...receipt, id: 160031140173 },
      cross,
      { ...storybook, id: 160025608903 },
    ],
    {},
    29819
  );
  expect(result.action).toBe('block');
  expect(result.comment).toContain('Failing job: ' + storybook.name);
  expect(result.comment).not.toContain(cross.name);
});

it('does not blame Storybook when the combined job failed its own contracts', () => {
  const cross = failed(
    7,
    'Cross-Product Integration (combined)',
    'Run model-free shared contracts'
  );
  expect(
    evidence.blockingJobs([ready, receipt, cross, storybook], () => '').causes
  ).toEqual([cross]);
});

it('holds a real product failure alongside an advisory report', async () => {
  const build = failed(
    13,
    'Build + Layout (combined)',
    'Run deterministic layout behavior guard'
  );
  const result = await replay(123, [
    failed(11, 'Lighthouse advisory report', 'Upload report'),
    build,
    receipt,
    ready,
  ]);
  expect(result.classification).toBe('deterministic-source');
  expect(result.action).toBe('block');
  expect(result.comment).toContain(build.name);
});

it('holds without blaming an advisory job when the blocker is unknown', async () => {
  const result = await replay(124, [storybook, ready]);
  expect(result.action).toBe('block');
  expect(result.comment).toContain('unknown');
  expect(result.comment).not.toContain('Storybook');
});

const fast = failed(
  162967618681,
  'ci-fast',
  'Require every ci-fast lane group to pass'
);
const preflight = failed(
  162967104607,
  'Lockfile Specifier Preflight',
  'Verify artifact lineage comparison semantics'
);
const skipped = {
  name: 'ci-fast (remaining shard ${{ matrix.shard }}/3)',
  conclusion: 'skipped',
};

it('names the failed prerequisite without changing the #30262 hold', async () => {
  const result = await replay(
    52660421241,
    [
      preflight,
      skipped,
      fast,
      { ...receipt, id: 162970321293 },
      { ...ready, id: 162970444992 },
    ],
    {},
    30262
  );
  expect(result.classification).toBe('unclassified');
  expect(result.action).toBe('block');
  expect(result.comment).toContain(`Failing job: ${preflight.name}`);
  expect(result.comment).toContain(preflight.steps[0].name);
});

it('does not turn prerequisite diagnostics into retry evidence or blame an advisory', async () => {
  const workspace = failed(11, 'Merge-group Dependency Workspace', 'Checkout');
  const result = await replay(
    126,
    [
      storybook,
      workspace,
      { ...skipped, name: 'ci-fast (typecheck)' },
      fast,
      ready,
    ],
    {
      [workspace.id]: checkout,
    }
  );
  expect(result.classification).toBe('unclassified');
  expect(result.action).toBe('block');
  expect(result.comment).toContain(workspace.name);
  expect(result.comment).not.toContain('Storybook');
});

it.each([
  [preflight, fast, ready],
  [preflight, skipped, ready],
  [storybook, skipped, fast, ready],
  [{ ...preflight, steps: [] }, skipped, fast, ready],
])(
  'requires a proven path from a failed prerequisite to the rollup',
  (...jobs) => {
    expect(evidence.blockingJobs(jobs, () => checkout)).toEqual({
      jobs: [],
      blocker: 'unknown',
    });
  }
);

it('maps the actual merge-group PR Ready inputs', () => {
  const { jobs } =
    /** @type {{jobs:Record<string,{name:string,needs:string[]}>}} */ (
      load(
        readFileSync(
          new URL('../../../.github/workflows/ci.yml', import.meta.url),
          'utf8'
        )
      )
    );
  expect([...evidence.READY_INPUTS].sort()).toEqual(
    jobs['ci-merge-group-ready'].needs.map(id => jobs[id].name).sort()
  );
});

it.each([
  'fatal: Authentication failed',
  'fatal: could not read Username',
  'The requested URL returned error: 403',
  'Please sign in',
  '##[error]invalid source revision',
  'fatal: repository not found',
])('does not retry %s', error => {
  expect(evidence.checkoutTransportOnly(error + '\n' + checkout)).toBe(false);
});

it('accepts exit 75 or a Git transport failure only on a checkout step', () => {
  const exit = '##[error]Process completed with exit code 75.';
  expect(evidence.blockingJobs([ready, unit], () => exit).blocker).toBe(
    'transport'
  );
  expect(
    evidence.blockingJobs(
      [ready, unit],
      () => 'fatal: early EOF\n##[error]Process completed with exit code 128.'
    ).blocker
  ).toBe('transport');
  expect(evidence.blockingJobs([ready, unit], () => '').blocker).toBe(
    'unproven'
  );
  expect(
    evidence.blockingJobs([ready, unit], () => {
      throw Error('unavailable');
    }).blocker
  ).toBe('unproven');
  const test = failed(12, 'Unit Tests (web)', 'Run unit tests');
  expect(evidence.blockingJobs([ready, unit, test], () => exit).causes).toEqual(
    [test]
  );
  expect(evidence.blockingJobs([ready, test], () => exit).blocker).not.toBe(
    'transport'
  );
});

it('does nothing when PR Ready passed despite a red advisory job', () => {
  expect(
    evidence.blockingJobs(
      [storybook, { ...ready, conclusion: 'success' }],
      () => checkout
    )
  ).toEqual({ skip: true });
});

it('holds when a checkout reports a 403 before exhausting retries', async () => {
  const result = await replay(125, [unit, ready], {
    [unit.id]: 'fatal: HTTP 403\n' + checkout,
  });
  expect(result.action).toBe('block');
  expect(result.comment).toContain(unit.name);
});

it('recognizes the pinned git-retry wrapper and rejects a second error', () => {
  const log = [
    '##[error][git-transport] history still failing after 3 attempt(s) over 240s (last exit 124). This is a network failure, not a code failure.',
    '##[error]Process completed with exit code 75.',
  ].join('\n');
  expect(evidence.checkoutTransportOnly(log)).toBe(true);
  expect(
    evidence.checkoutTransportOnly('::error title=Git::invalid ref\n' + log)
  ).toBe(false);
});

it('only follows failed shards through failed aggregators', () => {
  const shard = failed(
    1,
    'ci-fast (remaining)',
    'Checkout exact merge-group head'
  );
  const summary = failed(
    2,
    'ci-fast',
    'Require every ci-fast lane group to pass'
  );
  expect(evidence.blockingJobs([ready, shard], () => checkout).blocker).toBe(
    'unknown'
  );
  expect(
    evidence.blockingJobs([ready, shard, summary], () => checkout).blocker
  ).toBe('transport');
});

// Run 52088350738, job 161063288019: github.com was unreachable, so only the
// default-named checkout failed and every later step was skipped.
const promptfoo = {
  id: 161063288019,
  name: 'Promptfoo Evals (deterministic)',
  conclusion: 'failure',
  steps: [
    { name: 'Set up job', conclusion: 'success' },
    {
      name: 'Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
      conclusion: 'failure',
    },
    { name: 'Run ./.github/actions/setup-node-pnpm', conclusion: 'skipped' },
    { name: 'Validate Promptfoo config', conclusion: 'skipped' },
    { name: 'Run deterministic Promptfoo evals', conclusion: 'skipped' },
    {
      name: 'Post Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
      conclusion: 'success',
    },
    { name: 'Complete job', conclusion: 'success' },
  ],
};
const unreachable = [
  "##[error]fatal: unable to access 'https://github.com/JovieInc/Jovie/': Failed to connect to github.com port 443 after 133708 ms: Could not connect to server",
  "The process '/usr/bin/git' failed with exit code 128",
  'Waiting 11 seconds before trying again',
  "##[error]fatal: unable to access 'https://github.com/JovieInc/Jovie/': Failed to connect to github.com port 443 after 132440 ms: Could not connect to server",
  "##[error]The process '/usr/bin/git' failed with exit code 128",
].join('\n');

it('re-enrolls #30023 run 52088350738 after actions/checkout could not reach github.com', async () => {
  const result = await replay(
    52088350738,
    [promptfoo, ready],
    { [promptfoo.id]: unreachable },
    30023
  );
  expect(result.classification).toBe('transient-infrastructure');
  expect(result.action).toBe('retry-once');
  expect(result.autoMergeDisabled).toBe(false);
});

it.each([
  [
    'a real failed step in the same job',
    'deterministic-source',
    {
      ...promptfoo,
      steps: promptfoo.steps.map(step =>
        step.name === 'Run deterministic Promptfoo evals'
          ? { ...step, conclusion: 'failure' }
          : step
      ),
    },
  ],
  [
    'a failed script step',
    'unclassified',
    failed(promptfoo.id, promptfoo.name, 'Run node scripts/evals.mjs'),
  ],
  [
    'another failed action',
    'unclassified',
    failed(promptfoo.id, promptfoo.name, 'Run actions/setup-node@v6'),
  ],
])(
  'still holds %s with an unreachable github.com in the log',
  async (_, classification, job) => {
    const result = await replay(126, [job, ready], { [job.id]: unreachable });
    expect(result.classification).toBe(classification);
    expect(result.action).toBe('block');
  }
);

it('still holds a failed checkout alongside a job that failed on its own', async () => {
  const test = failed(12, 'Unit Tests (web)', 'Run unit tests');
  const result = await replay(127, [promptfoo, test, ready], {
    [promptfoo.id]: unreachable,
  });
  expect(result.action).toBe('block');
  expect(result.comment).toContain(test.name);
});

it.each([
  "##[error]fatal: unable to access 'https://github.com/JovieInc/Jovie/': The requested URL returned error: 403",
  "##[error]fatal: couldn't find remote ref refs/heads/main",
  '##[error]The operation was canceled.',
])('does not prove a transport failure when checkout also logs %s', error => {
  expect(evidence.checkoutTransportOnly(unreachable + '\n' + error)).toBe(
    false
  );
});

it('needs a transport error, not only the git exit code of actions/checkout', () => {
  expect(
    evidence.checkoutTransportOnly(
      "##[error]The process '/usr/bin/git' failed with exit code 128"
    )
  ).toBe(false);
});
