import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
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
import { pathToFileURL } from 'node:url';
import { gitReadEnv } from '../../scripts/lib/__tests__/source-git-read.test-support.mjs';
import { expression } from '../../scripts/lib/__tests__/source-guard-composite.test-support.mjs';
import {
  proofRun,
  runProofReuse,
  sourceValidationWorkflow,
} from '../../scripts/lib/__tests__/source-proof-reuse.test-support.mjs';

const workflow = sourceValidationWorkflow();
const resolver = workflow.jobs['source-base'];
const resolveStep = resolver.steps.find(step => step.id === 'resolve');
const unit = workflow.jobs.unit;
const sourceBase = '${{ needs.source-base.outputs.sha }}';
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const gitEnv = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  ),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'Source base fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.test',
  GIT_COMMITTER_NAME: 'Source base fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.test',
};

function git(cwd, ...args) {
  return execFileSync(realGit, args, {
    cwd,
    env: gitEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15_000,
  }).trim();
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'source-base-fixture-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, 'origin');
  git(root, 'init', '--quiet', '--initial-branch=main', origin);
  let epoch = 1_735_689_600;
  function commit(path, text) {
    mkdirSync(join(origin, path, '..'), { recursive: true });
    writeFileSync(join(origin, path), text);
    git(origin, 'add', '.');
    epoch += 1;
    execFileSync(realGit, ['commit', '--quiet', '-m', text], {
      cwd: origin,
      env: {
        ...gitEnv,
        GIT_AUTHOR_DATE: `@${epoch} +0000`,
        GIT_COMMITTER_DATE: `@${epoch} +0000`,
      },
      stdio: 'pipe',
    });
    return git(origin, 'rev-parse', 'HEAD');
  }
  const eventBase = commit('README.md', 'original base\n');
  git(origin, 'checkout', '--quiet', '-b', 'feature');
  const head = commit('apps/web/source.ts', 'source change\n');
  git(origin, 'update-ref', 'refs/pull/17/head', head);
  git(origin, 'checkout', '--quiet', 'main');
  const liveBase = commit(
    'packages/ui/base.ts',
    'base advanced while queued\n'
  );
  return { root, origin, eventBase, head, liveBase, commit };
}

