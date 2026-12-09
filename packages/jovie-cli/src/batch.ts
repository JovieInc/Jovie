import { readFile } from 'node:fs/promises';

import { JovieInputError } from './client.js';

/**
 * `--batch` runner: identical inputs share one request, requests run at a
 * bounded concurrency, a 429 pauses the batch for its Retry-After, and lines
 * are emitted in input order so replaying a file is byte-identical.
 */

export const DEFAULT_BATCH_CONCURRENCY = 3;
export const MAX_BATCH_CONCURRENCY = 8;
export const DEFAULT_BATCH_ATTEMPTS = 3;
/** A Retry-After longer than this is surfaced, not slept through. */
export const MAX_BATCH_RETRY_AFTER_SECONDS = 60;
export const MAX_BATCH_INPUTS = 10_000;
/** A 429 without Retry-After still gets one conservative backoff. */
const DEFAULT_RATE_LIMIT_PAUSE_MS = 1_000;

export interface BatchError {
  readonly code: string;
  readonly message: string;
  readonly status?: number;
  readonly apiCode?: string;
  readonly retryable?: boolean;
  readonly retryAfterSeconds?: number;
  readonly responseBody?: string;
}

export interface BatchLine {
  readonly index: number;
  readonly input: string;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: BatchError;
}

export interface BatchOptions {
  readonly inputs: readonly string[];
  readonly run: (input: string) => Promise<unknown>;
  readonly onLine: (line: BatchLine) => void;
  readonly concurrency?: number;
  readonly maxAttempts?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

export interface BatchSummary {
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The error shape `--json` prints, reused per line without a stack or cause. */
export function serializeBatchError(error: unknown): BatchError {
  if (!isRecord(error)) return { code: 'CLI_ERROR', message: String(error) };
  return {
    code: typeof error.code === 'string' ? error.code : 'CLI_ERROR',
    message: typeof error.message === 'string' ? error.message : String(error),
    ...(typeof error.status === 'number' ? { status: error.status } : {}),
    ...(typeof error.apiCode === 'string' ? { apiCode: error.apiCode } : {}),
    ...(typeof error.retryable === 'boolean'
      ? { retryable: error.retryable }
      : {}),
    ...(typeof error.retryAfterSeconds === 'number'
      ? { retryAfterSeconds: error.retryAfterSeconds }
      : {}),
    ...(typeof error.responseBody === 'string'
      ? { responseBody: error.responseBody }
      : {}),
  };
}

/** How long the batch must pause for this error, or undefined to surface it. */
export function rateLimitPauseMs(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  if (error.status !== 429 && error.apiCode !== 'RATE_LIMITED')
    return undefined;
  const seconds = error.retryAfterSeconds;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds))
    return DEFAULT_RATE_LIMIT_PAUSE_MS;
  // Monthly limits hand back days; sleeping that out helps nobody.
  return seconds > MAX_BATCH_RETRY_AFTER_SECONDS
    ? undefined
    : Math.max(0, Math.round(seconds * 1_000));
}

function clampConcurrency(value: number | undefined): number {
  if (value === undefined) return DEFAULT_BATCH_CONCURRENCY;
  return Math.min(MAX_BATCH_CONCURRENCY, Math.max(1, Math.trunc(value)));
}

interface BatchJob {
  readonly input: string;
  readonly indices: number[];
}

export async function runBatch(options: BatchOptions): Promise<BatchSummary> {
  const { inputs, run, onLine, sleep, now } = options;
  const wait =
    sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const clock = now ?? Date.now;
  const concurrency = clampConcurrency(options.concurrency);
  const attempts = Math.max(
    1,
    Math.trunc(options.maxAttempts ?? DEFAULT_BATCH_ATTEMPTS)
  );

  // Identical inputs (after trimming) share one request.
  const jobs: BatchJob[] = [];
  const byInput = new Map<string, BatchJob>();
  for (const [index, raw] of inputs.entries()) {
    const input = raw.trim();
    let job = byInput.get(input);
    if (!job) {
      job = { input, indices: [] };
      byInput.set(input, job);
      jobs.push(job);
    }
    job.indices.push(index);
  }

  const lines: (BatchLine | undefined)[] = Array.from(
    { length: inputs.length },
    () => undefined
  );
  let emitAt = 0;
  let succeeded = 0;
  let failed = 0;
  const emitReady = () => {
    while (emitAt < lines.length) {
      const line = lines[emitAt];
      if (!line) return;
      onLine(line);
      lines[emitAt] = undefined;
      emitAt++;
    }
  };

  let pauseUntil = 0;
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const job = jobs[cursor];
      cursor++;
      if (!job) return;
      let line: BatchLine;
      for (let attempt = 0; ; attempt++) {
        const gate = pauseUntil - clock();
        if (gate > 0) await wait(gate);
        try {
          line = {
            index: -1,
            input: job.input,
            ok: true,
            result: await run(job.input),
          };
          break;
        } catch (error) {
          const pause = rateLimitPauseMs(error);
          if (pause !== undefined && attempt + 1 < attempts) {
            pauseUntil = Math.max(pauseUntil, clock() + pause);
            continue;
          }
          line = {
            index: -1,
            input: job.input,
            ok: false,
            error: serializeBatchError(error),
          };
          break;
        }
      }
      for (const index of job.indices) {
        lines[index] = { ...line, index };
        if (line.ok) succeeded++;
        else failed++;
      }
      emitReady();
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, jobs.length) }, worker)
  );
  return { total: inputs.length, succeeded, failed };
}

/** One input per line; a JSON object line may carry it as `input`. */
export function parseBatchLine(raw: string): string {
  const line = raw.trim();
  if (line.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(line);
      if (isRecord(parsed) && typeof parsed.input === 'string')
        return parsed.input.trim();
    } catch {
      // Not JSON: the line is the input itself.
    }
  }
  return line;
}

/** Read `--batch` inputs from stdin, or from a file (`-` means stdin). */
export async function readBatchInputs(
  source: string | undefined,
  stdin: NodeJS.ReadableStream | undefined
): Promise<string[]> {
  let text = '';
  if (source === undefined || source === '-') {
    for await (const chunk of stdin ?? process.stdin) text += chunk;
  } else {
    try {
      text = await readFile(source, 'utf8');
    } catch {
      throw new JovieInputError(
        `Cannot read batch input file ${JSON.stringify(source.slice(0, 200))}.`
      );
    }
  }
  const inputs = text
    .split(/\r?\n/)
    .map(parseBatchLine)
    .filter(line => line.length > 0);
  if (inputs.length > MAX_BATCH_INPUTS)
    throw new JovieInputError(
      `Batch mode accepts at most ${MAX_BATCH_INPUTS} inputs; split the file and run it again.`
    );
  return inputs;
}
