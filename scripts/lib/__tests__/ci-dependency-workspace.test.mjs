import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import {
  prepareDependencyWorkspace,
  validateDependencyWorkspace,
} from '../ci-dependency-workspace.mjs';
import {
  expression,
  interpolate,
  stepEnabled,
} from './source-guard-composite.test-support.mjs';

const roots = [];
const runtime = {
  arch: 'x64',
  nodeVersion: '22.23.2',
  platform: 'linux',
  pnpmVersion: '9.15.9',
};

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'jovie-ci-workspace-'));
  roots.push(root);
  for (const path of [
    'apps/web/node_modules/next',
    'node_modules/.bin',
    'node_modules/.pnpm',
    'patches',
  ]) {
    mkdirSync(join(root, path), { recursive: true });
  }
  writeFileSync(join(root, '.npmrc'), 'strict-peer-dependencies=false\n');
  writeFileSync(join(root, '.nvmrc'), '22.23.2\n');
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ packageManager: 'pnpm@9.15.9' })
  );
  writeFileSync(join(root, 'apps/web/package.json'), '{"name":"web"}\n');
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: [apps/*]\n');
  writeFileSync(join(root, 'patches/example.patch'), 'patched\n');
  writeFileSync(join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
  writeFileSync(
    join(root, 'node_modules/.pnpm/lock.yaml'),
    'lockfileVersion: 9.0\n'
  );
  writeFileSync(join(root, 'node_modules/.modules.yaml'), 'layoutVersion: 5\n');
  writeFileSync(join(root, 'node_modules/.bin/tsx'), '#!/bin/sh\n');
  return root;
}

describe('merge-group dependency workspace', () => {
  it('accepts an installed tree bound to the exact dependency inputs', () => {
    const root = fixture();
    prepareDependencyWorkspace(root, runtime);
    expect(validateDependencyWorkspace(root, runtime)).toMatchObject(runtime);
  });
  it('accepts the repository lockfile exactly as written by the frozen install', () => {
    const root = fixture();
    for (const path of ['pnpm-lock.yaml', 'node_modules/.pnpm/lock.yaml']) {
      writeFileSync(
        join(root, path),
        readFileSync(new URL(`../../../${path}`, import.meta.url))
      );
    }
    prepareDependencyWorkspace(root, runtime);
    expect(validateDependencyWorkspace(root, runtime)).toMatchObject(runtime);
  });
  it('rejects source-only orphan dependencies pruned by a frozen install', () => {
    const root = fixture();
    const installedLock = readFileSync(
      new URL('../../../node_modules/.pnpm/lock.yaml', import.meta.url),
      'utf8'
    );
    writeFileSync(join(root, 'node_modules/.pnpm/lock.yaml'), installedLock);
    // Frozen pnpm prunes unreachable entries even when importers match.
    // Preserve all installed entries and add only an orphan to the source.
    const sourceWithOrphan = installedLock.replace(
      /^packages:$/m,
      'packages:\n\n  orphaned-packaging-dependency@1.0.0: {}'
    );
    expect(sourceWithOrphan).not.toBe(installedLock);
    writeFileSync(join(root, 'pnpm-lock.yaml'), sourceWithOrphan);
    expect(() => prepareDependencyWorkspace(root, runtime)).toThrow(
      'installed dependency lock does not match pnpm-lock.yaml'
    );
    writeFileSync(join(root, 'pnpm-lock.yaml'), installedLock);
    prepareDependencyWorkspace(root, runtime);
    expect(validateDependencyWorkspace(root, runtime)).toMatchObject(runtime);
  });
  it('rejects changed inputs and an installed lockfile mismatch', () => {
    const root = fixture();
    prepareDependencyWorkspace(root, runtime);
    writeFileSync(join(root, 'apps/web/package.json'), '{"name":"changed"}\n');
    expect(() => validateDependencyWorkspace(root, runtime)).toThrow(
      'dependency workspace receipt mismatch: dependencyInputDigest'
    );
    prepareDependencyWorkspace(root, runtime);
    writeFileSync(join(root, 'node_modules/.pnpm/lock.yaml'), 'changed\n');
    expect(() => validateDependencyWorkspace(root, runtime)).toThrow(
      'installed dependency lock does not match pnpm-lock.yaml'
    );
  });
});

/** @typedef {{name?: string, id?: string, if?: string, run?: string, uses?: string, env?: Record<string, string>, with?: Record<string, string>}} SetupStep */
/** @typedef {{steps: SetupStep[], strategy: {matrix: {include?: Array<Record<string, string>>, lane?: string[]}}}} SourceJob */

const setup =
  /** @type {{inputs: Record<string, {default: string}>, runs: {steps: SetupStep[]}}} */ (
    load(readFileSync('.github/actions/setup-node-pnpm/action.yml', 'utf8'))
  );
const installStep = setup.runs.steps.find(
  step => step.name === 'Install dependencies'
);
const stampStep = setup.runs.steps.find(
  step => step.name === 'Stamp installed workspace receipt'
);

function preparedContext({
  event = 'pull_request',
  workflow = 'Source Validation',
  environment = 'github-hosted',
  prefer = 'true',
  hit = 'true',
  outcome = 'success',
} = {}) {
  return {
    github: { event_name: event, workflow },
    runner: { environment },
    inputs: {
      ...Object.fromEntries(
        Object.entries(setup.inputs).map(([key, input]) => [key, input.default])
      ),
      prefer_prepared_workspace: prefer,
    },
    steps: {
      'runner-prereqs': { outputs: { dependencies_warm: 'false' } },
      'node-modules-cache': { outcome, outputs: { 'cache-hit': hit } },
      'install-dependencies': { outputs: {} },
    },
    success: () => true,
  };
}

function runPreparedSetup(context, { failAt = '', missingTool = false } = {}) {
  const root = fixture();
  const bin = join(root, 'fixture-bin');
  const tools = join(root, 'apps/web/node_modules/.bin');
  mkdirSync(bin);
  mkdirSync(tools, { recursive: true });
  for (const tool of [
    'next',
    'next-sitemap',
    'tsx',
    'vitest',
    'playwright',
    'lhci',
  ]) {
    if (missingTool && tool === 'next') continue;
    writeFileSync(join(tools, tool), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  }
  const calls = join(root, 'calls');
  const output = join(root, 'output');
  writeFileSync(calls, '');
  writeFileSync(output, '');
  // Execute the real composite shell and predicates. External tool work is
  // deterministic: a frozen install repairs a rejected restored tree, while
  // a persistent patch failure must still block the lane.
  const stub = `#!/bin/sh
tool="\${0##*/}"
printf '%s\\n' "$tool $*" >> "$FIXTURE_CALLS"
if [ "$tool" = pnpm ]; then
  [ "$FAIL_AT" != install ] || exit 17
  touch "$FIXTURE_RECONCILED"
  exit 0
fi
case "$*" in
  'scripts/lib/ci-dependency-workspace.mjs validate')
    [ "$FAIL_AT" != receipt ] || exit 17 ;;
  -e*) [ "$FAIL_AT" != native ] || exit 17 ;;
  'scripts/lib/verify-patched-dependencies.mjs')
    [ "$FAIL_AT" != persistent-patch ] || exit 17
    [ "$FAIL_AT" != patch ] || [ -f "$FIXTURE_RECONCILED" ] || exit 17 ;;
esac
`;
  for (const tool of ['node', 'pnpm'])
    writeFileSync(join(bin, tool), stub, { mode: 0o755 });
  let status = 0;
  for (const step of [installStep, stampStep]) {
    if (!stepEnabled(step, context)) continue;
    const env = Object.fromEntries(
      Object.entries(step.env ?? {}).map(([key, value]) => [
        key,
        interpolate(value, context),
      ])
    );
    const result = spawnSync(
      '/bin/bash',
      ['-euo', 'pipefail', '-c', interpolate(step.run, context)],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          ...env,
          PATH: `${bin}:${process.env.PATH}`,
          GITHUB_OUTPUT: output,
          FIXTURE_CALLS: calls,
          FIXTURE_RECONCILED: join(root, 'reconciled'),
          FAIL_AT: failAt,
        },
      }
    );
    status = result.status;
    if (status !== 0) break;
    if (step.id)
      context.steps[step.id] = {
        outputs: Object.fromEntries(
          readFileSync(output, 'utf8')
            .trim()
            .split('\n')
            .filter(Boolean)
            .map(line => line.split('='))
        ),
      };
  }
  return { status, calls: readFileSync(calls, 'utf8') };
}

