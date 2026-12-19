import { readFileSync } from 'node:fs';
import { MOBILE_THROTTLE, VIEWPORTS } from '../funnel-judge/steps.mjs';
import {
  loadRoutes,
  previousVersion,
  type RouteMap,
} from './golden-path-routes.mts';

export const BASELINE_FILE = 'docs/metrics/golden-path-vitals.json';
const METRICS = ['lcp', 'inp'] as const;
const SETTLE_MS = 2_000;
const INTERACTION_SETTLE_MS = 1_000;

type Metric = (typeof METRICS)[number];
type Summary = { median: number; p75: number };
export type StepReading = Record<Metric, Summary> | { blocked: string };
export type Reading = { steps: Record<string, StepReading> };
export type Noise = { ratio: number; minMs: Record<Metric, number> };
export type Baseline = Reading & { noise: Noise } & Record<string, unknown>;
export type Sample = Record<Metric, number> | null;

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

export function evaluate(reading: Reading, baseline: Baseline) {
  validate(baseline);
  return Object.entries(baseline.steps).flatMap(([step, base]) => {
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
}

export const failing = (rows: ReturnType<typeof evaluate>) =>
  rows.some(row => row.status === 'regression' || row.status === 'incomplete');

const OBSERVE = () => {
  const state = { lcp: 0, inp: 0 };
  (
    globalThis as unknown as { __goldenPathVitals: typeof state }
  ).__goldenPathVitals = state;
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) state.lcp = entry.startTime;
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

export async function measure(options: {
  origin: string;
  runs: number;
  handle: string;
  map: RouteMap;
}) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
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
        options.origin
      );
      const samples: Sample[] = [];
      for (let run = 0; run < options.runs; run++) {
        const context = await browser.newContext({
          ...VIEWPORTS.mobile,
          colorScheme: 'dark',
        });
        try {
          const page = await context.newPage();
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
          await page.goto(url.href, { waitUntil: 'load', timeout: 90_000 });
          await page.waitForTimeout(SETTLE_MS);
          const clicked = await page
            .locator(routes.lab.type ?? 'h1')
            .first()
            .click({ timeout: 5_000 })
            .then(() => true)
            .catch(() => false);
          if (clicked && routes.lab.type) await page.keyboard.type('a');
          if (!clicked) await page.keyboard.press('Tab');
          await page.waitForTimeout(INTERACTION_SETTLE_MS);
          const value = await page.evaluate(
            () =>
              (
                globalThis as unknown as {
                  __goldenPathVitals: { lcp: number; inp: number };
                }
              ).__goldenPathVitals
          );
          samples.push(
            value.lcp > 0 ? { lcp: value.lcp, inp: value.inp } : null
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

function arg(name: string, fallback?: string) {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : fallback;
}

if (import.meta.main) {
  const baseline = (): Baseline =>
    JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  if (process.argv.includes('--guard')) {
    validate(baseline(), previousVersion(BASELINE_FILE));
  } else {
    const origin = arg('--origin');
    if (!origin) {
      console.error(
        '--origin <local production build or isolated preview> is required'
      );
      process.exit(2);
    }
    const runs = Number(arg('--runs', '5'));
    const handle = arg('--handle', 'unfazed') as string;
    const { steps, chromium } = await measure({
      origin,
      runs,
      handle,
      map: loadRoutes(),
    });
    if (process.argv.includes('--reading')) {
      console.log(
        JSON.stringify(
          {
            source: `lab: Playwright headless Chromium ${chromium}, ${arg('--source', origin)}`,
            method: `${runs} cold runs per step, median and nearest-rank p75; LCP from largest-contentful-paint, INP as the longest event-timing interaction (>=16 ms, 0 when none) after one scripted click (Tab when the target is not clickable) and keypress`,
            viewport: VIEWPORTS.mobile,
            throttle: MOBILE_THROTTLE,
            handle,
            runs,
            measuredAt: new Date().toISOString(),
            noise: { ratio: 0.1, minMs: { lcp: 100, inp: 32 } },
            steps,
          },
          null,
          2
        )
      );
    } else {
      const rows = evaluate({ steps }, baseline());
      console.log(JSON.stringify(rows));
      if (failing(rows)) process.exitCode = 1;
    }
  }
}
