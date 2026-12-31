import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(fileURLToPath(new URL('../..', import.meta.url)));

import {
  ciId,
  fixture,
  repository,
  sha,
  stageId,
} from './staging-release-source.fixture.mjs';
import {
  BIND_JOB_TIMEOUT_MS,
  command,
  describeReleaseSource,
  GH_CALL_TIMEOUT_MS,
  GH_RETRY,
  resolveStagingReleaseSource,
  runStagingReleaseSource,
  worstCaseBindTransportMs,
} from './staging-release-source.mjs';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});
test('completed staging authorizes the original exact CI attempt after the measured FIFO race', () => {
  const f = fixture();
  // Actual Sept30 receipt arrived 19:57:40, after production failed19:56:48.
  const result = resolveStagingReleaseSource(f.input);
  assert.equal(result.eligible, true);
  assert.equal(result.ci.id, ciId);
  assert.equal(result.ci.run_attempt, 2);
  assert.equal(result.stagingArtifactId, '102');
  assert.equal(f.reads.length, 6);
  assert.ok(
    f.reads.every(
      route => !route.includes('/runs?') && !route.endsWith(`/runs/${ciId}`)
    )
  );
});
test('failed-only completion rerun authenticates the retained successful deployment producer attempt', () => {
  const f = fixture();
  f.trigger.run_attempt = 2;
  f.completion.controllerRunAttempt = '2';
  f.artifacts[0].name = 'staging-completion-2';
  f.routes[`repos/${repository}/actions/runs/${stageId}/attempts/2`] =
    structuredClone(f.trigger);
  f.routes[
    `repos/${repository}/actions/runs/${stageId}/attempts/1`
  ].conclusion = 'failure';
  assert.equal(resolveStagingReleaseSource(f.input).stagingArtifactId, '102');
  for (const mutate of [
    x => {
      x.deployment.controllerRunAttempt = '3';
    },
    x => {
      x.routes[
        `repos/${repository}/actions/runs/${stageId}/attempts/1`
      ].head_sha = 'a'.repeat(40);
    },
    x => {
      x.routes[
        `repos/${repository}/actions/runs/${stageId}/attempts/1`
      ].status = 'in_progress';
    },
    x => {
      x.producerJobs.jobs = null;
    },
    x => {
      delete x.routes[`repos/${repository}/actions/runs/${stageId}/attempts/1`]
        .repository;
    },
    x => {
      x.producerJobs.jobs[0].status = 'queued';
    },
    x => {
      x.producerJobs.jobs[0].id = 0;
    },
    x => {
      x.producerJobs.jobs[0].run_id++;
    },
    x => {
      x.producerJobs.jobs[0].head_branch = 'feature';
    },
    x => {
      x.producerJobs.jobs.push({
        ...x.producerJobs.jobs[0],
        id: 701,
        conclusion: 'failure',
      });
      x.producerJobs.total_count = 2;
    },
    x => {
      x.producerJobs.total_count = 2;
    },
    x => {
      x.producerJobs.jobs[0].run_attempt = 2;
    },
    x => {
      x.producerJobs.jobs[0].head_sha = 'a'.repeat(40);
    },
    x => {
      x.producerJobs.jobs[0].name = 'other receipt';
    },
    x => {
      x.producerJobs.jobs[0].conclusion = 'failure';
    },
    x => {
      x.producerJobs.jobs.push({ ...x.producerJobs.jobs[0], id: 701 });
      x.producerJobs.total_count = 2;
    },
  ]) {
    const invalid = fixture();
    mutate(invalid);
    assert.throws(() => resolveStagingReleaseSource(invalid.input));
  }
});

test('non-Web not-applicable completion still reaches cumulative production range planning; superseded does not', () => {
  for (const outcome of ['not_applicable', 'superseded']) {
    const f = fixture();
    f.completion.outcome = outcome;
    f.artifacts.pop();
    f.routes[
      `repos/${repository}/actions/runs/${stageId}/artifacts?per_page=100`
    ].total_count = 1;
    const result = resolveStagingReleaseSource(f.input);
    assert.equal(result.eligible, outcome === 'not_applicable');
    assert.equal(result.outcome, outcome);
    assert.match(
      describeReleaseSource(result, f.trigger),
      outcome === 'superseded'
        ? /finished as superseded .*production release skipped: a newer staging generation replaces it\./
        : /finished as not_applicable .*production release is eligible\./
    );
    assert.equal(result.stagingArtifactId, '');
    assert.equal(result.ci.id, ciId);
  }
});

