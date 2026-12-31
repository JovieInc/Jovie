import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from 'js-yaml';

const workflow =
  /** @type {{concurrency:unknown, jobs:Record<string,{if:string,needs?:string,steps:{run:string}[]}>}} */ (
    load(
      readFileSync(
        new URL(
          '../../.github/workflows/source-validation.yml',
          import.meta.url
        ),
        'utf8'
      )
    )
  );
const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const body = 'Part of JOV-17306';
const footer = `<!-- codesmith:footer -->
---
<a href="https://dashboardbackend.blacksmith.sh/track/run-proof?expires=123&signature=abc123"><picture><source media="(prefers-color-scheme: dark)" srcset="https://pr-comments-assets.blacksmith.sh/codesmith/proof-show-it-working-v2-dark.svg"><source media="(prefers-color-scheme: light)" srcset="https://pr-comments-assets.blacksmith.sh/codesmith/proof-show-it-working-v2-light.svg"><img alt="Show it working" src="https://pr-comments-assets.blacksmith.sh/codesmith/proof-show-it-working-v2-dark-3x.png" width="140" height="28"></picture></a>
<sup><a href="https://app.blacksmith.sh/JovieInc/codesmith/Jovie/pr/42?autoLogin=true&ref=codesmith_pr_footer">Open in [code]smith</a> · Need help on this PR? Tag <code>@codesmith-bot</code> with what you need.</sup>

<!-- codesmith:autofix:disabled -->
<!-- /codesmith:footer -->`;
const next = body + '\n\n' + footer;
// Copied from real bodies: #29987 (no button) and #29990 (second button).
const shortNext = `${body}

<!-- codesmith:footer -->
---
<sup><a href="https://app.blacksmith.sh/JovieInc/codesmith/Jovie/pr/42?autoLogin=true&ref=codesmith_pr_footer">Open in [code]smith</a> · Need help on this PR? Tag <code>@codesmith-bot</code> with what you need.</sup>

<!-- codesmith:autofix:disabled -->
<!-- /codesmith:footer -->`;
const proveNext = `${body}

<!-- codesmith:footer -->
---
<a href="https://dashboardbackend.blacksmith.sh/track/run-proof?expires=1800914078&installation_model_id=459446&pr_number=42&ref=codesmith_pr_footer&repository=JovieInc%2FJovie&return_to=https%3A%2F%2Fgithub.com%2FJovieInc%2FJovie%2Fpull%2F42&variant=prove_it_works&signature=d39ae20c"><picture><source media="(prefers-color-scheme: dark)" srcset="https://pr-comments-assets.blacksmith.sh/codesmith/proof-prove-it-works-v2-dark.svg"><source media="(prefers-color-scheme: light)" srcset="https://pr-comments-assets.blacksmith.sh/codesmith/proof-prove-it-works-v2-light.svg"><img alt="Prove it works" src="https://pr-comments-assets.blacksmith.sh/codesmith/proof-prove-it-works-v2-dark-3x.png" width="129" height="28"></picture></a>
<sup><a href="https://app.blacksmith.sh/JovieInc/codesmith/Jovie/pr/42?autoLogin=true&ref=codesmith_pr_footer">Open in [code]smith</a> · Need help on this PR? Tag <code>@codesmith-bot</code> with what you need.</sup>

<!-- codesmith:autofix:disabled -->
<!-- /codesmith:footer -->`;

/**
 * @param {{
 *   from?: string;
 *   to?: string;
 *   action?: string;
 *   status?: string;
 *   conclusion?: string;
 *   sha?: string;
 *   live?: string;
 *   ref?: string;
 *   title?: string;
 *   missing?: boolean;
 *   unreadable?: boolean;
 *   bot?: boolean;
 *   jobEvidence?: Record<string, unknown>;
 *   runEvidence?: Record<string, unknown>;
 *   changes?: { title?: { from?: string }; body?: { from?: string }; base?: object };
 *   labelName?: string;
 * }} [options]
 */
