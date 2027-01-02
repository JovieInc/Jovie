import { readFileSync } from 'node:fs';
import { MOBILE_THROTTLE, VIEWPORTS } from '../funnel-judge/steps.mjs';
import { syntheticBrowser } from '../lib/synthetic-browser.cjs';
import {
  argValue,
  baseVersion,
  guardRoutes,
  loadRoutes,
  ROUTES_FILE,
  type RouteMap,
} from './golden-path-routes.mts';

export const BASELINE_FILE = 'docs/metrics/golden-path-vitals.json';
const METRICS = ['lcp', 'inp'] as const;
/** Input waits until LCP has had no new candidate for QUIET_MS and the network is idle. */
export const SETTLE = {
  quietMs: 5_000,
  networkQuietMs: 1_000,
  maxWaitMs: 45_000,
  pollMs: 250,
};
const INTERACTION_SETTLE_MS = 1_000;
export const REQUESTS =
  'same-origin GET and HEAD only; everything else aborted';

type Metric = (typeof METRICS)[number];
type Summary = { median: number; p75: number };
export type StepReading = Record<Metric, Summary> | { blocked: string };
export type Setup = {
  chromium: string;
  runs: number;
  handle: string;
  viewport: typeof VIEWPORTS.mobile;
  throttle: typeof MOBILE_THROTTLE;
  settle: Omit<typeof SETTLE, 'pollMs'>;
  requests: string;
};
export type Reading = { setup?: Setup; steps: Record<string, StepReading> };
export type Noise = { ratio: number; minMs: Record<Metric, number> };
export type Baseline = Reading & { noise: Noise } & Record<string, unknown>;
export type Sample = Record<Metric, number> | null;

export function labSetup(
  chromium: string,
  runs: number,
  handle: string
): Setup {
  const { pollMs: _poll, ...settle } = SETTLE;
  return {
    chromium,
    runs,
    handle,
    viewport: VIEWPORTS.mobile,
    throttle: MOBILE_THROTTLE,
    settle,
    requests: REQUESTS,
  };
}

/**
 * When input may start. LCP is final only once no candidate has appeared for
 * quietMs and the network has been idle for networkQuietMs; a run that never
 * gets there fails instead of measuring an unfinished page.
 */
export function settleVerdict(
  state: {
    elapsedMs: number;
    lastCandidateMs: number | null;
    inflight: number;
    lastNetworkMs: number;
  },
  settle = SETTLE
): 'ready' | 'wait' | 'timeout' {
  const quiet =
    state.lastCandidateMs !== null &&
    state.elapsedMs - state.lastCandidateMs >= settle.quietMs &&
    state.inflight === 0 &&
    state.elapsedMs - state.lastNetworkMs >= settle.networkQuietMs;
  if (quiet) return 'ready';
  return state.elapsedMs >= settle.maxWaitMs ? 'timeout' : 'wait';
}

/** Replays a page timeline (candidate times, ms after navigation) through settleVerdict. */
export function simulateSettle(
  candidates: { atMs: number; lcp: number }[],
  network: { startMs: number; endMs: number }[] = [],
  settle = SETTLE
) {
  for (let now = 0; ; now += settle.pollMs) {
    const seen = candidates.filter(candidate => candidate.atMs <= now);
    const verdict = settleVerdict(
      {
        elapsedMs: now,
        lastCandidateMs: seen.length ? seen[seen.length - 1].atMs : null,
        inflight: network.filter(r => r.startMs <= now && r.endMs > now).length,
        lastNetworkMs: Math.max(
          0,
          ...network
            .filter(r => r.startMs <= now)
            .map(r => Math.min(r.endMs, now))
        ),
      },
      settle
    );
    if (verdict === 'ready') {
      return { inputAtMs: now, lcp: seen[seen.length - 1].lcp };
    }
    if (verdict === 'timeout') return null;
  }
}

export function summarize(values: number[]): Summary {
  if (!values.length) throw new Error('No lab samples');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (q: number) => sorted[Math.ceil(q * sorted.length) - 1];
  return { median: Math.round(rank(0.5)), p75: Math.round(rank(0.75)) };
}

export function summarizeStep(samples: Sample[]): StepReading {
  const ok = samples.filter(
    (sample): sample is Record<Metric, number> => !!sample
  );
  if (ok.length !== samples.length || !ok.length) {
    return {
      blocked: `${samples.length - ok.length} of ${samples.length} lab runs produced no LCP`,
    };
  }
  return {
    lcp: summarize(ok.map(sample => sample.lcp)),
    inp: summarize(ok.map(sample => sample.inp)),
  };
}

const measured = (
  row: StepReading | undefined
): row is Record<Metric, Summary> => !!row && !('blocked' in row);

export function allowance(base: number, metric: Metric, noise: Noise) {
  return base + Math.max(noise.minMs[metric], Math.round(base * noise.ratio));
}

