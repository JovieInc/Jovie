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
  compareWorkspaceSpecifiers,
  formatMismatches,
  readLockfileProofInputs,
} from '../../lockfile-specifier-preflight.mjs';
import { compareLockfileProof } from '../merge-group-lockfile-proof.mjs';

const tempRoots = [];
afterEach(() => {
  for (const root of tempRoots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture(
  lockfile,
  manifest = { devDependencies: { typescript: '^6.0.3', vitest: '4.1.8' } }
) {
  const root = mkdtempSync(join(tmpdir(), 'jovie-lockfile-preflight-'));
  tempRoots.push(root);
  writeFileSync(
    join(root, 'pnpm-workspace.yaml'),
    "packages:\n  - 'packages/*'\n"
  );
  writeFileSync(join(root, 'package.json'), '{}\n');
  mkdirPackage(root, 'packages/audio-contracts', manifest);
  return { root, lockfile };
}

function mkdirPackage(root, packagePath, manifest) {
  const directory = join(root, packagePath);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest));
}

describe('lockfile proof inputs', () => {
  it('keeps the exact combined-head checker unconditional in CI', () => {
    const { jobs } = /** @type {any} */ (
      load(readFileSync('.github/workflows/ci.yml', 'utf8'))
    );
    const check = jobs['ci-lockfile-preflight'];
    expect(check.name).toBe('Lockfile Specifier Preflight');
    expect(check.if).toBeUndefined();
    const specifiers = check.steps.find(
      step => step.id === 'lockfile-specifiers'
    );
    expect(specifiers.run).toBe(
      'node scripts/lockfile-specifier-preflight.mjs --github-proof'
    );
    expect(specifiers.if).toBeUndefined();
    expect(specifiers['continue-on-error']).toBeUndefined();
  });

  it('ignores unrelated files but binds the lockfile and selected manifests', () => {
    const lockfile = 'lockfileVersion: 9.0\n\nimporters:\n  .:\n';
    const { root } = fixture(lockfile);
    writeFileSync(join(root, 'pnpm-lock.yaml'), lockfile);
    const original = readLockfileProofInputs(root).key;
    writeFileSync(join(root, 'packages/audio-contracts/README.md'), 'new docs');
    expect(readLockfileProofInputs(root).key).toBe(original);

    mkdirPackage(root, 'packages/another-workspace', {});
    const expanded = readLockfileProofInputs(root).key;
    expect(expanded).not.toBe(original);
    mkdirPackage(root, 'packages/another-workspace', {
      devDependencies: { vitest: '4.1.8' },
    });
    const modified = readLockfileProofInputs(root).key;
    expect(modified).not.toBe(expanded);
    writeFileSync(join(root, 'pnpm-lock.yaml'), `${lockfile}  extra:\n`);
    expect(readLockfileProofInputs(root).key).not.toBe(modified);
  });

  it('binds workspace exclusions rather than hashing every manifest in the repository', () => {
    const lockfile = 'lockfileVersion: 9.0\n\nimporters:\n  .:\n';
    const { root } = fixture(lockfile);
    writeFileSync(join(root, 'pnpm-lock.yaml'), lockfile);
    const workspace = join(root, 'pnpm-workspace.yaml');
    const original = readLockfileProofInputs(root).key;
    writeFileSync(
      workspace,
      "packages:\n  - 'packages/*'\n  - '!packages/audio-contracts'\n"
    );
    const excluded = readLockfileProofInputs(root).key;
    expect(excluded).not.toBe(original);
    mkdirPackage(root, 'packages/audio-contracts', { version: '2.0.0' });
    expect(readLockfileProofInputs(root).key).toBe(excluded);
  });
});

describe('lockfile source proof comparison', () => {
  const head = 'a'.repeat(40);
  const key = 'b'.repeat(64);
  const repository = 'JovieInc/Jovie';
  const sourceRun = {
    id: 123,
    run_attempt: 1,
    event: 'pull_request',
    path: '.github/workflows/source-validation.yml',
    status: 'completed',
    conclusion: 'success',
    head_sha: head,
    repository: { full_name: repository },
    head_repository: { full_name: repository },
    pull_requests: [{ number: 77, head: { sha: head }, base: { ref: 'main' } }],
  };
  const sourceJob = {
    name: 'Source Validation (types)',
    conclusion: 'success',
    run_id: sourceRun.id,
    run_attempt: 1,
    head_sha: head,
    steps: [
      {
        name: 'Run deterministic source contract',
        conclusion: 'success',
        number: 10,
      },
      {
        name: `Lockfile source proof ${key}`,
        conclusion: 'success',
        number: 11,
      },
    ],
  };

  function compare({
    combinedResult = 'success',
    combinedKey = key,
    runs = [sourceRun],
    jobs = [sourceJob],
  } = {}) {
    return compareLockfileProof({
      repository,
      head,
      number: '77',
      combinedKey,
      combinedResult,
      api: async path => {
        if (path.includes('/workflows/source-validation.yml/'))
          return { workflow_runs: runs };
        expect(path).toMatch(/\/runs\/123\/attempts\/1\/jobs\?/);
        return { jobs };
      },
    });
  }

  it('distinguishes corroboration, input drift, and actual verdict disagreement', async () => {
    expect(await compare()).toEqual({ reason: 'match', sourceRunId: 123 });
    expect(await compare({ combinedKey: 'c'.repeat(64) })).toMatchObject({
      reason: 'inputs-differ',
    });
    expect(await compare({ combinedResult: 'failure' })).toMatchObject({
      reason: 'verdict-mismatch',
    });
    expect(await compare({ combinedResult: 'skipped' })).toEqual({
      reason: 'missing-evidence',
    });
  });

  it('does not use old green runs, forks, or partial reruns', async () => {
    for (const runs of [
      [sourceRun, { ...sourceRun, id: 124, status: 'in_progress' }],
      [{ ...sourceRun, head_repository: { full_name: 'fork/Jovie' } }],
      [{ ...sourceRun, run_attempt: 2 }],
      [{ ...sourceRun, pull_requests: [] }],
    ]) {
      expect(await compare({ runs })).toEqual({
        reason: 'no-current-source-proof',
      });
    }
  });

  it('rejects ambiguous markers and source jobs that did not execute the check', async () => {
    const [contract, marker] = sourceJob.steps;
    for (const steps of [
      [contract],
      [contract, marker, marker],
      [{ ...contract, conclusion: 'skipped' }, marker],
      [contract, { ...marker, conclusion: 'skipped' }],
      [contract, { ...marker, number: 9 }],
    ]) {
      expect(await compare({ jobs: [{ ...sourceJob, steps }] })).toEqual({
        reason: 'no-source-marker',
      });
    }
    expect(await compare({ jobs: [sourceJob, sourceJob] })).toEqual({
      reason: 'no-source-lane',
    });
  });
});

describe('lockfile importer specifier preflight', () => {
  it('accepts matching workspace manifest specifiers', () => {
    const { root, lockfile } = fixture(
      `lockfileVersion: '9.0'\n\nimporters:\n  .:\n  packages/audio-contracts:\n    devDependencies:\n      typescript:\n        specifier: ^6.0.3\n      vitest:\n        specifier: 4.1.8\n`
    );
    expect(compareWorkspaceSpecifiers({ root, lockfile })).toEqual([]);
  });

  it('reports the exact package path and mismatched keys', () => {
    const { root, lockfile } = fixture(
      `lockfileVersion: '9.0'\n\nimporters:\n  .:\n  packages/audio-contracts:\n    devDependencies:\n      typescript:\n        specifier: ^5.9.0\n      vitest:\n        specifier: 4.1.8\n`
    );
    const mismatches = compareWorkspaceSpecifiers({ root, lockfile });
    expect(mismatches).toEqual([
      {
        packagePath: 'packages/audio-contracts',
        key: 'devDependencies:typescript',
        expected: '^6.0.3',
        actual: '^5.9.0',
      },
    ]);
    expect(formatMismatches(mismatches)).toContain(
      '- packages/audio-contracts: devDependencies:typescript (manifest="^6.0.3", lockfile="^5.9.0")'
    );
  });

  it('fails closed when an importer dependency key is absent', () => {
    const { root, lockfile } = fixture(
      `lockfileVersion: '9.0'\n\nimporters:\n  .:\n  packages/audio-contracts:\n    devDependencies:\n      typescript:\n        specifier: ^6.0.3\n`
    );
    const mismatches = compareWorkspaceSpecifiers({ root, lockfile });
    expect(mismatches).toEqual([
      {
        packagePath: 'packages/audio-contracts',
        key: 'devDependencies:vitest',
        expected: '4.1.8',
        actual: 'missing',
      },
    ]);
  });

  it('returns a failing process with actionable output for a stale importer', () => {
    const { root, lockfile } = fixture(
      `lockfileVersion: '9.0'\n\nimporters:\n  .:\n  packages/audio-contracts:\n    devDependencies:\n      typescript:\n        specifier: ^5.9.0\n      vitest:\n        specifier: 4.1.8\n`
    );
    writeFileSync(join(root, 'pnpm-lock.yaml'), lockfile);
    const result = spawnSync(
      process.execPath,
      [join(process.cwd(), 'scripts', 'lockfile-specifier-preflight.mjs')],
      {
        cwd: process.cwd(),
        env: { ...process.env, JOVIE_REPO_ROOT: root },
        encoding: 'utf8',
      }
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      '- packages/audio-contracts: devDependencies:typescript (manifest="^6.0.3", lockfile="^5.9.0")'
    );
  });

  it('treats a root pnpm override as the effective jsdom specifier', () => {
    const root = mkdtempSync(join(tmpdir(), 'jovie-lockfile-preflight-'));
    tempRoots.push(root);
    writeFileSync(
      join(root, 'pnpm-workspace.yaml'),
      "packages:\n  - 'apps/*'\n"
    );
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ pnpm: { overrides: { jsdom: '26.1.0' } } })
    );
    mkdirPackage(root, 'apps/web', {
      devDependencies: { jsdom: '30.1.0' },
    });
    const drifted = `lockfileVersion: '9.0'\n\nimporters:\n  .:\n  apps/web:\n    devDependencies:\n      jsdom:\n        specifier: 30.1.0\n`;
    expect(compareWorkspaceSpecifiers({ root, lockfile: drifted })).toEqual([
      {
        packagePath: 'apps/web',
        key: 'devDependencies:jsdom',
        expected: '26.1.0',
        actual: '30.1.0',
      },
    ]);

    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ pnpm: { overrides: { jsdom: '30.1.0' } } })
    );
    expect(compareWorkspaceSpecifiers({ root, lockfile: drifted })).toEqual([]);
  });

  it('fails when an exact root override holds back a newer manifest pin', () => {
    const root = mkdtempSync(join(tmpdir(), 'jovie-lockfile-preflight-'));
    tempRoots.push(root);
    writeFileSync(
      join(root, 'pnpm-workspace.yaml'),
      "packages:\n  - 'apps/*'\n"
    );
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ pnpm: { overrides: { vite: '8.3.4' } } })
    );
    mkdirPackage(root, 'apps/web', { devDependencies: { vite: '8.3.7' } });
    const lockfile = `lockfileVersion: '9.0'\n\nimporters:\n  .:\n  apps/web:\n    devDependencies:\n      vite:\n        specifier: 8.3.4\n`;
    const mismatches = compareWorkspaceSpecifiers({ root, lockfile });
    expect(mismatches).toEqual([
      {
        packagePath: 'apps/web',
        key: 'devDependencies:vite',
        expected: '8.3.7',
        actual: '8.3.4',
        shadowedBy: 'pnpm.overrides',
      },
    ]);
    expect(formatMismatches(mismatches)).toContain(
      '- apps/web: devDependencies:vite (manifest="8.3.7" is held back by root pnpm.overrides="8.3.4"; raise the override)'
    );

    mkdirPackage(root, 'apps/web', { devDependencies: { vite: '^8.3.2' } });
    expect(compareWorkspaceSpecifiers({ root, lockfile })).toEqual([]);

    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ pnpm: { overrides: { vite: '>=8.3.4' } } })
    );
    mkdirPackage(root, 'apps/web', { devDependencies: { vite: '8.3.7' } });
    const ranged = lockfile.replace('specifier: 8.3.4', "specifier: '>=8.3.4'");
    expect(compareWorkspaceSpecifiers({ root, lockfile: ranged })).toEqual([]);
  });

  it('honors negated workspace package paths like !apps/eve-pilot', () => {
    const root = mkdtempSync(join(tmpdir(), 'jovie-lockfile-preflight-'));
    tempRoots.push(root);
    writeFileSync(
      join(root, 'pnpm-workspace.yaml'),
      "packages:\n  - 'apps/*'\n  - '!apps/eve-pilot'\n  - 'packages/*'\n"
    );
    writeFileSync(join(root, 'package.json'), '{}\n');
    mkdirPackage(root, 'apps/web', {
      dependencies: { next: '15.0.0' },
    });
    mkdirPackage(root, 'apps/eve-pilot', {
      dependencies: { '@openai/agents': '0.1.0' },
    });
    mkdirPackage(root, 'packages/audio-contracts', {
      devDependencies: { typescript: '^6.0.3' },
    });
    const lockfile = `lockfileVersion: '9.0'\n\nimporters:\n  .:\n  apps/web:\n    dependencies:\n      next:\n        specifier: 15.0.0\n  packages/audio-contracts:\n    devDependencies:\n      typescript:\n        specifier: ^6.0.3\n`;
    expect(compareWorkspaceSpecifiers({ root, lockfile })).toEqual([]);
  });
});
