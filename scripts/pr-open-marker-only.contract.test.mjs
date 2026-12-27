// JOV-18086: parking or releasing a PR changes the ship marker, never the text.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  fakeDiffRunner,
  localRepo,
  ok,
  okText,
} from './lib/__tests__/helpers/pr-open-fixture.mjs';
import { readParkReceipt } from './lib/park-receipt.mjs';
import { gate } from './pr-body-lint.mjs';
import { main } from './pr-open.mjs';

const PARK = '<!-- jovie-auto-ready: park -->';
const ON_GREEN = '<!-- jovie-auto-ready: on-green -->';
const HEAD = 'a'.repeat(40);
const PARK_FLAGS = [
  '--park',
  '--park-reason',
  'Needs the new tables',
  '--park-after',
  '29923',
];
// The receipt names its owner and time; the tests compare the text around it.
const withoutReceipt = value =>
  value.replace(/\n<!-- jovie-park\/v1 [^\n]*-->/, '');

// Shaped like #29563: author text, a pasted failure, an evidence table, another
// PR's number, then the marker with the bot footer after it.
const body = marker => `## Red-before-green

- Failing command: \`pnpm exec vitest --root scripts run lib/pages.test.mjs\`
- Two of the four failures are the bug. The other two check the new waits.

\`\`\`
FAIL lib/pages.test.mjs > waits when GitHub has not listed the claim yet
AssertionError: expected { proven: false } to match object { proven: true }
Tests  4 failed | 7 passed (11)
\`\`\`

- Live failure: https://github.com/JovieInc/Jovie/actions/runs/51251894838, where main ran every lane again.

## Summary

After: main waits up to 10 minutes for that one job. Replaced by PR #29718.

| Commit | Main looked | Job finished | Main CI |
| --- | --- | --- | --- |
| 188c8939 | 04:50:02 | 04:51:46 | 20 min |
| 618814a0 (sign-up fix) | 05:02:03 | 05:03:37 | 30 min |

## Blast radius

- What could break: only the queue proof job on pushes to main runs this code.
- Proof: \`pages.test.mjs\` covers each way the wait can end.

## Win

- Claim: main CI reuses the merge queue's result instead of running every lane again
- Area: ci
- Theme: merge-throughput
- Metric: main CI time when the scope job is late | s | lower | 1564 | ? | GitHub Actions | createdAt to updatedAt of run 51253371225
- Verify: https://github.com/JovieInc/Jovie/actions/runs/51253371225
- Probe: the first main CI run whose log says it is waiting for suite scope
- Pending: yes

<!-- customer-changelog/v1 {"releaseWorthy":false} -->
${marker}
<!-- codesmith:footer -->
---
<a href="https://example.invalid/track"><picture><source media="(prefers-color-scheme: dark)" srcset="https://example.invalid/dark.svg"><img alt="Show it working" src="https://example.invalid/dark.png" width="140" height="28"></picture></a>
<!-- /codesmith:footer -->
`;

/** Runs `pr:open` against fake PR 42 and returns every body it wrote. */
async function run(argv, live, viewStatus = 0) {
  const { repo, cleanup } = localRepo();
  const out = [];
  const edits = [];
  let reads = 0;
  const pr = {
    number: 42,
    title: 'fix(ci): wait for the last proof job',
    body: live,
    labels: [],
    headRefName: 'target-branch',
    headRefOid: HEAD,
    baseRefOid: 'b'.repeat(40),
    baseRefName: 'main',
    url: 'https://github.com/JovieInc/Jovie/pull/42',
    changedFiles: 1,
  };
  const github = (_cwd, args) => {
    if (args[1] === 'view')
      return viewStatus
        ? { status: viewStatus, stdout: '', stderr: 'HTTP 502' }
        : ok(pr);
    if (args.some(arg => arg.includes('/files?')))
      return ok([
        [
          {
            filename: 'scripts/lib/pages.test.mjs',
            status: 'added',
            additions: 1,
            deletions: 0,
            patch: '+x',
          },
        ],
      ]);
    if (args.includes('PATCH')) {
      const input = args[args.indexOf('--input') + 1];
      edits.push(JSON.parse(readFileSync(input, 'utf8')).body);
      return okText('');
    }
    if (args[1] === 'graphql')
      return ok({
        data: {
          repository: {
            pullRequest: {
              isDraft: true,
              isInMergeQueue: false,
              autoMergeRequest: null,
              headRefOid: HEAD,
              headRefName: 'target-branch',
              timelineItems: { nodes: [] },
            },
          },
        },
      });
    if (args[1].includes('status=failure')) return ok({ workflow_runs: [] });
    const id = reads++ ? 3 : 1;
    return ok({
      workflow_runs: ['PR Fleet Rules', 'Source Validation'].map((name, i) => ({
        id: id + i,
        name,
        event: 'pull_request',
        head_sha: HEAD,
        head_branch: 'target-branch',
        html_url: `https://github.com/JovieInc/Jovie/actions/runs/${id + i}`,
        pull_requests: [{ number: 42 }],
      })),
    });
  };
  try {
    const code = await main([...argv, '--repo', repo], line => out.push(line), {
      github,
      execute: fakeDiffRunner,
      diagnose: line => out.push(line),
      pause: async () => {},
    });
    return { code, edits, out: out.join('\n') };
  } finally {
    cleanup();
  }
}

