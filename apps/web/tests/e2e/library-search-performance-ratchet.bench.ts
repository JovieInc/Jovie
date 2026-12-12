import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import {
  arch,
  availableParallelism,
  cpus,
  platform,
  release,
  totalmem,
} from 'node:os';
import { resolve } from 'node:path';
import {
  expect,
  type PlaywrightWorkerArgs,
  type TestInfo,
  test,
} from '@playwright/test';
import { assertWorktreeIdentity } from '@/lib/observability/worktree-identity.mjs';
import { percentile } from '@/scripts/performance-interaction-report';
import { collectWorktreeIdentity } from '@/scripts/worktree-identity.mjs';
import baseline from './fixtures/library-search-performance.baseline.json';
import {
  openLibrarySearch,
  sampleLibrarySearch,
} from './utils/library-search-performance-probe';

const WARMUPS = 2;
const SAMPLES = 15;
const ROWS = [100, 1000] as const;
const WIDTHS = [390, 1440, 2560] as const;
const CACHES = ['cold', 'warm'] as const;
const METRICS = [
  'usableRowsMs',
  'inputPaintMs',
  'scrollFrameMs',
  'cls',
] as const;

type Pair = `${(typeof ROWS)[number]}-${(typeof WIDTHS)[number]}`;
type Cell = `${Pair}-${(typeof CACHES)[number]}`;
type Metric = (typeof METRICS)[number];
type EnforcedMetric = Exclude<Metric, keyof typeof baseline.advisoryMetrics>;
type Ceilings = Record<EnforcedMetric, number>;
type Budget = Partial<Record<Cell, Ceilings>>;
type Machines = Partial<Record<string, Budget>>;
type Sample = Awaited<ReturnType<typeof sampleLibrarySearch>>;

function isEnforcedMetric(metric: Metric): metric is EnforcedMetric {
  return !Object.hasOwn(baseline.advisoryMetrics, metric);
}

const enforcedMetrics = METRICS.filter(isEnforcedMetric);
const machines: Machines = baseline.machines;
const provisionalCeilings: Partial<Record<string, Ceilings>> =
  baseline.provisionalCeilings;
const defaultPairs: Partial<Record<string, string[]>> = baseline.defaultPairs;
const fullMatrix = process.env.LIBRARY_SEARCH_PERFORMANCE_MATRIX === '1';
const pairs = ROWS.flatMap(rows =>
  WIDTHS.map(width => ({
    id: `${rows}-${width}` as const,
    rows,
    width,
  }))
);

function command(file: string, ...args: string[]) {
  return execFileSync(file, args, { encoding: 'utf8', timeout: 30_000 }).trim();
}

