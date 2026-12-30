import assert from 'node:assert/strict';
import test from 'node:test';
import {
  failed,
  landed,
  NOW,
  prNode,
  snapshotGraphql,
} from './__tests__/fixtures/lane-admission-nodes.mjs';
import {
  backstop,
  CAP_EXIT,
  CAP_LABEL,
  CAP_MARKER,
  capAdmission,
  capExemption,
  cli,
  nonDraftOpenPrs,
  subjectLane,
} from './open-pr-cap.mjs';
import { REST_MAX_PAGES, restOpenPrs } from './open-pr-rest.mjs';

const page = (nonDraft, drafts = 0, next = null) => ({
  data: {
    repository: {
      pullRequests: {
        pageInfo: { hasNextPage: Boolean(next), endCursor: next },
        nodes: [
          ...Array.from({ length: nonDraft }, (_, i) => ({
            number: 1000 + i,
            isDraft: false,
          })),
          ...Array.from({ length: drafts }, (_, i) => ({
            number: 5000 + i,
            isDraft: true,
          })),
        ],
      },
    },
  },
});
const graphqlOf = (...pages) => {
  const seen = [];
  const fn = (_query, variables) => {
    seen.push(variables.cursor);
    return pages[seen.length - 1];
  };
  fn.seen = seen;
  return fn;
};
const ok = stdout => ({ status: 0, stdout, stderr: '' });

test('exempts Dependabot, security, remediation-lane, marketing and the CI teardown P0s only', () => {
  assert.equal(
    capExemption({ labels: [{ name: 'marketing-fast-track' }] }),
    'marketing'
  );
  assert.equal(capExemption({ labels: ['priority:marketing'] }), null);
  assert.equal(capExemption({ author: 'dependabot[bot]' }), 'dependabot');
  assert.equal(
    capExemption({ branch: 'dependabot/npm_and_yarn/x' }),
    'dependabot'
  );
  assert.equal(capExemption({ title: 'fix(security): pin x' }), 'security');
  assert.equal(
    capExemption({ labels: [{ name: 'security-fast-track' }] }),
    'security'
  );
  assert.equal(capExemption({ body: 'Fixes GHSA-abcd-1234' }), 'security');
  assert.equal(
    capExemption({ labels: ['remediation-lane'] }),
    'remediation-lane'
  );
  assert.equal(
    capExemption({ branch: 'tim/jov-17597-teardown' }),
    'ci-teardown-p0:JOV-17597'
  );
  assert.equal(
    capExemption({ title: 'chore(ci): drop lane (JOV-17594)' }),
    'ci-teardown-p0:JOV-17594'
  );
  assert.equal(
    capExemption({ branch: 'feat/lane-admission-policy-jov-17672' }),
    'ci-teardown-p0:JOV-17672'
  );
  assert.equal(
    capExemption({ title: 'feat(ci): enforce lanes (JOV-17680)' }),
    'ci-teardown-p0:JOV-17680'
  );
  assert.equal(capExemption({ title: 'feat(web): x JOV-176040' }), null);
  assert.equal(
    capExemption({ title: 'feat(web): x', body: 'see JOV-17604' }),
    null
  );
  assert.equal(capExemption({ title: 'fix(ci): repair red check' }), null);
});

test('reads one page; past 100 open PRs only an over-cap lower bound counts', () => {
  const graphql = graphqlOf(page(12, 30));
  assert.equal(nonDraftOpenPrs(graphql).length, 12);
  assert.equal(graphql.seen.length, 1);
  assert.equal(nonDraftOpenPrs(graphqlOf(page(21, 79, 'c1'))).length, 21);
  assert.throws(
    () => nonDraftOpenPrs(graphqlOf(page(20, 80, 'c1'))),
    /count incomplete/
  );
});

test('refuses at 20 non-draft PRs and admits at 19', () => {
  const capped = capAdmission(
    { title: 'feat(web): x' },
    graphqlOf(page(20, 40))
  );
  assert.equal(capped.allowed, false);
  assert.equal(capped.reason, 'open-pr-cap');
  assert.match(
    capped.message,
    /^open-pr-cap: 20 non-draft open PRs on JovieInc\/Jovie \(cap 20\)/
  );
  assert.equal(
    capAdmission({ title: 'feat(web): x' }, graphqlOf(page(19))).allowed,
    true
  );
});

test('the subject PR never counts against itself', () => {
  assert.equal(
    capAdmission({ number: 1019, title: 'x' }, graphqlOf(page(20))).allowed,
    true
  );
});

