import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { applyVictimRearms } from '../../merge-group-victim-rearm.mjs';
import {
  HOMEPAGE_BASELINE_PATH,
  HOMEPAGE_CHECK_NAME,
  lazyHomepageReaders,
  PICTURE_DIFFERS_TITLE,
  readHomepagePictureVerdict,
} from '../homepage-picture-admission.mjs';

const repository = 'JovieInc/Jovie';
const head = 'a'.repeat(40);
const older = 'b'.repeat(40);

function run(
  id,
  conclusion,
  { sha = head, startedAt = '2026-12-24T10:00:00Z' } = {}
) {
  return {
    id,
    name: HOMEPAGE_CHECK_NAME,
    head_sha: sha,
    status: 'completed',
    conclusion,
    started_at: startedAt,
    completed_at: startedAt.replace('10:00', '10:20'),
    html_url: `https://github.com/${repository}/runs/${id}`,
  };
}

const differs = [{ title: PICTURE_DIFFERS_TITLE, annotation_level: 'failure' }];
const captureError = [
  { title: 'Homepage capture error', annotation_level: 'warning' },
  { title: 'visual-regression.spec.ts:121', annotation_level: 'failure' },
];

function api({ runs = [], annotations = {}, mainCommits = [], pulls = {} }) {
  const calls = [];
  const request = async path => {
    calls.push(path);
    if (path.includes('/check-runs?check_name=')) {
      assert.ok(path.includes(`/commits/${head}/`));
      return { check_runs: runs };
    }
    const note = /\/check-runs\/(\d+)\/annotations/u.exec(path);
    if (note) return annotations[note[1]] ?? [];
    if (path.includes('/commits?sha=main')) {
      assert.ok(path.includes(encodeURIComponent(HOMEPAGE_BASELINE_PATH)));
      assert.ok(!path.includes('since='));
      return mainCommits;
    }
    const merged = /\/commits\/([0-9a-f]{40})\/pulls$/u.exec(path);
    if (merged) {
      if (pulls[merged[1]] instanceof Error) throw pulls[merged[1]];
      return pulls[merged[1]] ?? [];
    }
    throw new Error(`unexpected ${path}`);
  };
  return { request, calls };
}

const verdict = io =>
  readHomepagePictureVerdict({ ...io, repository, headSha: head });

test('a real picture difference on this head is refused', async () => {
  const { request } = api({
    runs: [run(1, 'failure')],
    annotations: { 1: differs },
  });
  const result = await verdict({ request });
  assert.equal(result.action, 'refuse');
  assert.equal(result.reason, 'homepage-picture-differs');
  assert.match(result.runUrl, /runs\/1$/u);
});

test('a capture error is admitted and named', async () => {
  const { request, calls } = api({
    runs: [run(2, 'failure')],
    annotations: { 2: captureError },
  });
  assert.deepEqual(await verdict({ request }), {
    action: 'admit',
    reason: 'capture-error',
    runUrl: run(2).html_url,
  });
  assert.equal(
    calls.some(path => path.includes('sha=main')),
    false
  );
});

test('stale red is ignored: another head, or new baselines on main', async () => {
  const otherHead = api({
    runs: [run(3, 'failure', { sha: older })],
    annotations: { 3: differs },
  });
  assert.equal(
    (await verdict({ request: otherHead.request })).reason,
    'no-run'
  );
  const rebaselined = api({
    runs: [run(4, 'failure')],
    annotations: { 4: differs },
    mainCommits: [{ sha: older }],
    pulls: { [older]: [{ number: 5, merged_at: '2026-12-24T10:30:00Z' }] },
  });
  const result = await verdict({ request: rebaselined.request });
  assert.equal(result.action, 'admit');
  assert.equal(result.reason, 'stale-red:baseline-changed-on-main');
});

