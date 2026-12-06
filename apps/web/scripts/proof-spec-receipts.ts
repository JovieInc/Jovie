import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { chromium, devices } from '@playwright/test';
import {
  SPEC_METRICS,
  type SpecMetric,
  type SpecReceipts,
} from '../data/product-truth/spec-receipts';

const url = 'https://jov.ie/tim';
const sampleSize = 20;
const browserSamples = 3;
const vantage = process.env.GITHUB_ACTIONS
  ? `GitHub Actions (${process.platform}, ${process.arch})`
  : `Local runner (${process.platform}, ${process.arch})`;
const receipts: SpecReceipts = {};
const measuredAt = new Date().toISOString();

function record(
  metric: SpecMetric,
  value: number,
  method: string,
  size: number
) {
  receipts[metric] = {
    value,
    unit: SPEC_METRICS[metric].unit,
    method,
    sampleSize: size,
    vantage,
    measuredAt,
  };
}

function sampleHttp() {
  // curl counts the compressed representation and measures TTFB from the
  // start of a fresh invocation (including connection setup).
  const output = execFileSync('curl', [
    '--suppress-connect-headers',
    '--silent',
    '--show-error',
    '--fail',
    '--max-time',
    '20',
    '--header',
    'Accept-Encoding: br',
    '--include',
    '--write-out',
    '\n%{time_starttransfer}',
    url,
  ]);
  const end = output.lastIndexOf(10);
  const headerEnd = output.indexOf('\r\n\r\n');
  const headers = output.subarray(0, headerEnd).toString();
  const body = output.subarray(headerEnd + 4, end);
  if (
    !/^HTTP\/\S+ 200\b/.test(headers) ||
    !/^content-type:\s*text\/html\b/im.test(headers) ||
    !/^content-encoding:\s*br\s*$/im.test(headers)
  ) {
    throw new Error('Expected production to return Brotli-compressed HTML');
  }
  const edge = /^server-timing:[^\r\n]*\bmiddleware;dur=([\d.]+)/im.exec(
    headers
  );
  const cache = /^x-vercel-cache:\s*(\w+)/im.exec(headers);
  return {
    ttfb: Number(output.subarray(end + 1).toString()) * 1000,
    edge: edge ? Number(edge[1]) : undefined,
    cache: cache?.[1],
    body,
  };
}

function countTypes(value: unknown, counts: Map<string, number>) {
  if (!value || typeof value !== 'object') return;
  if ('@type' in value) {
    const types = Array.isArray(value['@type'])
      ? value['@type']
      : [value['@type']];
    for (const type of new Set(types)) {
      if (typeof type === 'string')
        counts.set(type, (counts.get(type) ?? 0) + 1);
    }
  }
  for (const nested of Object.values(value)) countTypes(nested, counts);
}

function collectHttp() {
  const samples = Array.from({ length: sampleSize }, sampleHttp);
  const ttfb = samples.map(sample => sample.ttfb).sort((a, b) => a - b);
  const middle = ttfb.length / 2;
  record(
    'ttfbMedian',
    Math.round((ttfb[middle - 1]! + ttfb[middle]!) / 2),
    'curl HTTPS GET, median time_starttransfer',
    ttfb.length
  );
  record(
    'ttfbP75',
    Math.round(ttfb[Math.ceil(ttfb.length * 0.75) - 1]!),
    'curl HTTPS GET, nearest-rank p75 time_starttransfer',
    ttfb.length
  );

  const routing = samples.flatMap(({ edge }) =>
    edge === undefined ? [] : [edge]
  );
  if (routing.length) {
    record(
      'edgeRoutingMin',
      Math.min(...routing),
      'Minimum Server-Timing middleware duration',
      routing.length
    );
    record(
      'edgeRoutingMax',
      Math.max(...routing),
      'Maximum Server-Timing middleware duration',
      routing.length
    );
  }
  if (samples.every(sample => sample.cache)) {
    record(
      'edgeCacheHitRate',
      (100 * samples.filter(sample => sample.cache === 'HIT').length) /
        samples.length,
      'Share of x-vercel-cache headers equal to HIT',
      samples.length
    );
  }

  const body = samples[0]!.body;
  record(
    'htmlBrotliBytes',
    body.length,
    'Compressed HTML response body with Accept-Encoding: br',
    1
  );
  const html = brotliDecompressSync(body).toString('utf8');
  const counts = new Map<string, number>();
  const scripts = html.matchAll(
    /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  for (const [, json] of scripts) countTypes(JSON.parse(json!), counts);
  record(
    'musicRecordings',
    counts.get('MusicRecording') ?? 0,
    'MusicRecording nodes in HTML JSON-LD',
    1
  );
  record(
    'listenActions',
    counts.get('ListenAction') ?? 0,
    'ListenAction nodes in HTML JSON-LD',
    1
  );
}

async function collectBrowser() {
  const require = createRequire(import.meta.url);
  const vitals = readFileSync(
    join(dirname(require.resolve('web-vitals')), 'web-vitals.iife.js'),
    'utf8'
  );
  const browser = await chromium.launch({
    executablePath: process.env.SPEC_CHROMIUM_PATH,
  });
  try {
    for (const form of ['desktop', 'mobile'] as const) {
      const profile = form === 'desktop' ? 'Desktop Chrome' : 'Pixel 7';
      const scores: { lcp: number; cls: number }[] = [];
      for (let index = 0; index < browserSamples; index++) {
        const context = await browser.newContext(devices[profile]);
        try {
          const page = await context.newPage();
          await page.addInitScript({
            content: `${vitals}
              window.specVitals = {};
              webVitals.onLCP(metric => { window.specVitals.lcp = metric.value; }, { reportAllChanges: true });
              webVitals.onCLS(metric => { window.specVitals.cls = metric.value; }, { reportAllChanges: true });`,
          });
          const response = await page.goto(url, {
            waitUntil: 'load',
            timeout: 30_000,
          });
          if (!response?.ok())
            throw new Error(`Profile navigation failed: ${response?.status()}`);
          await page.waitForFunction(
            () => {
              const scores = Reflect.get(window, 'specVitals');
              return (
                Number.isFinite(scores?.lcp) && Number.isFinite(scores?.cls)
              );
            },
            {},
            { timeout: 10_000 }
          );
          // Fixed observation window after load for comparable lab runs.
          await new Promise(resolve => setTimeout(resolve, 5000));
          const result = await page.evaluate(() =>
            Reflect.get(window, 'specVitals')
          );
          scores.push(result);
        } finally {
          await context.close();
        }
      }
      const lcp = scores.map(score => score.lcp).sort((a, b) => a - b)[1]!;
      const cls = scores.map(score => score.cls).sort((a, b) => a - b)[1]!;
      const method = `Playwright Chromium ${profile}, median of fresh contexts; web-vitals observed 5 seconds after load`;
      record(
        form === 'desktop' ? 'desktopLcp' : 'mobileLcp',
        Math.round(lcp),
        method,
        scores.length
      );
      record(
        form === 'desktop' ? 'desktopCls' : 'mobileCls',
        Number(cls.toFixed(4)),
        method,
        scores.length
      );
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  collectHttp();
  try {
    await collectBrowser();
  } catch (error) {
    console.error('Browser receipts unavailable:', error);
    process.exitCode = 1;
  }
  writeFileSync(
    new URL('../data/product-truth/spec-receipts.gen.json', import.meta.url),
    `${JSON.stringify(receipts, null, 2)}\n`
  );
  console.log(
    `Measured ${Object.keys(receipts).length} homepage spec receipts from ${url}`
  );
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
