import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';

import {
  type BatchLine,
  DEFAULT_BATCH_CONCURRENCY,
  MAX_BATCH_CONCURRENCY,
  MAX_BATCH_INPUTS,
  parseBatchLine,
  rateLimitPauseMs,
  readBatchInputs,
  runBatch,
  serializeBatchError,
} from './batch.js';

const rateLimited = (retryAfterSeconds?: number) =>
  Object.assign(new Error('Rate limited.'), {
    status: 429,
    apiCode: 'RATE_LIMITED',
    retryable: true,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  });

describe('runBatch', () => {
  it('dedupes identical inputs and fans the result out in input order', async () => {
    const calls: string[] = [];
    const lines: BatchLine[] = [];
    const summary = await runBatch({
      inputs: ['a', 'b', 'a', ' b '],
      run: async input => {
        calls.push(input);
        return { echo: input };
      },
      onLine: line => lines.push(line),
    });

    expect(calls).toEqual(['a', 'b']);
    expect(summary).toEqual({ total: 4, succeeded: 4, failed: 0 });
    expect(lines.map(line => line.index)).toEqual([0, 1, 2, 3]);
    expect(lines[2]?.result).toEqual({ echo: 'a' });
    expect(lines[3]?.input).toBe('b');
  });

  /** Resolves every request only when the test drains it, so in-flight peaks are observable. */
  async function peakConcurrency(
    inputs: readonly string[],
    concurrency: number | undefined
  ): Promise<{ peak: number }> {
    let inFlight = 0;
    let peak = 0;
    const pending: (() => void)[] = [];
    const done = runBatch({
      inputs,
      ...(concurrency === undefined ? {} : { concurrency }),
      run: input => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        return new Promise<unknown>(resolve => {
          pending.push(() => {
            inFlight--;
            resolve(input);
          });
        });
      },
      onLine: () => {},
    });
    let settled = false;
    void done.then(() => {
      settled = true;
    });
    while (!settled) {
      await new Promise(resolve => setImmediate(resolve));
      while (pending.length) pending.shift()?.();
    }
    await done;
    return { peak };
  }

  it('never exceeds the concurrency bound', async () => {
    const { peak } = await peakConcurrency(['1', '2', '3', '4', '5', '6'], 2);
    expect(peak).toBe(2);
  });

  it('emits in input order even when later requests finish first', async () => {
    const lines: number[] = [];
    const resolvers = new Map<string, (value: unknown) => void>();
    const done = runBatch({
      inputs: ['slow', 'fast'],
      concurrency: 2,
      run: input =>
        new Promise(resolve => {
          resolvers.set(input, value => resolve(value));
        }),
      onLine: line => lines.push(line.index),
    });
    await Promise.resolve();
    resolvers.get('fast')?.('fast');
    await Promise.resolve();
    expect(lines).toEqual([]);
    resolvers.get('slow')?.('slow');
    await done;
    expect(lines).toEqual([0, 1]);
  });

  it('pauses the whole batch for Retry-After before retrying', async () => {
    let clock = 1_000;
    const slept: number[] = [];
    const callClock: number[] = [];
    let attempts = 0;
    const summary = await runBatch({
      inputs: ['a', 'b'],
      concurrency: 1,
      sleep: async ms => {
        slept.push(ms);
        clock += ms;
      },
      now: () => clock,
      maxAttempts: 3,
      run: async input => {
        callClock.push(clock);
        attempts++;
        if (attempts === 1) throw rateLimited(2);
        return input;
      },
      onLine: () => {},
    });

    expect(slept).toEqual([2_000]);
    // The second request waits for the pause too.
    expect(callClock.slice(1).every(at => at >= 3_000)).toBe(true);
    expect(summary.succeeded).toBe(2);
  });

  async function oneInput(
    run: (attempt: number) => Promise<unknown>,
    options: {
      maxAttempts?: number;
      sleep?: (ms: number) => Promise<void>;
    } = {}
  ) {
    const lines: BatchLine[] = [];
    let attempts = 0;
    const summary = await runBatch({
      inputs: ['x'],
      ...options,
      run: () => {
        attempts++;
        return run(attempts);
      },
      onLine: line => lines.push(line),
    });
    return { attempts, lines, summary };
  }

  it('retries a rate-limited input, then reports the last error', async () => {
    const retried = await oneInput(
      async attempt => {
        if (attempt < 2) throw rateLimited(0);
        return { ok: true };
      },
      { sleep: async () => {} }
    );
    expect(retried.attempts).toBe(2);
    expect(retried.summary.failed).toBe(0);
    expect(retried.lines[0]?.ok).toBe(true);

    const exhausted = await oneInput(
      async () => {
        throw rateLimited(0);
      },
      { maxAttempts: 2, sleep: async () => {} }
    );
    expect(exhausted.attempts).toBe(2);
    expect(exhausted.summary.failed).toBe(1);
    expect(exhausted.lines[0]?.error).toMatchObject({
      status: 429,
      retryAfterSeconds: 0,
    });
  });

  it('surfaces errors it must not retry', async () => {
    const long = await oneInput(
      async () => {
        throw rateLimited(3_600);
      },
      {
        sleep: async () => {
          throw new Error('must not sleep');
        },
      }
    );
    expect(long.attempts).toBe(1);
    expect(long.lines[0]?.error?.retryAfterSeconds).toBe(3_600);

    const plain = await oneInput(async () => {
      throw new Error('boom');
    });
    expect(plain.attempts).toBe(1);
    expect(plain.lines[0]?.error).toEqual({
      code: 'CLI_ERROR',
      message: 'boom',
    });
  });

  it('defaults the concurrency and clamps nonsense values', async () => {
    const inputs = Array.from({ length: 12 }, (_, i) => String(i));
    expect((await peakConcurrency(inputs, undefined)).peak).toBe(
      DEFAULT_BATCH_CONCURRENCY
    );
    expect((await peakConcurrency(inputs, 99)).peak).toBe(
      MAX_BATCH_CONCURRENCY
    );
    expect((await peakConcurrency(inputs, 0)).peak).toBe(1);
  });
});

