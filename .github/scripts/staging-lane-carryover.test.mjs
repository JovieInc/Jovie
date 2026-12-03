import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { test } from 'node:test';
import { resolveStagingCarryover } from './staging-lane-carryover.mjs';
import { assertStagingRoutingAcrossProductionRange } from './staging-lane-carryover-routing-fixture.mjs';

const base = 'ce07c2cdcf5e80bf2ed59389b8186e193937bda3';
const web = '44471ede008b34ac77de475a4b9bb4d4159bf9da';
const current = '59f3d5044a433c151caee3d8e935e4304f4c497f';
function fixture(paths = ['pnpm-lock.yaml', 'scripts/lanes/lane_runner.py']) {
  return {
    repository: 'JovieInc/Jovie',
    expectedSha: current,
    sourceCiRunId: '37356737863',
    currentReceipt: {
      provenance: { sha: current },
      releaseRouting: { sourceMainRunId: '37356737863' },
      aggregatePassed: true,
      selectedLanes: ['mac', 'operations'],
    },
    identity: {
      commitSha: base,
      deploymentId: 'dpl_exactStage',
      environment: 'preview',
    },
    readProductionIdentity: () => ({
      commitSha: base,
      deploymentId: 'dpl_exactProduction',
      environment: 'production',
    }),
    collectRange: (from, to) => {
      assert.equal(from, base);
      assert.equal(to, current);
      return {
        cumulativeChangedPaths: paths,
        commitsNewestFirst: [
          {
            sha: current,
            firstParent: web,
            changedPaths: ['scripts/lanes/lane_runner.py'],
          },
          {
            sha: web,
            firstParent: base,
            changedPaths: paths.filter(
              p => p !== 'scripts/lanes/lane_runner.py'
            ),
          },
        ],
      };
    },
    resolveEvidence: input => {
      assert.deepEqual(input, {
        repository: 'JovieInc/Jovie',
        sha: web,
        lane: 'web',
      });
      return {
        ...input,
        event: 'merge_group',
        runId: 37354611740,
        artifactId: 101,
      };
    },
  };
}
test('replays merge-group-only Web followed by non-Web main: stage current main with historical exact admission', () => {
  const result = resolveStagingCarryover(fixture());
  assert.equal(result.outcome, 'proceed');
  assert.equal(result.stagingSha, base);
  assert.equal(result.webEvidence.sha, web);
  assert.equal(result.webEvidence.event, 'merge_group');
});
test('stages an operations-only candidate when production will bind Web', () => {
  const f = fixture(['scripts/lanes/lane_runner.py']);
  f.resolveEvidence = () => assert.fail('no historical Web admission exists');
  assert.deepEqual(resolveStagingCarryover(f), {
    stagingSha: base,
    deploymentId: 'dpl_exactStage',
    outcome: 'proceed',
    webBindReason: 'live_unbound',
  });
});
test('a retry of the SHA already serving production stays a no-op', () => {
  const f = fixture(['scripts/lanes/lane_runner.py']);
  const readIdentity = f.readProductionIdentity;
  const collectRange = f.collectRange;
  f.readProductionIdentity = () => ({ ...readIdentity(), commitSha: current });
  f.collectRange = (from, to) =>
    from === current
      ? { cumulativeChangedPaths: [], commitsNewestFirst: [] }
      : collectRange(from, to);
  f.resolveEvidence = () => assert.fail('already live must not look up CI');
  assert.deepEqual(resolveStagingCarryover(f), {
    stagingSha: base,
    deploymentId: 'dpl_exactStage',
    outcome: 'not_applicable',
  });
});
test('a non-Web range fails closed if canonical production returns a Preview identity', () => {
  const f = fixture(['scripts/lanes/lane_runner.py']);
  f.readProductionIdentity = () => f.identity;
  f.resolveEvidence = () =>
    assert.fail('invalid live identity must not look up CI');
  assert.throws(
    () => resolveStagingCarryover(f),
    /canonical production identity/
  );
});
test('already staged current main stays a no-op without Git or provider reads', () => {
  const f = fixture();
  f.identity.commitSha = current;
  delete f.collectRange;
  delete f.resolveEvidence;
  f.readProductionIdentity = () =>
    assert.fail('exact Preview is already staged');
  assert.equal(resolveStagingCarryover(f).outcome, 'not_applicable');
});
for (const [name, mutate] of [
  ['foreign repository', f => (f.repository = 'foreign/Jovie')],
  ['malformed target', f => (f.expectedSha = 'main')],
  ['invalid source run', f => (f.sourceCiRunId = '0')],
  ['missing receipt', f => (f.currentReceipt = null)],
  ['missing provenance', f => delete f.currentReceipt.provenance],
  ['different receipt head', f => (f.currentReceipt.provenance.sha = web)],
  ['missing source binding', f => delete f.currentReceipt.releaseRouting],
  [
    'different source CI',
    f => (f.currentReceipt.releaseRouting.sourceMainRunId = '42'),
  ],
  ['failed aggregate', f => (f.currentReceipt.aggregatePassed = false)],
  ['missing lane list', f => delete f.currentReceipt.selectedLanes],
  ['non-string lane', f => (f.currentReceipt.selectedLanes = [null])],
  ['already selected Web', f => (f.currentReceipt.selectedLanes = ['web'])],
])
  test(`rejects ${name} before any historical lookup`, () => {
    const f = fixture();
    mutate(f);
    f.collectRange = () => assert.fail('must reject before Git');
    assert.throws(
      () => resolveStagingCarryover(f),
      /exact successful non-Web main CI/
    );
  });