test('an exempt PR skips the count entirely', () => {
  const verdict = capAdmission({ author: 'dependabot[bot]' }, () => {
    throw new Error('must not count');
  });
  assert.deepEqual([verdict.allowed, verdict.exemption], [true, 'dependabot']);
});

test('an approved-design PR is exempt from the cap (JOV-17968)', () => {
  assert.equal(
    capExemption({ labels: [{ name: 'approved-design' }] }),
    'approved-design'
  );
});

const restRunner = pages => {
  const calls = [];
  const run = args => {
    calls.push(args);
    const page = Number(args.find(a => a.startsWith('page=')).slice(5));
    const rows = pages[page - 1];
    if (rows === 'fail') return { status: 1, stdout: '', stderr: 'boom' };
    return ok(rows.map(row => JSON.stringify(row)).join('\n'));
  };
  return { calls, run };
};
const restRows = (nonDraft, drafts = 0, from = 1000) => [
  ...Array.from({ length: nonDraft }, (_, i) => ({
    number: from + i,
    isDraft: false,
  })),
  ...Array.from({ length: drafts }, (_, i) => ({
    number: from + 5000 + i,
    isDraft: true,
  })),
];
const refused = () => {
  throw new Error('GraphQL refused');
};

test('a refused GraphQL read counts the open list over REST (JOV-17968)', () => {
  const under = restRunner([restRows(19, 4)]);
  const admitted = capAdmission({ title: 'x' }, refused, {
    restOpen: () => restOpenPrs(under.run),
  });
  assert.deepEqual(
    [admitted.allowed, admitted.count, admitted.mode],
    [true, 19, 'flat-fallback']
  );
  assert.equal(under.calls.length, 1);
  assert.ok(under.calls[0].includes('repos/JovieInc/Jovie/pulls'));

  const over = restRunner([restRows(20)]);
  const held = capAdmission({ title: 'x' }, refused, {
    restOpen: () => restOpenPrs(over.run),
  });
  assert.deepEqual([held.allowed, held.reason], [false, 'open-pr-cap']);
});

test('the REST fallback keeps the same limits: 3 pages, then unknown, and fails closed on error', () => {
  const full = restRunner([
    restRows(0, 100),
    restRows(0, 100, 2000),
    restRows(5, 95, 3000),
  ]);
  const unknown = capAdmission({ title: 'x' }, refused, {
    restOpen: () => restOpenPrs(full.run),
  });
  assert.equal(full.calls.length, REST_MAX_PAGES);
  assert.deepEqual(
    [unknown.allowed, unknown.reason],
    [false, 'open-pr-cap-unknown']
  );

  const failing = restRunner(['fail']);
  const closed = capAdmission({ title: 'x' }, refused, {
    restOpen: () => restOpenPrs(failing.run),
  });
  assert.deepEqual(
    [closed.allowed, closed.reason],
    [false, 'open-pr-cap-unknown']
  );
});

