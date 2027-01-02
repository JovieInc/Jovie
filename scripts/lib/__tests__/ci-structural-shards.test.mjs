import { load } from 'js-yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LANES_COVERAGE_COMMAND,
  LANES_COVERAGE_FLOORS,
  LANES_COVERAGE_GROUP_COMMANDS,
  LANES_COVERAGE_GROUP_SHARDS,
  LANES_PYTEST_SHARDS,
  lanesReceiptRanSuite,
  PR_OPEN_COVERAGE_COMMAND,
  runStructural,
  SCRIPT_CONTRACT_NODE_COMMAND,
  selectStructuralShard,
} from '../../ci-fast-lanes.mjs';
import { readCiWorkflowShellSource } from './ci-workflow-shell-source.mjs';

describe('structural core matrix shards', () => {
  afterEach(() => vi.unstubAllEnvs());

  const startedFor = async (shard, products) => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'workflow_dispatch');
    vi.stubEnv('CI_PRODUCT_LANES', products);
    vi.stubEnv('CI_FAST_SKIP_STRUCTURAL', 'false');
    vi.stubEnv('CI_FAST_STRUCTURAL_PYTEST', 'skip');
    vi.stubEnv('CI_FAST_STRUCTURAL_WEB', 'skip');
    vi.stubEnv('CI_FAST_STRUCTURAL_LANES', 'skip');
    if (shard) vi.stubEnv('CI_FAST_STRUCTURAL_SHARD', shard);
    const started = [];
    await runStructural({
      // Serial runs keep strict list order (no long-pole-first reordering),
      // so `started` reflects the partition itself.
      concurrency: 1,
      execute: command => {
        started.push(command);
        return { code: 0, output: '' };
      },
    });
    return started;
  };

  const workflow = /** @type {{ jobs: Record<string, any> }} */ (
    load(
      readCiWorkflowShellSource(
        new URL('../../../.github/workflows/ci.yml', import.meta.url)
      )
    )
  );
  it.each(['operations', 'web', 'mac', 'operations,web,mac', 'none'])(
    'partitions the actual remaining matrix exactly once for %s',
    async products => {
      const job = workflow.jobs['ci-fast-remaining-shards'];
      expect(job.env.CI_FAST_STRUCTURAL_SHARD).toBe('${{ matrix.shard }}/3');
      expect(job.strategy.matrix.shard).toEqual([1, 2, 3]);
      const serial = await startedFor(undefined, products);
      const legs = [];
      for (const shard of job.strategy.matrix.shard)
        legs.push(await startedFor(`${shard}/3`, products));
      expect(legs.flat()).toHaveLength(serial.length);
      expect(new Set(legs.flat()).size).toBe(serial.length);
      const actual = serial.map((_, i) => legs[i % 3][Math.floor(i / 3)]);
      if (!products.includes('operations')) {
        expect(actual).toEqual(serial);
        return;
      }
      const tail = serial.indexOf(
        SCRIPT_CONTRACT_NODE_COMMAND.slice(PR_OPEN_COVERAGE_COMMAND.length + 4)
      );
      expect(tail).toBeGreaterThanOrEqual(4);
      expect(serial[tail - 1]).toBe(PR_OPEN_COVERAGE_COMMAND);
      const indices = [tail - 4, tail - 2, tail];
      const original = [];
      const distributed = [];
      for (const [i, command] of serial.entries()) {
        if (!indices.includes(i)) {
          expect(actual[i]).toBe(command);
          continue;
        }
        const before = command.split(' && ');
        const after = actual[i].split(' && ');
        const oldArgs = before.pop().split(' ');
        const newArgs = after.pop().split(' ');
        expect(before).toEqual(after);
        expect(oldArgs.splice(0, 2)).toEqual(['node', '--test']);
        expect(newArgs.splice(0, 2)).toEqual(['node', '--test']);
        if (i === tail) {
          expect(newArgs.length).toBeLessThan(oldArgs.length);
        } else {
          expect(newArgs.slice(0, oldArgs.length)).toEqual(oldArgs);
          expect(newArgs.length).toBeGreaterThan(oldArgs.length);
        }
        expect(newArgs.length).toBeGreaterThan(0);
        original.push(oldArgs);
        distributed.push(newArgs);
      }
      expect(distributed.flat().sort()).toEqual(original.flat().sort());
      // Node runs a repeated argument once per process, even on two workers.
      const runs = lists => lists.flatMap(args => [...new Set(args)]).sort();
      expect(runs(distributed)).toEqual(runs(original));
    }
  );

  it.each(['operations', 'web', 'mac', 'operations,web,mac', 'none'])(
    'moves every intact queue command exactly once to the source fan-out for %s',
    async products => {
      const collect = async total => {
        const commands = [];
        for (let i = 1; i <= total; i++)
          commands.push(...(await startedFor(`${i}/${total}`, products)));
        return commands.sort();
      };

      expect(await collect(8)).toEqual(await collect(3));
    }
  );

  it('partitions a known list deterministically and rejects bad specs', () => {
    const pool = ['a', 'b', 'c', 'd', 'e'];
    expect(selectStructuralShard(pool, '1/2')).toEqual(['a', 'c', 'e']);
    expect(selectStructuralShard(pool, '2/2')).toEqual(['b', 'd']);
    expect(selectStructuralShard(pool, '1/1')).toEqual(pool);
    for (const bad of ['0/2', '3/2', 'x', '1/0', '']) {
      expect(() => selectStructuralShard(pool, bad)).toThrow(
        'CI_FAST_STRUCTURAL_SHARD'
      );
    }
  });

  const synthetic = [
    'node --test l.test.mjs',
    'middle',
    'node --test r.test.mjs',
    PR_OPEN_COVERAGE_COMMAND,
    'coverage && node --test a.test.mjs b.test.mjs c.test.mjs a.test.mjs d.test.mjs e.test.mjs f.test.mjs',
    'following',
  ];
  const fixtureWith = (index, command) =>
    synthetic.map((part, position) => (position === index ? command : part));
  const rebalance = parts =>
    Array.from({ length: 3 }, (_, i) =>
      selectStructuralShard(parts, `${i + 1}/3`)
    );

  it('keeps repeated Node arguments together in the same process', () => {
    expect(rebalance(synthetic)).toEqual([
      [
        'node --test l.test.mjs b.test.mjs d.test.mjs',
        PR_OPEN_COVERAGE_COMMAND,
      ],
      ['middle', 'coverage && node --test c.test.mjs e.test.mjs'],
      ['node --test r.test.mjs a.test.mjs a.test.mjs f.test.mjs', 'following'],
    ]);
    const repeated = fixtureWith(2, 'node --test a.test.mjs');
    const [left, middle, right] = rebalance(repeated);
    expect(left[0]).not.toContain('a.test.mjs');
    expect(middle[1]).toBe(
      'coverage && node --test a.test.mjs c.test.mjs a.test.mjs e.test.mjs'
    );
    expect(right[0]).toBe('node --test a.test.mjs f.test.mjs');
  });

  it('keeps one batch per leg when a preceding registry command shifts the pool', () => {
    const original = rebalance(synthetic);
    for (const prefix of [[], ['registry'], ['registry', 'guard']]) {
      const shifted = rebalance([...prefix, ...synthetic]);
      for (const [i, commands] of original.entries()) {
        const actual = shifted[(i + prefix.length) % 3];
        expect(actual.slice(-commands.length)).toEqual(commands);
      }
    }
  });

  it('leaves other topologies and unrelated commands untouched', () => {
    expect(selectStructuralShard(synthetic, '1/1')).toEqual(synthetic);
    expect(selectStructuralShard(synthetic, '2/2')).toEqual(
      synthetic.filter((_, i) => i % 2 === 1)
    );
    expect(rebalance(['a', 'b', 'c'])).toEqual([['a'], ['b'], ['c']]);
  });

  it('never turns a missing or malformed Node batch into unrestricted discovery', () => {
    for (const command of [
      '',
      'node --test',
      'node --test --watch a.test.mjs',
      'node --test ../a.test.mjs',
      'node --test a.test.mjs | cat',
      'node --test ./a.test.mjs',
      'node --test a//b.test.mjs',
    ]) {
      for (const i of [0, 2, 4]) {
        expect(() =>
          rebalance(
            fixtureWith(i, i === 4 ? 'coverage && ' + command : command)
          )
        ).toThrow();
      }
    }
    expect(() =>
      rebalance(fixtureWith(4, 'coverage && node --test a.test.mjs'))
    ).toThrow();
    expect(() =>
      rebalance(fixtureWith(4, 'node --test a.test.mjs b.test.mjs c.test.mjs'))
    ).toThrow();
    expect(() => rebalance(synthetic.slice(1))).toThrow();
  });

  it('fails closed on an invalid shard spec', async () => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'workflow_dispatch');
    vi.stubEnv('CI_PRODUCT_LANES', 'operations');
    vi.stubEnv('CI_FAST_SKIP_STRUCTURAL', 'false');
    vi.stubEnv('CI_FAST_STRUCTURAL_SHARD', '3/2');
    await expect(
      runStructural({ execute: () => ({ code: 0, output: '' }) })
    ).rejects.toThrow('CI_FAST_STRUCTURAL_SHARD');
  });
});

