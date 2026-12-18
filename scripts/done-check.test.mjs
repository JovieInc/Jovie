// Done means seen working on production (Tim 2026-11-22): pins each of the
// four conditions, and that an unreadable source is never read as done.
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import test from 'node:test';
import { buildDeliveryReceipt } from './backlog-orchestrator/delivery-state-machine.mjs';
import { doneCheck, screenshotFile } from './done-check.mjs';
import {
  admissionArtifactName,
  PROBE_JOBS,
  reserveProbeAttempt,
} from './lib/postdeploy-probe-admission.mjs';

import {
  githubLifecycleReceipt,
  persistThreadLifecycleEvent,
  replayThreadLifecycleReceipts,
  threadLifecycleEvent,
} from './lib/thread-lifecycle-events.mjs';

const MERGE = 'a'.repeat(40);
const SERVED = 'b'.repeat(40);
const OLD = 'c'.repeat(40);

const REPO = 'JovieInc/Jovie';
const RUN = {
  id: 7,
  run_attempt: 1,
  head_sha: SERVED,
  head_branch: 'main',
  path: '.github/workflows/postdeploy-probes.yml',
  event: 'workflow_run',
  status: 'completed',
  conclusion: 'success',
  repository: { full_name: REPO },
  head_repository: { full_name: REPO },
  html_url: 'https://github.com/JovieInc/Jovie/actions/runs/7',
};
const TARGET = {
  sha: SERVED,
  deploymentId: 'dpl_123',
  origin: 'https://jovie-abc-jovie.vercel.app',
  policyDigest: 'd'.repeat(64),
};

function world(over = {}) {
  const target = over.target ?? TARGET;
  const ledger = reserveProbeAttempt({
    repository: REPO,
    workflowPath: RUN.path,
    workflowSha: RUN.head_sha,
    runId: RUN.id,
    runAttempt: 1,
    mode: 'automatic',
    now: '2026-11-22T10:01:00Z',
    target,
  });
  const receipt = {
    id: 8,
    name: admissionArtifactName(target),
    expired: false,
    size_in_bytes: 100,
    workflow_run: { id: RUN.id },
  };
  const jobs = Object.values(PROBE_JOBS).map(({ name, steps }, index) => ({
    id: index + 100,
    name,
    run_id: RUN.id,
    run_attempt: RUN.run_attempt,
    head_sha: RUN.head_sha,
    head_branch: 'main',
    status: 'completed',
    conclusion: 'success',
    completed_at: '2026-11-22T10:10:00Z',
    steps: steps.map(name => ({
      name,
      status: 'completed',
      conclusion: 'success',
    })),
  }));
  const state = {
    pull: { merged_at: '2026-11-22T10:00:00Z', merge_commit_sha: MERGE },
    served: SERVED,
    compare: {
      [`${MERGE}...${SERVED}`]: 'ahead',
      [`${MERGE}...${OLD}`]: 'behind',
    },
    runs: [RUN],
    jobs,
    noReceipt: false,
    ledgerOverride: {},
    artifacts: [
      {
        id: 9,
        name: 'pen-golden-path-pairs-7',
        size_in_bytes: 10,
        expired: false,
      },
    ],
    fail: '',
    ...over,
  };
  const gh = async url => {
    if (state.fail && url.includes(state.fail)) throw new Error('GitHub 502');
    if (url.includes('/pulls/')) return state.pull;
    if (url.includes('/compare/'))
      return { status: state.compare[url.split('/compare/')[1]] ?? 'diverged' };
    if (url.includes('/workflows/')) return { workflow_runs: state.runs };
    if (url.includes(`/attempts/${state.runs[0].run_attempt}/jobs`))
      return { total_count: state.jobs.length, jobs: state.jobs };
    if (url.includes('/artifacts')) {
      const artifacts = [
        ...(state.noReceipt ? [] : [receipt]),
        ...state.artifacts,
      ];
      return { total_count: artifacts.length, artifacts };
    }
    throw new Error(`unexpected ${url}`);
  };
  return {
    gh,
    served: async () => ({ sha: state.served }),
    readLedger: async () => {
      if (state.fail === 'ledger') throw new Error('ledger download failed');
      return { ...ledger, ...state.ledgerOverride };
    },
  };
}

test('merged, deployed, probes green and screenshots kept is done', async () => {
  const verdict = await doneCheck({ pr: 1 }, world());
  assert.equal(verdict.status, 'done');
  assert.deepEqual(verdict.probeTarget, {
    sha: TARGET.sha,
    deploymentId: TARGET.deploymentId,
    origin: TARGET.origin,
  });
  assert.equal(
    verdict.screenshotUrl,
    'https://github.com/JovieInc/Jovie/actions/runs/7/artifacts/9'
  );
});

