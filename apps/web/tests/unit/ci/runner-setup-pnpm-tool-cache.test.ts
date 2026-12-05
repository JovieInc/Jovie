// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  actionStep,
  actionSteps,
  coldHosted,
  evaluateCondition,
  stepIndex,
} from './runner-setup-fixture';

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const toolModule = () =>
  import('../../../../../.github/actions/setup-node-pnpm/pnpm-tool-cache.mjs');

describe('pnpm tool cache wiring', () => {
  it('restores dependencies before choosing the pnpm installer', () => {
    expect(
      stepIndex('Restore installed node_modules (GitHub-hosted)')
    ).toBeLessThan(stepIndex('Setup pnpm'));
  });

  it('reuses a verified tool instead of executing the self-installer', () => {
    const condition = actionStep('Setup pnpm').if;
    expect(evaluateCondition(condition, coldHosted)).toBe(true);
    expect(
      evaluateCondition(condition, {
        ...coldHosted,
        'steps.pnpm-tool-cache.outputs.restored': 'true',
      })
    ).toBe(false);
    expect(
      evaluateCondition(condition, {
        ...coldHosted,
        'steps.pnpm-tool-cache.outputs.restored': 'false',
      })
    ).toBe(true);
  });

  it('keeps lookup+restore and one save with the v4 fallback', () => {
    // Lookup-only then download restore (CI-96 miss-vs-interrupt classify).
    expect(
      actionSteps.filter(step =>
        step.uses?.endsWith('/vendor/actions-cache/restore')
      )
    ).toHaveLength(2);
    expect(
      actionSteps.filter(step =>
        step.uses?.endsWith('/vendor/actions-cache/save')
      )
    ).toHaveLength(1);
    const lookup = actionStep(
      'Lookup installed node_modules key (GitHub-hosted)'
    );
    const restore = actionStep(
      'Restore installed node_modules (GitHub-hosted)'
    );
    expect(lookup.with?.['lookup-only']).toBe(true);
    expect(restore.with?.['lookup-only']).toBeUndefined();
    expect(restore.with?.key).toMatch(/^pnpm-node-modules-v5-/);
    expect(String(restore.with?.['restore-keys']).trim().split('\n')).toEqual([
      "pnpm-node-modules-v5-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('.nvmrc') }}-",
      "pnpm-node-modules-v4-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('.nvmrc') }}-",
    ]);
  });

  it('uses the tool cache only on a restored hosted Linux tree', () => {
    const condition = actionStep('Restore verified pnpm tool').if;
    const hit = {
      ...coldHosted,
      'steps.node-modules-cache.outputs.cache-matched-key': 'exact',
    };
    expect(evaluateCondition(condition, hit)).toBe(true);
    expect(evaluateCondition(condition, coldHosted)).toBe(false);
    for (const override of [
      { 'runner.environment': 'self-hosted' },
      { 'runner.os': 'Windows' },
      { 'runner.os': 'macOS' },
      { 'inputs.package_cache': 'false' },
      { 'steps.runner-prereqs.outputs.dependencies_warm': 'true' },
    ]) {
      expect(evaluateCondition(condition, { ...hit, ...override })).toBe(false);
    }
  });

  it('seeds the tool only for existing writers and never saves an unverified archive', () => {
    const prepare = actionStep('Prepare verified pnpm tool for cache').if;
    const save = actionStep('Save installed node_modules (GitHub-hosted)').if;
    expect(evaluateCondition(prepare, coldHosted)).toBe(true);
    for (const override of [
      { 'steps.node-modules-cache.outputs.cache-hit': 'true' },
      { 'steps.node-modules-cache.outcome': 'skipped' },
      { 'github.event_name': 'workflow_dispatch' },
      { 'github.event_name': 'merge_group' },
      {
        'github.event_name': 'pull_request',
        'github.event.pull_request.head.repo.full_name': 'fork/Jovie',
      },
    ]) {
      expect(evaluateCondition(prepare, { ...coldHosted, ...override })).toBe(
        false
      );
    }
    expect(
      evaluateCondition(prepare, {
        ...coldHosted,
        'github.event_name': 'merge_group',
        'inputs.save_merge_group_workspace': 'true',
      })
    ).toBe(true);
    expect(
      evaluateCondition(save, {
        ...coldHosted,
        'steps.pnpm-tool-cache-prepare.outputs.ready': 'false',
      })
    ).toBe(false);
    expect(evaluateCondition(save, coldHosted)).toBe(true);
  });
});

