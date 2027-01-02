import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  contractChildren,
  contractLines,
  contractMap,
  contractScalar,
  contractSteps,
} from './lib/source-action-contract.mjs';
import {
  check,
  countFile,
  declaredBudget,
  tighten,
} from './lib/workflow-token-budget.mjs';
import { main } from './workflow-token-budget-guard.mjs';

const wf = body => `on: push\njobs:\n  j:\n    runs-on: ubuntu-latest\n${body}`;

test('an unprimed hosted setup-node is a manifest call; priming first clears it', () => {
  const bare = countFile(
    wf(
      '    steps:\n      - uses: actions/setup-node@abc # v7\n        with: {node-version-file: .nvmrc}\n'
    )
  );
  assert.equal(bare['setup-node-manifest'], 1);
  const primed = countFile(
    wf(
      '    steps:\n      - uses: ./.github/actions/prime-node-toolcache\n      - uses: actions/setup-node@abc\n        with: {node-version-file: .nvmrc}\n'
    )
  );
  assert.equal(primed['setup-node-manifest'], 0);
  const selfHosted = countFile(
    'on: push\njobs:\n  j:\n    runs-on: [self-hosted, Linux]\n    steps:\n      - uses: actions/setup-node@abc\n'
  );
  assert.equal(selfHosted['setup-node-manifest'], 0);
});

test('github-script without github-token and gh calls on github.token are counted', () => {
  const counts = countFile(
    wf(
      [
        '    steps:',
        '      - uses: actions/github-script@abc',
        '        with: {script: "return 1"}',
        '      - uses: actions/github-script@abc',
        '        with: {github-token: "${{ steps.t.outputs.token }}", script: "return 1"}',
        '      - run: gh api repos/x/y',
        '        env:',
        '          GH_TOKEN: ${{ github.token }}',
        '      - run: gh api repos/x/y',
        '        env:',
        '          GH_TOKEN: ${{ steps.t.outputs.token }}',
        '      - run: echo hello',
        '        env:',
        '          GH_TOKEN: ${{ github.token }}',
        '',
      ].join('\n')
    )
  );
  assert.equal(counts['script-default-token'], 1);
  assert.equal(counts['token-api-call'], 1);
});

test('job-level github.token reaches a run step that calls the api-client', () => {
  const counts = countFile(
    'on: push\njobs:\n  j:\n    runs-on: ubuntu-latest\n    env:\n      GH_TOKEN: ${{ github.token }}\n    steps:\n      - run: node packages/api-client/cli.ts gh -- api rate_limit\n'
  );
  assert.equal(counts['token-api-call'], 1);
});