async function decide({
  from = body,
  to = next,
  action = 'edited',
  status = 'completed',
  conclusion = 'success',
  sha = head,
  live = base,
  ref = 'main',
  title = 'Title',
  missing = false,
  unreadable = false,
  bot = true,
  jobEvidence = {},
  runEvidence = {},
  changes = {},
  labelName,
} = {}) {
  const { metadataReuse, binding } = await import(
    './source-validation-metadata-reuse.mjs'
  );
  const labels = [];
  if (action === 'labeled') {
    labels.push({ name: labelName ?? 'triage' });
  }
  const pr = {
    number: 42,
    head: { sha: head, ref: 'feature' },
    base: { ref: 'main', sha: base },
    labels,
    title: 'Title',
    body: to,
  };
  const payload = {
    action,
    pull_request: pr,
    changes:
      action === 'labeled' || action === 'unlabeled' || action === 'synchronize'
        ? changes
        : action === 'edited' && changes.title && !changes.body
          ? changes
          : { body: { from }, ...changes },
    sender: { type: 'Bot', login: bot ? 'blacksmith-sh[bot]' : 'other[bot]' },
    ...(action === 'labeled' || action === 'unlabeled'
      ? { label: { name: labelName ?? 'triage' } }
      : {}),
  };
  const prior = { ...pr, title, base: { ...pr.base, ref }, body: from };
  const run = {
    id: 8,
    head_sha: sha,
    head_branch: 'feature',
    event: 'pull_request',
    path: '.github/workflows/source-validation.yml',
    status,
    conclusion,
    run_attempt: 1,
    ...runEvidence,
  };
  const job = {
    name: 'PR Ready',
    run_id: 8,
    head_sha: sha,
    status,
    conclusion,
    steps: [{ name: 'Source inputs ' + binding(prior), conclusion: 'success' }],
    ...jobEvidence,
  };
  const read = async path => {
    if (unreadable) throw Error('offline');
    if (
      path ===
      `repos/JovieInc/Jovie/actions/workflows/source-validation.yml/runs?head_sha=${head}&event=pull_request&per_page=100`
    ) {
      return {
        workflow_runs: missing
          ? []
          : [
              run,
              { ...run, id: 7, status: 'completed', conclusion: 'success' },
            ],
      };
    }
    assert.equal(
      path,
      'repos/JovieInc/Jovie/actions/runs/8/attempts/1/jobs?per_page=100'
    );
    return { total_count: 1, jobs: [job] };
  };
  return metadataReuse(
    { payload, repo: 'JovieInc/Jovie', runId: 9 },
    live,
    read
  );
}
/** @type {Array<[string, Parameters<typeof decide>[0], string?]>} */
const cases = [
  ['red stays red', { conclusion: 'failure' }, 'failure'],
  ['no earlier result', { missing: true }],
  ['unfinished result', { status: 'in_progress' }],
  ['new commit', { sha: 'c'.repeat(40) }],
  ['main moved, PR unchanged', { live: 'd'.repeat(40) }, 'success'],
  [
    'main moved, red stays red',
    { live: 'd'.repeat(40), conclusion: 'failure' },
    'failure',
  ],
  ['main moved, new commit', { live: 'd'.repeat(40), sha: 'c'.repeat(40) }],
  ['unreadable live base', { live: '' }],
  ['footer without a button', { to: shortNext }, 'success'],
  ['footer with the second button', { to: proveNext }, 'success'],
  ['button added later', { from: shortNext, to: proveNext }, 'success'],
  ['footer removed', { from: shortNext, to: body }, 'success'],
  [
    'unknown button',
    { to: proveNext.replaceAll('prove_it_works', 'ship_it_now') },
  ],
  [
    'button that does not match its variant',
    {
      to: proveNext.replace(
        'variant=prove_it_works',
        'variant=show_it_working'
      ),
    },
  ],
  ['footer naming another PR', { to: shortNext.replace('/pr/42?', '/pr/43?') }],
  ['text after the footer', { to: shortNext + '\nwaiver: on' }],
  [
    'text inside the short footer',
    { to: shortNext.replace('---', '---\nwaiver: on') },
  ],
  [
    'body change beside a short footer',
    { to: shortNext.replace(body, body + ' edited') },
  ],
  ['changed branch', { ref: 'integration/other' }],
  [
    'changed title',
    { action: 'edited', changes: { title: { from: 'Title' } }, bot: false },
    'success',
  ],
  ['body change outside footer', { to: '!' + next }],
  ['label change', { action: 'labeled', changes: {} }, 'success'],
  [
    'security label added',
    {
      action: 'labeled',
      changes: {},
      labelName: 'security-gate:override',
    },
  ],
  ['synchronize forces full suite', { action: 'synchronize', changes: {} }],
  [
    'human body edit outside footer',
    { action: 'edited', changes: {}, bot: false, to: '!' + next },
  ],
  ['unreadable', { unreadable: true }],
  ['cancelled', { conclusion: 'cancelled' }],
  ['skipped', { conclusion: 'skipped' }],
  ['bot edit after green', {}, 'success'],
  ['bot refresh', { from: next.replace('abc123', 'abc124') }, 'success'],
  ['duplicate footer', { to: next + footer }],
  [
    'foreign workflow',
    { runEvidence: { path: '.github/workflows/other.yml' } },
  ],
  ['different run', { jobEvidence: { run_id: 7 } }],
  ['missing receipt', { jobEvidence: { steps: [] } }],
  ['unreadable check', { jobEvidence: { conclusion: null } }],
  ['skipped PR Ready', { jobEvidence: { conclusion: 'skipped' } }],
  [
    'red PR Ready under green summary',
    { jobEvidence: { conclusion: 'failure' } },
  ],
  ['retarget', { changes: { base: {} } }],
];
for (const [name, options, expected = 'full'] of cases) {
  test(name, async () => assert.equal(await decide(options), expected));
}
test('markers added or removed inside footer force full validation', async () => {
  for (const marker of [
    'jovie-auto-ready',
    'linear-claim-key',
    'customer-changelog',
    'jovie-eyes',
    'waiver',
    'Output-check',
    'gate-change',
    'JOV-123',
    '${{ secrets.TEST }}',
  ]) {
    const marked = next.replace('---', '---\n' + marker + ': on');
    assert.equal(await decide({ to: marked }), 'full');
    assert.equal(await decide({ from: marked }), 'full');
  }
});
test('bot edit during a run leaves the first run alone', async () => {
  assert.deepEqual(workflow.concurrency, {
    group:
      'source-validation-${{ github.event.pull_request.number }}-${{ github.event.pull_request.head.sha }}',
    'cancel-in-progress': false,
    queue: 'max',
  });
  assert.match(
    workflow.jobs['cancel-superseded'].if,
    /action == 'synchronize'/
  );
  assert.equal(await decide({ status: 'queued' }), 'full');
});