test('only a passing done-check writes a production ledger row', async () => {
  const lifecycleDir = mkdtempSync(
    path.join(tmpdir(), 'done-check-lifecycle-')
  );
  try {
    const pull = {
      merged_at: '2026-11-22T10:00:00Z',
      merge_commit_sha: MERGE,
      head: { ref: 'codex/jov-16526-thread-lifecycle' },
    };
    await doneCheck(
      { pr: 1 },
      { ...world({ pull, served: OLD }), lifecycleDir }
    );
    assert.deepEqual(readdirSync(lifecycleDir), []);
    for (let attempt = 0; attempt < 2; attempt++) {
      await doneCheck({ pr: 1 }, { ...world({ pull }), lifecycleDir });
    }
    const files = readdirSync(lifecycleDir);
    assert.equal(files.length, 1);
    const row = JSON.parse(
      readFileSync(path.join(lifecycleDir, files[0]), 'utf8')
    );
    assert.equal(row.event, 'verified_prod');
    assert.equal(row.threadId, 'JOV-16526');
    assert.equal(row.prNumber, 1);
  } finally {
    rmSync(lifecycleDir, { recursive: true, force: true });
  }
});

test('an unmerged PR is not done', async () => {
  const verdict = await doneCheck(
    { pr: 1 },
    world({ pull: { merged_at: null, merge_commit_sha: null } })
  );
  assert.equal(verdict.status, 'not-done');
  assert.deepEqual(verdict.reasons, ['not merged']);
});

test('merged but production still serves an older build is not done', async () => {
  const verdict = await doneCheck({ pr: 1 }, world({ served: OLD, runs: [] }));
  assert.equal(verdict.status, 'not-done');
  assert.equal(verdict.deployed, false);
  assert.match(verdict.reasons.join(' '), /does not contain the merge/);
});

test('a red probe run on a build with the merge is not done and names the run', async () => {
  const verdict = await doneCheck(
    { pr: 1 },
    world({ runs: [{ ...RUN, conclusion: 'failure', html_url: 'u7' }] })
  );
  assert.equal(verdict.status, 'not-done');
  assert.equal(verdict.outcome, false);
  assert.match(verdict.reasons.join(' '), /concluded failure: u7/);
});

test('a probe run on a build without the merge does not count', async () => {
  const verdict = await doneCheck(
    { pr: 1 },
    world({ target: { ...TARGET, sha: OLD } })
  );
  assert.equal(verdict.status, 'not-done');
  assert.equal(verdict.outcome, false);
  assert.match(verdict.reasons.join(' '), /no Post-Deploy Probes run/);
});