test('all staging identity, source-attempt and deployed-proof failures reject before production mutation', () => {
  const cases = [
    f => {
      f.input.repository = 'attacker/Jovie';
    },
    f => {
      f.trigger.path = '.github/workflows/ci.yml';
    },
    f => {
      f.trigger.conclusion = 'failure';
    },
    f => {
      f.trigger.head_repository.full_name = 'fork/Jovie';
    },
    f => {
      delete f.trigger.repository.id;
    },
    f => {
      f.trigger.head_repository.id++;
    },
    f => {
      f.routes[
        `repos/${repository}/actions/workflows/staging-controller.yml`
      ].id = 32;
    },
    f => {
      f.routes[
        `repos/${repository}/actions/runs/${stageId}/attempts/1`
      ].run_attempt = 2;
    },
    f => {
      f.routes[
        `repos/${repository}/actions/runs/${stageId}/artifacts?per_page=100`
      ].total_count = 3;
    },
    f => {
      f.artifacts[0].expired = true;
    },
    f => {
      f.artifacts.push({ ...f.artifacts[0] });
      f.routes[
        `repos/${repository}/actions/runs/${stageId}/artifacts?per_page=100`
      ].total_count = 3;
    },
    f => {
      f.artifacts[0].workflow_run.id = stageId + 1;
    },
    f => {
      f.completion.controllerRunAttempt = '2';
    },
    f => {
      f.completion.terminal = false;
    },
    f => {
      f.completion.outcome = 'unknown';
    },
    f => {
      f.ci.run_attempt = 3;
    },
    f => {
      f.ci.id = ciId + 1;
    },
    f => {
      f.ci.head_sha = 'a'.repeat(40);
    },
    f => {
      f.ci.conclusion = 'failure';
    },
    f => {
      f.deployment.sourceCiRunAttempt = '1';
    },
    f => {
      f.deployment.sourceCiRunId = String(ciId + 1);
    },
    f => {
      f.deployment.controllerRunAttempt = '2';
    },
    f => {
      f.deployment.repository = 'fork/Jovie';
    },
    f => {
      f.deployment.state = 'superseded_before_mutation';
    },
    f => {
      f.deployment.sha = 'a'.repeat(40);
    },
    f => {
      f.deployment.environment = 'production';
    },
    f => {
      f.deployment.privacy = 'public';
    },
    f => {
      f.deployment.routeSmoke = 'failed';
    },
  ];
  for (const mutate of cases) {
    const f = fixture();
    mutate(f);
    assert.throws(() => resolveStagingReleaseSource(f.input));
  }
});