test('an unreadable count fails closed', () => {
  const verdict = capAdmission({ title: 'x' }, () => {
    throw new Error('rate limited');
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'open-pr-cap-unknown');
});

const livePr = (pr = {}) => ({
  number: 77,
  state: 'OPEN',
  isDraft: false,
  title: 'feat(web): new',
  body: '',
  labels: [],
  headRefName: 'feature/new',
  author: { login: 'itstimwhite' },
  ...pr,
});
/** @param {{ nonDraft: number, marked?: number, live?: object, view?: object, ready?: object }} options */
function fakeGh({
  nonDraft,
  marked = 0,
  live = livePr(),
  view = undefined,
  ready = undefined,
}) {
  const calls = [];
  const run = args => {
    calls.push(args);
    if (args[0] === 'pr' && args[1] === 'view')
      return view ?? ok(JSON.stringify(live));
    if (args[0] === 'pr' && args[1] === 'ready') return ready ?? ok('');
    if (args[1] === 'graphql') return ok(JSON.stringify(page(nonDraft)));
    if (args[0] === 'api') return ok(String(marked));
    return ok('');
  };
  return { calls, run };
}
const event = (pr = {}) => ({
  pull_request: {
    number: 77,
    state: 'open',
    draft: false,
    title: 'feat(web): new',
    body: '',
    labels: [],
    head: { ref: 'feature/new' },
    user: { login: 'itstimwhite' },
    ...pr,
  },
});
const mutations = calls =>
  calls.filter(a => a[0] === 'pr' && a[1] !== 'view').map(a => a[1]);

test('backstop redrafts an over-cap PR with a label and one marker comment, never closing it', () => {
  const gh = fakeGh({ nonDraft: 21 });
  const result = backstop(event(), gh.run, () => {});
  assert.equal(result.action, 'redraft');
  const verbs = gh.calls.map(a => (a[0] === 'api' ? a[1] : `${a[0]} ${a[1]}`));
  // Two reads: the open-PR page and the closed-PR page of the lane snapshot.
  assert.deepEqual(verbs, [
    'pr view',
    'graphql',
    'graphql',
    'pr ready',
    'pr edit',
    'repos/JovieInc/Jovie/issues/77/comments?per_page=100',
    'pr comment',
  ]);
  assert.ok(gh.calls[3].includes('--undo'));
  assert.ok(gh.calls[4].includes(CAP_LABEL));
  const body = gh.calls[6][gh.calls[6].indexOf('--body') + 1];
  assert.ok(body.startsWith(CAP_MARKER));
  assert.match(body, /Moved back to draft/);
  assert.ok(!gh.calls.some(a => a.includes('close')));
});

test('backstop comments once per PR', () => {
  const gh = fakeGh({ nonDraft: 25, marked: 1 });
  backstop(event(), gh.run, () => {});
  assert.ok(!gh.calls.some(a => a[1] === 'comment'));
});

test('a late exempt label on the live PR wins over the stale opened payload (#29333)', () => {
  for (const labels of [
    [{ name: 'remediation-lane' }],
    [{ name: 'security-fast-track' }],
  ]) {
    const gh = fakeGh({ nonDraft: 40, live: livePr({ labels }) });
    const result = backstop(event({ labels: [] }), gh.run, () => {});
    assert.equal(result.action, 'none');
    assert.deepEqual(mutations(gh.calls), []);
  }
});

test('the live read decides: a stale exempt payload does not exempt a PR whose label is gone', () => {
  const gh = fakeGh({ nonDraft: 40 });
  const result = backstop(
    event({ labels: [{ name: 'remediation-lane' }] }),
    gh.run,
    () => {}
  );
  assert.equal(result.action, 'redraft');
});

test('gh reports app authors as app/<name>; a live Dependabot read stays exempt', () => {
  const gh = fakeGh({
    nonDraft: 40,
    live: livePr({ author: { login: 'app/dependabot' } }),
  });
  assert.equal(backstop(event(), gh.run, () => {}).action, 'none');
  assert.deepEqual(mutations(gh.calls), []);
});

test('backstop leaves under-cap, exempt, already-draft, closed and unreadable PRs unchanged', () => {
  for (const { live, nonDraft } of [
    { live: livePr(), nonDraft: 19 },
    { live: livePr({ author: { login: 'dependabot[bot]' } }), nonDraft: 50 },
    { live: livePr({ isDraft: true }), nonDraft: 50 },
    { live: livePr({ state: 'MERGED' }), nonDraft: 50 },
  ]) {
    const gh = fakeGh({ nonDraft, live });
    assert.equal(backstop(event(), gh.run, () => {}).action, 'none');
    assert.deepEqual(mutations(gh.calls), []);
  }
  const unreadable = fakeGh({
    nonDraft: 50,
    view: { status: 1, stdout: '', stderr: 'HTTP 502' },
  });
  assert.equal(backstop(event(), unreadable.run, () => {}).action, 'none');
  assert.deepEqual(mutations(unreadable.calls), []);
  const calls = [];
  const failing = args => {
    calls.push(args);
    return { status: 1, stdout: '', stderr: 'rate limited' };
  };
  assert.equal(backstop(event(), failing, () => {}).action, 'none');
  assert.ok(!calls.some(a => a[0] === 'pr' && a[1] !== 'view'));
});

test('without convert-to-draft capability the PR is labelled and commented, not failed or closed', () => {
  const out = [];
  const gh = fakeGh({
    nonDraft: 30,
    ready: {
      status: 1,
      stdout: '',
      stderr:
        'API call failed: GraphQL: Resource not accessible by integration (convertPullRequestToDraft)',
    },
  });
  const result = backstop(event(), gh.run, line => out.push(line));
  assert.equal(result.action, 'flag');
  assert.deepEqual(mutations(gh.calls), ['ready', 'edit', 'comment']);
  const comment = gh.calls.find(a => a[1] === 'comment');
  const body = comment[comment.indexOf('--body') + 1];
  assert.match(body, /could not return it to draft/);
  assert.doesNotMatch(body, /Moved back to draft/);
  assert.match(out.join('\n'), /::warning::open-pr-cap: #77 is over the cap/);
  assert.ok(!gh.calls.some(a => a.includes('close')));
});

test('any other redraft failure still fails the run', () => {
  const gh = fakeGh({
    nonDraft: 30,
    ready: { status: 1, stdout: '', stderr: 'HTTP 500' },
  });
  assert.throws(
    () => backstop(event(), gh.run, () => {}),
    /could not redraft #77/
  );
});

test('the workflow exits nonzero when conversion was denied, even after reporting it', () => {
  const gh = fakeGh({
    nonDraft: 30,
    ready: {
      status: 1,
      stdout: '',
      stderr:
        'Resource not accessible by integration (convertPullRequestToDraft)',
    },
  });
  const code = cli(
    ['backstop'],
    gh.run,
    () => {},
    undefined,
    () => event()
  );
  assert.equal(code, 1);
  assert.ok(!gh.calls.some(args => args.includes('close')));
});

test('admit CLI exits 75 with the typed message over the cap', () => {
  const out = [];
  const gh = fakeGh({ nonDraft: 30 });
  const code = cli(
    ['admit', '--pr', '9', '--subject-stdin'],
    gh.run,
    m => out.push(m),
    () => JSON.stringify({ title: 'feat(web): x', labels: [] })
  );
  assert.equal(code, CAP_EXIT);
  assert.match(out.join('\n'), /^open-pr-cap: 30 non-draft open PRs/);
  assert.equal(
    cli(
      ['admit', '--pr', '9', '--subject-stdin'],
      fakeGh({ nonDraft: 3 }).run,
      () => {},
      () => '{}'
    ),
    0
  );
});

// JOV-17672: per-lane admission replaces the flat count when lane data reads.
const churningMacos = () => [
  ...Array.from({ length: 25 }, (_, i) => prNode(300 + i, { lane: 'macos' })),
  ...Array.from({ length: 4 }, (_, i) => failed(400 + i, 'macos', 4 - i)),
];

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

test('a marketing or web PR is admitted beside 25 open PRs in a churning macOS lane', () => {
  const graphql = snapshotGraphql({
    open: churningMacos(),
    closed: [landed(9, 'web', 2)],
  });
  const verdict = capAdmission(
    { title: 'feat(web): x', files: ['apps/web/lib/a.ts'] },
    graphql,
    { now: NOW }
  );
  assert.deepEqual(
    [verdict.allowed, verdict.mode, verdict.lane, verdict.count],
    [true, 'lane', 'web', 0]
  );
});

test('the churning lane itself is held, with a lane-budget reason and message', () => {
  const verdict = capAdmission(
    { title: 'feat(macos): x', files: ['apps/macos/Main.swift'] },
    snapshotGraphql({ open: churningMacos() }),
    { now: NOW }
  );
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'lane-budget');
  assert.match(verdict.message, /in the macos lane/);
});

test('without files the subject lane comes from its open PR, else shared', () => {
  const prs = [{ number: 5, lane: 'ios' }];
  assert.equal(subjectLane({ number: 5 }, prs), 'ios');
  assert.equal(subjectLane({ number: 6 }, prs), 'shared');
  assert.equal(subjectLane({ files: ['fastlane/Fastfile'] }, []), 'ios');
});

test('blind timelines fall back to the flat cap, recorded as a cross-lane hold', () => {
  const open = Array.from({ length: 21 }, (_, i) => prNode(500 + i));
  const verdict = capAdmission(
    { title: 'feat(web): x', files: ['apps/web/lib/a.ts'] },
    snapshotGraphql({
      open,
      closed: [landed(9, 'web', 2)],
      blindTimelines: true,
    }),
    { now: NOW }
  );
  assert.deepEqual(
    [verdict.allowed, verdict.reason, verdict.mode],
    [false, 'open-pr-cap', 'flat-fallback']
  );
  assert.match(verdict.message, /cross-lane hold/);
});

test('backstop redrafts an over-budget lane PR with a lane comment', () => {
  const calls = [];
  const graphql = snapshotGraphql({ open: churningMacos() });
  const run = args => {
    calls.push(args);
    if (args[1] === 'graphql') {
      const query = args.find(a => a.startsWith('query=')).slice(6);
      return ok(JSON.stringify(graphql(query, {})));
    }
    if (args[0] === 'api') return ok('0');
    if (args[1] === 'view')
      return ok(
        JSON.stringify(livePr({ number: 300, title: 'feat(macos): y' }))
      );
    return ok('');
  };
  const result = backstop(
    event({ number: 300, title: 'feat(macos): y' }),
    run,
    () => {}
  );
  assert.equal(result.action, 'redraft');
  assert.equal(result.verdict.reason, 'lane-budget');
  const comment = calls.find(a => a[1] === 'comment');
  assert.match(comment[comment.indexOf('--body') + 1], /in the `macos` lane/);
});