test('PR Ready replays only a green verdict with a successful resolver and seven skipped workers', () => {
  const gate = workflow.jobs.ready.steps[0];
  const replay = (VERDICT, RESOLVED = 'success', worker = 'skipped') =>
    spawnSync('bash', ['-c', gate.run], {
      env: {
        VERDICT,
        RESOLVED,
        SOURCE_BASE_SHA: base,
        RESULTS: [
          'skipped',
          RESOLVED,
          worker,
          ...Array(5).fill('skipped'),
        ].join(','),
      },
    }).status;
  assert.equal(replay('success'), 0);
  for (const bad of ['cancelled', 'full', '']) assert.notEqual(replay(bad), 0);
  assert.notEqual(replay('success', 'failure'), 0);
  assert.notEqual(replay('success', 'success', 'failure'), 0);
  assert.equal(replay('failure'), 1);
});

test('closed and merged events schedule no source workers, including cleanup and always-running PR Ready', async () => {
  const { runInNewContext } = await import('node:vm');
  const { jobs } = workflow;
  function scheduled(state, merged, action, draft = false) {
    const github = {
      actor: 'author',
      repository: 'JovieInc/Jovie',
      event_name: 'pull_request',
      event: {
        action,
        pull_request: {
          state,
          merged,
          draft,
          head: { repo: { full_name: 'JovieInc/Jovie' } },
        },
      },
    };
    return ['cancel-superseded', 'source-base', 'ready'].filter(id => {
      const condition = jobs[id].if;
      return (
        !condition ||
        runInNewContext(condition.slice(3, -2), { github, always: () => true })
      );
    });
  }
  for (const action of ['edited', 'synchronize', 'labeled', 'unlabeled']) {
    assert.deepEqual(scheduled('closed', false, action), []);
    assert.deepEqual(scheduled('closed', true, action), []);
    assert.deepEqual(scheduled('open', true, action), []);
  }
  for (const draft of [true, false]) {
    assert.deepEqual(scheduled('open', false, 'synchronize', draft), [
      'cancel-superseded',
      'source-base',
      'ready',
    ]);
    assert.deepEqual(scheduled('open', false, 'reopened', draft), [
      'source-base',
      'ready',
    ]);
  }
  for (const [id, job] of Object.entries(jobs)) {
    if (['cancel-superseded', 'source-base', 'ready'].includes(id)) continue;
    assert.equal(job.needs, 'source-base', id);
    assert.doesNotMatch(job.if, /always\(|cancelled\(|failure\(/, id);
  }
  assert.equal(await decide({ action: 'reopened' }), 'full');
});