for (const [flag, flags, before, after] of [
  ['--park', PARK_FLAGS, ON_GREEN, PARK],
  ['--on-green', ['--on-green'], PARK, ON_GREEN],
])
  test(`update N ${flag} changes only the marker`, async () => {
    const { code, edits, out } = await run(
      ['update', '42', ...flags],
      body(`\n${before}\n`)
    );
    assert.equal(code, 0, out);
    assert.equal(withoutReceipt(edits.at(-1)), body(`\n${after}\n`));
    assert.equal(
      readParkReceipt(edits.at(-1))?.after,
      flag === '--park' ? 29923 : undefined
    );

    const unmarked = await run(['update', '42', ...flags], body(''));
    assert.equal(unmarked.code, 0, unmarked.out);
    assert.equal(
      withoutReceipt(unmarked.edits.at(-1)),
      `${body('')}\n${after}\n`
    );
  });

test('a marker the text quotes is left alone', async () => {
  const live = body(`\nTo hold it, add \`${PARK}\`.\n\n${ON_GREEN}\n`);
  const parked = await run(['update', '42', ...PARK_FLAGS], live);
  assert.equal(
    withoutReceipt(parked.edits.at(-1)),
    live.replace(ON_GREEN, PARK)
  );

  const released = await run(['update', '42', '--on-green'], live);
  assert.equal(released.code, 1);
  assert.match(released.out, /would leave it parked/);
  assert.deepEqual(released.edits, []);
});

test('no readable description stops with an error and never drafts a body', async () => {
  /** @type {Array<[unknown, number]>} */
  const unreadable = [
    [undefined, 0],
    [null, 0],
    [' \n', 0],
    [body(''), 1],
  ];
  for (const flags of [PARK_FLAGS, ['--on-green']])
    for (const [live, status] of unreadable) {
      const { code, edits, out } = await run(
        ['update', '42', ...flags],
        live,
        status
      );
      assert.equal(code, 1);
      assert.match(out, /no readable description|unable to read PR #42/);
      assert.deepEqual(edits, []);
    }
});

test('template flags are refused with a marker change, not ignored', async () => {
  const { code, edits, out } = await run(
    ['update', '42', ...PARK_FLAGS, '--summary', 'New text'],
    body('')
  );
  assert.equal(code, 1);
  assert.match(out, /changes only the marker/);
  assert.deepEqual(edits, []);
});

test('stack flags are refused with a marker change, not ignored (JOV-18087)', async () => {
  for (const flags of [PARK_FLAGS, ['--on-green']])
    for (const stackFlag of [
      ['--stack-integrator', '@octocat'],
      ['--stack-deadline', new Date(Date.now() + 86_400_000).toISOString()],
    ]) {
      const { code, edits, out } = await run(
        ['update', '42', ...flags, ...stackFlag],
        body('')
      );
      assert.equal(code, 1, `${flags[0]} ${stackFlag[0]}: ${out}`);
      assert.match(out, /changes only the marker/);
      assert.deepEqual(edits, []);
    }
});

test('an unfilled field in the live description still refuses the change', async () => {
  const { code, edits, out } = await run(
    ['update', '42', ...PARK_FLAGS],
    body('\n<your summary here>\n')
  );
  assert.equal(code, 1);
  assert.match(out, /placeholder: replace <your summary here>/);
  assert.deepEqual(edits, []);
});

test('picture tags pass the placeholder check; fields named like them do not', () => {
  const found = text =>
    gate({
      title: 'chore: tidy',
      body: text,
      files: [{ filename: 'scripts/x.mjs' }],
    }).errors.filter(error => error.startsWith('placeholder:'));
  // #29756's Capy badge.
  assert.deepEqual(
    found(
      '<picture><source media="(prefers-color-scheme: dark)" srcset="https://capy.ai/badge/accent-dark.svg"><source media="(prefers-color-scheme: light)" srcset="https://capy.ai/badge/accent-light.svg" /><img alt="Capy" src="https://capy.ai/badge/accent-light.svg"></picture>'
    ),
    []
  );
  for (const field of ['<source>', '<source of truth>', '<picture of the bug>'])
    assert.deepEqual(found(`Metric: ${field}`), [
      `placeholder: replace ${field} with real content`,
    ]);
});
