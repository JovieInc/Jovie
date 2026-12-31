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
import { laneNote, laneResult } from '../ci-typecheck-lane-process.mjs';
import {
  overlapFitsRunnerMemory,
  RUNNER_MEMORY_MB,
  RUNNER_MEMORY_RESERVE_MB,
  shouldOverlapTypecheckLanes,
  typecheckHeapCeilingsMb,
  typecheckHeapTotalMb,
  typecheckOverlapReason,
} from '../ci-typecheck-overlap.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const TYPECHECK_LANES = [
  'typecheck',
  'web-tests-typecheck',
  'web-stories-typecheck',
];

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
  it('serializes every event unless the declared heaps fit the runner', () => {
    const declared = { web: 8192, tests: 8192, stories: 8192 };
    expect(shouldOverlapTypecheckLanes({}, declared)).toBe(false);
    for (const event of ['pull_request', 'merge_group', 'workflow_dispatch']) {
      expect(
        shouldOverlapTypecheckLanes({ GITHUB_EVENT_NAME: event }, declared)
      ).toBe(false);
    }
    expect(
      shouldOverlapTypecheckLanes(
        { CI_FAST_TYPECHECK_OVERLAP: 'true' },
        declared
      )
    ).toBe(false);
    expect(typecheckOverlapReason({}, declared)).toMatch(/^serial \(/);

    // An opt-in that fits the budget still overlaps.
    const fitting = { web: 4096, tests: 2048, stories: 2048 };
    expect(
      shouldOverlapTypecheckLanes(
        { CI_FAST_TYPECHECK_OVERLAP: 'true' },
        fitting
      )
    ).toBe(true);
    expect(shouldOverlapTypecheckLanes({}, fitting)).toBe(false);
    expect(
      shouldOverlapTypecheckLanes(
        { CI_FAST_TYPECHECK_OVERLAP: 'false' },
        fitting
      )
    ).toBe(false);
  });

  it('reads the heap ceilings from the scripts the lanes run', () => {
    const scripts = JSON.parse(
      readFileSync(resolve(REPO_ROOT, 'apps/web/package.json'), 'utf8')
    ).scripts;
    const declared = typecheckHeapCeilingsMb();
    const ceiling = name =>
      Number(/--max-old-space-size=(\d+)/.exec(scripts[name])[1]);
    expect(declared).toEqual({
      web: ceiling('typecheck'),
      tests: ceiling('typecheck:tests'),
      stories: ceiling('typecheck:stories'),
    });
    expect(typecheckHeapTotalMb(declared)).toBe(
      Object.values(declared).reduce((sum, mb) => sum + mb, 0)
    );
  });

  it('refuses overlap when a heap ceiling is unknown', () => {
    const env = {
      CI_FAST_TYPECHECK_OVERLAP: 'true',
      CI_FAST_TYPECHECK_MEMORY_MB: '65536',
    };
    const ceilings = { web: 8192, tests: Infinity, stories: 8192 };
    expect(shouldOverlapTypecheckLanes(env, ceilings)).toBe(false);
    expect(typecheckOverlapReason(env, ceilings)).toContain('unknown');
  });

  it('accepts a declared runner large enough to hold the three heaps', () => {
    const env = {
      CI_FAST_TYPECHECK_OVERLAP: 'true',
      CI_FAST_TYPECHECK_MEMORY_MB: '65536',
    };
    expect(shouldOverlapTypecheckLanes(env)).toBe(true);
    expect(typecheckOverlapReason(env)).toMatch(/^overlapped \(/);
    // A declared budget that cannot hold the heaps is still refused.
    expect(
      shouldOverlapTypecheckLanes({
        CI_FAST_TYPECHECK_OVERLAP: 'true',
        CI_FAST_TYPECHECK_MEMORY_MB: '8192',
      })
    ).toBe(false);
  });

  it('never overlaps more heap than the runner can hold', () => {
    for (const ceilings of [
      { web: 8192, tests: 8192, stories: 8192 },
      { web: 6144, tests: 4096, stories: 3072 },
      { web: 2048, tests: 1024, stories: 1024 },
      { web: 8192, tests: 8192, stories: 8192, extra: 8192 },
    ]) {
      const fits = overlapFitsRunnerMemory(ceilings);
      expect(
        shouldOverlapTypecheckLanes(
          { CI_FAST_TYPECHECK_OVERLAP: 'true' },
          ceilings
        )
      ).toBe(fits);
      expect(fits).toBe(
        typecheckHeapTotalMb(ceilings) <=
          RUNNER_MEMORY_MB - RUNNER_MEMORY_RESERVE_MB
      );
    }
  });

  it.each(['pull_request', 'merge_group'])(
    'serializes typecheck lanes on %s',
    event => {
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
              CI_FAST_TYPECHECK_OVERLAP: undefined,
              GITHUB_EVENT_NAME: event,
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
    }
  );
});

