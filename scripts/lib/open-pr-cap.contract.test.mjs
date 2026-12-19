import assert from 'node:assert/strict';
import test from 'node:test';
import {
  backstop,
  CAP_EXIT,
  CAP_LABEL,
  CAP_MARKER,
  capAdmission,
  capExemption,
  cli,
  nonDraftOpenPrs,
} from './open-pr-cap.mjs';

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
  assert.deepEqual(verbs, [
    'pr view',
    'graphql',
    'pr ready',
    'pr edit',
    'repos/JovieInc/Jovie/issues/77/comments?per_page=100',
    'pr comment',
  ]);
  assert.ok(gh.calls[2].includes('--undo'));
  assert.ok(gh.calls[3].includes(CAP_LABEL));
  const body = gh.calls[5][gh.calls[5].indexOf('--body') + 1];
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
