import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  runApplePostQueueSelection,
  selectAppleLanesFromReceipt,
  writeApplePostQueueOutputs,
} from '../apple-post-queue-selection.mjs';

const tempDirs = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

it('classifies the exact push range when the base predates a shallow checkout', () => {
  const root = join(import.meta.dirname, '../../..');
  const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const job = workflow
    .split('\n  ci-apple-post-queue:')[1]
    .split('\n  # iOS')[0];
  expect(job).toContain('fetch-depth: 2');
  expect(job).toContain('persist-credentials: false');
  const dir = mkdtempSync(join(tmpdir(), 'apple-selection-'));
  tempDirs.push(dir);
  const source = join(dir, 'source');
  const clone = join(dir, 'clone');
  mkdirSync(join(source, 'scripts/lib'), { recursive: true });
  const git = (...args) =>
    execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  for (const file of [
    'product-lane-classifier.mjs',
    'apple-post-queue-selection.mjs',
  ]) {
    cpSync(join(root, 'scripts/lib', file), join(source, 'scripts/lib', file));
  }
  git('add', '.');
  git('commit', '-qm', 'base');
  const before = git('rev-parse', 'HEAD');
  mkdirSync(join(source, 'apps/ios'), { recursive: true });
  writeFileSync(join(source, 'apps/ios/change.swift'), 'change');
  git('add', '.');
  git('commit', '-qm', 'select iOS');
  git('commit', '--allow-empty', '-qm', 'head');
  git('clone', '-q', '--depth=2', `file://${source}`, clone);
  const output = join(dir, 'output');
  execFileSync(
    'bash',
    [join(root, '.github/scripts/ci/classify-apple-release-lanes.sh')],
    {
      cwd: clone,
      env: {
        PATH: process.env.PATH,
        RUNNER_TEMP: dir,
        EVENT_PUSH_BEFORE_SHA: before,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: join(dir, 'summary'),
      },
    }
  );
  expect(readFileSync(output, 'utf8')).toContain('run_ios=true');
  expect(
    readFileSync(join(dir, 'apple-post-queue/changed-paths.txt'), 'utf8')
  ).toBe('apps/ios/change.swift\n');
});

describe('selectAppleLanesFromReceipt', () => {
  it('selects only deferred Apple lanes from a full product receipt', () => {
    const selection = selectAppleLanesFromReceipt(
      { selectedLanes: ['ios', 'mac', 'web', 'operations'] },
      { macNativeRequired: () => true }
    );
    expect(selection).toEqual({
      run_ios: true,
      run_macos: true,
      run_macos_native: true,
    });
  });

  it('keeps mac native false for node-only Mac selections', () => {
    const selection = selectAppleLanesFromReceipt(
      { selectedLanes: ['mac'] },
      { macNativeRequired: () => false }
    );
    expect(selection).toEqual({
      run_ios: false,
      run_macos: true,
      run_macos_native: false,
    });
  });

  it('emits all-false when the queue head did not touch Apple paths', () => {
    expect(
      selectAppleLanesFromReceipt(
        { selectedLanes: ['web'] },
        { macNativeRequired: () => true }
      )
    ).toEqual({
      run_ios: false,
      run_macos: false,
      run_macos_native: false,
    });
  });
});

describe('writeApplePostQueueOutputs', () => {
  it('appends exact GitHub Actions outputs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'apple-post-queue-'));
    tempDirs.push(dir);
    const outputPath = join(dir, 'github-output');
    writeFileSync(outputPath, 'seed=1\n');
    writeApplePostQueueOutputs(
      { run_ios: true, run_macos: false, run_macos_native: false },
      outputPath
    );
    expect(readFileSync(outputPath, 'utf8')).toBe(
      [
        'seed=1',
        'run_ios=true',
        'run_macos=false',
        'run_macos_native=false',
        '',
      ].join('\n')
    );
  });
});

describe('runApplePostQueueSelection', () => {
  it('reads a receipt and writes Apple-only outputs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'apple-post-queue-cli-'));
    tempDirs.push(dir);
    const receiptPath = join(dir, 'receipt.json');
    const outputPath = join(dir, 'github-output');
    writeFileSync(
      receiptPath,
      JSON.stringify({ selectedLanes: ['ios', 'web'] })
    );
    const selection = runApplePostQueueSelection([
      '--receipt',
      receiptPath,
      '--github-output',
      outputPath,
    ]);
    expect(selection.run_ios).toBe(true);
    expect(selection.run_macos).toBe(false);
    expect(readFileSync(outputPath, 'utf8')).toContain('run_ios=true');
  });
});
