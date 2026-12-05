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
  assert.ok(job.steps.indexOf(scopeStep) < job.steps.indexOf(setupStep));
  for (const proof of ['coverage', 'build']) {
    for (const reuse of ['true', 'false']) {
      for (const build of ['true', 'false', '']) {
        const context = {
          matrix: { proof },
          steps: {
            reuse: { outputs: { reuse } },
            scope: { outputs: { build } },
          },
        };
        assert.equal(
          runInNewContext(scopeStep.if, context),
          proof === 'build' && reuse !== 'true'
        );
        assert.equal(
          runInNewContext(coverageStep.if, context),
          proof === 'coverage' && reuse !== 'true'
        );
        assert.equal(
          runInNewContext(setupStep.if, context),
          reuse !== 'true' && (proof === 'coverage' || build === 'true')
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
