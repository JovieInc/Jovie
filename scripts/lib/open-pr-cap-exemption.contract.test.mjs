import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  backstop,
  CAP_EXIT,
  CI_COMPOUNDING_ALLOWLIST,
  CI_COMPOUNDING_EXEMPT_ISSUES,
  capAdmission,
  capExemption,
  capGate,
  cli,
  GOLDEN_PATH_EXEMPT_ISSUES,
} from './open-pr-cap.mjs';

const page = nonDraft => ({
  data: {
    repository: {
      pullRequests: {
        pageInfo: { hasNextPage: false },
        nodes: Array.from({ length: nonDraft }, (_, i) => ({
          number: 1000 + i,
          isDraft: false,
        })),
      },
    },
  },
});
const ok = stdout => ({ status: 0, stdout, stderr: '' });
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
function fakeGh({ nonDraft, live = livePr() }) {
  const calls = [];
  const run = args => {
    calls.push(args);
    if (args[0] === 'pr' && args[1] === 'view') return ok(JSON.stringify(live));
    if (args[1] === 'graphql') return ok(JSON.stringify(page(nonDraft)));
    if (args[0] === 'api') return ok('0');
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

const NAMED_EXEMPT = [
  {
    title:
      'feat(metrics): Golden Path step conversion and activation ratchets (JOV-17307)',
    branch: 'capy/jov-17307-conversion-activation-ratchets',
    exemption: 'golden-path:JOV-17307',
  },
  {
    title:
      'feat(metrics): golden path sentry and lab vitals ratchets (JOV-17656)',
    branch: 'capy/jov-17656-golden-path-sentry-vitals-ratchets',
    exemption: 'golden-path:JOV-17656',
  },
  {
    title: 'fix(golden-path): sweep legacy test catalog residue',
    branch: 'capy/jov-11623-golden-path-live-residue',
    exemption: 'golden-path:JOV-11623',
  },
  {
    title:
      'fix(ci): open-PR cap backstop decides on a live PR read and flags when it cannot redraft (JOV-17524)',
    branch: 'tim/jov-17524-cap-backstop-live-read',
    exemption: 'ci-compounding:JOV-17524',
  },
  {
    title:
      'fix(ci): pr:open runs the CI ASR-036 brand check on PR title and body',
    branch: 'tim/jov-asr036-pr-open-parity',
    exemption: 'ci-compounding:allowlist',
  },
  {
    title:
      'fix(ci): Dependabot and fork PRs need no Vercel token for the size check (JOV-17682)',
    branch: 'claude/project-thread-1wo2yn',
    exemption: 'ci-compounding:JOV-17682',
  },
  {
    title:
      'fix(ci): pass the repo root to the visual router so lib modules skip capture (JOV-17679)',
    branch: 'fix/visual-route-root',
    exemption: 'ci-compounding:JOV-17679',
  },
  {
    title: 'ci(runners): keep unrelated sparse ratchet untouched (JOV-17653)',
    branch: 'jov-17653-merge-group-heartbeat',
    exemption: 'ci-compounding:JOV-17653',
  },
  {
    title: 'fix(ci): bound hosted merge-group Unit Tests checkout (JOV-17306)',
    branch: 'capy/jov-17306-hosted-unit-checkout',
    exemption: 'ci-compounding:JOV-17306',
  },
  {
    title:
      'fix(ci): defer unproven structural failures from automatic queue re-entry (TIM-181)',
    branch: 'capy/tim-181-failure-deferral',
    exemption: 'ci-compounding:TIM-181',
  },
  {
    title: 'fix(ci): size the story evidence shard cap to the real inventory',
    branch: 'fix/story-evidence-shard-cap',
    exemption: 'ci-compounding:allowlist',
  },
  {
    title: 'chore(ci): bump company guards pin to e97eacfb',
    branch: 'compounding/ci-pin-e97eacfb',
    exemption: 'ci-compounding:compounding',
  },
  {
    title:
      'ci(staging): report a skipped authorizer as an outcome, not a lineage failure',
    branch: 'fix/staging-result-honest-outcomes',
    exemption: 'ci-compounding:allowlist',
  },
  {
    title: 'feat(ci): typecheck on the native TypeScript 7 checker (JOV-8258)',
    branch: 'claude/native-typecheck-jov-8258',
    exemption: 'ci-compounding:JOV-8258',
  },
  {
    title: '',
    branch: 'capy/jov-17405-derive-neon-surface',
    exemption: 'ci-compounding:JOV-17405',
  },
];

test('admits each named Golden Path and CI compounding head, and rejects a product PR', () => {
  assert.equal(CI_COMPOUNDING_ALLOWLIST.filter(slot => slot == null).length, 1);
  assert.ok(GOLDEN_PATH_EXEMPT_ISSUES.includes('JOV-17307'));
  assert.ok(CI_COMPOUNDING_EXEMPT_ISSUES.includes('JOV-8258'));
  assert.ok(CI_COMPOUNDING_EXEMPT_ISSUES.includes('JOV-17672') === false);
  for (const subject of NAMED_EXEMPT)
    assert.equal(capExemption(subject), subject.exemption, subject.branch);
  assert.equal(
    capExemption({ title: 'fix(golden-path): later floor' }),
    'golden-path'
  );
  assert.equal(
    capExemption({ title: 'feat(web): layer 2', stacked: true }),
    'stack-layer'
  );
  assert.equal(
    capExemption({
      title: 'feat(profiles): show the playlist',
      branch: 'feat/playlist-editor',
    }),
    null
  );
  assert.equal(
    capExemption({
      title: 'feat(web): x',
      body: 'see JOV-17307 and Golden Path',
      branch: 'feat/playlist-editor',
    }),
    null
  );
  assert.equal(
    capExemption({
      title: 'fix(ci): share one pinned Node clock for merge-group admission',
      branch: 'capy/jov-17391-admission-clock',
    }),
    null
  );
  assert.equal(
    capExemption({
      title: 'chore: package OIDC',
      branch: 'capy/oidc-packaging',
    }),
    null
  );
  assert.equal(
    capExemption({ branch: 'fix/story-evidence-shard-cap-v2' }),
    null
  );
  assert.equal(capExemption({ title: 'feat(web): JOV-116230' }), null);
  assert.equal(capExemption({ branch: 'capy/jov-174050-extra' }), null);
});

test('pr:open gate admits an exempt class and defers a product PR', () => {
  const records = [];
  const logs = [];
  const refused = capGate(
    subject =>
      capAdmission(subject, () => {
        throw new Error('must not count');
      }),
    {
      title: 'fix(golden-path): sweep legacy test catalog residue',
      branch: 'capy/jov-11623-golden-path-live-residue',
    },
    'JovieInc/Jovie',
    {
      record: row => records.push(row),
      log: line => logs.push(line),
    }
  );
  assert.equal(refused, false);
  assert.equal(records[0].exemption, 'golden-path:JOV-11623');
  assert.equal(logs.length, 0);
  const deferred = capGate(
    subject => capAdmission(subject, () => page(25)),
    { title: 'feat(profiles): show the playlist', branch: 'feat/playlist' },
    'JovieInc/Jovie',
    {
      record: row => records.push(row),
      log: line => logs.push(line),
    }
  );
  assert.equal(deferred, true);
  assert.match(logs.at(-1), /^DEFER  open-pr-cap:/);
});

test('undraft gate admits a no-key CI head and refuses a product PR', () => {
  const admitted = fakeGh({ nonDraft: 40 });
  const code = cli(
    ['admit', '--pr', '29403', '--subject-stdin'],
    admitted.run,
    () => {},
    () =>
      JSON.stringify({
        title:
          'fix(ci): pr:open runs the CI ASR-036 brand check on PR title and body',
        branch: 'tim/jov-asr036-pr-open-parity',
        labels: [],
      })
  );
  assert.equal(code, 0);
  assert.deepEqual(mutations(admitted.calls), []);
  const refused = cli(
    ['admit', '--pr', '9', '--subject-stdin'],
    fakeGh({ nonDraft: 40 }).run,
    () => {},
    () =>
      JSON.stringify({
        title: 'feat(profiles): show the playlist',
        branch: 'feat/playlist',
      })
  );
  assert.equal(refused, CAP_EXIT);
});

test('backstop does not redraft an exempt PR the way #29402 was removed', () => {
  for (const live of [
    livePr({
      title: 'fix(golden-path): sweep legacy test catalog residue',
      headRefName: 'capy/jov-11623-golden-path-live-residue',
    }),
    livePr({
      title:
        'fix(ci): pr:open runs the CI ASR-036 brand check on PR title and body',
      headRefName: 'tim/jov-asr036-pr-open-parity',
    }),
  ]) {
    const gh = fakeGh({ nonDraft: 40, live });
    const result = backstop(
      event({ title: 'feat(web): new' }),
      gh.run,
      () => {}
    );
    assert.equal(result.action, 'none');
    assert.match(result.verdict.exemption, /^(golden-path|ci-compounding)/);
    assert.deepEqual(mutations(gh.calls), []);
  }
});

test('the three gates call the shared cap policy, not a second list', () => {
  const prOpen = readFileSync(
    new URL('../pr-open.mjs', import.meta.url),
    'utf8'
  );
  const undraft = readFileSync(
    new URL('../auto-ready-green-drafts.sh', import.meta.url),
    'utf8'
  );
  const workflow = readFileSync(
    new URL('../../.github/workflows/open-pr-cap.yml', import.meta.url),
    'utf8'
  );
  assert.match(
    prOpen,
    /import \{ capGate, capVia \} from '\.\/lib\/open-pr-cap\.mjs'/
  );
  assert.match(prOpen, /branch: pr\.headRefName/);
  assert.match(undraft, /lib\/open-pr-cap\.mjs" admit --pr/);
  assert.match(workflow, /node scripts\/lib\/open-pr-cap\.mjs backstop/);
  assert.match(workflow, /scripts\/lib\/open-pr-cap\.mjs/);
});