function run(f, source, overrides = {}) {
  const output = join(f.root, 'output');
  writeFileSync(output, '');
  // Retries keep their real count; only the delay between reads is skipped.
  const instant = join(f.root, 'instant');
  mkdirSync(instant, { recursive: true });
  writeFileSync(join(instant, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const result = spawnSync('bash', ['-euo', 'pipefail', '-c', source], {
    cwd: f.root,
    encoding: 'utf8',
    timeout: 15_000,
    env: {
      ...gitEnv,
      ...gitReadEnv(workflow),
      SOURCE_REPOSITORY_URL: pathToFileURL(f.origin).href,
      SOURCE_HEAD_SHA: f.head,
      TARGET_BASE_REF: 'main',
      PR_NUMBER: '17',
      GITHUB_OUTPUT: output,
      ...overrides,
      PATH: `${instant}:${overrides.PATH ?? process.env.PATH}`,
    },
  });
  return {
    ...result,
    output: readFileSync(output, 'utf8'),
  };
}

function requireFailure(result) {
  assert.notEqual(result.status, 0, result.stdout);
  assert.equal(result.output, '', 'failure must not publish a usable base');
}

test('resolves the live base and exact PR head in one Git advertisement', t => {
  const f = fixture(t);
  const bin = join(f.root, 'bin');
  const trace = join(f.root, 'lookups');
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'git'),
    '#!/bin/sh\nif [ "$1" = ls-remote ]; then printf "lookup\\n" >> "$SOURCE_BASE_TRACE"; fi\nexec "$SOURCE_BASE_REAL_GIT" "$@"\n',
    { mode: 0o755 }
  );
  const result = run(f, resolveStep.run, {
    PATH: `${bin}:${process.env.PATH}`,
    SOURCE_BASE_TRACE: trace,
    SOURCE_BASE_REAL_GIT: realGit,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output, `sha=${f.liveBase}\n`);
  assert.notEqual(f.liveBase, f.eventBase);
  assert.equal(readFileSync(trace, 'utf8'), 'lookup\n');
});

test('requires the advertised PR head to match this exact run', t => {
  const f = fixture(t);
  const result = run(f, resolveStep.run, { SOURCE_HEAD_SHA: f.eventBase });
  requireFailure(result);
  assert.match(result.stderr, /live PR head no longer matches/);
});

function laggingHead(f, { reads, stale, advanceBase = false }) {
  const bin = join(f.root, 'bin');
  const trace = join(f.root, 'lookups');
  mkdirSync(bin);
  writeFileSync(trace, '');
  if (stale) git(f.origin, 'update-ref', 'refs/pull/17/head', stale);
  else git(f.origin, 'update-ref', '-d', 'refs/pull/17/head');
  let laterBase = f.liveBase;
  if (advanceBase) {
    laterBase = f.commit('packages/ui/later.ts', 'base moved during the lag\n');
    git(f.origin, 'update-ref', 'refs/heads/main', f.liveBase);
  }
  writeFileSync(
    join(bin, 'git'),
    `#!/bin/bash
if [ "$1" = ls-remote ]; then
  echo lookup >> "$SOURCE_BASE_TRACE"
  if [ "$(wc -l < "$SOURCE_BASE_TRACE")" -eq "$SOURCE_BASE_VISIBLE_AT" ]; then
    "$SOURCE_BASE_REAL_GIT" --git-dir "$SOURCE_BASE_ORIGIN/.git" update-ref refs/pull/17/head "$SOURCE_BASE_HEAD"
    "$SOURCE_BASE_REAL_GIT" --git-dir "$SOURCE_BASE_ORIGIN/.git" update-ref refs/heads/main "$SOURCE_BASE_LATER"
  fi
fi
exec "$SOURCE_BASE_REAL_GIT" "$@"
`,
    { mode: 0o755 }
  );
  return {
    laterBase,
    lookups: () => readFileSync(trace, 'utf8').trim().split('\n').length,
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      SOURCE_BASE_TRACE: trace,
      SOURCE_BASE_REAL_GIT: realGit,
      SOURCE_BASE_ORIGIN: f.origin,
      SOURCE_BASE_HEAD: f.head,
      SOURCE_BASE_LATER: laterBase,
      SOURCE_BASE_VISIBLE_AT: String(reads),
    },
  };
}

test('waits for a PR head ref that GitHub advertises after the push event', async t => {
  for (const kind of ['previous head', 'ref not created yet']) {
    await t.test(kind, child => {
      const f = fixture(child);
      const lag = laggingHead(f, {
        reads: 3,
        stale: kind === 'previous head' ? f.eventBase : null,
        advanceBase: true,
      });
      const result = run(f, resolveStep.run, lag.env);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(lag.lookups(), 3);
      // The base comes from the read that showed the exact head.
      assert.notEqual(lag.laterBase, f.liveBase);
      assert.equal(result.output, `sha=${lag.laterBase}\n`);
    });
  }
});

test('a replaced PR head still fails after the last of five reads', t => {
  const f = fixture(t);
  const lag = laggingHead(f, { reads: 0, stale: f.eventBase });
  const result = run(f, resolveStep.run, lag.env);
  requireFailure(result);
  assert.equal(lag.lookups(), 5);
  assert.match(result.stderr, /live PR head no longer matches/);
  assert.ok(result.stderr.includes(`advertised: ${f.eventBase}`));
});

test('the head retries end inside the unchanged step timeout', () => {
  const delays = resolveStep.run.match(/^for delay in ([\d ]+); do$/m)?.[1];
  assert.ok(delays);
  const wait = delays.split(' ').reduce((sum, delay) => sum + Number(delay), 0);
  assert.equal(resolveStep['timeout-minutes'], 1);
  assert.equal(resolver['timeout-minutes'], 2);
  assert.ok(wait <= resolveStep['timeout-minutes'] * 60 - 15);
});

test('missing base or PR head never becomes a successful partial lookup', async t => {
  for (const ref of ['refs/heads/main', 'refs/pull/17/head']) {
    await t.test(ref, child => {
      const f = fixture(child);
      git(f.origin, 'update-ref', '-d', ref);
      requireFailure(run(f, resolveStep.run));
    });
  }
});