function transportFixture() {
  const f = fixture();
  const root = mkdtempSync(join(tmpdir(), 'staging-source-test-'));
  roots.push(root);
  const event = join(root, 'event.json'),
    output = join(root, 'output');
  writeFileSync(event, JSON.stringify({ workflow_run: f.trigger }));
  const data = join(root, 'routes.json');
  writeFileSync(data, JSON.stringify(f.routes));
  for (const [id, name, value] of [
    [101, 'staging-completion.json', f.completion],
    [102, 'staging-deployment-receipt.json', f.deployment],
  ]) {
    writeFileSync(join(root, name), JSON.stringify(value));
    execFileSync('zip', ['-q', join(root, `${id}.zip`), name], { cwd: root });
  }
  const gh = join(root, 'gh');
  writeFileSync(
    gh,
    `#!/usr/bin/env node\nconst fs=require('node:fs');const route=process.argv[3];if(process.env.FAIL_SOURCE_TRANSPORT)process.exit(1);const id=route.endsWith("/zip")?route.split("/").at(-2):null;process.stdout.write(id?fs.readFileSync(${JSON.stringify(root)}+'/'+id+'.zip'):JSON.stringify(JSON.parse(fs.readFileSync(${JSON.stringify(data)},'utf8'))[route]));\n`
  );
  chmodSync(gh, 0o755);
  return {
    root,
    env: {
      ...process.env,
      GITHUB_EVENT_PATH: event,
      GITHUB_REPOSITORY: repository,
      GITHUB_OUTPUT: output,
      RUNNER_TEMP: root,
      PATH: `${root}${delimiter}${process.env.PATH}`,
    },
    output,
  };
}
test('gh evidence reads recover from transient transport failures but reject permanent failures', () => {
  let transientCalls = 0;
  const sleeps = [];
  const output = command(
    ['gh', 'api', 'route'],
    {},
    {
      // Mid-jitter (0.5 => factor 1.0) keeps the backoff curve deterministic.
      random: () => 0.5,
      spawn: () => {
        transientCalls++;
        if (transientCalls < 3) {
          return {
            status: 1,
            stderr: 'gh: temporary server error (HTTP 502)',
            stdout: '',
          };
        }
        return { status: 0, stderr: '', stdout: '{"ok":true}' };
      },
      sleep: ms => sleeps.push(ms),
    }
  );
  assert.equal(output, '{"ok":true}');
  assert.equal(transientCalls, 3);
  assert.deepEqual(sleeps, [5_000, 10_000]);

  let exhaustedCalls = 0;
  assert.throws(
    () =>
      command(
        ['gh', 'api', 'route'],
        {},
        {
          spawn: () => {
            exhaustedCalls++;
            return { status: 1, stderr: 'HTTP 503', stdout: '' };
          },
          sleep: () => {},
        }
      ),
    /evidence transport failed: gh/
  );
  assert.equal(exhaustedCalls, GH_RETRY.attempts);

  let defaultSleepCalls = 0;
  assert.equal(
    command(
      ['gh', 'api', 'route'],
      {},
      {
        retryDelayMs: 0,
        spawn: () => {
          defaultSleepCalls++;
          return defaultSleepCalls === 1
            ? { status: 1, stderr: 'Bad Gateway', stdout: '' }
            : { status: 0, stderr: '', stdout: 'recovered' };
        },
      }
    ),
    'recovered'
  );

  let permanentCalls = 0;
  assert.throws(
    () =>
      command(
        ['gh', 'api', 'route'],
        {},
        {
          spawn: () => {
            permanentCalls++;
            return {
              status: 1,
              stderr: 'gh: Bad credentials (HTTP 401)',
              stdout: '',
            };
          },
          sleep: () => assert.fail('permanent failures must not sleep'),
        }
      ),
    /evidence transport failed: gh/
  );
  assert.equal(permanentCalls, 1);
});
test('gh retry budget is exponential with ±25% jitter and a hard per-wait cap', () => {
  // Upper jitter edge (random() => 1) rides the full +25% curve until the cap.
  const upper = [];
  assert.throws(
    () =>
      command(
        ['gh', 'api', 'route'],
        {},
        {
          retryDelayMs: 10_000,
          random: () => 1,
          spawn: () => ({ status: 1, stderr: 'HTTP 503', stdout: '' }),
          sleep: ms => upper.push(ms),
        }
      ),
    /evidence transport failed: gh/
  );
  assert.equal(upper.length, GH_RETRY.attempts - 1);
  assert.deepEqual(upper, [12_500, 25_000, 40_000, 40_000, 40_000, 40_000]);

  // Lower jitter edge (random() => 0) and a base delay past the cap: the cap
  // must clamp the final delay, never let jitter exceed the budget.
  const capped = [];
  assert.throws(
    () =>
      command(
        ['gh', 'api', 'route'],
        {},
        {
          retryDelayMs: 50_000,
          random: () => 1,
          spawn: () => ({ status: 1, stderr: 'HTTP 503', stdout: '' }),
          sleep: ms => capped.push(ms),
        }
      ),
    /evidence transport failed: gh/
  );
  assert.deepEqual(capped, [40_000, 40_000, 40_000, 40_000, 40_000, 40_000]);
  assert.ok(
    capped.every(ms => ms <= GH_RETRY.maxDelayMs),
    'every wait must stay within the bounded budget'
  );
});