describe('batch helpers', () => {
  it('maps errors to the --json error shape', () => {
    expect(serializeBatchError(new Error('boom'))).toEqual({
      code: 'CLI_ERROR',
      message: 'boom',
    });
    expect(
      serializeBatchError({
        code: 'REQUEST_FAILED',
        message: 'nope',
        status: 503,
        apiCode: 'UPSTREAM_FAILURE',
        retryable: true,
        retryAfterSeconds: 3,
        responseBody: '{}',
      })
    ).toEqual({
      code: 'REQUEST_FAILED',
      message: 'nope',
      status: 503,
      apiCode: 'UPSTREAM_FAILURE',
      retryable: true,
      retryAfterSeconds: 3,
      responseBody: '{}',
    });
    expect(serializeBatchError('plain')).toEqual({
      code: 'CLI_ERROR',
      message: 'plain',
    });
  });

  it('computes the Retry-After pause', () => {
    expect(rateLimitPauseMs(rateLimited(2))).toBe(2_000);
    expect(rateLimitPauseMs(rateLimited())).toBe(1_000);
    expect(rateLimitPauseMs(rateLimited(120))).toBeUndefined();
    expect(rateLimitPauseMs({ apiCode: 'RATE_LIMITED' })).toBe(1_000);
    expect(rateLimitPauseMs({ status: 502 })).toBeUndefined();
    expect(rateLimitPauseMs(new Error('x'))).toBeUndefined();
  });

  it('accepts plain lines and JSON objects with an input field', () => {
    expect(parseBatchLine('  ISRC1 ')).toBe('ISRC1');
    expect(parseBatchLine('{"input":"ISRC2"}')).toBe('ISRC2');
    expect(parseBatchLine('{"query":"x"}')).toBe('{"query":"x"}');
    expect(parseBatchLine('{not json')).toBe('{not json');
  });

  it('reads stdin, a file, and enforces the input cap', async () => {
    expect(
      await readBatchInputs(undefined, Readable.from('a\n\n b \r\n'))
    ).toEqual(['a', 'b']);
    expect(
      await readBatchInputs('-', Readable.from('{"input":"c"}\n'))
    ).toEqual(['c']);
    const dir = mkdtempSync(join(tmpdir(), 'jovie-batch-'));
    const file = join(dir, 'inputs.txt');
    writeFileSync(file, 'one\ntwo\n');
    expect(await readBatchInputs(file, undefined)).toEqual(['one', 'two']);
    const tooMany = `${'x\n'.repeat(MAX_BATCH_INPUTS + 1)}`;
    await expect(readBatchInputs('-', Readable.from(tooMany))).rejects.toThrow(
      /at most/
    );
    await expect(
      readBatchInputs('/nonexistent/inputs.txt', undefined)
    ).rejects.toThrow(/Cannot read batch input file/);
  });
});