test('malformed or zero source identities fail closed', async t => {
  for (const overrides of [
    { SOURCE_HEAD_SHA: 'not-a-sha' },
    { SOURCE_HEAD_SHA: '0'.repeat(40) },
    { PR_NUMBER: '0' },
    { PR_NUMBER: '17; echo injected' },
    { TARGET_BASE_REF: 'main:refs/heads/injected' },
    { SOURCE_REPOSITORY_URL: '' },
  ]) {
    await t.test(JSON.stringify(overrides), child => {
      const f = fixture(child);
      requireFailure(run(f, resolveStep.run, overrides));
    });
  }
});

test('unavailable Git transport cannot publish a base', t => {
  const f = fixture(t);
  requireFailure(
    run(f, resolveStep.run, {
      SOURCE_REPOSITORY_URL: pathToFileURL(join(f.root, 'absent')).href,
    })
  );
});

test('ambiguous or malformed advertisements fail instead of picking a row', async t => {
  for (const kind of ['duplicate-base', 'zero-base', 'unexpected-ref']) {
    await t.test(kind, child => {
      const f = fixture(child);
      const bin = join(f.root, 'bin');
      const response = join(f.root, 'advertisement');
      mkdirSync(bin);
      const base = kind === 'zero-base' ? '0'.repeat(40) : f.liveBase;
      let rows = `${base}\trefs/heads/main\n${f.head}\trefs/pull/17/head\n`;
      if (kind === 'duplicate-base') rows += `${base}\trefs/heads/main\n`;
      if (kind === 'unexpected-ref') rows += `${base}\trefs/heads/other\n`;
      writeFileSync(response, rows);
      writeFileSync(
        join(bin, 'git'),
        '#!/bin/sh\nif [ "$1" = ls-remote ]; then cat "$SOURCE_BASE_RESPONSE"; exit; fi\nexec "$SOURCE_BASE_REAL_GIT" "$@"\n',
        { mode: 0o755 }
      );
      requireFailure(
        run(f, resolveStep.run, {
          PATH: `${bin}:${process.env.PATH}`,
          SOURCE_BASE_RESPONSE: response,
          SOURCE_BASE_REAL_GIT: realGit,
        })
      );
    });
  }
});

test('unit fetch and affected scope retain the resolved snapshot after base moves', t => {
  const f = fixture(t);
  const resolved = run(f, resolveStep.run);
  assert.equal(resolved.status, 0, resolved.stderr);
  // Later base includes the PR head. Resolving it again would incorrectly
  // turn this run's original source diff into an empty unit-test selection.
  execFileSync(
    realGit,
    ['merge', '--quiet', '--no-ff', '-m', 'later base', f.head],
    {
      cwd: f.origin,
      env: {
        ...gitEnv,
        GIT_AUTHOR_DATE: '@1735689610 +0000',
        GIT_COMMITTER_DATE: '@1735689610 +0000',
      },
      stdio: 'pipe',
    }
  );
  const laterBase = git(f.origin, 'rev-parse', 'HEAD');
  assert.notEqual(laterBase, f.liveBase);
  const checkout = join(f.root, 'checkout');
  git(
    f.root,
    'clone',
    '--quiet',
    '--depth=1',
    '--branch=feature',
    pathToFileURL(f.origin).href,
    checkout
  );
  const fetchStep = unit.steps.find(
    step => step.name === 'Fetch head and base history only'
  );
  const scope = unit.steps.find(step => step.id === 'scope');
  const local = { ...f, root: checkout };
  const fetched = run(local, fetchStep.run, {
    HEAD_SHA: f.head,
    BASE_REF: 'main',
    BASE_SHA: f.liveBase,
  });
  assert.equal(fetched.status, 0, fetched.stderr);
  assert.equal(git(checkout, 'rev-parse', 'origin/main'), f.liveBase);
  const selected = run(local, scope.run, {
    EXPECTED_HEAD: f.head,
    SOURCE_BASE_SHA: f.liveBase,
  });
  assert.equal(selected.status, 0, selected.stderr);
  assert.match(selected.output, new RegExp(`^base=${f.eventBase}$`, 'm'));
  assert.match(selected.output, /^web=true$/m);
  assert.equal(git(checkout, 'rev-parse', 'origin/main'), f.liveBase);
  requireFailure(
    run(local, scope.run, { EXPECTED_HEAD: f.head, SOURCE_BASE_SHA: '' })
  );
});