test('gh retry and per-call timeouts fit inside the 5-minute bind job', () => {
  assert.equal(GH_CALL_TIMEOUT_MS, 15_000);
  assert.equal(GH_RETRY.maxDelayMs, 40_000);
  assert.equal(worstCaseBindTransportMs(), 293_750);
  assert.ok(worstCaseBindTransportMs() <= BIND_JOB_TIMEOUT_MS);
});

test('a normal gh call keeps its stdout and logs only the route', () => {
  const logs = [];
  const original = console.log;
  console.log = line => logs.push(String(line));
  try {
    const stdout = command(
      ['gh', 'api', 'repos/JovieInc/Jovie/actions/runs/1'],
      {},
      {
        spawn: (file, args, options) => {
          assert.equal(file, 'gh');
          assert.equal(options.timeout, GH_CALL_TIMEOUT_MS);
          assert.equal(options.killSignal, 'SIGKILL');
          assert.equal(args[1], 'repos/JovieInc/Jovie/actions/runs/1');
          return { status: 0, stdout: '{"ok":true}', stderr: '' };
        },
      }
    );
    assert.equal(stdout, '{"ok":true}');
    assert.deepEqual(logs, ['bind route repos/JovieInc/Jovie/actions/runs/1']);
    assert.equal(
      logs.some(line => /token|secret/i.test(line)),
      false
    );
    command(
      ['gh', 'version'],
      {},
      {
        spawn: () => ({ status: 0, stdout: 'gh version', stderr: '' }),
      }
    );
    assert.equal(logs.at(-1), 'bind gh version');
  } finally {
    console.log = original;
  }
});

test('a hung gh is killed and retried, and repeated hangs exit with the named transport error', () => {
  const root = mkdtempSync(join(tmpdir(), 'bind-gh-hang-'));
  const calls = join(root, 'calls');
  const gh = join(root, 'gh');
  writeFileSync(
    gh,
    `#!/usr/bin/env node
const fs = require('node:fs');
const calls = ${JSON.stringify(calls)};
const n = fs.existsSync(calls) ? Number(fs.readFileSync(calls, 'utf8')) : 0;
fs.writeFileSync(calls, String(n + 1));
if (process.env.HANG_GH === 'once' && n === 0) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30_000);
}
if (process.env.HANG_GH === 'always') {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30_000);
}
process.stdout.write('{"ok":true}');
`
  );
  chmodSync(gh, 0o755);
  const previousPath = process.env.PATH;
  const previousHang = process.env.HANG_GH;
  process.env.PATH = `${root}${delimiter}${previousPath}`;
  const started = Date.now();
  try {
    process.env.HANG_GH = 'once';
    const recovered = command(
      ['gh', 'api', 'repos/JovieInc/Jovie/actions/runs/1'],
      {},
      { callTimeoutMs: 200, retryDelayMs: 0, sleep: () => {} }
    );
    assert.equal(recovered, '{"ok":true}');
    assert.equal(readFileSync(calls, 'utf8'), '2');

    writeFileSync(calls, '0');
    process.env.HANG_GH = 'always';
    assert.throws(
      () =>
        command(
          ['gh', 'api', 'repos/JovieInc/Jovie/actions/runs/1'],
          {},
          { callTimeoutMs: 200, retryDelayMs: 0, sleep: () => {} }
        ),
      /evidence transport failed: gh/
    );
    assert.equal(readFileSync(calls, 'utf8'), String(GH_RETRY.attempts));
    assert.ok(
      Date.now() - started < BIND_JOB_TIMEOUT_MS,
      'repeated hangs must exit inside the bind job budget'
    );
  } finally {
    process.env.PATH = previousPath;
    if (previousHang === undefined) delete process.env.HANG_GH;
    else process.env.HANG_GH = previousHang;
    rmSync(root, { recursive: true, force: true });
  }
});