function validateShrinkOnlyManifest() {
  expect(baseline.schemaVersion).toBe(3);
  expect(Object.keys(baseline.advisoryMetrics).sort()).toEqual(
    METRICS.filter(metric => !isEnforcedMetric(metric)).sort()
  );
  const manifestPath =
    'apps/web/tests/e2e/fixtures/library-search-performance.baseline.json';
  const mergeBase = command('git', 'merge-base', 'HEAD', 'origin/main');
  const baseHasManifest = command(
    'git',
    'ls-tree',
    mergeBase,
    '--',
    manifestPath
  );
  const previous = baseHasManifest
    ? (JSON.parse(
        command('git', 'show', `${mergeBase}:${manifestPath}`)
      ) as typeof baseline)
    : null;
  const previousMachines: Machines = previous?.machines ?? {};
  const previousCaps: typeof provisionalCeilings =
    previous?.provisionalCeilings ?? {};
  const previousDefaults: typeof defaultPairs = previous?.defaultPairs ?? {};
  const runners = Object.keys(machines).sort();
  expect(runners.length).toBeGreaterThan(0);
  expect(Object.keys(provisionalCeilings).sort()).toEqual(runners);
  expect(Object.keys(defaultPairs).sort()).toEqual(runners);
  for (const runner of Object.keys(previousMachines)) {
    expect(
      machines[runner],
      `Cannot delete registered runner ${runner}`
    ).toBeDefined();
  }
  for (const runner of runners) {
    const budget = machines[runner];
    const caps = provisionalCeilings[runner];
    const defaults = defaultPairs[runner];
    if (!budget || !caps || !defaults)
      throw new Error(`Incomplete registration for ${runner}`);
    const oldBudget = previousMachines[runner];
    const oldCaps = previousCaps[runner];
    expect(defaults.length, `${runner} default pairs`).toBeGreaterThan(0);
    expect(new Set(defaults).size, `${runner} duplicate pairs`).toBe(
      defaults.length
    );
    expect(defaults, `${runner} cannot drop a default pair`).toEqual(
      expect.arrayContaining(previousDefaults[runner] ?? [])
    );
    const registered = pairs.filter(({ id }) =>
      CACHES.some(cache => budget[`${id}-${cache}`] !== undefined)
    );
    const registeredCells = registered.flatMap(({ id }) =>
      CACHES.map(cache => `${id}-${cache}` as const)
    );
    expect(
      Object.keys(budget).sort(),
      `${runner} complete cache pairs`
    ).toEqual(registeredCells.sort());
    expect(registered.map(({ id }) => id)).toEqual(
      expect.arrayContaining(defaults)
    );
    expect(registeredCells, `${runner} cannot drop a registered cell`).toEqual(
      expect.arrayContaining(Object.keys(oldBudget ?? {}))
    );
    expect(Object.keys(caps).sort()).toEqual([...enforcedMetrics].sort());
    if (oldCaps)
      expect(
        enforcedMetrics,
        `${runner} cannot drop an enforced metric`
      ).toEqual(expect.arrayContaining(Object.keys(oldCaps)));
    for (const metric of enforcedMetrics) {
      const cap = caps[metric];
      expect(Number.isFinite(cap) && cap >= 0, `${runner} ${metric}`).toBe(
        true
      );
      if (oldCaps)
        expect(
          cap,
          `${runner} ${metric} provisional ceiling cannot grow`
        ).toBeLessThanOrEqual(oldCaps[metric]);
    }
    for (const cell of registeredCells) {
      const limits = budget[cell];
      if (!limits) throw new Error(`Missing budget for ${runner} ${cell}`);
      expect(Object.keys(limits).sort()).toEqual([...enforcedMetrics].sort());
      for (const metric of enforcedMetrics) {
        const value = limits[metric];
        expect(
          Number.isFinite(value) && value >= 0,
          `${runner} ${cell} ${metric}`
        ).toBe(true);
        expect(
          value,
          `${runner} ${cell} ${metric} cannot grow`
        ).toBeLessThanOrEqual(
          Math.min(caps[metric], oldBudget?.[cell]?.[metric] ?? Infinity)
        );
      }
    }
  }
}

function summarizeMetrics(
  trials: readonly Pick<Sample, Metric>[],
  ceilings?: Ceilings
) {
  return METRICS.map(metric => {
    const values = trials.map(trial => trial[metric]);
    return {
      metric,
      min: Math.min(...values),
      p50: percentile(values, 50),
      p95: percentile(values, 95),
      max: Math.max(...values),
      ceiling: isEnforcedMetric(metric) ? (ceilings?.[metric] ?? null) : null,
    };
  });
}

function runnerKey(chromiumVersion: string) {
  const system = platform();
  const memory = totalmem() / 2 ** 30;
  const model =
    system === 'darwin'
      ? command('sysctl', '-n', 'hw.model')
      : (cpus()[0]
          ?.model.trim()
          .replaceAll(/[^a-z0-9.-]+/gi, '-') ?? 'unknown');
  const runtime =
    system === 'darwin'
      ? `macos-${command('sw_vers', '-productVersion')}`
      : `${system}-${release()}`;
  return [
    `${system}-${arch()}-${model}-${availableParallelism()}cpu-${Math.round(memory * 100) / 100}gib`,
    runtime,
    `next-${require('next/package.json').version}-turbopack-dev`,
    `chromium-${chromiumVersion}`,
    `playwright-${require('@playwright/test/package.json').version}`,
  ].join('/');
}