describe('typecheck work count', () => {
  it.each([
    { name: 'records the one-checker count', count: 'ok', status: 0 },
    { name: 'fails when the count run fails', count: 'exit', status: 1 },
    { name: 'fails when a package has no count', count: 'empty', status: 1 },
  ])('$name', ({ count, status }) => {
    const repo = mkdtempSync(join(tmpdir(), 'ci-fast-work-count-'));
    const binDir = join(repo, 'bin');
    try {
      mkdirSync(binDir);
      // The timed run reports 130, the one-checker run 80.
      writeFileSync(
        join(binDir, 'pnpm'),
        `#!/bin/sh
case "$*" in
  *"turbo typecheck"*"--checkers 1"*)
    [ ${count} = exit ] && exit 2
    [ ${count} = empty ] && exit 0
    echo "@jovie/web:typecheck: Instantiations: 80"
    echo "@jovie/web:typecheck: Check time: 9s" ;;
  *"turbo typecheck"*)
    echo "@jovie/web:typecheck: Instantiations: 130"
    echo "@jovie/web:typecheck: Check time: 1s" ;;
esac
`
      );
      chmodSync(join(binDir, 'pnpm'), 0o755);
      const result = spawnSync(
        process.execPath,
        [resolve(REPO_ROOT, 'scripts/ci-fast-lanes.mjs')],
        {
          cwd: REPO_ROOT,
          encoding: 'utf8',
          env: {
            ...process.env,
            CI_FAST_LANE_GROUP: 'typecheck',
            CI_FAST_LANES_OUT: join(repo, 'out.json'),
            CI_FAST_ONLY_STRUCTURAL: 'false',
            GITHUB_ACTIONS: 'true',
            GITHUB_EVENT_NAME: 'workflow_dispatch',
            PATH: `${binDir}:${process.env.PATH}`,
          },
        }
      );
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(status);
      const [lane] = JSON.parse(
        readFileSync(join(repo, 'out.json'), 'utf8')
      ).lanes;
      expect(lane).toMatchObject({
        id: 'typecheck',
        status: status ? 'failure' : 'success',
      });
      if (status) expect(lane.logExcerpt).toContain('work count failed');
      else {
        expect(lane.typecheckTelemetry.packages).toEqual({
          '@jovie/web': { instantiations: 80, checkMs: 1000 },
        });
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe('lane process reporting', () => {
  it('names the signal that killed a lane instead of reporting code 1', () => {
    expect(
      laneResult({
        code: null,
        signal: 'SIGTERM',
        stdout: [Buffer.from('partial lane output')],
        stderr: [Buffer.from('stderr tail')],
        command: 'pnpm turbo typecheck --affected --force',
      })
    ).toEqual({
      code: 143,
      output:
        'partial lane outputstderr tail\n[ci-fast] pnpm turbo typecheck --affected --force: terminated by SIGTERM\n',
    });
    expect(
      laneResult({
        code: null,
        signal: 'SIGKILL',
        stdout: [],
        stderr: [],
        command: 'tsc',
      }).code
    ).toBe(137);
  });

  it('leaves a clean exit untouched', () => {
    expect(
      laneResult({
        code: 0,
        signal: null,
        stdout: [Buffer.from('ok')],
        stderr: [],
        command: 'pnpm run typecheck',
      })
    ).toEqual({ code: 0, output: 'ok' });
  });

  it('notes the concurrency decision only for a typecheck group run', () => {
    const lines = [];
    expect(
      laneNote([{ id: 'biome' }], TYPECHECK_LANES, line => lines.push(line))
    ).toBe('');
    expect(lines).toEqual([]);
    expect(
      laneNote(
        [{ id: 'typecheck' }, { id: 'structural' }],
        TYPECHECK_LANES,
        line => lines.push(line)
      )
    ).toMatch(/^\[ci-fast\] typecheck lanes: serial \(/);
    expect(lines).toHaveLength(1);
  });
});
