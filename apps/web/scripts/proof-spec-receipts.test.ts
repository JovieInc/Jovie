import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SPEC_METRICS } from '../data/product-truth/spec-receipts';
import { writeSpecReceipts } from './proof-spec-receipts';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));
vi.mock('node:fs', async importOriginal => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  writeFileSync: vi.fn(),
}));
vi.mock('@playwright/test', () => ({
  chromium: { launch: vi.fn() },
  devices: { 'Desktop Chrome': {}, 'Pixel 7': { isMobile: true } },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('production spec receipt generation', () => {
  it('writes the measured HTTP and browser summaries with provenance', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-06T00:00:00Z');
    vi.setSystemTime(now);
    const html = brotliCompressSync(
      '<script type="application/ld+json">{"@graph":[{"@type":"MusicRecording","potentialAction":{"@type":["ListenAction","ListenAction"]}},{"@type":"MusicRecording"}]}</script>'
    );
    for (let index = 1; index <= 20; index++) {
      vi.mocked(execFileSync).mockReturnValueOnce(
        Buffer.concat([
          Buffer.from(
            `HTTP/2 200\r\nContent-Type: text/html\r\nContent-Encoding: br\r\nServer-Timing: middleware;dur=${index}\r\nx-vercel-cache: ${index <= 15 ? 'HIT' : 'MISS'}\r\n\r\n`
          ),
          html,
          Buffer.from(`\n${index / 100}`),
        ])
      );
    }

    const closeContext = vi.fn();
    const closeBrowser = vi.fn();
    const goto = vi.fn().mockResolvedValue({ ok: () => true });
    const evaluate = vi.fn();
    for (const lcp of [700, 400, 600, 900, 1000, 1200]) {
      evaluate.mockResolvedValueOnce({ lcp, cls: lcp / 10000 });
    }
    const newContext = vi.fn().mockResolvedValue({
      close: closeContext,
      newPage: async () => ({
        addInitScript: vi.fn(),
        goto,
        waitForFunction: vi.fn(),
        evaluate,
      }),
    });
    vi.mocked(chromium.launch).mockResolvedValue({
      close: closeBrowser,
      newContext,
    } as unknown as Awaited<ReturnType<typeof chromium.launch>>);

    const generation = writeSpecReceipts();
    await vi.runAllTimersAsync();
    await generation;

    expect(execFileSync).toHaveBeenCalledTimes(20);
    expect(execFileSync).toHaveBeenCalledWith(
      'curl',
      expect.arrayContaining(['https://jov.ie/tim'])
    );
    expect(goto).toHaveBeenCalledTimes(6);
    expect(newContext).toHaveBeenCalledWith({ isMobile: true });
    expect(closeContext).toHaveBeenCalledTimes(6);
    expect(closeBrowser).toHaveBeenCalledOnce();
    expect(writeFileSync).toHaveBeenCalledOnce();
    const [path, json] = vi.mocked(writeFileSync).mock.calls[0]!;
    expect(String(path)).toMatch(/spec-receipts\.gen\.json$/);
    const receipts = JSON.parse(String(json));
    const expected = {
      ttfbMedian: [105, 20],
      ttfbP75: [150, 20],
      edgeRoutingMin: [1, 20],
      edgeRoutingMax: [20, 20],
      edgeCacheHitRate: [75, 20],
      htmlBrotliBytes: [html.length, 1],
      musicRecordings: [2, 1],
      listenActions: [1, 1],
      desktopLcp: [600, 3],
      desktopCls: [0.06, 3],
      mobileLcp: [1000, 3],
      mobileCls: [0.1, 3],
    } satisfies Record<keyof typeof SPEC_METRICS, [number, number]>;
    expect(receipts).toEqual(
      Object.fromEntries(
        Object.entries(SPEC_METRICS).map(([name, metric]) => {
          const [value, sampleSize] = expected[name as keyof typeof expected];
          return [
            name,
            {
              value,
              sampleSize,
              unit: metric.unit,
              method: expect.stringMatching(/\S/),
              vantage: expect.stringMatching(/(?:Local runner|GitHub Actions)/),
              measuredAt: now.toISOString(),
            },
          ];
        })
      )
    );
  });

  it('rejects a non-HTML response without writing a receipt file', async () => {
    vi.mocked(execFileSync).mockReturnValueOnce(
      Buffer.from('HTTP/2 200\r\nContent-Type: application/json\r\n\r\n{}\n0.1')
    );

    await expect(writeSpecReceipts()).rejects.toThrow('Brotli-compressed HTML');
    expect(chromium.launch).not.toHaveBeenCalled();
    expect(writeFileSync).not.toHaveBeenCalled();
  });
});