function fixtureOrigin() {
  const url = new URL(
    process.env.LIBRARY_SEARCH_BASE_URL ?? 'http://localhost:3119'
  );
  if (
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    !url.port
  ) {
    throw new Error(
      'LIBRARY_SEARCH_BASE_URL must be a dedicated loopback HTTP origin with a port'
    );
  }
  return url.origin;
}

function seedFixture(rows: number) {
  const socket = process.env.LIBRARY_SEARCH_PG_SOCKET;
  const port = process.env.LIBRARY_SEARCH_PG_PORT;
  if (!socket?.startsWith('/') || !port || !/^\d+$/.test(port)) {
    throw new Error(
      'Set LIBRARY_SEARCH_PG_SOCKET and LIBRARY_SEARCH_PG_PORT for the disposable database'
    );
  }
  command(
    'psql',
    '-X',
    '--no-password',
    '--host',
    socket,
    '--port',
    port,
    '--dbname',
    'library_search_ratchet',
    '--set',
    'ON_ERROR_STOP=1',
    '--set',
    `row_count=${rows}`,
    '--file',
    resolve('tests/e2e/fixtures/library-search-performance.sql')
  );
}

async function measurePair(
  { rows, width }: (typeof pairs)[number],
  { browser, playwright }: Pick<PlaywrightWorkerArgs, 'browser' | 'playwright'>,
  info: TestInfo,
  key: string,
  budgets?: Budget
) {
  expect(
    info.config.workers,
    'Library performance requires an exclusive worker'
  ).toBe(1);
  const origin = fixtureOrigin();
  const expectedWorktree = collectWorktreeIdentity(
    process.cwd(),
    new URL(origin).port
  );
  const bootstrap = await playwright.request.newContext({
    baseURL: origin,
    timeout: 90_000,
  });
  let storageState: Awaited<ReturnType<typeof bootstrap.storageState>>;
  try {
    const build = await bootstrap.get('/api/health/build-info', {
      maxRedirects: 0,
    });
    expect(build.ok(), 'Local dev server build identity').toBe(true);
    const { worktree } = await build.json();
    assertWorktreeIdentity(expectedWorktree, worktree);
    const session = await bootstrap.post('/api/dev/test-auth/session', {
      data: { persona: 'creator-ready' },
      maxRedirects: 0,
    });
    expect(
      session.ok(),
      `Synthetic test auth returned ${session.status()}`
    ).toBe(true);
    storageState = await bootstrap.storageState();
  } finally {
    await bootstrap.dispose();
  }
  seedFixture(rows);

  const trials: Record<(typeof CACHES)[number], Sample[]> = {
    cold: [],
    warm: [],
  };
  for (let index = -WARMUPS; index < SAMPLES; index++) {
    await test.step(
      index < 0 ? `warmup ${index + WARMUPS + 1}` : `trial ${index + 1}`,
      async () => {
        const context = await browser.newContext({
          storageState,
          viewport: { width, height: 900 },
          deviceScaleFactor: 1,
          colorScheme: 'dark',
        });
        try {
          const page = await context.newPage();
          await page.addInitScript(() => {
            localStorage.setItem('jovie-theme', 'dark');
          });
          const network = await openLibrarySearch(page, origin);
          const cold = await sampleLibrarySearch(page, network, rows);
          const warm = await sampleLibrarySearch(page, network, rows);
          if (index >= 0) {
            trials.cold.push(cold);
            trials.warm.push(warm);
          }
        } finally {
          await context.close();
        }
      }
    );
  }

  const summary = CACHES.map(cache => {
    expect(trials[cache]).toHaveLength(SAMPLES);
    const cell = `${rows}-${width}-${cache}` as const;
    return { cell, metrics: summarizeMetrics(trials[cache], budgets?.[cell]) };
  });
  const receipt = {
    key,
    budgetStatus: budgets ? 'enforced' : 'advisory',
    head: expectedWorktree.head,
    warmups: WARMUPS,
    samples: SAMPLES,
    summary,
    trials,
  };
  const receiptPath = info.outputPath(
    `${rows}-${width}-library-search-performance-receipt.json`
  );
  await writeFile(receiptPath, JSON.stringify(receipt, null, 2));
  await info.attach(`${rows}-${width}-library-search-performance-receipt`, {
    path: receiptPath,
    contentType: 'application/json',
  });
  console.log(
    JSON.stringify({ key, budgetStatus: receipt.budgetStatus, summary })
  );
  for (const { cell, metrics } of summary) {
    for (const { metric, p95, ceiling } of metrics) {
      if (p95 === null) throw new Error(`${cell} ${metric} has no scored p95`);
      if (ceiling !== null) {
        expect
          .soft(p95, `${cell} ${metric} p95 ceiling`)
          .toBeLessThanOrEqual(ceiling);
      }
    }
  }
}