describe('lanes coverage matrix legs', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['pull_request', 'merge_group'])(
    'runs exactly one leg command with pytest timings on %s',
    async event => {
      const job = /** @type {{ jobs: Record<string, any> }} */ (
        load(
          readCiWorkflowShellSource(
            new URL('../../../.github/workflows/ci.yml', import.meta.url)
          )
        )
      ).jobs['ci-fast-structural-lanes-shards'];
      expect(job.env.CI_FAST_STRUCTURAL_LANES).toBe('only:${{ matrix.group }}');
      expect([...job.strategy.matrix.group].sort()).toEqual(
        Object.keys(LANES_COVERAGE_GROUP_COMMANDS).sort()
      );
      for (const group of job.strategy.matrix.group) {
        vi.stubEnv('GITHUB_EVENT_NAME', event);
        vi.stubEnv('CI_PRODUCT_LANES', 'operations');
        vi.stubEnv('CI_FAST_SKIP_STRUCTURAL', 'false');
        vi.stubEnv('CI_FAST_STRUCTURAL_LANES', `only:${group}`);
        const started = [];
        await runStructural({
          // Pin the diff: without it runStructural reads the checkout's own
          // git diff, so a docs-only head skips the lane and the test goes red.
          changedFileList: ['apps/web/components/features/profile/Foo.tsx'],
          execute: command => {
            started.push(command);
            return { code: 0, output: '' };
          },
        });
        expect(started).toEqual([LANES_COVERAGE_GROUP_COMMANDS[group]]);
        expect(started[0]).toContain('--durations=20');
        vi.unstubAllEnvs();
      }
    }
  );

  it('prints fixed staged-install phase timings without masking pytest status', () => {
    const command = LANES_COVERAGE_GROUP_COMMANDS.a;
    const phaseShard = LANES_COVERAGE_GROUP_SHARDS.a[0];
    const capturedStatus = command.indexOf('lanes_rc=$?;');
    const phaseReceipt = command.indexOf('TIM212_STAGED_PHASE_SECONDS');
    const retry = command.indexOf(
      `lanes_retry ${phaseShard} "$lanes_rc" "$lanes_log"`
    );
    expect(command).toContain('JOVIE_TIM212_PHASE_FILE="$lanes_phase_file"');
    expect(command).toContain(`jovie-lanes-${phaseShard}-tim212.json`);
    for (const phase of [
      'fixture_preparation_s',
      'real_installer_s',
      'staged_proof_overhead_s',
      'lane_tests_proof_s',
      'policy_only_phase_s',
    ])
      expect(command).toContain(phase);
    expect(capturedStatus).toBeGreaterThanOrEqual(0);
    expect(phaseReceipt).toBeGreaterThan(capturedStatus);
    expect(retry).toBeGreaterThan(phaseReceipt);
    expect(command).toContain('"$lanes_phase_file" || :; fi;');
  });

  it('fails closed on an unknown lanes group', async () => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'workflow_dispatch');
    vi.stubEnv('CI_PRODUCT_LANES', 'operations');
    vi.stubEnv('CI_FAST_SKIP_STRUCTURAL', 'false');
    vi.stubEnv('CI_FAST_STRUCTURAL_LANES', 'only:zz');
    await expect(
      runStructural({ execute: () => ({ code: 0, output: '' }) })
    ).rejects.toThrow('CI_FAST_STRUCTURAL_LANES');
  });

  it('covers every lanes shard exactly once across the matrix legs', () => {
    const grouped = Object.values(LANES_COVERAGE_GROUP_SHARDS).flat();
    expect([...grouped].sort()).toEqual(
      LANES_PYTEST_SHARDS.map(shard => shard.id).sort()
    );
    for (const [group, ids] of Object.entries(LANES_COVERAGE_GROUP_SHARDS)) {
      const command = LANES_COVERAGE_GROUP_COMMANDS[group];
      expect(command).toContain(`jovie-lanes-${group}.coverage`);
      expect(command).not.toContain('--fail-under');
      // Single-shard groups whose key equals the shard id must not combine the
      // shard data file onto itself (coverage.py: "No usable data files").
      if (ids.length === 1 && ids[0] === group) {
        expect(command).not.toContain('coverage combine');
      } else {
        expect(ids).not.toContain(group);
        expect(command).toContain('coverage combine');
      }
    }
  });

  it('keeps the shared export as the single source for the combined report', () => {
    expect(LANES_COVERAGE_FLOORS).toHaveLength(26);
    for (const { include, floor } of LANES_COVERAGE_FLOORS) {
      expect(LANES_COVERAGE_COMMAND).toContain(
        `--include="${include}" --fail-under=${floor}`
      );
    }
    expect(LANES_COVERAGE_COMMAND.match(/--fail-under=/g)?.length).toBe(26);
  });

  it('runs no leg command and reports a clean skip on a web-only head', async () => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request');
    vi.stubEnv('CI_PRODUCT_LANES', 'web');
    vi.stubEnv('CI_FAST_SKIP_STRUCTURAL', 'false');
    vi.stubEnv('CI_FAST_STRUCTURAL_LANES', 'only:a');
    const started = [];
    const result = await runStructural({
      changedFileList: ['apps/web/components/features/profile/Foo.tsx'],
      execute: command => {
        started.push(command);
        return { code: 0, output: '' };
      },
    });
    expect(started).toEqual([]);
    expect(result.skipped).toBe(true);
  });

  it('runs the leg command for operations and mixed heads', async () => {
    for (const productLanes of ['operations', 'web,operations']) {
      vi.stubEnv('GITHUB_EVENT_NAME', 'pull_request');
      vi.stubEnv('CI_PRODUCT_LANES', productLanes);
      vi.stubEnv('CI_FAST_SKIP_STRUCTURAL', 'false');
      vi.stubEnv('CI_FAST_STRUCTURAL_LANES', 'only:c');
      const started = [];
      const result = await runStructural({
        changedFileList: ['apps/web/components/features/profile/Foo.tsx'],
        execute: command => {
          started.push(command);
          return { code: 0, output: '' };
        },
      });
      expect(started).toEqual([LANES_COVERAGE_GROUP_COMMANDS.c]);
      expect(result.skipped).not.toBe(true);
      vi.unstubAllEnvs();
    }
  });

  it('skips cleanly on a no-op head and runs on manual dispatch', async () => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'merge_group');
    vi.stubEnv('CI_PRODUCT_LANES', 'none');
    vi.stubEnv('CI_FAST_SKIP_STRUCTURAL', 'false');
    vi.stubEnv('CI_FAST_STRUCTURAL_LANES', 'only:a');
    const started = [];
    const skipped = await runStructural({
      changedFileList: [],
      execute: command => {
        started.push(command);
        return { code: 0, output: '' };
      },
    });
    expect(started).toEqual([]);
    expect(skipped.skipped).toBe(true);
    vi.unstubAllEnvs();

    vi.stubEnv('GITHUB_EVENT_NAME', 'workflow_dispatch');
    // Pin the lanes family too: the structural runner legitimately executes
    // this suite with the host's CI_PRODUCT_LANES (a web-only merge-group
    // entry carries 'web'), which drops the operations-owned lanes coverage
    // slot and would leave the leg swap nothing to swap (JOV-10063: every
    // web-lane merge_group entry failed here while main's own push stayed
    // green). Same pin every sibling test in this file uses.
    vi.stubEnv('CI_PRODUCT_LANES', 'operations');
    vi.stubEnv('CI_FAST_SKIP_STRUCTURAL', 'false');
    vi.stubEnv('CI_FAST_STRUCTURAL_LANES', 'only:a');
    const dispatched = [];
    await runStructural({
      execute: command => {
        dispatched.push(command);
        return { code: 0, output: '' };
      },
    });
    expect(dispatched).toEqual([LANES_COVERAGE_GROUP_COMMANDS.a]);
  });

  it('gates evidence on the runner receipt, never a recomputed selection', () => {
    expect(
      lanesReceiptRanSuite({
        lanes: [{ id: 'structural', status: 'success' }],
      })
    ).toBe(true);
    expect(
      lanesReceiptRanSuite({
        lanes: [{ id: 'structural', status: 'skipped' }],
      })
    ).toBe(false);
    expect(() =>
      lanesReceiptRanSuite({
        lanes: [{ id: 'structural', status: 'failure' }],
      })
    ).toThrow(/reported failure/);
    expect(() => lanesReceiptRanSuite({ lanes: [] })).toThrow(
      /missing the structural lane/
    );
  });
});