test('every worker, guard receipt and reuse decision share the resolver output', () => {
  assert.equal(unit.needs, 'source-base');
  assert.equal(
    unit.strategy.matrix.include.filter(row => row.role === 'guard-unit')
      .length,
    8
  );
  assert.equal(
    unit.strategy.matrix.include.filter(row => row.role === 'source-contracts')
      .length,
    8
  );
  for (const name of [
    'Prepare merged source guard generation',
    'Validate disk-read source contracts from trusted base',
    'Select unit-affecting diff',
    'Resolve MQ parity tools for older source heads',
  ]) {
    assert.equal(
      unit.steps.find(step => step.name === name).env.SOURCE_BASE_SHA,
      sourceBase,
      name
    );
  }
  const proof = unit.steps.find(step =>
    step.name.startsWith('Bind merged guard proof to base ')
  );
  assert.equal(proof.name, `Bind merged guard proof to base ${sourceBase}`);
  assert.equal(proof.env.TRUSTED_BASE, sourceBase);
  assert.match(proof.if, /trusted_ref == needs\.source-base\.outputs\.sha/);
  const source = workflow.jobs['source-base'];
  const reuse = source.steps.find(step => step.id === 'reuse');
  assert.equal(unit.env.SOURCE_REUSE_BASE_SHA, sourceBase);
  assert.equal(source.outputs.reuse, '${{ steps.reuse.outputs.reuse }}');
  assert.equal(
    reuse.env.BASE_SHA,
    "${{ github.job != 'source-base' && github.event.pull_request.base.sha || env.SOURCE_REUSE_BASE_SHA }}"
  );
  assert.equal(
    reuse.env.REQUIRE_LIVE_BASE,
    "${{ github.job == 'source-base' }}"
  );
  assert.match(reuse.run, /ls-remote.*refs\/heads\/\$BASE_REF/);
  assert.match(reuse.run, /"\$live_base" == "\$BASE_SHA"/);
});

test('only unit and parity metadata reuse references the required live-base dependency', () => {
  const sharedReuse = workflow.jobs.deterministic.steps.find(
    step => step.id === 'reuse'
  );
  const source = workflow.jobs['source-base'];
  assert.deepEqual(
    source.steps.find(step => step.id === 'reuse'),
    sharedReuse
  );
  assert.deepEqual(unit.env, { SOURCE_REUSE_BASE_SHA: sourceBase });
  const workers = unit.strategy.matrix.include;
  assert.equal(
    workers.filter(worker => worker.role === 'guard-unit').length,
    8
  );
  assert.equal(
    workers.filter(worker => worker.role === 'source-contracts').length,
    8
  );
  assert.equal(workers.filter(worker => worker.role === 'parity').length, 18);
  assert.equal(reuseBase('source-base', 'b'.repeat(40)), 'b'.repeat(40));
  // Rows compare the live base themselves and never ask the API again.
  const handoff = unit.steps.find(step => step.id === 'reuse');
  assert.equal(
    handoff.env.PROOF_REUSE,
    '${{ needs.source-base.outputs.reuse }}'
  );
  assert.equal(handoff.env.GH_TOKEN, undefined);
  assert.doesNotMatch(handoff.run, /\bgh\b|api-client|curl/);
  for (const [id, job] of Object.entries(workflow.jobs)) {
    const reuse = job.steps?.find(step => step.id === 'reuse');
    if (!reuse || id === 'unit' || id === 'source-base') continue;
    assert.equal(job.needs, 'source-base', id);
    assert.deepEqual(reuse, sharedReuse, id);
    assert.equal(job.env?.SOURCE_REUSE_BASE_SHA, undefined, id);
    assert.equal(reuseBase(id, 'b'.repeat(40)), 'a'.repeat(40), id);
    assert.doesNotMatch(JSON.stringify(reuse), /needs\.source-base/, id);
  }
});

