import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

const action =
  /** @type {{ runs: { steps: { id?: string, if?: string, name: string, run?: string, uses?: string, with?: Record<string, string|boolean> }[] } }} */ (
    load(readFileSync('.github/actions/ci-workspace-setup/action.yml', 'utf8'))
  );
const step = name => action.runs.steps.find(item => item.name === name);

function resolveCache(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ci-workspace-setup-'));
  const output = join(root, 'output');
  writeFileSync(output, '');
  writeFileSync(
    join(root, 'pnpm'),
    '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 9.15.9; else echo /fixture/store; fi\n',
    { mode: 0o755 }
  );
  try {
    const result = spawnSync(
      'bash',
      ['-c', step('Resolve cache path and key').run],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          PATH: `${root}:/usr/bin:/bin`,
          GITHUB_OUTPUT: output,
          GITHUB_REF: 'refs/heads/main',
          GITHUB_EVENT_NAME: 'push',
          DEFAULT_BRANCH: 'main',
          RUNNER_OS: 'Linux',
          RUNNER_ARCH: 'X64',
          CACHE_MODE: 'restore',
          CACHE_PATH: '.fixture/cache',
          CACHE_KEY: 'fixture-build-v1',
          CACHE_PNPM_STORE: 'false',
          LOCKFILE_HASH: '',
          ...overrides,
        },
      }
    );
    return {
      status: result.status,
      stdout: result.stdout,
      outputs: readFileSync(output, 'utf8'),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('portable CI workspace fixture', () => {
  it('accepts exact caller keys, with identical lookup and restore paths', () => {
    for (const CACHE_MODE of ['lookup', 'restore']) {
      const receipt = resolveCache({
        CACHE_MODE,
        GITHUB_EVENT_NAME: 'pull_request',
      });
      expect(receipt.status).toBe(0);
      expect(receipt.outputs).toBe(
        'path=.fixture/cache\nkey=fixture-build-v1\n'
      );
    }
    const restore = step('Read workspace cache');
    expect(restore.with['lookup-only']).toBe(
      "${{ inputs.cache_mode == 'lookup' }}"
    );
    expect(restore.with['restore-keys']).toBe(
      '${{ inputs.cache_restore_keys }}'
    );
  });

  it('cannot save from PRs, merge groups or nondefault branches', () => {
    for (const [event, ref] of [
      ['pull_request', 'refs/heads/main'],
      ['pull_request_target', 'refs/heads/main'],
      ['merge_group', 'refs/heads/main'],
      ['workflow_run', 'refs/heads/main'],
      ['push', 'refs/heads/not-main'],
      ['workflow_dispatch', 'refs/heads/not-main'],
    ]) {
      const receipt = resolveCache({
        CACHE_MODE: 'save',
        GITHUB_EVENT_NAME: event,
        GITHUB_REF: ref,
      });
      expect(receipt.status).toBe(1);
      expect(receipt.outputs).toBe('');
    }
    for (const event of ['push', 'workflow_dispatch']) {
      expect(
        resolveCache({ CACHE_MODE: 'save', GITHUB_EVENT_NAME: event }).status
      ).toBe(0);
    }
    expect(step('Save workspace cache').if).toBe(
      "inputs.cache_mode == 'save' && steps.cache.outcome == 'success'"
    );
  });

  it('keys the pnpm store by actual tool version, platform, arch and lockfile', () => {
    const inputs = {
      CACHE_PNPM_STORE: 'true',
      CACHE_PATH: '',
      CACHE_KEY: '',
    };
    expect(resolveCache(inputs).status).toBe(1);
    expect(
      resolveCache({ ...inputs, LOCKFILE_HASH: 'fixture-lock-digest' }).outputs
    ).toBe(
      'path=/fixture/store\nkey=pnpm-store-v1-Linux-X64-9.15.9-fixture-lock-digest\n'
    );
    expect(step('Install locked dependencies').run).toBe(
      'pnpm install --frozen-lockfile --prefer-offline'
    );
    expect(step('Install requested Chromium revision').if).toBe(
      "inputs.install_chromium == 'true'"
    );
    expect(step('Checkout requested ref').with['persist-credentials']).toBe(
      false
    );
  });

  it('primes the Node toolcache before setup-node so the manifest API call is skipped', () => {
    const names = action.runs.steps.map(item => item.name);
    const prime = step('Prime Node toolcache (no GitHub API manifest call)');
    expect(prime.uses).toBe('./.github/actions/prime-node-toolcache');
    expect(prime.with['node-version-file']).toBe(
      '${{ inputs.node_version_file }}'
    );
    expect(names.indexOf(prime.name)).toBeLessThan(
      names.indexOf('Enable pinned Node')
    );
  });
});
