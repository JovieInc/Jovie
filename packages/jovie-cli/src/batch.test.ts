import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';

import {
  type BatchLine,
  DEFAULT_BATCH_CONCURRENCY,
  MAX_BATCH_BYTES,
  MAX_BATCH_CONCURRENCY,
  MAX_BATCH_INPUTS,
  MAX_BATCH_LINE_BYTES,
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

  it('rechecks an extended cooldown before dispatch even after retries are exhausted', async () => {
    const fail = new Map<string, (error: Error) => void>();
    let clock = 0;
    const sleepers: { until: number; wake: () => void }[] = [];
    const calls: [string, number][] = [];
    const done = runBatch({
      inputs: ['a', 'b', 'c'],
      concurrency: 2,
      maxAttempts: 1,
      now: () => clock,
      sleep: delay =>
        new Promise(resolve =>
          sleepers.push({ until: clock + delay, wake: resolve })
        ),
      run: input => {
        calls.push([input, clock]);
        return input === 'c'
          ? Promise.resolve(input)
          : new Promise((_resolve, reject) => fail.set(input, reject));
      },
      onLine: () => {},
    });

    fail.get('a')?.(rateLimited(1));
    await new Promise(resolve => setImmediate(resolve));
    expect(sleepers.map(sleeper => sleeper.until)).toEqual([1_000]);
    fail.get('b')?.(rateLimited(2));
    await new Promise(resolve => setImmediate(resolve));
    clock = 1_000;
    sleepers[0]?.wake();
    await new Promise(resolve => setImmediate(resolve));
    expect(calls).toEqual([
      ['a', 0],
      ['b', 0],
    ]);
    expect(sleepers.map(sleeper => sleeper.until)).toEqual([1_000, 2_000]);
    clock = 2_000;
    sleepers[1]?.wake();
    expect(await done).toEqual({ total: 3, succeeded: 1, failed: 2 });
    expect(calls[2]).toEqual(['c', 2_000]);
  });

  it('cancels a Retry-After wait without dispatching more work', async () => {
    const controller = new AbortController();
    const calls: string[] = [];
    const lines: BatchLine[] = [];
    const result = runBatch({
      inputs: ['a', 'b'],
      concurrency: 1,
      signal: controller.signal,
      run: async input => {
        calls.push(input);
        throw rateLimited(60);
      },
      onLine: line => lines.push(line),
    });
    const aborted = expect(result).rejects.toMatchObject({
      name: 'AbortError',
    });
    await new Promise(resolve => setImmediate(resolve));
    controller.abort();
    await aborted;
    expect(calls).toEqual(['a']);
    expect(lines).toEqual([]);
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
    expect((await peakConcurrency(inputs, Number.NaN)).peak).toBe(
      DEFAULT_BATCH_CONCURRENCY
    );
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
  });

  it.each(['{not json', '{"query":"x"}', '{"input":1}', '{"input":" "}'])(
    'rejects invalid object input %s',
    line => expect(() => parseBatchLine(line, 7)).toThrow(/line 7/)
  );

  it('reads split UTF-8, BOM, CRLF, blanks and an unterminated last line', async () => {
    const source = Buffer.from('\uFEFFone\r\n \t\r\n{"input":"😺"}\r\nlast');
    const bytes = Array.from(source, byte => Buffer.from([byte]));
    expect(await readBatchInputs(undefined, Readable.from(bytes))).toEqual([
      'one',
      '😺',
      'last',
    ]);
  });

  it('reads a regular file and rejects invalid bytes in a file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jovie-batch-'));
    const file = join(dir, 'inputs.txt');
    try {
      await writeFile(file, 'one\ntwo\n');
      expect(await readBatchInputs(file, undefined)).toEqual(['one', 'two']);
      await writeFile(file, Buffer.from([0xe2, 0x82]));
      await expect(readBatchInputs(file, undefined)).rejects.toThrow(/UTF-8/);
      await expect(readBatchInputs(dir, undefined)).rejects.toThrow(
        /Cannot read batch input file/
      );
      await expect(
        readBatchInputs(join(dir, 'missing'), undefined)
      ).rejects.toThrow(/Cannot read batch input file/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.each([
    { data: Buffer.from([0x80]), message: /line 1.*UTF-8/ },
    { data: Buffer.from([0x61, 0x00]), message: /line 1.*binary/ },
    { data: 'ok\n{"input":"\\u0000"}', message: /line 2.*binary/ },
    { data: 'ok\n{"input":"truncated', message: /line 2.*JSON/ },
  ])('rejects corrupted stdin: $message', async ({ data, message }) => {
    await expect(readBatchInputs('-', Readable.from([data]))).rejects.toThrow(
      message
    );
  });

  it('enforces the input, raw-line and total-byte caps', async () => {
    const inputs = 'x\n'.repeat(MAX_BATCH_INPUTS);
    expect(await readBatchInputs('-', Readable.from(inputs))).toHaveLength(
      MAX_BATCH_INPUTS
    );
    await expect(
      readBatchInputs('-', Readable.from(`${inputs}x`))
    ).rejects.toThrow(/at most.*inputs/);
    const line = 'é'.repeat(MAX_BATCH_LINE_BYTES / 2);
    expect(await readBatchInputs('-', Readable.from(line))).toEqual([line]);
    await expect(
      readBatchInputs('-', Readable.from([line, 'x']))
    ).rejects.toThrow(/line 1 exceeds/);
    const whitespace = Buffer.alloc(MAX_BATCH_LINE_BYTES, 0x20);
    const padded = Buffer.concat([whitespace.subarray(1), Buffer.from('\n')]);
    const chunks = Array.from(
      { length: MAX_BATCH_BYTES / padded.length },
      () => padded
    );
    expect(await readBatchInputs('-', Readable.from(chunks))).toEqual([]);
    await expect(
      readBatchInputs('-', Readable.from([...chunks, 'x']))
    ).rejects.toThrow(/at most.*bytes/);
  });

  it('cancels a blocked stdin read', async () => {
    const controller = new AbortController();
    const stdin = new PassThrough();
    const aborted = expect(
      readBatchInputs('-', stdin, controller.signal)
    ).rejects.toMatchObject({
      name: 'AbortError',
    });
    controller.abort();
    await aborted;
    expect(stdin.destroyed).toBe(true);
  });
});
