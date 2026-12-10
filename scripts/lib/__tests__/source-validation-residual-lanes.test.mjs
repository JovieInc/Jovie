import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { load } from 'js-yaml';
import { webCiContractTestsCommand } from '../../ci-fast-lanes.mjs';
import { assertAffTipPackLiveShapes } from './source-validation-aff-tip-pack.test-support.mjs';
import { normalizeReceiptOnlySetup } from './source-validation-control-lean.test-support.mjs';
import {
  LEGACY_SOURCE_LANES,
  SOURCE_LANES,
} from './source-validation-migration-constants.test-support.mjs';
import { assertOriginalJobsRetained } from './source-validation-original-jobs.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
const root = resolve(import.meta.dirname, '../../..');
const workflow = /** @type {Workflow} */ (
  load(
    readFileSync(join(root, '.github/workflows/source-validation.yml'), 'utf8')
  )
);

function legacySixLanes() {
  const legacy = structuredClone(workflow);
  const source = legacy.jobs.deterministic;
  normalizeReceiptOnlySetup(source);
  source.strategy.matrix.lane = [...LEGACY_SOURCE_LANES];
  source.steps = source.steps.filter(
    step =>
      ![
        'Prime workflow download runtime',
        'Setup workflow download runtime',
      ].includes(step.name)
  );
  delete source.steps.find(
    step => step.uses === './.github/actions/setup-node-pnpm'
  ).if;
  for (const step of source.steps) {
    if (step.if)
      step.if = step.if
        .replace(
          "matrix.lane == 'control-contracts'",
          "matrix.lane == 'control'"
        )
        .replace("matrix.lane == 'cli'", "matrix.lane == 'control'")
        .replace(" || matrix.lane == 'stories-scripts'", '');
    if (step.name === 'Run deterministic source contract') {
      step.run = step.run
        .replace(
          `all|${SOURCE_LANES.join('|')}) ;;`,
          `all|${LEGACY_SOURCE_LANES.join('|')}) ;;`
        )
        .replace(
          'if selected control-contracts; then',
          'if selected control; then'
        )
        .replace(
          '  WEB_TEST_TYPECHECK_DIAGNOSTICS=1 pnpm --filter @jovie/web run typecheck:tests\nfi\nif selected stories-scripts; then\n',
          '  WEB_TEST_TYPECHECK_DIAGNOSTICS=1 pnpm --filter @jovie/web run typecheck:tests\n'
        );
    }
  }
  return legacy;
}

test('the exact legacy six-lane baseline retains every command while current requires all eight', () => {
  const legacy = legacySixLanes();
  const current = structuredClone(workflow);
  const firstAttempt = current.jobs.deterministic.steps.find(
    step => step.name === 'Agent first-attempt invariants (advisory)'
  );
  if (firstAttempt?.if) {
    firstAttempt.if = firstAttempt.if.replace(
      "matrix.lane == 'control-contracts'",
      "matrix.lane == 'control'"
    );
  }
  assertOriginalJobsRetained(current, legacy);
  assert.throws(() => assertOriginalJobsRetained(legacy, legacy));
  for (const lane of LEGACY_SOURCE_LANES) {
    const incomplete = structuredClone(legacy);
    incomplete.jobs.deterministic.strategy.matrix.lane =
      LEGACY_SOURCE_LANES.filter(value => value !== lane);
    assert.throws(() => assertOriginalJobsRetained(workflow, incomplete));
  }
  for (const lane of SOURCE_LANES) {
    const incomplete = structuredClone(workflow);
    incomplete.jobs.deterministic.strategy.matrix.lane = SOURCE_LANES.filter(
      value => value !== lane
    );
    assert.throws(() => assertOriginalJobsRetained(incomplete, legacy));
  }
});