test('no run, a cancelled run, or an unreadable result is admitted', async () => {
  assert.equal((await verdict(api({}))).reason, 'no-run');
  assert.equal(
    (await verdict(api({ runs: [run(5, 'cancelled')] }))).reason,
    'not-judged:cancelled'
  );
  const broken = async () => {
    throw new Error('HTTP 502');
  };
  const unreadable = await verdict({ request: broken });
  assert.equal(unreadable.action, 'admit');
  assert.match(unreadable.reason, /^unreadable:/u);
  const noNotes = api({ runs: [run(6, 'failure')] });
  noNotes.request = (inner => async path => {
    if (path.includes('/annotations')) throw new Error('HTTP 500');
    return inner(path);
  })(noNotes.request);
  assert.equal(
    (await verdict({ request: noNotes.request })).reason,
    'unreadable:annotations'
  );
});

test('a green rerun on the same head re-admits it', async () => {
  const { request } = api({
    runs: [
      run(7, 'failure', { startedAt: '2026-12-24T10:00:00Z' }),
      run(8, 'success', { startedAt: '2026-12-24T11:00:00Z' }),
    ],
    annotations: { 7: differs },
  });
  assert.deepEqual(await verdict({ request }), {
    action: 'admit',
    reason: 'match',
    runUrl: run(8).html_url,
  });
});

test('the victim re-arm path applies the same refusal', async () => {
  const enables = [];
  const decision = {
    action: 'rearm',
    prNumber: 11,
    headSha: head,
    n: 1,
    increment: false,
    runId: 9,
  };
  const io = refuse => ({
    targetUrl: 'https://github.com/JovieInc/Jovie/actions/runs/9',
    async readPullRequest() {
      return {
        headSha: head,
        mergeStateStatus: 'CLEAN',
        inQueue: false,
        autoMerge: false,
      };
    },
    async homepageVerdict() {
      return refuse
        ? { action: 'refuse', reason: 'homepage-picture-differs', runUrl: null }
        : { action: 'admit', reason: 'capture-error', runUrl: null };
    },
    async writeStatus() {},
    async enable(prNumber) {
      enables.push(prNumber);
    },
  });
  assert.deepEqual(await applyVictimRearms([decision], io(true)), []);
  assert.equal((await applyVictimRearms([decision], io(false))).length, 1);
  assert.deepEqual(enables, [11]);
});

test('green enrollment holds on the verdict after ejection re-enroll and checks out the policy', () => {
  const workflow = readFileSync(
    new URL(
      '../../../.github/workflows/merge-queue-green-enroll.yml',
      import.meta.url
    ),
    'utf8'
  );
  assert.equal(
    workflow.split('scripts/lib/homepage-picture-admission.mjs').length - 1,
    3
  );
  const override = workflow.indexOf(
    "if (ejectionReenroll) failure = { action: 'allow'"
  );
  const hold = workflow.indexOf('homepagePolicy.readHomepagePictureVerdict(');
  const dryRun = workflow.indexOf("if (process.env.DRY_RUN === 'true') {");
  assert.ok(override > 0 && hold > override && dryRun > hold);
});

test('a baseline commit dated before the red run but merged after it start is stale', async () => {
  const baseline = 'c'.repeat(40);
  const { request } = api({
    runs: [run(20, 'failure', { startedAt: '2026-12-24T10:00:00Z' })],
    annotations: { 20: differs },
    mainCommits: [
      {
        sha: baseline,
        commit: { committer: { date: '2026-12-24T09:12:00Z' } },
      },
    ],
    pulls: {
      [baseline]: [{ number: 29640, merged_at: '2026-12-24T10:19:00Z' }],
    },
  });
  const result = await verdict({ request });
  assert.equal(result.action, 'admit');
  assert.equal(result.reason, 'stale-red:baseline-changed-on-main');
});

test('a baseline merged before the red run started still refuses', async () => {
  const baseline = 'd'.repeat(40);
  const { request } = api({
    runs: [run(21, 'failure', { startedAt: '2026-12-24T10:00:00Z' })],
    annotations: { 21: differs },
    mainCommits: [{ sha: baseline }],
    pulls: {
      [baseline]: [{ number: 29613, merged_at: '2026-12-24T09:59:59Z' }],
    },
  });
  const result = await verdict({ request });
  assert.equal(result.action, 'refuse');
});