test('check fails on growth, passes at the ratchet, and honors a declared budget', () => {
  const found = { 'a.yml': { 'setup-node-manifest': 2 } };
  assert.deepEqual(
    check({
      found,
      declared: {},
      ratchet: { 'a.yml': { 'setup-node-manifest': 2 } },
    }),
    []
  );
  assert.deepEqual(
    check({
      found,
      declared: {},
      ratchet: { 'a.yml': { 'setup-node-manifest': 3 } },
    }),
    []
  );
  const errors = check({
    found,
    declared: {},
    ratchet: { 'a.yml': { 'setup-node-manifest': 1 } },
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /prime-node-toolcache/);
  assert.deepEqual(
    check({
      found,
      declared: { 'a.yml': { calls: 3, reason: 'x' } },
      ratchet: {},
    }),
    []
  );
  assert.equal(
    check({
      found: { 'new.yml': { 'token-api-call': 1 } },
      declared: {},
      ratchet: {},
    }).length,
    1
  );
});

test('declaration needs a count and a reason; tighten never raises', () => {
  assert.deepEqual(
    declaredBudget(
      '# github-token-budget: 6 calls/run - reads PR evidence\nname: x'
    ),
    { calls: 6, reason: 'reads PR evidence' }
  );
  assert.equal(declaredBudget('# github-token-budget: 6 calls/run\n'), null);
  assert.deepEqual(
    tighten(
      { 'a.yml': { 'token-api-call': 3 } },
      { 'a.yml': { 'token-api-call': 5 }, 'b.yml': { 'token-api-call': 1 } }
    ),
    { 'a.yml': { 'token-api-call': 3 }, 'b.yml': { 'token-api-call': 1 } }
  );
});

test('main bootstraps, passes, then fails when a workflow adds an unbudgeted site', () => {
  const root = mkdtempSync(join(tmpdir(), 'token-budget-'));
  const quiet = fn => {
    const out = process.stdout.write.bind(process.stdout);
    const err = process.stderr.write.bind(process.stderr);
    process.stdout.write = () => true;
    process.stderr.write = () => true;
    try {
      return fn();
    } finally {
      process.stdout.write = out;
      process.stderr.write = err;
    }
  };
  try {
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    mkdirSync(join(root, 'scripts/lib'), { recursive: true });
    writeFileSync(
      join(root, '.github/workflows/a.yml'),
      wf('    steps:\n      - uses: actions/setup-node@abc\n')
    );
    assert.equal(
      quiet(() => main(['--bootstrap'], root)),
      0
    );
    assert.equal(
      quiet(() => main([], root)),
      0
    );
    writeFileSync(
      join(root, '.github/workflows/b.yml'),
      wf('    steps:\n      - uses: actions/setup-node@abc\n')
    );
    assert.equal(
      quiet(() => main([], root)),
      1
    );
    writeFileSync(
      join(root, '.github/workflows/b.yml'),
      `# github-token-budget: 1 calls/run - one manifest read, no hosted toolcache hit\n${wf('    steps:\n      - uses: actions/setup-node@abc\n')}`
    );
    assert.equal(
      quiet(() => main([], root)),
      0
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('stack repair jobs prime pinned Node before invoking the API client', () => {
  for (const [file, jobs] of Object.entries({
    'auto-merge-base-guard.yml': ['guard'],
    'unstack-merged-parent.yml': ['plan', 'unstack'],
  })) {
    const source = readFileSync(
      new URL(`../.github/workflows/${file}`, import.meta.url),
      'utf8'
    );
    assert.equal(countFile(source)['setup-node-manifest'], 0, file);
    if (file === 'auto-merge-base-guard.yml')
      assert.equal(declaredBudget(source)?.calls, 0);
    for (const job of jobs) {
      const body = source.split(`  ${job}:\n`)[1].split(/\n  [\w-]+:\n/)[0];
      const prime = body.indexOf(
        'uses: ./.github/actions/prime-node-toolcache'
      );
      const setup = body.indexOf('uses: actions/setup-node@');
      const run = body.indexOf('run:');
      assert.ok(prime >= 0 && setup > prime && run > setup, `${file}: ${job}`);
      assert.match(body.slice(setup, run), /node-version-file: .nvmrc/);
    }
  }
});

test('unstack planner declares its bounded REST page including client retries', () => {
  const source = readFileSync(
    new URL('../.github/workflows/unstack-merged-parent.yml', import.meta.url),
    'utf8'
  );
  const providers = JSON.parse(
    readFileSync(
      new URL('../packages/api-client/providers.json', import.meta.url),
      'utf8'
    )
  );
  assert.equal(declaredBudget(source)?.calls, providers.defaults.maxAttempts);
  const plan = source.split('  plan:\n')[1].split('  unstack:\n')[0];
  assert.match(plan, /api "repos\/\$REPO\/pulls" --method GET/);
  assert.match(
    plan,
    /-f state=open -f base="\$MERGED_HEAD_REF" -F per_page=50/
  );
  assert.doesNotMatch(plan, /--paginate|pr list/);
  assert.match(
    plan,
    /github.event.action == 'closed' &&\s+github.event.pull_request.merged == true &&\s+github.event.pull_request.base.ref == 'main'/
  );
});

test('source metadata workers preserve the declared controller budget including retries', () => {
  const source = readFileSync(
    new URL('../.github/workflows/source-validation.yml', import.meta.url),
    'utf8'
  );
  // Fleet Rules installs nothing. Use the same dependency-free structural
  // reader as the cold workflow guard, including whole-step anchor aliases.
  const jobs = contractChildren(contractMap(contractLines(source)).get('jobs'));
  const lines = source.split(/\r?\n/);
  const anchors = new Map();
  const attempts = JSON.parse(
    readFileSync(
      new URL('../packages/api-client/providers.json', import.meta.url),
      'utf8'
    )
  ).defaults.maxAttempts;
  let workers = 0;
  let handoffRows = 0;
  for (const [id, entry] of jobs) {
    const job = contractChildren(entry);
    if (job.has('uses')) continue; // Reusable visual has its own bound below.
    const reuse = contractSteps(job.get('steps'), anchors).filter(
      step =>
        step.fields.has('id') &&
        contractScalar(step.fields.get('id')) === 'reuse'
    );
    if (!reuse.length) continue;
    assert.equal(reuse.length, 1);
    const fields = reuse[0].fields;
    const run = fields.get('run');
    assert.equal(run?.value, '|');
    const indent = lines[run.line].search(/\S/);
    const body = [];
    for (const line of lines.slice(run.line + 1)) {
      if (line.trim() && line.search(/\S/) <= indent) break;
      body.push(line);
    }
    assert.doesNotMatch(contractScalar(fields.get('if')), /synchronize/);
    // JOV-16231: unit rows take source-base's answer, so a row costs nothing.
    // That holds only with no token, no API client and no action on the way.
    const handoff = id === 'unit';
    if (handoff) {
      const first = contractSteps(job.get('steps'), anchors)[0];
      assert.equal(contractScalar(first.fields.get('id')), 'reuse');
      assert.doesNotMatch(
        lines
          .slice(job.get('steps').line, run.line)
          .filter(line => !line.trim().startsWith('#'))
          .join('\n'),
        /token|uses:/i
      );
      assert.doesNotMatch(body.join('\n'), /\bgh\b|api|curl|wget|node|token/i);
    } else {
      assert.match(
        body.join('\n'),
        /gh --priority default --once -- api rate_limit/
      );
    }
    const strategy = job.get('strategy');
    if (!strategy) {
      workers += 1;
      continue;
    }
    const matrix = contractChildren(contractChildren(strategy).get('matrix'));
    // Reject unsupported matrix shapes instead of silently undercounting them.
    assert.ok(!matrix.has('exclude'));
    let combinations = 1;
    let included = 0;
    for (const [key, axis] of matrix) {
      if (key === 'include') {
        assert.equal(axis.value, '');
        assert.ok(axis.children.length > 0);
        for (const row of axis.children) {
          assert.equal(row.indent, axis.children[0].indent);
          assert.match(row.text, /^- \{[^{}]*\}$/);
        }
        included = axis.children.length;
      } else {
        assert.equal(axis.children.length, 0);
        assert.match(axis.value, /^\[[^\[\]]+\]$/);
        const values = axis.value.slice(1, -1).split(',');
        for (const value of values)
          contractScalar({ value: value.trim(), children: [] });
        combinations *= values.length;
      }
    }
    if (handoff) handoffRows = combinations + included;
    else workers += combinations + included;
  }
  assert.match(
    contractScalar(contractChildren(jobs.get('cancel-superseded')).get('if')),
    /github.event.action == 'synchronize'/
  );
  // 40 before the unit rows shared one lookup; rows no longer raise this.
  assert.equal(workers, 14);
  assert.ok(handoffRows > 0);
  const metadata = workers * (1 + 1 + attempts); // quota once, run list, jobs retry
  assert.equal(metadata, 84);
  const cleanup = 10 + 1 + 100 * 2; // pages, initial PR, live-head read + cancel
  // Rerun body: three attempts plus up to three free quota-reset probes.
  const otherReads = 2 * attempts + 6 + 1; // PR Ready, rerun body, migration labels
  // PR Ready's deferral wait re-reads the evidence run list instead of spending
  // the head's first attempt (TIM-248). Read the window off the workflow so a
  // longer wait without a matching budget fails here, not in production.
  const waitSeconds = Number(
    /vars\.FLEET_EVIDENCE_WAIT_SECONDS \|\| '(\d+)'/.exec(source)?.[1]
  );
  const pollSeconds = Number(
    /vars\.FLEET_EVIDENCE_POLL_SECONDS \|\| '(\d+)'/.exec(source)?.[1]
  );
  assert.ok(waitSeconds > 0 && pollSeconds > 0);
  const rereads = Math.floor(waitSeconds / pollSeconds);
  assert.equal(rereads, 12);
  const total = Math.max(cleanup, metadata + attempts) + otherReads + rereads;
  const declared = declaredBudget(source);
  assert.equal(declared?.calls, total);
  // The reason has to name the wait, or the next reader budgets the old number.
  assert.match(declared?.reason ?? '', /deferral wait re-reads/);
});