function reuseBase(jobId, resolved) {
  const job = workflow.jobs[jobId];
  const context = {
    github: {
      job: jobId,
      event: { pull_request: { base: { sha: 'a'.repeat(40) } } },
    },
    needs: { 'source-base': { outputs: { sha: resolved } } },
    steps: { resolve: { outputs: { sha: resolved } } },
    env: {},
    matrix: {},
  };
  const bind = job.steps.find(
    step => step.name === 'Bind the unit proof lookup to the resolved base'
  );
  if (bind)
    assert.equal(
      bind.run,
      'echo "SOURCE_REUSE_BASE_SHA=$LIVE_BASE" >> "$GITHUB_ENV"'
    );
  context.env = Object.fromEntries(
    Object.entries({
      ...job.env,
      ...(bind && { SOURCE_REUSE_BASE_SHA: bind.env.LIVE_BASE }),
    }).map(([key, value]) => [key, expression(value, context)])
  );
  return (
    expression(
      job.steps.find(step => step.id === 'reuse').env.BASE_SHA,
      context
    ) ?? ''
  );
}

test('a unit row reuses the handed-over proof only while main still matches it', t => {
  const dir = mkdtempSync(join(tmpdir(), 'unit-handoff-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = join(dir, 'origin');
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main', origin);
  const commit = () => {
    git(
      '-C',
      origin,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'fixture'
    );
    return git('-C', origin, 'rev-parse', 'HEAD');
  };
  const proven = commit();
  const step = unit.steps.find(entry => entry.id === 'reuse');
  const decide = (env = {}) => {
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const result = spawnSync('bash', ['-c', step.run], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_OUTPUT: output,
        BASE_REF: 'main',
        PROOF_REUSE: 'true',
        PROOF_RUN: '400',
        SOURCE_REPOSITORY_URL: origin,
        SOURCE_REUSE_BASE_SHA: proven,
        ...env,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, 'utf8').split('\n')[0];
  };
  assert.equal(decide(), 'reuse=true');
  for (const env of [
    { PROOF_REUSE: 'false' },
    { PROOF_REUSE: '' },
    { PROOF_RUN: '' },
    { SOURCE_REUSE_BASE_SHA: '' },
    { SOURCE_REPOSITORY_URL: join(dir, 'missing') },
    { BASE_REF: 'missing' },
  ])
    assert.equal(decide(env), 'reuse=false', JSON.stringify(env));
  commit();
  assert.equal(decide(), 'reuse=false', 'main advanced');
});

test('empty or missing resolved unit base never reuses a stale event-base proof', () => {
  for (const resolved of ['', undefined]) {
    const baseSha = reuseBase('source-base', resolved);
    assert.equal(baseSha, '');
    const result = runProofReuse({
      runs: [proofRun(400, 'success')],
      baseSha,
      proofBase: 'a'.repeat(40),
      liveBase: 'a'.repeat(40),
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.output, /reuse=false/);
    assert.doesNotMatch(result.ghLog, /actions\/(?:workflows|runs)/);
  }
});

test('failed, skipped or missing resolver evidence blocks PR Ready', t => {
  const f = fixture(t);
  const ready = workflow.jobs.ready;
  const gate = ready.steps.find(
    step => step.name === 'Require every source proof'
  );
  assert.ok(ready.needs.includes('source-base'));
  assert.equal(gate.env.SOURCE_BASE_SHA, sourceBase);
  assert.equal(resolver.outputs.sha, '${{ steps.resolve.outputs.sha }}');
  assert.equal(
    resolver.if,
    "${{ github.event.pull_request.state != 'closed' && github.event.pull_request.merged != true }}"
  );
  assert.equal(resolver.needs, undefined);
  assert.equal(resolver['continue-on-error'], undefined);
  assert.equal(resolveStep['continue-on-error'], undefined);
  const success = Array(8).fill('success').join(',');
  assert.equal(
    run(f, gate.run, { RESULTS: success, SOURCE_BASE_SHA: f.liveBase }).status,
    0
  );
  for (const result of ['failure', 'cancelled', 'skipped', '']) {
    const statuses = Array(7).fill('success').concat(result).join(',');
    requireFailure(
      run(f, gate.run, { RESULTS: statuses, SOURCE_BASE_SHA: f.liveBase })
    );
  }
  for (const sha of ['', 'not-a-sha', '0'.repeat(40)]) {
    requireFailure(
      run(f, gate.run, { RESULTS: success, SOURCE_BASE_SHA: sha })
    );
  }
});