export function validate(next: Baseline, previous?: Baseline) {
  const setup = next.setup;
  if (
    !setup?.chromium ||
    !Number.isInteger(setup.runs) ||
    setup.runs < 1 ||
    !setup.handle ||
    !setup.viewport ||
    !setup.throttle ||
    !setup.settle ||
    !setup.requests
  ) {
    throw new Error('Vitals baseline needs its full lab setup');
  }
  const { ratio, minMs } = next.noise ?? ({} as Noise);
  const numbers = [ratio, minMs?.lcp, minMs?.inp];
  if (!numbers.every(value => Number.isFinite(value) && value >= 0)) {
    throw new Error('Vitals baseline needs a finite noise band');
  }
  for (const [step, row] of Object.entries(next.steps ?? {})) {
    if (measured(row)) {
      for (const metric of METRICS) {
        const { median, p75 } = row[metric] ?? ({} as Summary);
        if (
          !Number.isInteger(median) ||
          !Number.isInteger(p75) ||
          median < 0 ||
          p75 < median
        ) {
          throw new Error(`Invalid ${step} ${metric} baseline`);
        }
      }
    } else if (!row?.blocked) {
      throw new Error(`${step} needs a reading or a blocked reason`);
    }
  }
  if (!previous) return;
  if (
    ratio > previous.noise.ratio ||
    METRICS.some(metric => minMs[metric] > previous.noise.minMs[metric])
  ) {
    throw new Error('Vitals noise band cannot widen');
  }
  for (const [step, before] of Object.entries(previous.steps)) {
    const now = next.steps[step];
    if (!now) throw new Error(`Vitals baseline dropped ${step}`);
    if (!measured(before)) continue;
    if (!measured(now)) throw new Error(`${step} lost its measured baseline`);
    for (const metric of METRICS) {
      if (now[metric].p75 > before[metric].p75) {
        throw new Error(
          `Raised ${step} ${metric} p75: ${before[metric].p75} -> ${now[metric].p75}`
        );
      }
    }
  }
}

export function setupMismatch(reading: Reading, baseline: Baseline) {
  const keys = new Set([
    ...Object.keys(reading.setup ?? {}),
    ...Object.keys(baseline.setup ?? {}),
  ]);
  return [...keys]
    .filter(
      key =>
        JSON.stringify(reading.setup?.[key as keyof Setup]) !==
        JSON.stringify(baseline.setup?.[key as keyof Setup])
    )
    .sort();
}

export function evaluate(reading: Reading, baseline: Baseline) {
  validate(baseline);
  const mismatch = setupMismatch(reading, baseline);
  const setupRows = mismatch.length
    ? [
        {
          key: 'setup',
          metric: null,
          differs: mismatch,
          status: 'setup-mismatch',
        },
      ]
    : [];
  const rows = Object.entries(baseline.steps).flatMap(([step, base]) => {
    if (!measured(base)) {
      return [
        {
          key: step,
          metric: null,
          status: measured(reading.steps[step]) ? 'new' : 'blocked',
        },
      ];
    }
    const now = reading.steps[step];
    return METRICS.map(metric => {
      const ceiling = allowance(base[metric].p75, metric, baseline.noise);
      const p75 = measured(now) ? now[metric].p75 : null;
      return {
        key: step,
        metric,
        p75,
        baseline: base[metric].p75,
        ceiling,
        status:
          p75 === null ? 'incomplete' : p75 > ceiling ? 'regression' : 'pass',
      };
    });
  });
  return [...rows, ...setupRows];
}

export const failing = (rows: ReturnType<typeof evaluate>) =>
  rows.some(row =>
    ['regression', 'incomplete', 'setup-mismatch'].includes(row.status)
  );

const OBSERVE = () => {
  const state = { lcp: 0, inp: 0, candidates: 0 };
  (
    globalThis as unknown as { __goldenPathVitals: typeof state }
  ).__goldenPathVitals = state;
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      state.lcp = entry.startTime;
      state.candidates += 1;
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(list => {
    for (const entry of list.getEntries() as (PerformanceEntry & {
      interactionId?: number;
    })[]) {
      if (entry.interactionId) state.inp = Math.max(state.inp, entry.duration);
    }
  }).observe({
    type: 'event',
    durationThreshold: 16,
    buffered: true,
  } as PerformanceObserverInit);
};

type VitalsState = { lcp: number; inp: number; candidates: number };
const readState = (page: import('playwright').Page) =>
  page.evaluate(
    () =>
      (globalThis as unknown as { __goldenPathVitals: VitalsState })
        .__goldenPathVitals
  );