test('real workflow command reads only authenticated data ZIP entries and writes original CI fields', () => {
  const f = transportFixture(),
    previousPath = process.env.PATH;
  process.env.PATH = f.env.PATH;
  try {
    assert.equal(runStagingReleaseSource(f.env).stagingArtifactId, '102');
    const output = Object.fromEntries(
      readFileSync(f.output, 'utf8')
        .trim()
        .split('\n')
        .map(line => {
          const n = line.indexOf('=');
          return [line.slice(0, n), line.slice(n + 1)];
        })
    );
    assert.equal(JSON.parse(output.ci).run_attempt, 2);
    assert.equal(output.eligible, 'true');
    const summary = join(f.root, 'summary.md');
    runStagingReleaseSource({ ...f.env, GITHUB_STEP_SUMMARY: summary });
    assert.match(
      readFileSync(summary, 'utf8'),
      /### Staging release source\n\nStaging generation [0-9a-f]{40} finished as deployed \(staging run \d+ attempt \d+, CI run \d+ attempt 2\); production release is eligible\./
    );
  } finally {
    process.env.PATH = previousPath;
  }
  const cli = spawnSync(
    process.execPath,
    [new URL('./staging-release-source.mjs', import.meta.url).pathname],
    { env: f.env, encoding: 'utf8' }
  );
  assert.equal(cli.status, 0, cli.stderr);
  const failed = spawnSync(
    process.execPath,
    [new URL('./staging-release-source.mjs', import.meta.url).pathname],
    { env: { ...f.env, FAIL_SOURCE_TRANSPORT: '1' }, encoding: 'utf8' }
  );
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /evidence transport failed: gh/);
});
test('actual production workflow transitions after staging completion, preserving exact source and FIFO contracts', () => {
  const workflow = readFileSync(
    new URL('../workflows/production-controller.yml', import.meta.url),
    'utf8'
  );
  assert.match(workflow, /workflows: \[Staging Controller\]/);
  assert.match(workflow, /staging-release-source\.mjs/);
  assert.match(
    workflow,
    /fromJSON\(needs\.release-source\.outputs\.ci\)\.run_attempt/
  );
  assert.doesNotMatch(workflow, /for attempt in \$\(seq 1 150\)/);
  assert.match(workflow, /group: production-mutation/);
  assert.match(workflow, /cancel-in-progress: false/);
});
test('actual terminal staging publisher handles non-Web, both supersession boundaries and failed mutation', () => {
  const workflow = readFileSync(
    new URL('../workflows/staging-controller.yml', import.meta.url),
    'utf8'
  );
  const script = workflow
    .slice(workflow.indexOf('  staging-result:'))
    .split('        run: |\n')[1]
    .split('      - uses:')[0]
    .split('\n')
    .map(line => line.slice(10))
    .join('\n')
    .replace(/\$\{\{ github.repository \}\}/g, repository)
    .replace(/\$\{\{ github.event.workflow_run.id \}\}/g, String(ciId))
    .replace(/\$\{\{ github.event.workflow_run.run_attempt \}\}/g, '2')
    .replace(/\$\{\{ github.run_id \}\}/g, String(stageId))
    .replace(/\$\{\{ github.run_attempt \}\}/g, '1');
  for (const [outcome, release, eligible, deployed, state, expected] of [
    ['proceed', 'success', 'true', 'true', 'current', 'deployed'],
    [
      'proceed',
      'success',
      'true',
      'true',
      'superseded_after_mutation',
      'deployed',
    ],
    ['not_applicable', 'skipped', '', '', '', 'not_applicable'],
    ['superseded', 'skipped', '', '', '', 'superseded'],
    ['proceed', 'success', 'false', '', '', 'superseded'],
    ['proceed', 'failure', 'true', '', '', null],
    ['proceed', 'success', 'true', 'false', '', null],
  ]) {
    const root = mkdtempSync(join(tmpdir(), 'staging-terminal-test-'));
    roots.push(root);
    const result = spawnSync('bash', ['-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        RUNNER_TEMP: root,
        GITHUB_OUTPUT: join(root, 'github-output'),
        REPOSITORY: repository,
        SOURCE_CI_RUN_ID: String(ciId),
        SOURCE_CI_RUN_ATTEMPT: '2',
        GITHUB_RUN_ID: String(stageId),
        GITHUB_RUN_ATTEMPT: '1',
        AUTHORIZATION_RESULT: 'success',
        AUTHORIZATION_OUTCOME: outcome,
        EXACT_SHA: sha,
        RELEASE_RESULT: release,
        STAGING_ELIGIBLE: eligible,
        STAGING_DEPLOYED: deployed,
        STAGING_STATE: state,
        GOLDEN_PATH_DECISION: 'pass',
      },
    });
    assert.equal(result.status, expected ? 0 : 1, result.stderr);
    if (expected) {
      const receiptPath = join(root, 'staging-completion.json');
      const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
      assert.equal(receipt.outcome, expected);
      assert.equal(receipt.sourceCiRunAttempt, '2');
      assert.equal(receipt.sha, sha);
      assert.equal(receipt.controllerRunId, String(stageId));
    }
  }
});