for (const [name, mutate] of [
  ['missing identity', f => (f.identity = null)],
  ['missing staging SHA', f => delete f.identity.commitSha],
  ['invalid deployment', f => (f.identity.deploymentId = 'foreign')],
  ['production identity', f => (f.identity.environment = 'production')],
])
  test(`rejects ${name}`, () => {
    const f = fixture();
    mutate(f);
    assert.throws(
      () => resolveStagingCarryover(f),
      /canonical staging identity/
    );
  });
test('refuses an off-lineage staging base instead of substituting an arbitrary recent build', () => {
  const f = fixture();
  f.collectRange = () => ({
    cumulativeChangedPaths: ['pnpm-lock.yaml'],
    commitsNewestFirst: [
      {
        sha: current,
        firstParent: 'f'.repeat(40),
        changedPaths: ['pnpm-lock.yaml'],
      },
    ],
  });
  assert.throws(() => resolveStagingCarryover(f), /does not terminate/);
});
test('zero passing anchor receipts carry on the green tip; else fail closed', () => {
  const f = fixture();
  const missing = `expected one exact passing web receipt for ${web}; found 0`;
  f.resolveEvidence = () => assert.fail(missing);
  f.resolveGreen = ({ sha }) => ({ sha, selectedLanes: ['mac'] });
  const { webEvidence } = resolveStagingCarryover(f);
  assert.equal(webEvidence.sha + webEvidence.carryoverAnchorSha, current + web);
  f.resolveGreen = () => assert.fail('no green tip');
  assert.throws(() => resolveStagingCarryover(f), { message: missing });
  f.resolveEvidence = () => assert.fail('Web admission failed');
  assert.throws(() => resolveStagingCarryover(f), /Web admission failed/);
});
test('not_applicable checkout materializes the carryover import closure', () => {
  const workflow = readFileSync(
    '.github/workflows/staging-controller.yml',
    'utf8'
  );
  const marker = "if: steps.lineage.outputs.outcome == 'not_applicable'";
  const checkout = workflow.slice(workflow.indexOf(marker));
  const sparse = checkout.match(/sparse-checkout: \|\n((?: {12}.+\n)+)/);
  assert.ok(sparse, 'not_applicable checkout must list its sparse paths');
  const paths = sparse[1]
    .trim()
    .split('\n')
    .map(line => line.trim());
  const root = mkdtempSync(join(tmpdir(), 'stage-carryover-sparse-'));
  try {
    for (const path of paths) {
      const target = join(root, path);
      mkdirSync(resolve(target, '..'), { recursive: true });
      writeFileSync(target, readFileSync(path));
    }
    const load = () =>
      spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "await import('./.github/scripts/staging-lane-carryover.mjs')",
        ],
        { cwd: root, encoding: 'utf8' }
      );
    const loaded = load();
    assert.equal(loaded.status, 0, loaded.stderr);
    rmSync(join(root, 'scripts/lib/product-lane-classifier.mjs'));
    const incomplete = load();
    assert.notEqual(incomplete.status, 0);
    assert.match(incomplete.stderr, /ERR_MODULE_NOT_FOUND/);
    assert.match(incomplete.stderr, /product-lane-classifier\.mjs/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('controller preserves sealed CI routing and consumes the qualified carryover outcome', () => {
  const workflow = readFileSync(
    '.github/workflows/staging-controller.yml',
    'utf8'
  );
  assert.match(workflow, /steps\.routing\.outputs\.outcome/);
  assert.match(workflow, /resolveStagingCarryover\(/);
  assert.match(workflow, /if \[ "\$outcome" = not_applicable \]/);
  assert.match(workflow, /\.carryover=\$proof\[0\]/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /node-version: 24\.22\.3/);
});

test('actual routing Bash handles no-op, stale generation, failed identity and wrong lineage', () => {
  const workflow = readFileSync(
    '.github/workflows/staging-controller.yml',
    'utf8'
  );
  const routing = workflow
    .split('      - id: routing\n')[1]
    .split('        run: |\n')[1]
    .split('      - uses:')[0]
    .split('\n')
    .map(line => line.replace(/^ {10}/, ''))
    .join('\n');
  const root = mkdtempSync(join(tmpdir(), 'stage-carryover-routing-'));
  try {
    symlinkSync(resolve('.github'), join(root, '.github'), 'dir');
    mkdirSync(join(root, 'product-lane-release'));
    writeFileSync(
      join(root, 'product-lane-release/release.json'),
      JSON.stringify(fixture().currentReceipt)
    );
    writeFileSync(
      join(root, 'gh'),
      '#!/usr/bin/env node\nconst route=process.argv[3];if(route.endsWith("/commits/main"))console.log(process.env.TEST_MAIN);else if(route.includes("/compare/"))console.log(process.env.TEST_RELATION);else process.exit(9);\n'
    );
    writeFileSync(
      join(root, 'curl'),
      '#!/usr/bin/env node\nif(process.env.TEST_CURL_FAILURE)process.exit(7);process.stdout.write(process.env.TEST_IDENTITY);\n'
    );
    writeFileSync(
      join(root, 'git'),
      '#!/bin/sh\ncase "$*" in\n  *ls-remote*) printf \'%s\\n\' "$TEST_MAIN" ;;\n  *) exec /usr/bin/git "$@" ;;\nesac\n'
    );
    // Fresh production keeps supersession; the supersession suites cover stale carryover.
    writeFileSync(
      join(root, 'staging-supersession-policy.mjs'),
      'console.log(JSON.stringify({outcome:"superseded",replacementSha:process.env.CURRENT_MAIN_SHA,reason:"production is fresh"}));\n'
    );
    chmodSync(join(root, 'gh'), 0o755);
    chmodSync(join(root, 'curl'), 0o755);
    chmodSync(join(root, 'git'), 0o755);
    for (const [initial, main, relation, failedCurl, good] of [
      ['proceed', '', '', '1', true],
      ['superseded', '', '', '1', true],
      ['not_applicable', current, '', '', true],
      ['not_applicable', web, 'ahead', '1', true],
      ['not_applicable', 'malformed', '', '', false],
      ['not_applicable', web, 'diverged', '', false],
      ['not_applicable', current, '', '1', false],
    ]) {
      writeFileSync(
        join(root, 'staging-lineage.json'),
        JSON.stringify({
          schema: 'jovie-staging-lineage/v1',
          sha: current,
          outcome: initial,
          replacementSha: current,
        })
      );
      writeFileSync(join(root, 'output'), '');
      const result = spawnSync('bash', ['-c', routing], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: root + delimiter + process.env.PATH,
          RUNNER_TEMP: root,
          GITHUB_OUTPUT: join(root, 'output'),
          INITIAL_OUTCOME: initial,
          EXPECTED_SHA: current,
          SOURCE_CI_RUN_ID: '37356737863',
          REPOSITORY: 'JovieInc/Jovie',
          TEST_MAIN: main,
          TEST_RELATION: relation,
          TEST_CURL_FAILURE: failedCurl,
          STAGING_IDENTITY_BACKOFF_SECONDS: '0',
          RESOLVE_MAIN_RETRY_SECONDS: '0',
          TEST_IDENTITY: JSON.stringify({
            commitSha: current,
            deploymentId: 'dpl_exactStage',
            environment: 'preview',
          }),
        },
      });
      if (!good) {
        assert.notEqual(result.status, 0);
        if (failedCurl && main === current) {
          assert.equal(
            result.status,
            7,
            'identity fetch failure must propagate'
          );
          assert.equal(readFileSync(join(root, 'output'), 'utf8'), '');
          assert.equal(
            JSON.parse(readFileSync(join(root, 'staging-lineage.json'), 'utf8'))
              .outcome,
            initial
          );
        }
        continue;
      }
      assert.equal(result.status, 0, result.stderr);
      const expectedOutcome =
        initial === 'not_applicable' && main !== current
          ? 'superseded'
          : initial;
      assert.equal(
        readFileSync(join(root, 'output'), 'utf8'),
        `outcome=${expectedOutcome}\n`
      );
      const lineage = JSON.parse(
        readFileSync(join(root, 'staging-lineage.json'), 'utf8')
      );
      assert.equal(lineage.outcome, expectedOutcome);
      if (expectedOutcome === 'superseded' && initial === 'not_applicable')
        assert.equal(lineage.replacementSha, web);
      if (initial === 'not_applicable' && main === current)
        assert.equal(lineage.carryover.stagingSha, current);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('actual routing stages current non-Web main when its Web predecessor is already staged', () => {
  assertStagingRoutingAcrossProductionRange(fixture().currentReceipt);
});