export async function measure(options: {
  origin: string;
  runs: number;
  handle: string;
  map: RouteMap;
}) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const origin = new URL(options.origin).origin;
  const steps: Reading['steps'] = {};
  try {
    for (const [step, routes] of Object.entries(options.map.steps)) {
      if (!routes.lab) {
        steps[step] = { blocked: routes.labBlocker ?? 'no lab path' };
        continue;
      }
      const url = new URL(
        routes.lab.path.replaceAll(
          '{handle}',
          encodeURIComponent(options.handle)
        ),
        origin
      );
      const samples: Sample[] = [];
      for (let run = 0; run < options.runs; run++) {
        const context = await browser.newContext(
          syntheticBrowser({
            ...VIEWPORTS.mobile,
            colorScheme: 'dark',
          })
        );
        try {
          await context.route('**/*', route => {
            const request = route.request();
            const local =
              new URL(request.url()).origin === origin &&
              ['GET', 'HEAD'].includes(request.method());
            return local ? route.continue() : route.abort('blockedbyclient');
          });
          const page = await context.newPage();
          let inflight = 0;
          let lastNetwork = Date.now();
          const settled = () => {
            inflight = Math.max(0, inflight - 1);
            lastNetwork = Date.now();
          };
          page.on('request', () => {
            inflight += 1;
            lastNetwork = Date.now();
          });
          page.on('requestfinished', settled);
          page.on('requestfailed', settled);
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: MOBILE_THROTTLE.latencyMs,
            downloadThroughput: MOBILE_THROTTLE.downloadBps,
            uploadThroughput: MOBILE_THROTTLE.uploadBps,
          });
          await cdp.send('Emulation.setCPUThrottlingRate', {
            rate: MOBILE_THROTTLE.cpuRate,
          });
          await page.addInitScript(OBSERVE);
          const started = Date.now();
          await page.goto(url.href, { waitUntil: 'load', timeout: 90_000 });
          let candidates = 0;
          let lastCandidate: number | null = null;
          let verdict: ReturnType<typeof settleVerdict> = 'wait';
          while (verdict === 'wait') {
            const state = await readState(page);
            if (state.candidates !== candidates) {
              candidates = state.candidates;
              lastCandidate = Date.now() - started;
            }
            verdict = settleVerdict({
              elapsedMs: Date.now() - started,
              lastCandidateMs: lastCandidate,
              inflight,
              lastNetworkMs: lastNetwork - started,
            });
            if (verdict === 'wait') await page.waitForTimeout(SETTLE.pollMs);
          }
          if (verdict === 'timeout') {
            samples.push(null);
            continue;
          }
          const final = await readState(page);
          const clicked = await page
            .locator(routes.lab.type ?? 'h1')
            .first()
            .click({ timeout: 5_000 })
            .then(() => true)
            .catch(() => false);
          if (clicked && routes.lab.type) await page.keyboard.type('a');
          if (!clicked) await page.keyboard.press('Tab');
          await page.waitForTimeout(INTERACTION_SETTLE_MS);
          const value = await readState(page);
          samples.push(
            final.lcp > 0 && value.candidates === final.candidates
              ? { lcp: final.lcp, inp: value.inp }
              : null
          );
        } catch {
          samples.push(null);
        } finally {
          await context.close();
        }
      }
      steps[step] = summarizeStep(samples);
    }
    return { steps, chromium: browser.version() };
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const baseline = (): Baseline =>
    JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  if (argv.includes('--guard')) {
    const base = argValue(argv, '--base');
    guardRoutes(loadRoutes(), baseVersion(ROUTES_FILE, base));
    validate(baseline(), baseVersion(BASELINE_FILE, base));
  } else {
    const origin = argValue(argv, '--origin');
    if (!origin) {
      console.error(
        '--origin <local production build or isolated preview> is required'
      );
      process.exit(2);
    }
    const reading = argv.includes('--reading');
    const runs = Number(
      argValue(argv, '--runs') ?? (reading ? 7 : baseline().setup?.runs)
    );
    const handle = argValue(argv, '--handle') ?? 'unfazed';
    const { steps, chromium } = await measure({
      origin,
      runs,
      handle,
      map: loadRoutes(),
    });
    const setup = labSetup(chromium, runs, handle);
    if (reading) {
      console.log(
        JSON.stringify(
          {
            source: `lab: Playwright headless Chromium ${chromium}, ${argValue(argv, '--source') ?? origin}`,
            method: `${runs} cold runs per step, median and nearest-rank p75; LCP is the last largest-contentful-paint candidate once none has appeared for ${SETTLE.quietMs} ms and the network has been idle ${SETTLE.networkQuietMs} ms (a run that has not settled by ${SETTLE.maxWaitMs} ms, or that gains a candidate after input, fails); INP is the longest event-timing interaction (>=16 ms, 0 when none) after one scripted click (Tab when the target is not clickable) and keypress; requests: ${REQUESTS}`,
            setup,
            measuredAt: new Date().toISOString(),
            noise: { ratio: 0.1, minMs: { lcp: 100, inp: 32 } },
            steps,
          },
          null,
          2
        )
      );
    } else {
      const rows = evaluate({ setup, steps }, baseline());
      console.log(JSON.stringify(rows));
      if (failing(rows)) process.exitCode = 1;
    }
  }
}
