import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  BASELINE_PATH,
  BASELINE_SCHEMA,
  computedWrites,
  loadRules,
  main,
  parseBaseline,
  REGISTRY_PATH,
  scannable,
  scanText,
  serializeBaseline,
  slack,
  tighten,
  violations,
} from '../../metric-owners-guard.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const FIXTURES = 'scripts/lib/__tests__/fixtures/metric-owners';
const readRepo = path => readFileSync(`${ROOT}${path}`, 'utf8');
const rules = loadRules(JSON.parse(readRepo(REGISTRY_PATH)));

/** main() with captured output; `files`/`read` override the tracked tree. */
function run(argv, io = {}) {
  const out = [];
  const err = [];
  const writes = [];
  const code = main(argv, {
    root: ROOT,
    log: line => out.push(line),
    error: line => err.push(line),
    write: (path, text) => writes.push({ path, text }),
    ...io,
  });
  return { code, out: out.join('\n'), err: err.join('\n'), writes };
}

describe('metric-owners-guard', () => {
  it('skips a checkout that has not adopted the registry', () => {
    const { code, out } = run([], {
      root: '/nonexistent-metric-owners-root',
      files: [],
    });
    expect(code).toBe(0);
    expect(out).toContain('not adopted on this checkout; skipped');
  });

  it('passes the current tree against the checked-in baseline', () => {
    const { code, err } = run([]);
    expect(err).toBe('');
    expect(code).toBe(0);
  });

  it('fails a second activation computation outside the owner', () => {
    const fixture = readRepo(`${FIXTURES}/second-activation.ts.txt`);
    const extra = 'apps/web/lib/growth/activation-copy.ts';
    const { code, err } = run([], {
      files: [extra],
      read: file => (file === extra ? fixture : null),
      baselinePath: BASELINE_PATH,
    });
    expect(code).toBe(1);
    expect(err).toContain(`${extra} metric:activated_creators: 1 found`);
    expect(err).toContain(
      'apps/web/lib/activation/admitted-activation.ts#activatedUserSql'
    );
  });

  it('rejects a baseline increase that would allow a second activation computation', () => {
    const root = mkdtempSync(join(tmpdir(), 'metric-owners-ratchet-'));
    const git = args => execFileSync('git', args, { cwd: root });
    const write = (rel, content) => {
      const path = join(root, rel);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    };
    try {
      const owner = 'owner.mjs';
      const activation = rules.registry.metrics.find(
        metric => metric.id === 'activated_creators'
      );
      write(owner, '');
      write(
        REGISTRY_PATH,
        JSON.stringify({
          schema: rules.registry.schema,
          percentile: { ...rules.registry.percentile, owner },
          metrics: [{ ...activation, owner }],
        })
      );
      const extra = 'activation-copy.ts';
      const old = 'existing-copy.ts';
      const rule = 'metric:activated_creators';
      write(BASELINE_PATH, serializeBaseline({ [old]: { [rule]: 2 } }));
      git(['init', '--quiet']);
      git(['add', BASELINE_PATH, REGISTRY_PATH]);
      git([
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '--quiet',
        '-m',
        'Base baseline',
      ]);

      const fixture = readRepo(`${FIXTURES}/second-activation.ts.txt`);
      write(BASELINE_PATH, serializeBaseline({ [extra]: { [rule]: 1 } }));
      const io = { root, files: [extra], read: () => fixture };
      expect(run([], io).code).toBe(0);
      const blocked = run(['--base-ref', 'HEAD'], io);
      expect(blocked.code).toBe(1);
      expect(blocked.err).toContain(`${extra} ${rule}: 1 found, 0 allowed`);

      write(BASELINE_PATH, serializeBaseline({ [old]: { [rule]: 1 } }));
      expect(run(['--base-ref', 'HEAD'], { ...io, files: [old] }).code).toBe(0);
      expect(run(['--base-ref', 'missing-base'], io).code).toBe(2);
      rmSync(join(root, REGISTRY_PATH));
      const removed = run(['--base-ref', 'HEAD'], io);
      expect(removed.code).toBe(2);
      expect(removed.err).toContain('but missing from this checkout');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('lets the owner compute it and a consumer read the served value', () => {
    const owner = 'apps/web/lib/activation/admitted-activation.ts';
    expect(scanText(owner, readRepo(owner), rules)).toEqual({});
    expect(
      scanText(
        'apps/web/lib/ovie/home/new-tile.ts',
        readRepo(`${FIXTURES}/read-only-consumer.ts.txt`),
        rules
      )
    ).toEqual({});
  });

  it('flags computed output writes, copied constants and new percentile helpers', () => {
    const hits = scanText(
      'apps/web/lib/example/numbers.ts',
      [
        'const BASELINE_BURN_USD = 5_000;',
        'const out = { runwayMonths: balance / burn, stepsTotal: steps.length };',
        'export function percentile(values: number[], p: number) { return 0; }',
        'type T = { runwayMonths: number | null };',
      ].join('\n'),
      rules
    );
    expect(hits).toEqual({
      'constant:baseline-burn-usd': 1,
      'metric:company_runway': 1,
      'metric:golden_path_progress': 1,
      'percentile-helper': 1,
    });
    expect(
      scanText(
        'scripts/lanes/new_lane.py',
        'def pct(values, q):\n    return values[0]\n',
        rules
      )
    ).toEqual({ 'percentile-helper': 1 });
    expect(
      scanText(
        'scripts/lib/stats.mjs',
        readRepo('scripts/lib/stats.mjs'),
        rules
      )
    ).toEqual({});
  });

  it('reads a plain property as a read, not a recomputation', () => {
    const writer = rules.metrics.find(m => m.id === 'company_runway').writer;
    expect(
      computedWrites(writer, 'x = { runwayMonths: o.runwayMonths, };')
    ).toBe(0);
    expect(computedWrites(writer, "label: 'a / b', runwayMonths: null")).toBe(
      0
    );
    expect(computedWrites(writer, 'm["runwayMonths"] = round(b / n, 1)')).toBe(
      1
    );
  });

  it('fails a count above the baseline and reports when it can shrink', () => {
    const baseline = { 'a.ts': { 'percentile-helper': 2, 'metric:pr_age': 1 } };
    expect(
      violations({ 'a.ts': { 'percentile-helper': 3 } }, baseline)
    ).toEqual([
      { file: 'a.ts', rule: 'percentile-helper', found: 3, allowed: 2 },
    ]);
    expect(
      violations({ 'b.ts': { 'metric:pr_age': 1 } }, baseline)
    ).toHaveLength(1);
    expect(
      violations({ 'a.ts': { 'percentile-helper': 1 } }, baseline)
    ).toEqual([]);
    expect(
      slack({ 'a.ts': { 'percentile-helper': 1 } }, baseline)
    ).toHaveLength(2);
    expect(
      tighten(
        { 'a.ts': { 'percentile-helper': 1 }, 'new.ts': { x: 9 } },
        baseline
      )
    ).toEqual({ 'a.ts': { 'percentile-helper': 1 } });
  });

  it('refuses to grow the baseline on --write-baseline even when a reset is requested', () => {
    const file = 'apps/web/lib/example/stats.ts';
    const twoHelpers =
      'function percentile(values, p) {}\nfunction quantile(values, q) {}\n';
    const io = {
      files: [file],
      read: () => twoHelpers,
      baselinePath: `${FIXTURES}/allowed-counts.json`,
    };
    const refused = run(['--write-baseline'], io);
    expect(refused.code).toBe(1);
    expect(refused.err).toContain('refusing to grow');
    expect(refused.writes).toEqual([]);

    const grown = run(['--write-baseline', '--allow-grow'], io);
    expect(grown.code).toBe(1);
    expect(grown.writes).toEqual([]);

    const shrunk = run(['--write-baseline'], { ...io, read: () => '' });
    expect(shrunk.code).toBe(0);
    expect(JSON.parse(shrunk.writes[0].text)).toEqual({
      schema: BASELINE_SCHEMA,
      entries: {},
    });
    const check = run([], { ...io, read: () => '' });
    expect(check.code).toBe(0);
    expect(check.out).toContain('baseline can shrink by 1 entry');
  });

  it('exits 2 on a malformed registry or baseline', () => {
    expect(run(['--registry', `${FIXTURES}/bad-registry.json`]).code).toBe(2);
    expect(() =>
      parseBaseline({ schema: BASELINE_SCHEMA, entries: { a: { r: 0 } } })
    ).toThrow();
    expect(
      run([], { baselinePath: `${FIXTURES}/bad-registry.json`, files: [] }).code
    ).toBe(2);
  });

  it('skips tests, fixtures, generated code, docs and canon', () => {
    expect(scannable('scripts/lib/__tests__/x.test.mjs')).toBe(false);
    expect(scannable(`${FIXTURES}/second-activation.ts.txt`)).toBe(false);
    expect(scannable('apps/web/tests/unit/a.ts')).toBe(false);
    expect(scannable('apps/web/lib/a.gen.ts')).toBe(false);
    expect(scannable('canon/metrics.json')).toBe(false);
    expect(scannable('scripts/lanes/tests/test_x.py')).toBe(false);
    expect(scannable('scripts/lanes/deploy_lag.py')).toBe(true);
    expect(scannable('apps/web/lib/hud/metrics.ts')).toBe(true);
  });

  it('keeps the checked-in baseline well formed and sorted', () => {
    const raw = JSON.parse(readRepo(BASELINE_PATH));
    const entries = parseBaseline(raw);
    expect(Object.keys(entries)).toEqual(Object.keys(entries).sort());
  });
});

describe('creator screen ownership', () => {
  it.each([
    [
      "import { writeDailyProfileViews as write } from './writer'",
      'counter:profile-view',
    ],
    ['db.insert(dailyProfileViews).values(row)', 'counter:daily'],
    ['db.insert(clickEvents).values(row)', 'counter:clicks'],
    ['visits: member.visits + 1', 'counter:visits'],
    [
      '<Badge count={stats?.activeTodoCount ?? 0} />',
      'display:activeTodoCount',
    ],
    ['const paid = data?.isPro || false', 'display:isPro'],
    ['const items = data?.tasks ?? []', 'display:tasks'],
    ['const plan = data ? data.plan : "free"', 'display:plan'],
  ])('rejects %s', (code, rule) => {
    const file = 'apps/web/components/Example.tsx';
    const result = run([], { files: [file], read: () => code });
    expect(result.code).toBe(1);
    expect(result.err).toContain(file + ' ' + rule);
  });
  it('allows a measured zero, the registered owner and ordinary reads', () => {
    expect(
      scanText(
        'apps/web/app/api/audience/visit/route.ts',
        'await writeDailyProfileViews(tx);',
        rules
      )
    ).toEqual({});
    expect(
      scanText(
        'apps/web/components/Example.tsx',
        'return count === 0 ? empty : count',
        rules
      )
    ).toEqual({});
  });
});

import {
  displayReading,
  measuredValue,
  SCREEN_PAIRS,
  screenPair,
} from '../../../apps/web/lib/analytics/invariants.ts';

const screens = /** @type {Array<keyof typeof SCREEN_PAIRS>} */ (
  Object.keys(SCREEN_PAIRS)
);
describe.each(screens)('%s display pair', name => {
  it.each(['loading', 'zero', 'partial', 'one', 'many'])(
    'preserves %s independently of the peer',
    state => {
      const n = state === 'zero' ? 0 : state === 'many' ? 7 : 1;
      const value = displayReading(n, state === 'loading', state === 'partial');
      const peer = displayReading(n + 1, false);
      const readings = {
        visits: value,
        latestActions: peer,
        streamingClicks: peer,
        profile_views: value,
        unique_users: peer,
        total_clicks: value,
        listen_clicks: peer,
        tip_link_visits: peer,
        activeTodoCount: value,
        waitingTaskCount: peer,
        pendingCount: value,
        totalClicks: value,
        last7DaysClicks: peer,
        plan: displayReading(
          n ? 'trial' : 'free',
          state === 'loading',
          state === 'partial'
        ),
        isPro: displayReading(false, false),
        used: value,
        limit: peer,
      };
      const [left, right] = SCREEN_PAIRS[name];
      const [first, second] = screenPair(name, readings);
      expect(first).toEqual(readings[left]);
      expect(second).toEqual(readings[right]);
      expect(first.state).toBe(
        ['loading', 'partial'].includes(state) ? state : 'measured'
      );
      expect(measuredValue(value)).toBe(
        ['loading', 'partial'].includes(state) ? undefined : n
      );
      expect(measuredValue(readings.isPro)).toBe(false);
      expect(
        screenPair(name, {
          ...readings,
          [right]: displayReading(undefined, false),
        })[1].state
      ).toBe('unreported');
    }
  );
});