test.describe('Library search performance ratchet', () => {
  test.beforeAll(() => {
    if (process.env.LIBRARY_SEARCH_PERFORMANCE !== '1') {
      throw new Error(
        'Set LIBRARY_SEARCH_PERFORMANCE=1 to run the Library ratchet'
      );
    }
  });

  test('budget manifest is shrink-only', () => {
    validateShrinkOnlyManifest();
  });

  test('budget receipt reports advisory input paint without a ceiling', () => {
    const ceilings = { usableRowsMs: 950, scrollFrameMs: 270, cls: 0.102 };
    const trial = {
      usableRowsMs: 700,
      inputPaintMs: 60,
      scrollFrameMs: 180,
      cls: 0.1,
    };
    const metrics = summarizeMetrics(
      [trial, { ...trial, inputPaintMs: 90 }],
      ceilings
    );
    expect(metrics.find(({ metric }) => metric === 'inputPaintMs')).toEqual({
      metric: 'inputPaintMs',
      min: 60,
      p50: 60,
      p95: 90,
      max: 90,
      ceiling: null,
    });
    expect(
      metrics
        .filter(({ ceiling }) => ceiling !== null)
        .map(({ metric }) => metric)
    ).toEqual(['usableRowsMs', 'scrollFrameMs', 'cls']);
    expect(
      summarizeMetrics([trial]).every(({ ceiling }) => ceiling === null)
    ).toBe(true);
  });

  if (fullMatrix) {
    for (const pair of pairs) {
      test(`${pair.rows} rows at ${pair.width}px (cold + warm, advisory)`, async ({
        browser,
        playwright,
      }, info) => {
        validateShrinkOnlyManifest();
        await measurePair(
          pair,
          { browser, playwright },
          info,
          runnerKey(browser.version())
        );
      });
    }
  } else {
    test('enforce enrolled default pairs (cold + warm)', async ({
      browser,
      playwright,
    }, info) => {
      validateShrinkOnlyManifest();
      const key = runnerKey(browser.version());
      const budgets = machines[key];
      const defaults = defaultPairs[key];
      if (!budgets || !defaults) {
        throw new Error(
          `No Library search budgets registered for ${key}; use LIBRARY_SEARCH_PERFORMANCE_MATRIX=1 for advisory measurement`
        );
      }
      const selected = pairs.filter(({ id }) => defaults.includes(id));
      const pairTimeout = info.timeout;
      test.setTimeout(pairTimeout * selected.length);
      for (const pair of selected) {
        await test.step(
          `${pair.rows} rows at ${pair.width}px (cold + warm)`,
          () => measurePair(pair, { browser, playwright }, info, key, budgets),
          { timeout: pairTimeout }
        );
      }
    });
  }
});
