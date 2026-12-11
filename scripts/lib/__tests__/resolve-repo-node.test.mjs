// The repo-conforming Node resolver, split out of pre-push-gate.test.mjs so
// neither file sits in the last ten lines of the size-500 cap (TIM-265).
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
const resolverPath = resolve(repoRoot, 'scripts/hooks/resolve-repo-node.sh');
const pinnedVersion = readFileSync(resolve(repoRoot, '.nvmrc'), 'utf8').trim();

describe('resolve-repo-node.sh', () => {
  const temporaryDirectories = [];

  afterEach(() => {
    for (const directory of temporaryDirectories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  function makeNodeStub(version) {
    const directory = mkdtempSync(resolve(tmpdir(), 'jovie-node-stub-'));
    temporaryDirectories.push(directory);
    const nodePath = resolve(directory, 'node');
    writeFileSync(nodePath, `#!/bin/sh\necho ${version}\n`);
    chmodSync(nodePath, 0o755);
    return directory;
  }

  function makeNvmRoot(withPinnedInstall) {
    const directory = mkdtempSync(resolve(tmpdir(), 'jovie-nvm-root-'));
    temporaryDirectories.push(directory);
    if (withPinnedInstall) {
      const binDirectory = resolve(
        directory,
        'versions/node',
        `v${pinnedVersion}`,
        'bin'
      );
      mkdirSync(binDirectory, { recursive: true });
      const nodePath = resolve(binDirectory, 'node');
      writeFileSync(nodePath, `#!/bin/sh\necho v${pinnedVersion}\n`);
      chmodSync(nodePath, 0o755);
    }
    return directory;
  }

  function runResolver(nodeVersion, withPinnedInstall) {
    const nodeBin = makeNodeStub(nodeVersion);
    const nvmRoot = makeNvmRoot(withPinnedInstall);
    const result = spawnSync('/bin/bash', [resolverPath], {
      encoding: 'utf8',
      env: {
        PATH: `${nodeBin}:/usr/bin:/bin`,
        NVM_DIR: nvmRoot,
        HOME: nvmRoot,
        JOVIE_NODE_AUTOFETCH: '0',
      },
    });
    return { nvmRoot, result };
  }

  it('keeps the ambient Node silently when it exactly satisfies .nvmrc', () => {
    const { result } = runResolver(`v${pinnedVersion}`, false);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });

  it('keeps a newer same-major ambient Node', () => {
    const [major, minor] = pinnedVersion.split('.').map(Number);
    const { result } = runResolver(`v${major}.${minor + 1}.0`, false);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  it('rejects an older same-major ambient Node in favor of the pinned install', () => {
    const [major, minor, patch] = pinnedVersion.split('.').map(Number);
    const older =
      patch > 0
        ? `v${major}.${minor}.${patch - 1}`
        : `v${major}.${Math.max(minor - 1, 0)}.99`;
    const { nvmRoot, result } = runResolver(older, true);

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(
      `${nvmRoot}/versions/node/v${pinnedVersion}/bin`
    );
  });

  it('rejects a newer-major ambient Node (engines ceiling) in favor of the pinned install', () => {
    const [major] = pinnedVersion.split('.').map(Number);
    const { nvmRoot, result } = runResolver(`v${major + 1}.0.0`, true);

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(
      `${nvmRoot}/versions/node/v${pinnedVersion}/bin`
    );
  });

  it('fails fast with an actionable message when no conforming Node exists', () => {
    const [major, minor, patch] = pinnedVersion.split('.').map(Number);
    const older =
      patch > 0
        ? `v${major}.${minor}.${patch - 1}`
        : `v${major}.${Math.max(minor - 1, 0)}.99`;
    const { result } = runResolver(older, false);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      `does not satisfy .nvmrc (${pinnedVersion})`
    );
    expect(result.stderr).toContain(older);
    expect(result.stderr).toContain('nvm install');
  });
});