describe('prepared Source Validation dependency reuse', () => {
  it('limits the source opt-in to the measured contract and remaining poles', () => {
    const source = /** @type {{jobs: Record<string, SourceJob>}} */ (
      load(readFileSync('.github/workflows/source-validation.yml', 'utf8'))
    );
    for (const [jobId, job] of Object.entries(source.jobs)) {
      for (const step of job.steps ?? []) {
        if (!step.with?.prefer_prepared_workspace) continue;
        expect(step.uses).toBe('./.github/actions/setup-node-pnpm');
        expect(['deterministic', 'unit']).toContain(jobId);
        /** @type {Array<Record<string, string>>} */
        const matrices =
          job.strategy.matrix.include ??
          job.strategy.matrix.lane.map(lane => ({ lane }));
        for (const matrix of matrices) {
          const mergedTreeSetup =
            step.name === 'Setup Node.js and pnpm on the merged tree';
          expect(
            expression(step.with.prefer_prepared_workspace, { matrix })
          ).toBe(
            mergedTreeSetup
              ? matrix.parity_group === 'structural'
                ? 'true'
                : 'false'
              : matrix.lane === 'control-contracts' ||
                  matrix.shard === 'contracts' ||
                  matrix.parity_group === 'remaining'
                ? 'true'
                : 'false'
          );
        }
      }
    }
    expect(
      source.jobs.deterministic.steps.some(
        step => step.with?.prefer_prepared_workspace
      )
    ).toBe(true);
    expect(
      source.jobs.unit.steps.some(step => step.with?.prefer_prepared_workspace)
    ).toBe(true);
    const reuse = source.jobs.unit.steps.find(
      step => step.name === 'Reuse prepared workspace on the merged tree'
    );
    const mergedSetup = source.jobs.unit.steps.find(
      step => step.name === 'Setup Node.js and pnpm on the merged tree'
    );
    expect(reuse?.run).toBe(
      'node scripts/ci/reuse-merged-prepared-workspace.mjs'
    );
    expect(mergedSetup?.if).toContain(
      "steps.merged-workspace.outputs.reuse != 'true'"
    );
  });

  it('falls back when the merged tree cannot reuse the prepared workspace', () => {
    const root = mkdtempSync(join(tmpdir(), 'jovie-merged-reuse-'));
    roots.push(root);
    const output = join(root, 'github-output');
    writeFileSync(output, '');
    const result = spawnSync(
      process.execPath,
      [join(process.cwd(), 'scripts/ci/reuse-merged-prepared-workspace.mjs')],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_WORKSPACE: root,
          GITHUB_OUTPUT: output,
        },
      }
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('reuse=false');
    expect(readFileSync(output, 'utf8')).toContain('reuse=false');
  });

  it('reuses only opted-in exact successful hosted restores in the supported workflows', () => {
    for (const event of ['pull_request', 'merge_group']) {
      const context = preparedContext({ event });
      expect(expression(installStep.env.USE_PREPARED_WORKSPACE, context)).toBe(
        true
      );
      const result = runPreparedSetup(context);
      expect(result.status).toBe(0);
      expect(result.calls).toContain('ci-dependency-workspace.mjs validate');
      expect(result.calls).toContain('fromNext("@next/swc-linux-"');
      expect(result.calls).toContain('verify-patched-dependencies.mjs');
      expect(result.calls).not.toContain('pnpm install');
      expect(result.calls).not.toContain('ci-dependency-workspace.mjs prepare');
    }
  });

  it.each([
    ['genuine miss', { hit: 'false' }],
    ['restore-keys hit', { hit: 'false' }],
    ['interrupted restore', { hit: '', outcome: 'success' }],
    ['failed restore', { outcome: 'failure' }],
    ['caller opted out', { prefer: 'false' }],
    ['another PR workflow', { workflow: 'Preflight Remote' }],
    ['push', { event: 'push' }],
    ['self-hosted', { environment: 'self-hosted' }],
  ])('%s keeps the frozen-install path', (_name, options) => {
    const context = preparedContext(options);
    expect(expression(installStep.env.USE_PREPARED_WORKSPACE, context)).toBe(
      false
    );
    const result = runPreparedSetup(context);
    expect(result.status).toBe(0);
    expect(result.calls).toContain('pnpm install --frozen-lockfile');
    expect(result.calls).toContain('verify-patched-dependencies.mjs');
    expect(result.calls).not.toContain('ci-dependency-workspace.mjs validate');
  });

  it.each(['receipt', 'native', 'patch'])(
    'a rejected %s proof reconciles and stamps the workspace',
    failAt => {
      const result = runPreparedSetup(preparedContext(), { failAt });
      expect(result.status).toBe(0);
      expect(result.calls).toContain('pnpm install --frozen-lockfile');
      expect(result.calls).toContain('ci-dependency-workspace.mjs prepare');
    }
  );

  it('missing executable tools fall back to the frozen install', () => {
    const result = runPreparedSetup(preparedContext(), { missingTool: true });
    expect(result.status).toBe(0);
    expect(result.calls).toContain('pnpm install --frozen-lockfile');
    expect(result.calls).toContain('ci-dependency-workspace.mjs prepare');
  });

  it.each(['install', 'persistent-patch'])(
    'unrepaired %s failures still block without a receipt',
    failAt => {
      const result = runPreparedSetup(preparedContext({ hit: 'false' }), {
        failAt,
      });
      expect(result.status).toBe(17);
      expect(result.calls).not.toContain('ci-dependency-workspace.mjs prepare');
    }
  );
});