test('a baseline commit with no merged PR or an unreadable merge time admits', async () => {
  const baseline = 'e'.repeat(40);
  const cases = [
    [],
    [{ number: 1, merged_at: null }],
    [{ number: 2, merged_at: 'not a time' }],
    new Error('HTTP 403'),
  ];
  for (const found of cases) {
    const { request } = api({
      runs: [run(22, 'failure')],
      annotations: { 22: differs },
      mainCommits: [{ sha: baseline }],
      pulls: { [baseline]: found },
    });
    const result = await verdict({ request });
    assert.equal(result.action, 'admit');
    assert.equal(result.reason, 'unreadable:baseline-merge-time');
  }
});

test('check runs read through checksRequest, commits and pulls through request', async () => {
  const baseline = 'f'.repeat(40);
  const fake = api({
    runs: [run(23, 'failure')],
    annotations: { 23: differs },
    mainCommits: [{ sha: baseline }],
    pulls: { [baseline]: [{ number: 3, merged_at: '2026-12-24T09:00:00Z' }] },
  });
  const checks = [];
  const commits = [];
  const result = await readHomepagePictureVerdict({
    checksRequest: path => (checks.push(path), fake.request(path)),
    request: path => (commits.push(path), fake.request(path)),
    repository,
    headSha: head,
  });
  assert.equal(result.action, 'refuse');
  assert.ok(
    checks.length === 2 && checks.every(path => path.includes('check-runs'))
  );
  assert.ok(
    commits.length === 2 && commits.every(path => !path.includes('check-runs'))
  );
});

test('a client that fails to load admits, and loads once per run', async () => {
  let loads = 0;
  const readers = lazyHomepageReaders({
    load: async () => {
      loads += 1;
      throw new Error('Cannot find module packages/api-client/github.ts');
    },
    checksToken: 'ghs_job',
    pullsToken: 'ghs_app',
    call: {},
  });
  for (let i = 0; i < 2; i += 1) {
    const result = await readHomepagePictureVerdict({
      ...readers,
      repository,
      headSha: head,
    });
    assert.equal(result.action, 'admit');
    assert.match(result.reason, /^unreadable:Cannot find module/u);
  }
  assert.equal(loads, 1);
});

test('lazily loaded readers still refuse a real difference, each with its own token', async () => {
  const fake = api({
    runs: [run(30, 'failure')],
    annotations: { 30: differs },
  });
  const tokens = [];
  let loads = 0;
  const readers = lazyHomepageReaders({
    load: async () => {
      loads += 1;
      return {
        createGitHubClient: ({ token }) => ({
          rest: async (method, path, body, call) => {
            assert.equal(method, 'GET');
            assert.equal(body, undefined);
            assert.deepEqual(call, { priority: 'report' });
            tokens.push([token, path.includes('check-runs')]);
            const data = await fake.request(path);
            return { json: () => data };
          },
        }),
      };
    },
    checksToken: 'ghs_job',
    pullsToken: 'ghs_app',
    call: { priority: 'report' },
  });
  const result = await readHomepagePictureVerdict({
    ...readers,
    repository,
    headSha: head,
  });
  assert.equal(result.action, 'refuse');
  assert.equal(loads, 1);
  assert.ok(
    tokens.every(
      ([token, checks]) => token === (checks ? 'ghs_job' : 'ghs_app')
    )
  );
  assert.ok(tokens.some(([, checks]) => !checks));
});

test('green enroll loads the API client only inside the homepage readers', () => {
  const workflow = readFileSync(
    new URL(
      '../../../.github/workflows/merge-queue-green-enroll.yml',
      import.meta.url
    ),
    'utf8'
  );
  const lazy = workflow.indexOf('homepagePolicy.lazyHomepageReaders({');
  const loaders = [...workflow.matchAll(/api-client\/github\.ts/gu)].map(
    m => m.index
  );
  assert.ok(lazy > 0);
  assert.ok(loaders.some(at => at > lazy && at - lazy < 400));
  assert.ok(
    !/const checksReader|createGitHubClient\(\{ token: process\.env\.RECHECK_TOKEN/u.test(
      workflow
    )
  );
});
