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
import { runInNewContext } from 'node:vm';
import { gitReadEnv } from './source-git-read.test-support.mjs';
import { sourceValidationWorkflow } from './source-proof-reuse.test-support.mjs';

test('route budgets build only when the diff can change build output', () => {
  const workflow = sourceValidationWorkflow();
  // Every coverage/build matrix member must pass before PR Ready succeeds.
  const job = workflow.jobs.coverage;
  assert.equal(job.name, 'Exact-head Coverage (${{ matrix.proof }})');
  assert.deepEqual(job.strategy, {
    'fail-fast': true,
    matrix: { proof: ['coverage', 'build'] },
  });
  assert.ok(workflow.jobs.ready.needs.includes('coverage'));
  const names = job.steps.map(step => step.name);
  const scopeStep = job.steps.find(step => step.id === 'scope');
  const setupStep = job.steps.find(
    step => step.uses === './.github/actions/setup-node-pnpm'
  );
  const coverageStep = job.steps.find(
    step => step.name === 'Run changed-behavior coverage ratchet'
  );
  assert.equal(coverageStep.env.JOVIE_SOURCE_COVERAGE_CAP, 'true');
  assert.ok(job.steps.indexOf(scopeStep) < job.steps.indexOf(setupStep));
  for (const proof of ['coverage', 'build']) {
    for (const reuse of ['true', 'false']) {
      for (const build of ['true', 'false', '']) {
        const selection =
          proof === 'coverage' && build === 'true'
            ? 'selected'
            : 'not-selected';
        const context = {
          matrix: { proof },
          steps: {
            reuse: { outputs: { reuse } },
            scope: { outputs: { build } },
            coverage_plan: { outputs: { selection } },
          },
        };
        assert.equal(
          runInNewContext(scopeStep.if, context),
          proof === 'build' && reuse !== 'true'
        );
        assert.equal(
          runInNewContext(coverageStep.if, context),
          proof === 'coverage' && reuse !== 'true' && selection === 'selected'
        );
        assert.equal(
          runInNewContext(setupStep.if, context),
          reuse !== 'true' &&
            ((proof === 'coverage' && selection !== 'not-selected') ||
              (proof === 'build' && build === 'true'))
        );
        for (const name of [
          'Build exact PR head',
          'Enforce authed route initial JS budgets',
          'Enforce route render modes and HTML weight',
          'Certify marketing SEO against prerendered HTML',
        ]) {
          const step = job.steps.find(candidate => candidate.name === name);
          assert.equal(
            runInNewContext(step.if, context),
            proof === 'build' && reuse !== 'true' && build === 'true',
            name
          );
          assert.equal(step['continue-on-error'], undefined, name);
        }
      }
    }
  }
  for (const name of [
    'Build exact PR head',
    'Enforce authed route initial JS budgets',
    'Certify marketing SEO against prerendered HTML',
  ])
    assert.ok(names.includes(name), name);
  assert.equal(
    job.steps.find(
      step => step.name === 'Enforce authed route initial JS budgets'
    ).run,
    'node apps/web/scripts/route-js-budget.mjs --next-dir apps/web/.next'
  );
  const script = job.steps
    .find(step => step.id === 'scope')
    .run.replace(/\$\{\{\s*github.base_ref\s*\}\}/g, 'main');
  const root = mkdtempSync(join(tmpdir(), 'source-route-budgets-'));
  const repo = join(root, 'repo');
  mkdirSync(repo, { recursive: true });
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const write = path => {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), `${path}\n`);
  };
  try {
    git('init', '--quiet', '--initial-branch=main');
    git('config', 'user.name', 'Route budget test');
    git('config', 'user.email', 'route-budget@example.invalid');
    write('README.md');
    git('add', '.');
    git('commit', '--quiet', '-m', 'base');
    git('remote', 'add', 'origin', repo);
    git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
    let scopeRun = 0;
    const scope = paths => {
      git('checkout', '--quiet', '-B', 'head', 'origin/main');
      for (const path of paths) write(path);
      git('add', '.');
      git('commit', '--quiet', '--allow-empty', '-m', 'head');
      const output = join(root, `output-${scopeRun++}`);
      const result = spawnSync('/bin/bash', ['-c', script], {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env,
          ...gitReadEnv(workflow),
          EXPECTED_HEAD: git('rev-parse', 'HEAD'),
          GITHUB_OUTPUT: output,
        },
      });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return readFileSync(output, 'utf8').trim();
    };
    for (const path of [
      'apps/web/components/admin/Panel.tsx',
      'apps/web/scripts/route-js-budgets.json',
      'packages/ui/src/button.tsx',
      'pnpm-lock.yaml',
    ])
      assert.equal(scope([path]), 'build=true', path);
    assert.equal(
      scope([
        'apps/web/tests/unit/routes/shell-nav-coverage.test.ts',
        'apps/web/components/admin/Panel.test.tsx',
        'apps/web/components/admin/Panel.stories.tsx',
        'apps/web/lib/__tests__/helper.ts',
        'scripts/ci-fast-lanes.mjs',
        'apps/ios/Jovie/App.swift',
      ]),
      'build=false'
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('coverage planning emits exact selection evidence and fails on invalid plans', () => {
  const steps = sourceValidationWorkflow().jobs.coverage.steps;
  const plan = steps.find(step => step.id === 'coverage_plan');
  const run = steps.find(
    step => step.name === 'Run changed-behavior coverage ratchet'
  );
  assert.equal(plan['continue-on-error'], undefined);
  const root = mkdtempSync(join(tmpdir(), 'source-coverage-plan-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const copy = path => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), readFileSync(path));
  };
  const commit = () => {
    git('add', '.');
    git('commit', '--quiet', '-m', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '--quiet');
    git('config', 'user.name', 'Coverage test');
    git('config', 'user.email', 'coverage@example.invalid');
    copy('scripts/check-changed-test-coverage.mjs');
    copy('scripts/lib/changed-test-coverage.mjs');
    const base = commit();
    const env = {
      ...process.env,
      EVENT_BASE: base,
      COVERAGE_PLAN: join(root, 'coverage-plan.json'),
      GITHUB_OUTPUT: join(root, 'output'),
    };
    // Keep runner outputs outside git's committed fixture.
    writeFileSync(join(root, '.gitignore'), 'coverage-plan.json\noutput\n');
    const execute = (script, head, extra = {}) =>
      spawnSync('bash', ['-c', script], {
        cwd: root,
        encoding: 'utf8',
        env: { ...env, EXPECTED_HEAD: head, ...extra },
      });

    writeFileSync(join(root, 'README.md'), 'Documentation only.\n');
    const docsHead = commit();
    const docs = execute(plan.run, docsHead);
    assert.equal(docs.status, 0, docs.stderr);
    assert.deepEqual(JSON.parse(docs.stdout), {
      schema: 'jovie.source-coverage-selection/v1',
      selection: 'not-selected',
      base,
      eventBase: base,
      head: docsHead,
      policy: git('rev-parse', 'HEAD:scripts/lib/changed-test-coverage.mjs'),
      files: [],
      coverageInclude: [],
      relatedTests: [],
    });

    mkdirSync(join(root, 'apps/web/lib'), { recursive: true });
    writeFileSync(
      join(root, 'apps/web/lib/example.ts'),
      'export const value = 1;\n'
    );
    const sourceHead = commit();
    const source = execute(plan.run, sourceHead);
    assert.equal(source.status, 0, source.stderr);
    const evidence = JSON.parse(source.stdout);
    assert.equal(evidence.selection, 'selected');
    assert.deepEqual(evidence.coverageInclude, ['lib/example.ts']);

    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const missingReport = execute(run.run, sourceHead, {
      PATH: `${bin}:${process.env.PATH}`,
      BASE_SHA: base,
      SELECTION: 'selected',
    });
    assert.equal(
      missingReport.status,
      1,
      missingReport.stdout + missingReport.stderr
    );

    writeFileSync(
      join(root, 'scripts/check-changed-test-coverage.mjs'),
      'console.log(JSON.stringify({ applicable: false }));\n'
    );
    const invalid = execute(plan.run, commit());
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /Invalid coverage plan/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