function healthRun(
  stageStatus,
  {
    ciAttempt = 1,
    stageTitleAttempt = ciAttempt,
    age = 1400,
    malformed = false,
    conclusion,
    liveMismatch = false,
  } = {}
) {
  const root = mkdtempSync(join(tmpdir(), 'staging-health-test-'));
  roots.push(root);
  const f = fixture();
  const title = `${sha} from CI ${ciId} attempt ${stageTitleAttempt}`;
  const stage = {
    ...f.trigger,
    display_title: title,
    status: stageStatus,
    conclusion: conclusion ?? (stageStatus === 'completed' ? 'success' : null),
    updated_at: '2026-09-30T19:55:00Z',
  };
  const routes = {
    [`repos/${repository}/actions/workflows/production-controller.yml/runs?branch=main&event=workflow_run&head_sha=${sha}&per_page=100`]:
      { total_count: 0, workflow_runs: [] },
    [`repos/${repository}/actions/workflows/staging-controller.yml`]: {
      id: 31,
      name: 'Staging Controller',
      path: stage.path,
      state: 'active',
    },
    [`repos/${repository}/actions/workflows/staging-controller.yml/runs?branch=main&event=workflow_run&head_sha=${sha}&per_page=100`]:
      {
        total_count: malformed ? 2 : stageStatus ? 1 : 0,
        workflow_runs: stageStatus ? [stage] : [],
      },
    [`repos/${repository}/actions/runs/${stageId}`]: liveMismatch
      ? { ...stage, display_title: 'foreign source attempt' }
      : stage,
    [`repos/${repository}/actions/runs/${ciId}/attempts/1`]: {
      ...f.ci,
      run_attempt: 1,
    },
    [`repos/${repository}/commits/main`]: { sha },
  };
  const data = join(root, 'routes.json'),
    calls = join(root, 'calls'),
    output = join(root, 'output');
  writeFileSync(data, JSON.stringify(routes));
  writeFileSync(
    join(root, 'gh'),
    `#!/usr/bin/env node\nconst fs=require('node:fs');const a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(a)+'\\n');if(a[0]==='run')process.exit(0);const r=JSON.parse(fs.readFileSync(${JSON.stringify(data)},'utf8'))[a[1]];if(!r)process.exit(9);process.stdout.write(a.includes('--jq')?r.sha:JSON.stringify(r));\n`
  );
  chmodSync(join(root, 'gh'), 0o755);
  writeFileSync(
    join(root, 'date'),
    `#!/bin/bash\nif [ "$1" = +%s ]; then echo ${1790799500 + age}; elif [ "$1" = -u ]; then echo 1790799500; else exit 9; fi\n`
  );
  chmodSync(join(root, 'date'), 0o755);
  const workflow = readFileSync(
    new URL('../workflows/production-controller-health.yml', import.meta.url),
    'utf8'
  );
  const script = workflow
    .slice(
      workflow.indexOf('          replay_source_ci_once() {'),
      workflow.indexOf('\n      - name: Open one manual-recovery incident')
    )
    .split('\n')
    .map(l => l.slice(10))
    .join('\n');
  const result = spawnSync(
    'bash',
    [
      '-c',
      `set -euo pipefail\nincident() { echo "recovery_reason=$1" >> "$GITHUB_OUTPUT"; exit 0; }\n${script}`,
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_WORKSPACE: REPO_ROOT,
        PATH: `${root}${delimiter}${process.env.PATH}`,
        REPOSITORY: repository,
        current_sha: sha,
        source_ci_id: String(ciId),
        source_ci_attempt: String(ciAttempt),
        source_ci_updated: '2026-09-30T19:55:00Z',
        ci_workflow_id: '30',
        controller_workflow_id: '32',
        GITHUB_OUTPUT: output,
      },
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return {
    stdout: result.stdout,
    output: readFileSync(output, 'utf8'),
    calls: readFileSync(calls, 'utf8'),
  };
}

test('actual health shell recognizes exact live staging FIFO over 15 minutes before CI replay', () => {
  for (const status of [
    'queued',
    'in_progress',
    'pending',
    'requested',
    'waiting',
  ]) {
    const f = healthRun(status, { ciAttempt: 2 });
    assert.match(f.output, /staging_pending/);
    assert.doesNotMatch(f.calls, /"run","rerun"/);
  }
});

test('actual health shell preserves absent, mismatched, terminal and exhausted recovery decisions', () => {
  for (const args of [
    [null, {}],
    ['queued', { stageTitleAttempt: 2 }],
  ]) {
    const f = healthRun(...args);
    assert.match(f.output, /ci_event_replayed/);
    assert.match(f.calls, /"run","rerun"/);
  }
  const exhausted = healthRun(null, { ciAttempt: 2 });
  assert.match(exhausted.output, /ci_event_replay_exhausted/);
  assert.doesNotMatch(exhausted.calls, /"run","rerun"/);
  assert.match(
    healthRun('completed').output,
    /staging_completed_without_controller/
  );
  assert.match(
    healthRun('queued', { malformed: true }).output,
    /incomplete_staging_listing/
  );
});

test('actual health shell fails closed on failed or changed staging and grants only completion delivery grace', () => {
  assert.match(
    healthRun('completed', { conclusion: 'failure' }).output,
    /staging_failed/
  );
  assert.match(
    healthRun('queued', { liveMismatch: true }).output,
    /changed_staging_run/
  );
  assert.match(
    healthRun('completed', { age: 600 }).output,
    /staging_completion_delivery_grace/
  );
  assert.match(healthRun('queued', { ciAttempt: 1 }).output, /staging_pending/);
});

test('a completed run with more than one artifact page preserves exact receipt binding', () => {
  const f = fixture();
  const route = `repos/${repository}/actions/runs/${stageId}/artifacts?per_page=100`;
  const extras = Array.from({ length: 99 }, (_, index) => ({
    ...f.artifacts[0],
    id: 1000 + index,
    name: `unrelated-${index}`,
  }));
  f.routes[route] = {
    total_count: 101,
    artifacts: [...extras, f.artifacts[0]],
  };
  f.routes[`${route}&page=2`] = {
    total_count: 101,
    artifacts: [f.artifacts[1]],
  };
  const result = resolveStagingReleaseSource(f.input);
  assert.equal(result.stagingArtifactId, '102');
  assert.equal(result.ci.id, ciId);
  assert.ok(f.reads.includes(`${route}&page=2`));
});

test('paginated run artifacts reject truncated, changing, duplicate and excessive listings', () => {
  for (const change of [
    page => {
      page.artifacts = [];
    },
    page => {
      page.total_count = 102;
    },
    page => {
      page.artifacts[0].id = 101;
    },
    page => {
      page.total_count = 1001;
    },
  ]) {
    const f = fixture();
    const route = `repos/${repository}/actions/runs/${stageId}/artifacts?per_page=100`;
    const extras = Array.from({ length: 99 }, (_, index) => ({
      ...f.artifacts[0],
      id: 1000 + index,
      name: `unrelated-${index}`,
    }));
    f.routes[route] = {
      total_count: 101,
      artifacts: [...extras, f.artifacts[0]],
    };
    const page = { total_count: 101, artifacts: [{ ...f.artifacts[1] }] };
    f.routes[`${route}&page=2`] = page;
    change(page);
    assert.throws(() => resolveStagingReleaseSource(f.input));
  }
});
