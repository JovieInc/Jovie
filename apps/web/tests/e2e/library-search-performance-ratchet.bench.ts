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
import { expect, test } from '@playwright/test';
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

type Cell =
  `${(typeof ROWS)[number]}-${(typeof WIDTHS)[number]}-${(typeof CACHES)[number]}`;
type Ceilings = Record<(typeof METRICS)[number], number>;
type Machines = Partial<Record<string, Record<Cell, Ceilings>>>;
type Sample = Awaited<ReturnType<typeof sampleLibrarySearch>>;

const machines: Machines = baseline.machines;
const requiredCells = ROWS.flatMap(rows =>
  WIDTHS.flatMap(width =>
    CACHES.map(cache => `${rows}-${width}-${cache}` as const)
  )
);
const fullMatrix = process.env.LIBRARY_SEARCH_PERFORMANCE_MATRIX === '1';
const cells = ROWS.flatMap(rows =>
  WIDTHS.filter(width => fullMatrix || width === 1440).map(width => ({
    rows,
    width,
  }))
);

function command(file: string, ...args: string[]) {
  return execFileSync(file, args, { encoding: 'utf8', timeout: 30_000 }).trim();
}

function validateShrinkOnlyManifest() {
  expect(baseline.schemaVersion).toBe(1);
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
  for (const runner of Object.keys(previousMachines)) {
    expect(
      machines[runner],
      `Cannot delete registered runner ${runner}`
    ).toBeDefined();
  }
  for (const metric of METRICS) {
    const ceiling = baseline.provisionalCeilings[metric];
    expect(Number.isFinite(ceiling) && ceiling >= 0, metric).toBe(true);
    if (previous)
      expect(
        ceiling,
        `${metric} provisional ceiling cannot grow`
      ).toBeLessThanOrEqual(previous.provisionalCeilings[metric]);
  }
  for (const [runner, budget] of Object.entries(machines)) {
    if (!budget) throw new Error(`Missing budget for ${runner}`);
    expect(Object.keys(budget).sort(), `${runner} cells`).toEqual(
      [...requiredCells].sort()
    );
    for (const cell of requiredCells) {
      for (const metric of METRICS) {
        const value = budget[cell][metric];
        expect(
          Number.isFinite(value) && value >= 0,
          `${runner} ${cell} ${metric}`
        ).toBe(true);
        expect(
          value,
          `${runner} ${cell} ${metric} cannot grow`
        ).toBeLessThanOrEqual(
          previousMachines[runner]?.[cell]?.[metric] ??
            baseline.provisionalCeilings[metric]
        );
      }
    }
  }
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

test.describe('Library search performance ratchet', () => {
  test('budget manifest is shrink-only', () => {
    validateShrinkOnlyManifest();
  });

  for (const { rows, width } of cells) {
    test(`${rows} rows at ${width}px (cold + warm)`, async ({
      browser,
      playwright,
    }, info) => {
      validateShrinkOnlyManifest();
      expect(
        info.config.workers,
        'Library performance requires an exclusive Playwright worker'
      ).toBe(1);
      const key = runnerKey(browser.version());
      const budgets = machines[key];
      const measureOnly =
        process.env.LIBRARY_SEARCH_PERFORMANCE_MEASURE_ONLY === '1';
      expect(
        measureOnly ? !budgets : Boolean(budgets),
        measureOnly
          ? `Measure-only mode cannot bypass registered budgets for ${key}`
          : `No Library search budgets registered for ${key}; use LIBRARY_SEARCH_PERFORMANCE_MEASURE_ONLY=1 to collect a measurement without a budget verdict`
      ).toBe(true);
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
        const metrics = METRICS.map(metric => ({
          metric,
          p50: percentile(
            trials[cache].map(trial => trial[metric]),
            50
          ),
          p95: percentile(
            trials[cache].map(trial => trial[metric]),
            95
          ),
          ceiling: budgets?.[cell][metric] ?? null,
        }));
        return { cell, metrics };
      });
      const receipt = {
        key,
        budgetStatus: measureOnly ? 'unenrolled' : 'enforced',
        head: expectedWorktree.head,
        warmups: WARMUPS,
        samples: SAMPLES,
        summary,
        trials,
      };
      const receiptPath = info.outputPath(
        'library-search-performance-receipt.json'
      );
      await writeFile(receiptPath, JSON.stringify(receipt, null, 2));
      await info.attach('library-search-performance-receipt', {
        path: receiptPath,
        contentType: 'application/json',
      });
      console.log(
        JSON.stringify({ key, budgetStatus: receipt.budgetStatus, summary })
      );
      for (const { cell, metrics } of summary) {
        for (const { metric, p95, ceiling } of metrics) {
          if (p95 === null)
            throw new Error(`${cell} ${metric} has no scored p95`);
          if (ceiling !== null) {
            expect
              .soft(p95, `${cell} ${metric} p95 ceiling`)
              .toBeLessThanOrEqual(ceiling);
          }
        }
      }
    });
  }
});