describe('verified pnpm payload', () => {
  const fixtures: string[] = [];
  afterEach(() => {
    for (const fixture of fixtures.splice(0))
      rmSync(fixture, { recursive: true, force: true });
  });
  async function fixture() {
    const helper = await toolModule();
    const root = mkdtempSync(join(tmpdir(), 'pnpm-tool-cache-'));
    fixtures.push(root);
    const runnerTemp = join(root, 'runner');
    const packageRoot = join(root, 'source/package');
    mkdirSync(join(packageRoot, 'bin'), { recursive: true });
    mkdirSync(join(packageRoot, 'dist'), { recursive: true });
    mkdirSync(runnerTemp);
    const manifest = { name: 'pnpm', version: helper.PNPM_TOOL_PIN.version };
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ packageManager: `pnpm@${manifest.version}` })
    );
    writeFileSync(join(packageRoot, 'package.json'), JSON.stringify(manifest));
    writeFileSync(
      join(packageRoot, 'dist/version.cjs'),
      `module.exports = ${JSON.stringify(manifest.version)};`
    );
    for (const command of ['pnpm', 'pnpx']) {
      writeFileSync(
        join(packageRoot, `bin/${command}.cjs`),
        '#!/usr/bin/env node\nconsole.log(require("../dist/version.cjs"));\n',
        { mode: 0o755 }
      );
    }
    const archive = join(root, 'fixture.tgz');
    execFileSync('tar', [
      '-czf',
      archive,
      '-C',
      join(root, 'source'),
      'package',
    ]);
    const bytes = readFileSync(archive);
    const pin = {
      ...helper.PNPM_TOOL_PIN,
      integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
    };
    const cached = helper.pnpmToolCachePath(root, pin);
    mkdirSync(resolve(cached, '..'), { recursive: true });
    writeFileSync(cached, bytes);
    return { helper, root, runnerTemp, pin, cached, bytes };
  }

  it('pins the full official archive independently of the cache and repository version strings', async () => {
    const { PNPM_TOOL_PIN } = await toolModule();
    expect(PNPM_TOOL_PIN).toEqual({
      name: 'pnpm',
      version: '9.15.9',
      tarball: 'https://registry.npmjs.org/pnpm/-/pnpm-9.15.9.tgz',
      integrity:
        'sha512-aARhQYk8ZvrQHAeSMRKOmvuJ74fiaR1p5NQO7iKJiClf1GghgbrlW1hBjDolO95lpQXsfF+UA+zlzDzTfc8lMQ==',
    });
    expect(
      JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
        .packageManager
    ).toBe(`pnpm@${PNPM_TOOL_PIN.version}`);
  });

  it('executes the complete verified package from the existing per-job pnpm home', async () => {
    const f = await fixture();
    const restored = f.helper.restoreCachedPnpm(f);
    expect(restored).not.toBeNull();
    expect(restored!.home).toBe(
      join(f.runnerTemp, 'setup-pnpm/node_modules/.bin')
    );
    expect(restored!.bin).toBe(join(restored!.home, 'bin'));
    for (const command of ['pnpm', 'pnpx']) {
      expect(
        execFileSync(join(restored!.bin, command), ['--version'], {
          encoding: 'utf8',
        }).trim()
      ).toBe(f.pin.version);
    }
  });

  it('rejects altered package code even when its version string is unchanged', async () => {
    const f = await fixture();
    writeFileSync(
      join(f.root, 'source/package/dist/version.cjs'),
      'throw new Error("tampered code executed");'
    );
    execFileSync('tar', [
      '-czf',
      f.cached,
      '-C',
      join(f.root, 'source'),
      'package',
    ]);
    expect(() => f.helper.restoreCachedPnpm(f)).toThrow(/integrity/);
    expect(existsSync(join(f.runnerTemp, 'setup-pnpm'))).toBe(false);
  });

  it('rejects a wrong pin, malformed archive, and symlink before execution', async () => {
    const f = await fixture();
    expect(() =>
      f.helper.restoreCachedPnpm({ ...f, pin: f.helper.PNPM_TOOL_PIN })
    ).toThrow(/integrity/);
    writeFileSync(f.cached, 'not a tarball');
    expect(() => f.helper.restoreCachedPnpm(f)).toThrow(/integrity/);
    rmSync(f.cached);
    symlinkSync(join(f.root, 'fixture.tgz'), f.cached);
    expect(() => f.helper.restoreCachedPnpm(f)).toThrow(/regular file/);
    expect(existsSync(join(f.runnerTemp, 'setup-pnpm'))).toBe(false);
  });

  it('reports an invalid tool to the workflow without activating its path', async () => {
    const f = await fixture();
    const output = join(f.root, 'output');
    const path = join(f.root, 'path');
    const environment = join(f.root, 'environment');
    for (const file of [output, path, environment]) writeFileSync(file, '');
    execFileSync(
      process.execPath,
      [
        join(repoRoot, '.github/actions/setup-node-pnpm/pnpm-tool-cache.mjs'),
        'restore',
      ],
      {
        env: {
          ...process.env,
          GITHUB_WORKSPACE: f.root,
          RUNNER_TEMP: f.runnerTemp,
          GITHUB_OUTPUT: output,
          GITHUB_PATH: path,
          GITHUB_ENV: environment,
        },
      }
    );
    expect(readFileSync(output, 'utf8')).toBe('restored=false\n');
    expect(readFileSync(path, 'utf8')).toBe('');
    expect(readFileSync(environment, 'utf8')).toBe('');
    expect(existsSync(join(f.runnerTemp, 'setup-pnpm'))).toBe(false);
  });

  it('falls back for a legacy cache and a different requested pnpm version', async () => {
    const f = await fixture();
    writeFileSync(
      join(f.root, 'package.json'),
      JSON.stringify({ packageManager: 'pnpm@9.15.8' })
    );
    expect(f.helper.restoreCachedPnpm(f)).toBeNull();
    writeFileSync(
      join(f.root, 'package.json'),
      JSON.stringify({ packageManager: `pnpm@${f.pin.version}` })
    );
    rmSync(f.cached);
    expect(f.helper.restoreCachedPnpm(f)).toBeNull();
  });

  it('seeds only integrity-checked bytes and reuses an already verified archive without a download', async () => {
    const f = await fixture();
    let downloads = 0;
    const download = async () => {
      downloads++;
      return f.bytes;
    };
    expect(await f.helper.preparePnpmToolCache({ ...f, download })).toBe(true);
    expect(downloads).toBe(0);
    rmSync(f.cached);
    expect(await f.helper.preparePnpmToolCache({ ...f, download })).toBe(true);
    expect(downloads).toBe(1);
    rmSync(f.cached);
    await expect(
      f.helper.preparePnpmToolCache({
        ...f,
        download: async () => Buffer.from('tampered'),
      })
    ).rejects.toThrow(/integrity/);
    expect(existsSync(f.cached)).toBe(false);
  });
});
