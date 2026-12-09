import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import {
  expression,
  interpolate,
  stepEnabled,
} from './source-guard-composite.test-support.mjs';

/** @typedef {{name?: string, if?: string, run?: string, uses?: string, env?: Record<string, string>, with?: Record<string, string | boolean>, 'continue-on-error'?: boolean}} Step */
/** @typedef {{steps: Step[], if: string, 'runs-on': string, 'timeout-minutes': string, strategy: {'max-parallel': number, 'fail-fast': boolean, matrix: {mode: string}}}} Job */
/** @typedef {{on: {workflow_dispatch: {inputs: Record<string, {type: string, default: string | boolean}>}}, jobs: Record<string, Job>, permissions: Record<string, string>, concurrency: {group: string}}} Workflow */
/** @typedef {{inputs: Record<string, {default: string}>, runs: {steps: Step[]}}} Action */

const root = resolve(import.meta.dirname, '../../..');
const readYaml = path => load(readFileSync(join(root, path), 'utf8'));
const workflow = /** @type {Workflow} */ (
  readYaml('.github/workflows/next-build-cache-warm.yml')
);
const setup = /** @type {Action} */ (
  readYaml('.github/actions/setup-node-pnpm/action.yml')
);
const source = /** @type {Workflow} */ (
  readYaml('.github/workflows/source-validation.yml')
);
const job = workflow.jobs.warm;
const step = name => job.steps.find(item => item.name === name);
const setupStep = name => setup.runs.steps.find(item => item.name === name);
const head = 'a'.repeat(40);
const prefix = `Linux-next-build-web-v1-${'b'.repeat(64)}-`;
const cacheKey = `${prefix}2026113006`;
const candidate = 'fixture-approved-linux-x64';
const context = mode => ({
  github: {
    repository: 'JovieInc/Jovie',
    ref: 'refs/heads/main',
    sha: head,
    event_name: 'workflow_dispatch',
    event: {
      pull_request: { head: { repo: { full_name: 'JovieInc/Jovie' } } },
    },
  },
  inputs: /** @type {Record<string, string | boolean>} */ ({
    benchmark: mode !== 'warm',
    benchmark_runner: candidate,
  }),
  vars: { CI_BUILD_BENCHMARK_RUNNER: candidate },
  matrix: { mode },
  runner: { environment: 'github-hosted', os: 'Linux', arch: 'X64' },
  steps: {
    'next-build-cache-lookup': { outputs: { 'cache-hit': 'false' } },
    'next-build-cache-size': { outputs: { eligible: 'true' } },
    'runner-prereqs': { outputs: { dependencies_warm: 'false' } },
    'node-modules-cache-lookup': {
      outcome: 'success',
      outputs: { 'cache-hit': 'false', 'cache-matched-key': '' },
    },
    'node-modules-cache': {
      outcome: 'success',
      outputs: { 'cache-hit': 'false', 'cache-matched-key': '' },
    },
    'node-modules-cache-class': {
      outcome: 'success',
      outputs: {
        class: 'miss',
        save_eligible: 'true',
        reason: 'lookup_and_restore_empty',
      },
    },
    'pnpm-tool-cache-prepare': { outputs: { ready: 'true' } },
    'install-dependencies': { outputs: {} },
  },
  success: () => true,
  fromJSON: JSON.parse,
  format: (value, ...args) => value.replace(/\{(\d+)\}/g, (_, n) => args[n]),
});

