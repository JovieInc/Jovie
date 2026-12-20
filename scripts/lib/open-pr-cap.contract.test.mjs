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

test('an unreadable count fails closed', () => {
  const verdict = capAdmission({ title: 'x' }, () => {
    throw new Error('rate limited');
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'open-pr-cap-unknown');
});

function fakeGh({ nonDraft, marked = 0 }) {
  const calls = [];
  const run = args => {
    calls.push(args);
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

test('backstop redrafts an over-cap PR with a label and one marker comment, never closing it', () => {
  const gh = fakeGh({ nonDraft: 21 });
  const result = backstop(event(), gh.run, () => {});
  assert.equal(result.action, 'redraft');
  const verbs = gh.calls.map(a => (a[0] === 'api' ? a[1] : `${a[0]} ${a[1]}`));
  assert.deepEqual(verbs, [
    'graphql',
    'pr ready',
    'pr edit',
    'repos/JovieInc/Jovie/issues/77/comments?per_page=100',
    'pr comment',
  ]);
  assert.ok(gh.calls[1].includes('--undo'));
  assert.ok(gh.calls[2].includes(CAP_LABEL));
  assert.ok(
    gh.calls[4][gh.calls[4].indexOf('--body') + 1].startsWith(CAP_MARKER)
  );
  assert.ok(!gh.calls.some(a => a.includes('close')));
});

test('backstop comments once per PR', () => {
  const gh = fakeGh({ nonDraft: 25, marked: 1 });
  backstop(event(), gh.run, () => {});
  assert.ok(!gh.calls.some(a => a[1] === 'comment'));
});

test('backstop leaves under-cap, exempt, draft and unreadable-count PRs unchanged', () => {
  for (const [ev, nonDraft] of [
    [event(), 19],
    [event({ user: { login: 'dependabot[bot]' } }), 50],
    [event({ draft: true }), 50],
  ]) {
    const gh = fakeGh({ nonDraft });
    assert.equal(backstop(ev, gh.run, () => {}).action, 'none');
    assert.ok(!gh.calls.some(a => a[0] === 'pr'));
  }
  const calls = [];
  const failing = args => {
    calls.push(args);
    return { status: 1, stdout: '', stderr: 'rate limited' };
  };
  assert.equal(backstop(event(), failing, () => {}).action, 'none');
  assert.ok(!calls.some(a => a[0] === 'pr'));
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