test('no screenshot is not done, and an agent capture fills it only when it is a real image', async () => {
  const bare = world({ artifacts: [] });
  assert.equal((await doneCheck({ pr: 1 }, bare)).status, 'not-done');
  const dir = mkdtempSync(path.join(tmpdir(), 'done-check-'));
  try {
    const png = path.join(dir, 'prod.png');
    writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
    const text = path.join(dir, 'prod.txt');
    writeFileSync(text, 'not an image');
    assert.equal(screenshotFile(text), false);
    assert.equal(
      (await doneCheck({ pr: 1, screenshot: text }, bare)).status,
      'not-done'
    );
    const verdict = await doneCheck({ pr: 1, screenshot: png }, bare);
    assert.equal(verdict.status, 'done');
    assert.equal(verdict.screenshotFile, png);
    for (const state of [
      { noReceipt: true },
      { target: { ...TARGET, sha: OLD } },
    ]) {
      const unproven = await doneCheck(
        { pr: 1, screenshot: png },
        world(state)
      );
      assert.equal(unproven.status, 'not-done');
      assert.equal(unproven.outcome, false);
      assert.equal(unproven.screenshot, true);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unreadable source is unknown, never done', async () => {
  for (const fail of [
    '/pulls/',
    '/workflows/',
    '/artifacts',
    '/jobs',
    'ledger',
  ]) {
    const verdict = await doneCheck({ pr: 1 }, world({ fail }));
    assert.equal(verdict.status, 'unknown', fail);
  }
  const down = {
    ...world(),
    served: async () => {
      throw new Error('build-info HTTP 503');
    },
  };
  assert.equal((await doneCheck({ pr: 1 }, down)).status, 'unknown');
});

test('a reservation from a previous attempt cannot certify the run', async () => {
  const verdict = await doneCheck(
    { pr: 1 },
    world({ runs: [{ ...RUN, run_attempt: 2 }] })
  );
  assert.equal(verdict.status, 'not-done');
  assert.equal(verdict.outcome, false);
});

test('malformed or mismatched receipts leave the outcome unknown', async () => {
  for (const ledgerOverride of [
    { runId: 99 },
    { workflowSha: OLD },
    { attempts: [] },
    { target: { ...TARGET, origin: 'https://jov.ie' } },
    { target: { ...TARGET, deploymentId: 'dpl_other' } },
  ]) {
    const verdict = await doneCheck({ pr: 1 }, world({ ledgerOverride }));
    assert.equal(verdict.status, 'unknown');
    assert.equal(verdict.outcome, false);
  }
});

test('a green run with missing or skipped probe execution cannot certify the target', async () => {
  const verdict = await doneCheck({ pr: 1 }, world({ jobs: [] }));
  assert.equal(verdict.status, 'unknown');
  assert.equal(verdict.outcome, false);

  const deps = world();
  const skipped = await doneCheck(
    { pr: 1 },
    {
      ...deps,
      async gh(url) {
        const payload = await deps.gh(url);
        if (url.includes('/jobs'))
          payload.jobs[0].steps[0].conclusion = 'skipped';
        return payload;
      },
    }
  );
  assert.equal(skipped.status, 'not-done');
  assert.equal(skipped.outcome, false);
});

test('jobs from a different attempt cannot prove a pass for the reserved target', async () => {
  const deps = world();
  const verdict = await doneCheck(
    { pr: 1 },
    {
      ...deps,
      async gh(url) {
        const payload = await deps.gh(url);
        if (!url.includes('/jobs')) return payload;
        return {
          ...payload,
          jobs: payload.jobs.map(job => ({
            ...job,
            run_attempt: RUN.run_attempt + 1,
          })),
        };
      },
    }
  );
  assert.equal(verdict.status, 'unknown');
  assert.equal(verdict.outcome, false);
});

const at = '2026-12-01T01:00:00.000Z';
const branch = 'codex/jov-16526-thread-lifecycle';
const pr = {
  number: 42,
  state: 'open',
  created_at: at,
  head: { ref: branch, repo: { id: 1 } },
  base: { ref: 'main', repo: { id: 1 } },
};
const native = (action, pull = pr) =>
  githubLifecycleReceipt({ action, pull_request: pull }, '100', at);

const done = {
  schema: 'jovie-thread-lifecycle-pr-receipt/v1',
  receiptKey: 'done-check:42:merge',
  observedAt: at,
  event: { event: 'done', branch, pr: 42 },
};
const red = buildDeliveryReceipt(
  {
    pr: 42,
    head_sha: 'a'.repeat(40),
    failure: 'ci-failed',
    issue: 'jov-16526',
  },
  { now: at }
);

test('each lifecycle proof maps to exactly one row for the same thread', () => {
  const merged = {
    ...pr,
    merged: true,
    merged_at: at,
    merge_commit_sha: 'sha',
  };
  const cases = [
    [native('opened'), 'pr_open'],
    [native('enqueued'), 'green'],
    [native('closed', merged), 'merged'],
    [done, 'verified_prod'],
    [red, 'red_ci'],
    [native('dequeued'), 'merge_blocked'],
  ];
  for (const [receipt, event] of cases) {
    const replay = replayThreadLifecycleReceipts([receipt]);
    assert.deepEqual(replay.events, [
      { threadId: 'JOV-16526', event, at, prNumber: 42 },
    ]);
    assert.equal(replay.counts.mapped, 1);
  }
});

test('replay sorts events and counts unknown, unmapped, and duplicate receipts', () => {
  const early = { ...done, observedAt: '2026-11-30T00:00:00Z' };
  const replay = replayThreadLifecycleReceipts([
    red,
    early,
    early,
    { ...red, event: { ...red.event, issue: null } },
    { ...red, event: { ...red.event, failure: 'queue-noop' } },
    { schema: 'other' },
  ]);
  assert.deepEqual(
    replay.events.map(row => row.event),
    ['verified_prod', 'red_ci']
  );
  assert.deepEqual(replay.counts, {
    mapped: 2,
    unknown: 2,
    unmapped: 1,
    duplicate: 1,
  });
  assert.equal(
    threadLifecycleEvent({
      ...done,
      event: { ...done.event, branch: 'fix/standalone' },
    }).event?.threadId,
    'fix/standalone'
  );
});

test('an unmerged close or a foreign fork does not produce a lifecycle receipt', () => {
  assert.equal(native('closed'), null);
  assert.equal(native('dequeued', { ...pr, state: 'closed' }), null);
  assert.equal(
    native('opened', { ...pr, head: { ...pr.head, repo: { id: 2 } } }),
    null
  );
});

test('concurrent receipt retries create one complete immutable ledger line', async () => {
  const spool = await mkdtemp(join(tmpdir(), 'thread-lifecycle-'));
  try {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => persistThreadLifecycleEvent(done, spool))
    );
    assert.equal(
      results.filter(result => result.status === 'created').length,
      1
    );
    const files = await readdir(spool);
    assert.equal(files.length, 1);
    const line = await readFile(join(spool, files[0]), 'utf8');
    assert.equal(line, `${JSON.stringify(threadLifecycleEvent(done).event)}\n`);
  } finally {
    await rm(spool, { recursive: true, force: true });
  }
});
