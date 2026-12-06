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
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  overlappedTypecheckLanes,
  typecheckOverlapSlots,
} from '../ci-typecheck-overlap.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

it('keeps co-located web tests in the dedicated test typecheck program', () => {
  const web = resolve(REPO_ROOT, 'apps/web');
  const readConfig = file =>
    ts.readConfigFile(join(web, file), ts.sys.readFile).config;
  const rootFiles = config =>
    ts.parseJsonConfigFileContent(config, ts.sys, web).fileNames;
  const source = readConfig('tsconfig.typecheck.json');
  const productFiles = new Set(rootFiles(source));
  const testFiles = new Set(rootFiles(readConfig('tsconfig.test.json')));
  const formerSourceRoots = rootFiles({
    ...source,
    exclude: source.exclude.filter(
      pattern => !/\.(?:test|spec)\.tsx?$/.test(pattern)
    ),
  });
  const coLocatedTests = formerSourceRoots.filter(file =>
    /\.(?:test|spec)\.tsx?$/.test(file)
  );

  expect(coLocatedTests.length).toBeGreaterThan(0);
  expect(formerSourceRoots.filter(file => !productFiles.has(file))).toEqual(
    coLocatedTests
  );
  expect(coLocatedTests.filter(file => !testFiles.has(file))).toEqual([]);
});

describe('typecheck lane overlap policy', () => {
  it('sizes overlap from runner memory, never the event alone; serializes pull_request', () => {
    const GiB = 1024 ** 3;
    const slots = (eventName, memoryBytes, env = {}) =>
      typecheckOverlapSlots(3, { eventName, env, memoryBytes });
    // 16GB hosted runner: three ~5.6GB tsc children OOM'd only in merge_group.
    expect(slots('merge_group', 16 * GiB)).toBe(2);
    expect(slots('workflow_dispatch', 16 * GiB)).toBe(2);
    expect(slots('merge_group', 64 * GiB)).toBe(3);
    expect(slots('merge_group', 7 * GiB)).toBe(1);
    expect(slots('pull_request', 64 * GiB)).toBe(1);
    expect(
      slots('pull_request', 7 * GiB, { CI_FAST_TYPECHECK_OVERLAP: 'true' })
    ).toBe(3);
    expect(
      slots('merge_group', 64 * GiB, { CI_FAST_TYPECHECK_OVERLAP: 'false' })
    ).toBe(1);
    expect(
      slots('merge_group', 7 * GiB, { CI_FAST_TYPECHECK_OVERLAP: '2' })
    ).toBe(2);
    expect(
      slots('merge_group', 7 * GiB, { CI_FAST_TYPECHECK_OVERLAP: '9' })
    ).toBe(3);
    const lanes = ['typecheck', 'web-tests-typecheck', 'web-stories-typecheck'];
    const memoryBytes = 16 * GiB;
    expect(
      overlappedTypecheckLanes(lanes, {
        eventName: 'merge_group',
        env: {},
        memoryBytes,
      })
    ).toEqual(['typecheck', 'web-tests-typecheck']);
    expect(
      overlappedTypecheckLanes(lanes, {
        eventName: 'pull_request',
        env: {},
        memoryBytes,
      })
    ).toEqual([]);
  });

  it('serializes typecheck lanes on pull_request Source Validation twins', () => {
    const repo = mkdtempSync(join(tmpdir(), 'ci-fast-serial-pr-'));
    const binDir = join(repo, 'bin');
    try {
      mkdirSync(binDir);
      // Concurrency probe: serial cannot satisfy ≥4 concurrent stubs.
      writeFileSync(
        join(binDir, 'pnpm'),
        `#!/bin/sh\ntouch "$0.$$"\nfor i in 1 2 3 4 5 6 7 8 9 10; do\n  [ "$(ls "${binDir}" | wc -l)" -ge 4 ] && { echo "dir=$TYPECHECK_SINGLEFLIGHT_DIR"; exit 0; }\n  sleep 0.5\ndone\nexit 9\n`
      );
      chmodSync(join(binDir, 'pnpm'), 0o755);
      const result = spawnSync(
        process.execPath,
        [resolve(REPO_ROOT, 'scripts/ci-fast-lanes.mjs')],
        {
          cwd: repo,
          encoding: 'utf8',
          env: {
            ...process.env,
            CI_FAST_LANE_GROUP: 'typecheck',
            CI_FAST_LANES_OUT: join(repo, 'out.json'),
            CI_FAST_ONLY_STRUCTURAL: 'false',
            GITHUB_EVENT_NAME: 'pull_request',
            TYPECHECK_SINGLEFLIGHT_DIR: '',
            PATH: `${binDir}:${process.env.PATH}`,
          },
        }
      );
      expect(result.status, `${result.stdout}\n${result.stderr}`).not.toBe(0);
      const { lanes } = JSON.parse(
        readFileSync(join(repo, 'out.json'), 'utf8')
      );
      // First lane alone proves serial (later stubs may see leftover touches).
      expect(lanes[0]).toEqual(
        expect.objectContaining({ id: 'typecheck', status: 'failure' })
      );
      expect(lanes.map(lane => lane.id)).toEqual([
        'typecheck',
        'web-tests-typecheck',
        'web-stories-typecheck',
      ]);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