test('the advisory check preserves the event base for Source Validation and PR Ready', t => {
  const repo = mkdtempSync(join(tmpdir(), 'source-validation-advisory-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const run = (script, env = {}) =>
    spawnSync('bash', ['-c', script], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
  const setup = run(`
    set -eu
    git init -q -b main
    git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm base --allow-empty
    git update-ref refs/remotes/origin/main HEAD
    git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm advanced --allow-empty
    git remote add origin .
    git switch --detach origin/main
    git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm pr --allow-empty
    git rev-parse origin/main HEAD
  `);
  assert.equal(setup.status, 0, setup.stderr);
  const [base, head] = setup.stdout.trim().split('\n');
  symlinkSync(join(root, 'scripts'), join(repo, 'scripts'), 'dir');
  writeFileSync(
    join(repo, 'package.json'),
    JSON.stringify({
      scripts: { 'agent-context:first-attempt': 'node "$EVALUATOR"' },
    })
  );
  const event = join(repo, 'event.json');
  const pull_request = { base: { sha: base }, head: { sha: head } };
  writeFileSync(event, JSON.stringify({ pull_request }));

  const steps = workflow.jobs.deterministic.steps;
  const advisory = steps.find(
    step => step.name === 'Agent first-attempt invariants (advisory)'
  );
  const contract = steps.find(
    step => step.name === 'Run deterministic source contract'
  );
  const readyProof = workflow.jobs.ready.steps.find(
    step => step.name === 'Require every source proof'
  );
  const evaluate = script =>
    script
      .replaceAll('${{ github.base_ref }}', 'main')
      .replaceAll('${{ github.event.pull_request.base.sha }}', base);
  const advisoryResult = run(evaluate(advisory.run), {
    EXPECTED_HEAD: head,
    GITHUB_EVENT_PATH: event,
    EVALUATOR: join(root, 'scripts/agent-context/first-attempt-invariants.mjs'),
    RUN_MODE: 'report',
  });
  assert.ok(
    advisoryResult.stdout.includes(`"firstCommit":"${head}"`),
    advisoryResult.stderr
  );
  const controlResult = run(evaluate(contract.run.split('selected()')[0]), {
    EXPECTED_HEAD: head,
    SOURCE_VALIDATION_LANE: 'control-contracts',
  });
  const readyResult = run(readyProof.run, {
    RESULTS: [
      controlResult.status === 0 ? 'success' : 'failure',
      ...Array(7).fill('success'),
    ].join(','),
    SOURCE_BASE_SHA: base,
  });
  assert.deepEqual(
    [advisoryResult.status, controlResult.status, readyResult.status],
    [0, 0, 0],
    [advisoryResult.stderr, controlResult.stderr, readyResult.stderr].join('\n')
  );
});

test('workflows retain pinned runtimes and the complete actionlint invocation without workspace dependencies', () => {
  const source = structuredClone(workflow.jobs.deterministic);
  normalizeReceiptOnlySetup(source);
  const { steps } = source;
  const checkout = steps.find(
    step =>
      typeof step.uses === 'string' &&
      step.uses.startsWith('actions/checkout@') &&
      step.with?.ref === '${{ github.event.pull_request.head.sha }}'
  );
  assert.equal(
    checkout.with.filter,
    "${{ matrix.lane != 'control-contracts' && 'blob:none' || '' }}"
  );
  const fetch = steps.find(
    step => step.name === 'Fetch head and base history only'
  );
  assert.equal(fetch.if, "matrix.lane != 'control-contracts'");
  const setup = steps.find(
    step => step.uses === './.github/actions/setup-node-pnpm'
  );
  assert.equal(setup.if, "matrix.lane != 'workflows'");
  assert.equal(
    setup.with?.save_package_cache,
    "${{ matrix.lane == 'control-contracts' && 'false' || 'true' }}"
  );
  assert.equal(
    setup.with?.skip_browser_download,
    "${{ matrix.lane == 'control-contracts' && 'true' || 'false' }}"
  );
  const controlFetch = steps.find(
    step => step.name === 'Fetch control tip and base history after restore'
  );
  assert.equal(controlFetch.if, "matrix.lane == 'control-contracts'");
  assert.equal(
    controlFetch.env?.BASE_SHA,
    '${{ github.event.pull_request.base.sha }}'
  );
  assert.ok(
    controlFetch.run.includes('"+$BASE_SHA:refs/remotes/origin/$BASE_REF"'),
    'control post-restore pins BASE_SHA'
  );
  assert.ok(
    fetch.run.includes(
      '"+refs/heads/${BASE_REF}:refs/remotes/origin/${BASE_REF}"'
    ),
    'non-control pre-setup still tip-fetches branch heads'
  );
  assert.ok(
    steps.indexOf(checkout) < steps.indexOf(fetch) &&
      steps.indexOf(fetch) < steps.indexOf(setup) &&
      steps.indexOf(setup) < steps.indexOf(controlFetch),
    'control skips pre-setup unshallow; restore runs; then history fetch'
  );
  const deterministic = steps.find(
    step => step.name === 'Run deterministic source contract'
  );
  assert.match(
    deterministic.run,
    /if \[\[ "\$lane" == control-contracts \]\]; then[\s\S]*?test "\$\(git rev-parse "origin\/\$\{\{ github\.base_ref \}\}"\)" = "\$\{\{ github\.event\.pull_request\.base\.sha \}\}"[\s\S]*?else\n\s+git fetch --no-tags origin "\$\{\{ github\.base_ref \}\}"/
  );
  assertAffTipPackLiveShapes(workflow.jobs.unit.steps);
  const prime = steps.find(
    step => step.name === 'Prime workflow download runtime'
  );
  const runtime = steps.find(
    step => step.name === 'Setup workflow download runtime'
  );
  const go = steps.find(
    step => step.name === 'Set up Go for source-pinned actionlint'
  );
  const lint = steps.find(
    step => step.name === 'Lint changed workflows and actions (actionlint)'
  );
  assert.deepEqual(prime, {
    name: 'Prime workflow download runtime',
    if: "matrix.lane == 'workflows' && hashFiles('.github/actions/prime-node-toolcache/action.yml') != ''",
    uses: './.github/actions/prime-node-toolcache',
  });
  assert.deepEqual(runtime, {
    name: 'Setup workflow download runtime',
    if: "matrix.lane == 'workflows'",
    uses: 'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
    with: { 'node-version-file': '.nvmrc' },
  });
  assert.ok(steps.indexOf(prime) < steps.indexOf(runtime));
  assert.ok(steps.indexOf(runtime) < steps.indexOf(lint));
  assert.equal(go.with['go-version'], '1.26.10');
  assert.equal(
    go.if,
    "(matrix.lane == 'workflows') && (steps.reuse.outputs.reuse != 'true')"
  );
  assert.equal(lint.if, go.if);
  assert.match(lint.run, /\nbash \.github\/scripts\/run-actionlint\.sh\n$/u);
  assert.equal(lint['continue-on-error'], undefined);
  assert.equal(lint.env.RELEASE_DOWNLOAD_TOKEN, '${{ github.token }}');
  for (const step of [prime, runtime, go, lint])
    assert.equal(step['continue-on-error'], undefined);
});

test('cold workflow download fallback runs the real pinned-runtime client with no installed packages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'source-workflow-cold-'));
  try {
    mkdirSync(join(dir, 'scripts/lib'), { recursive: true });
    mkdirSync(join(dir, 'packages'));
    mkdirSync(join(dir, 'bin'));
    cpSync(
      join(root, 'packages/api-client'),
      join(dir, 'packages/api-client'),
      {
        recursive: true,
        filter: file => !file.split('/').includes('node_modules'),
      }
    );
    cpSync(
      join(root, 'scripts/lib/github-release-asset.sh'),
      join(dir, 'scripts/lib/github-release-asset.sh')
    );
    const executable = (name, body) =>
      writeFileSync(join(dir, 'bin', name), `#!/bin/bash\nset -eu\n${body}\n`, {
        mode: 0o755,
      });
    executable('curl', 'printf 504; exit 22');
    executable(
      'gh',
      `printf '%s\\n' "$*" > "$CALLS"
while [[ $# -gt 0 ]]; do
  if [[ "$1" == -O ]]; then printf 'verified by caller' > "$2"; fi
  shift
done`
    );
    // Use the actual Node selected by the test runtime; no mock node or package install.
    symlinkSync(process.execPath, join(dir, 'bin/node'));
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
    );
    const result = spawnSync(
      'bash',
      [
        'scripts/lib/github-release-asset.sh',
        'https://github.com/koalaman/shellcheck/releases/download/v0.11.0/shellcheck-v0.11.0.linux.x86_64.tar.xz',
        join(dir, 'asset'),
      ],
      {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...env,
          PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
          JOVIE_API_STATE_DIR: join(dir, 'api-state'),
          CALLS: join(dir, 'calls'),
          RELEASE_DOWNLOAD_ATTEMPTS: '1',
          RELEASE_DOWNLOAD_TOKEN: 'fixture-token',
          GH_TOKEN: '',
          GITHUB_TOKEN: '',
          NODE_PATH: '',
        },
      }
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(
      readFileSync(join(dir, 'asset'), 'utf8'),
      'verified by caller'
    );
    assert.match(
      readFileSync(join(dir, 'calls'), 'utf8'),
      /^release download v0\.11\.0 -R koalaman\/shellcheck -p shellcheck-v0\.11\.0\.linux\.x86_64\.tar\.xz -O .+ --clobber\n$/u
    );
    assert.match(
      result.stderr,
      /fetched .+ through the authenticated releases API/u
    );
    assert.equal(existsSync(join(dir, 'node_modules')), false);
    assert.equal(
      existsSync(join(dir, 'packages/api-client/node_modules')),
      false
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('source command normalization permits only the exact web-test compiler observation', () => {
  const command = 'pnpm --filter @jovie/web run typecheck:tests';
  const observed = 'WEB_TEST_TYPECHECK_DIAGNOSTICS=1 ' + command;
  /** @param {Workflow} value */
  const contract = value => {
    const step = value.jobs.deterministic.steps.find(
      entry => entry.name === 'Run deterministic source contract'
    );
    assert.ok(step?.run);
    return step;
  };
  const run = contract(workflow).run;
  assert.equal(run.split(observed).length, 2);
  const legacy = structuredClone(workflow);
  contract(legacy).run = run.replace(observed, command);
  assertOriginalJobsRetained(workflow, legacy);
  assertOriginalJobsRetained(legacy, legacy);

  for (const [name, replacement] of [
    ['disabled flag', 'WEB_TEST_TYPECHECK_DIAGNOSTICS=0 ' + command],
    ['wrong variable', 'WEB_STORIES_TYPECHECK_DIAGNOSTICS=1 ' + command],
    ['ignored failure', observed + ' || true'],
    ['extra compiler argument', observed + ' --noCheck'],
  ]) {
    const changed = structuredClone(workflow);
    contract(changed).run = run.replace(observed, replacement);
    assert.throws(() => assertOriginalJobsRetained(changed, legacy), name);
  }
  for (const other of [
    'pnpm typecheck',
    'pnpm --filter @jovie/web run typecheck:stories',
  ]) {
    const changed = structuredClone(legacy);
    const original = contract(changed).run;
    contract(changed).run = original.replace(
      other + '\n',
      'WEB_TEST_TYPECHECK_DIAGNOSTICS=1 ' + other + '\n'
    );
    assert.notEqual(contract(changed).run, original);
    assert.throws(() => assertOriginalJobsRetained(changed, legacy), other);
  }
  const changedStep = structuredClone(workflow);
  const lint = changedStep.jobs.deterministic.steps.find(
    entry => entry.name === 'Lint changed workflows and actions (actionlint)'
  );
  assert.ok(lint?.run);
  lint.run += '\necho unowned-source-step-change\n';
  assert.throws(() => assertOriginalJobsRetained(changedStep, legacy));
});

/** @param {Workflow} value */
function sourceContractsStep(value) {
  const step = value.jobs.unit.steps.find(
    entry => entry.name === 'Run CI contract tests read from disk'
  );
  assert.ok(step?.run);
  return step;
}

test('source contracts retain the generated arguments with only two-worker file parallelism', () => {
  const dir = mkdtempSync(join(tmpdir(), 'source-contract-args-'));
  try {
    const output = join(dir, 'args.json');
    writeFileSync(
      join(dir, 'pnpm'),
      `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync(process.env.CONTRACT_ARGS, JSON.stringify(process.argv.slice(2)));
process.exit(Number(process.env.CONTRACT_STATUS));
`,
      { mode: 0o755 }
    );
    /** @param {string} run @param {number} [status] */
    const execute = (run, status = 0) => {
      const result = spawnSync('bash', ['-euo', 'pipefail', '-c', run], {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              ([name]) => !name.startsWith('GIT_')
            )
          ),
          PATH: `${dir}:${process.env.PATH}`,
          CONTRACT_ARGS: output,
          CONTRACT_STATUS: String(status),
        },
      });
      assert.equal(result.status, status, result.stdout + result.stderr);
      return JSON.parse(readFileSync(output, 'utf8'));
    };
    const generated = execute(
      webCiContractTestsCommand(join(root, 'apps/web/tests/quarantine.json'))
    );
    const expected = [...generated, '--fileParallelism', '--maxWorkers=2'];
    assert.deepEqual(execute(sourceContractsStep(workflow).run), expected);
    assert.deepEqual(execute(sourceContractsStep(workflow).run, 17), expected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('source contracts normalize only the exact bounded scheduling change', () => {
  const step = sourceContractsStep(workflow);
  assert.match(
    step.run,
    /bash -c "\$command --fileParallelism --maxWorkers=2"\n$/u
  );
  const legacy = structuredClone(workflow);
  sourceContractsStep(legacy).run = step.run
    .replace(
      "# Same selection and quarantine as the merge group's structural web lane.\n# This dedicated runner overlaps two isolated contract files.",
      "# Same command and quarantine as the merge group's structural web lane."
    )
    .replace(' --fileParallelism --maxWorkers=2', '');
  assertOriginalJobsRetained(workflow, legacy);
  assert.throws(() => assertOriginalJobsRetained(legacy, legacy));
  for (const [before, after] of [
    ['--maxWorkers=2', '--maxWorkers=3'],
    ['--fileParallelism ', ''],
    ['--maxWorkers=2', '--maxWorkers=2 --no-isolate'],
    [
      'm.webCiContractTestsCommand()',
      "m.webCiContractTestsCommand(undefined, ['tests/unit/ci/deploy-workflow.test.ts'])",
    ],
    [
      'bash -c "$command --fileParallelism --maxWorkers=2"',
      'bash -c "$command --fileParallelism --maxWorkers=2" || true',
    ],
  ]) {
    const changed = structuredClone(workflow);
    sourceContractsStep(changed).run = step.run.replace(before, after);
    assert.throws(() => assertOriginalJobsRetained(changed, legacy));
  }
  const optional = structuredClone(workflow);
  sourceContractsStep(optional)['continue-on-error'] = true;
  assert.throws(() => assertOriginalJobsRetained(optional, legacy));
});