const fixtures = [];
afterEach(() => {
  for (const directory of fixtures.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function shellFixture() {
  const directory = mkdtempSync(join(tmpdir(), 'next-build-benchmark-'));
  fixtures.push(directory);
  const log = join(directory, 'commands');
  for (const tool of ['node', 'pnpm', 'git']) {
    writeFileSync(
      join(directory, tool),
      `#!/bin/bash
set -euo pipefail
tool="\${0##*/}"
if [[ "$tool $*" == 'git rev-parse HEAD' ]]; then
  printf '%s\\n' "$FIXTURE_HEAD"
  exit 0
fi
printf '%s\\n' "$tool $*" >> "$FIXTURE_LOG"
[[ "$tool $*" != "\${FAIL_ON:-}" ]] || exit 17
`,
      { mode: 0o755 }
    );
  }
  for (const tool of ['getconf', 'awk']) {
    writeFileSync(join(directory, tool), '#!/bin/sh\nprintf "4\\n"\n', {
      mode: 0o755,
    });
  }
  return {
    log,
    run: (run, env = {}) =>
      spawnSync(
        'bash',
        ['--noprofile', '--norc', '-euo', 'pipefail', '-c', run],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${directory}:${process.env.PATH}`,
            FIXTURE_HEAD: head,
            FIXTURE_LOG: log,
            EXPECTED_HEAD: head,
            BENCHMARK_RUNNER: candidate,
            APPROVED_RUNNER: candidate,
            BENCHMARK_CACHE_KEY: cacheKey,
            BENCHMARK_CACHE_PREFIX: prefix,
            RUNNER_ENVIRONMENT: 'github-hosted',
            RUNNER_NAME: 'fixture-standard',
            RUNNER_OS: 'Linux',
            RUNNER_ARCH: 'X64',
            BENCHMARK_MODE: 'standard',
            GITHUB_RUN_ID: '42',
            GITHUB_RUN_ATTEMPT: '1',
            ...env,
          },
        }
      ),
  };
}

describe('manual matched Next build benchmark', () => {
  it('keeps ordinary warming and admits only an explicitly enabled main pair', () => {
    expect(workflow.on.workflow_dispatch.inputs.benchmark).toMatchObject({
      type: 'boolean',
      default: false,
    });
    for (const name of ['benchmark_runner', 'compiler_cache_key'])
      expect(workflow.on.workflow_dispatch.inputs[name].default).toBe('');
    expect(Object.keys(workflow.jobs)).toEqual(['warm', 'warm-ovie']);
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(job.strategy['max-parallel']).toBe(2);
    expect(job.strategy['fail-fast']).toBe(false);
    for (const mode of ['warm', 'standard', 'candidate']) {
      const ctx = context(mode);
      expect(expression(job.if, ctx)).toBe(true);
      expect(expression(job.strategy.matrix.mode, ctx)).toEqual(
        mode === 'warm' ? ['warm'] : ['standard', 'candidate']
      );
      expect(expression(job['timeout-minutes'], ctx)).toBe(
        mode === 'warm' ? 30 : 5
      );
      expect(expression(workflow.jobs['warm-ovie'].if, ctx)).toBe(
        mode === 'warm'
      );
      expect(expression(job['runs-on'], ctx)).toBe(
        mode === 'candidate' ? candidate : 'ubuntu-latest'
      );
    }
    const ctx = context('candidate');
    for (const value of ['', 'unapproved-label']) {
      ctx.vars.CI_BUILD_BENCHMARK_RUNNER = value;
      expect(expression(job['runs-on'], ctx)).toBe('ubuntu-latest');
    }
    ctx.vars.CI_BUILD_BENCHMARK_RUNNER = '';
    ctx.inputs.benchmark_runner = '';
    expect(expression(job['runs-on'], ctx)).toBe('ubuntu-latest');
    for (const override of [
      { repository: 'fork/Jovie' },
      { ref: 'refs/heads/topic' },
      { event_name: 'pull_request' },
    ])
      expect(
        expression(job.if, { ...ctx, github: { ...ctx.github, ...override } })
      ).toBe(false);
    const push = context('candidate');
    push.github.event_name = 'push';
    expect(expression(job.strategy.matrix.mode, push)).toEqual(['warm']);
    expect(expression(workflow.concurrency.group, context('warm'))).toBe(
      'next-build-cache-warm-refs/heads/main'
    );
    expect(expression(workflow.concurrency.group, context('standard'))).toBe(
      'next-build-cache-benchmark-refs/heads/main'
    );
  });

  it('fails before setup for absent approval, invalid runner, wrong head or incompatible cache', () => {
    const fixture = shellFixture();
    const validate = step('Validate matched benchmark inputs');
    expect(validate).toBeDefined();
    const valid = fixture.run(validate.run);
    expect(valid.status, valid.stderr).toBe(0);
    for (const env of [
      { APPROVED_RUNNER: '' },
      { BENCHMARK_RUNNER: '' },
      { APPROVED_RUNNER: 'different' },
      { BENCHMARK_RUNNER: 'unsafe runner' },
      { BENCHMARK_RUNNER: 'ubuntu-latest', APPROVED_RUNNER: 'ubuntu-latest' },
      { RUNNER_ENVIRONMENT: 'self-hosted' },
      { RUNNER_OS: 'Windows' },
      { RUNNER_ARCH: 'ARM64' },
      { FIXTURE_HEAD: 'c'.repeat(40) },
      { EXPECTED_HEAD: 'main' },
      { EXPECTED_HEAD: '0'.repeat(40), FIXTURE_HEAD: '0'.repeat(40) },
      { BENCHMARK_CACHE_KEY: '' },
      { BENCHMARK_CACHE_KEY: `${prefix}2026113006-suffix` },
      { BENCHMARK_CACHE_KEY: cacheKey.replace('b', 'c') },
    ])
      expect(
        fixture.run(validate.run, env).status,
        JSON.stringify(env)
      ).not.toBe(0);
    expect(job.steps[0].with.ref).toBe('${{ github.sha }}');
    expect(job.steps.indexOf(validate)).toBeLessThan(
      job.steps.findIndex(
        item => item.uses === './.github/actions/setup-node-pnpm'
      )
    );
  });

  it('requires the same exact immutable compiler cache without fallback or saves', () => {
    const restore = step('Restore matched benchmark compiler cache');
    expect(restore.uses).toBe(
      'actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9'
    );
    expect(restore.with).toEqual({
      path: 'apps/web/.next/cache/turbopack',
      key: '${{ inputs.compiler_cache_key }}',
      'fail-on-cache-miss': true,
    });
    const fixture = shellFixture();
    const requireExact = step('Require exact benchmark compiler cache');
    const setupAt = job.steps.findIndex(
      item => item.uses === './.github/actions/setup-node-pnpm'
    );
    expect(setupAt).toBeLessThan(job.steps.indexOf(restore));
    expect(job.steps.indexOf(restore)).toBeLessThan(
      job.steps.indexOf(requireExact)
    );
    expect(job.steps.indexOf(requireExact)).toBeLessThan(
      job.steps.indexOf(step('Pull product screenshots (Git LFS)'))
    );
    for (const [hit, key, expected] of [
      ['true', cacheKey, 0],
      ['false', cacheKey, 1],
      ['true', `${cacheKey}-partial`, 1],
      ['', '', 1],
    ]) {
      const result = fixture.run(requireExact.run, {
        CACHE_HIT: hit,
        MATCHED_CACHE_KEY: key,
      });
      expect(result.status).toBe(expected);
    }
    for (const mode of ['standard', 'candidate']) {
      const ctx = context(mode);
      for (const name of [
        'Resolve Next build cache hour',
        "Look up this hour's Next build cache",
        'Report existing Next build cache',
        'Build web for cache',
        'Measure Next build cache (trusted main only)',
        'Save Next build cache (trusted main only)',
      ])
        expect(Boolean(stepEnabled(step(name), ctx)), name).toBe(false);
      expect(stepEnabled(restore, ctx)).toBe(true);
      const lfs = step('Pull product screenshots (Git LFS)');
      expect(expression(lfs.with.cache, ctx)).toBe('restore');
      const dependencies = job.steps.find(
        item => item.uses === './.github/actions/setup-node-pnpm'
      );
      expect(stepEnabled(dependencies, ctx)).toBe(true);
      expect(expression(dependencies.with.package_cache_read_only, ctx)).toBe(
        true
      );
    }
  });

  it('runs the unchanged full build environment and every source artifact check, failing on each command', () => {
    const names = [
      'Build matched main head',
      'Enforce authed route initial JS budgets',
      'Enforce route render modes and HTML weight',
      'Enforce serverless function uncompressed size',
      'Certify marketing SEO against prerendered HTML',
    ];
    const build = step(names[0]);
    expect(build.run).toBe(step('Build web for cache').run);
    expect(build.env).toEqual({
      ...step('Build web for cache').env,
      TURBO_ENGINE_READ_ONLY: '1',
      TURBO_CACHE: 'local:r',
    });
    for (const name of names.slice(1, 4))
      expect(step(name).run).toBe(
        source.jobs.coverage.steps.find(item => item.name === name).run
      );
    const commands = [
      'pnpm turbo build --filter=@jovie/web',
      'node apps/web/scripts/route-js-budget.mjs --next-dir apps/web/.next',
      'node apps/web/scripts/route-render-modes.mjs --next-dir apps/web/.next',
      'node apps/web/scripts/serverless-function-size-guard.mjs --next-dir apps/web/.next',
      `pnpm --filter @jovie/web seo:certify --sha ${head} --run-ref benchmark-42-1-standard`,
    ];
    for (const failure of ['', ...commands]) {
      const fixture = shellFixture();
      let status = 0;
      for (const name of names) {
        const item = step(name);
        expect(item['continue-on-error']).toBeUndefined();
        const ctx = context('standard');
        ctx.success = () => status === 0;
        if (!stepEnabled(item, ctx)) continue;
        status = fixture.run(item.run, { FAIL_ON: failure }).status;
      }
      expect(status).toBe(failure ? 17 : 0);
      expect(readFileSync(fixture.log, 'utf8').trim().split('\n')).toEqual(
        commands.slice(0, failure ? commands.indexOf(failure) + 1 : undefined)
      );
    }
    const normal = context('warm');
    for (const name of names)
      expect(stepEnabled(step(name), normal)).toBe(false);
    expect(
      expression(step('Pull product screenshots (Git LFS)').with.cache, normal)
    ).toBe('true');
    expect(stepEnabled(step('Build web for cache'), normal)).toBe(true);
    normal.steps['next-build-cache-lookup'].outputs['cache-hit'] = 'true';
    expect(stepEnabled(step('Build web for cache'), normal)).toBe(false);
  });

  it('makes dependency cache reads available while suppressing every persistent writer only when opted in', () => {
    expect(setup.inputs.package_cache_read_only.default).toBe('false');
    const cache = setupStep('Setup Node.js with pnpm cache').with.cache;
    const writers = [
      'Drop unloadable binaries before save',
      'Prepare verified pnpm tool for cache',
      'Save installed node_modules (GitHub-hosted)',
    ];
    for (const event of [
      'push',
      'pull_request',
      'merge_group',
      'workflow_dispatch',
    ]) {
      const ctx = context('warm');
      ctx.github.event_name = event;
      ctx.inputs = Object.fromEntries(
        Object.entries(setup.inputs).map(([key, value]) => [key, value.default])
      );
      ctx.inputs.save_merge_group_workspace = 'true';
      expect(expression(cache, ctx)).toBe(
        event === 'merge_group' ? '' : 'pnpm'
      );
      for (const name of writers)
        expect(stepEnabled(setupStep(name), ctx), name).toBe(
          event !== 'workflow_dispatch'
        );
      ctx.inputs.package_cache_read_only = 'true';
      expect(expression(cache, ctx)).toBe('');
      for (const name of writers)
        expect(stepEnabled(setupStep(name), ctx), name).toBe(false);
      expect(
        stepEnabled(
          setupStep('Restore installed node_modules (GitHub-hosted)'),
          ctx
        )
      ).toBe(true);
      ctx.steps['node-modules-cache'].outputs['cache-matched-key'] = 'exact';
      expect(stepEnabled(setupStep('Restore verified pnpm tool'), ctx)).toBe(
        true
      );
      expect(stepEnabled(setupStep('Install dependencies'), ctx)).toBe(true);
      expect(interpolate(setupStep('Install dependencies').run, ctx)).toContain(
        'pnpm install --frozen-lockfile'
      );
    }
  });
});
