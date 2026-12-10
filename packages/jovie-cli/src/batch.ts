import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { addAbortSignal } from 'node:stream';
import { setTimeout } from 'node:timers/promises';

import { displayValue, JovieInputError } from './client.js';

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
export const MAX_BATCH_BYTES = 16 * 1024 * 1024;
export const MAX_BATCH_LINE_BYTES = 16 * 1024;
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
  readonly signal?: AbortSignal;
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
  const sanitize = (value: string) => displayValue(value, 1_000);
  if (!isRecord(error))
    return { code: 'CLI_ERROR', message: sanitize(String(error)) };
  return {
    code: typeof error.code === 'string' ? error.code : 'CLI_ERROR',
    message: sanitize(
      typeof error.message === 'string' ? error.message : String(error)
    ),
    ...(typeof error.status === 'number' ? { status: error.status } : {}),
    ...(typeof error.apiCode === 'string' ? { apiCode: error.apiCode } : {}),
    ...(typeof error.retryable === 'boolean'
      ? { retryable: error.retryable }
      : {}),
    ...(typeof error.retryAfterSeconds === 'number'
      ? { retryAfterSeconds: error.retryAfterSeconds }
      : {}),
    ...(typeof error.responseBody === 'string'
      ? { responseBody: sanitize(error.responseBody) }
      : {}),
  };
}

/** How long the batch must pause for this error, or undefined to surface it. */
export function rateLimitPauseMs(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  if (error.status !== 429 && error.apiCode !== 'RATE_LIMITED')
    return undefined;
  const seconds = error.retryAfterSeconds;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0)
    return DEFAULT_RATE_LIMIT_PAUSE_MS;
  // Monthly limits hand back days; sleeping that out helps nobody.
  return seconds > MAX_BATCH_RETRY_AFTER_SECONDS
    ? undefined
    : Math.ceil(seconds * 1_000);
}

function clampConcurrency(value: number | undefined): number {
  if (value === undefined || Number.isNaN(value))
    return DEFAULT_BATCH_CONCURRENCY;
  return Math.min(MAX_BATCH_CONCURRENCY, Math.max(1, Math.trunc(value)));
}

interface BatchJob {
  readonly input: string;
  readonly indices: number[];
}

export async function runBatch(options: BatchOptions): Promise<BatchSummary> {
  const { inputs, run, onLine, sleep, now, signal } = options;
  signal?.throwIfAborted();
  const wait = sleep ?? ((ms: number) => setTimeout(ms, undefined, { signal }));
  const clock = now ?? (() => performance.now());
  const concurrency = clampConcurrency(options.concurrency);
  const requestedAttempts = Math.trunc(
    options.maxAttempts ?? DEFAULT_BATCH_ATTEMPTS
  );
  const attempts = Number.isSafeInteger(requestedAttempts)
    ? Math.max(1, requestedAttempts)
    : DEFAULT_BATCH_ATTEMPTS;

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

  let pauseUntil = -Infinity;
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const job = jobs[cursor];
      cursor++;
      if (!job) return;
      let line: BatchLine;
      for (let attempt = 0; ; attempt++) {
        for (
          let delay = pauseUntil - clock();
          delay > 0;
          delay = pauseUntil - clock()
        ) {
          signal?.throwIfAborted();
          await wait(Math.ceil(delay));
        }
        signal?.throwIfAborted();
        try {
          line = {
            index: -1,
            input: job.input,
            ok: true,
            result: await run(job.input),
          };
          break;
        } catch (error) {
          signal?.throwIfAborted();
          const pause = rateLimitPauseMs(error);
          if (pause !== undefined) {
            pauseUntil = Math.max(pauseUntil, clock() + pause);
            if (attempt + 1 < attempts) continue;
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
      signal?.throwIfAborted();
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

function assertBatchText(value: string, lineNumber: number): void {
  if (/[\x00-\x08\x0a-\x1f\x7f-\x9f\uD800-\uDFFF]/u.test(value)) {
    throw new JovieInputError(
      `Batch input line ${lineNumber} contains invalid text or binary data.`
    );
  }
}

/** One input per line; lines starting with `{` must be JSON input objects. */
export function parseBatchLine(raw: string, lineNumber = 1): string {
  const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
  assertBatchText(text, lineNumber);
  const line = text.trim();
  if (!line.startsWith('{')) return line;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new JovieInputError(
      `Batch input line ${lineNumber} is not valid JSON.`
    );
  }
  if (
    !isRecord(parsed) ||
    typeof parsed.input !== 'string' ||
    !parsed.input.trim()
  ) {
    throw new JovieInputError(
      `Batch input line ${lineNumber} needs a nonempty string "input" field.`
    );
  }
  assertBatchText(parsed.input, lineNumber);
  return parsed.input.trim();
}

async function collectBatchInputs(
  stream: NodeJS.ReadableStream
): Promise<string[]> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const inputs: string[] = [];
  const parts: Buffer[] = [];
  let totalBytes = 0;
  let lineBytes = 0;
  let lineNumber = 1;
  const finishLine = () => {
    if (!lineBytes) {
      lineNumber++;
      return;
    }
    let text: string;
    try {
      text = decoder.decode(
        parts.length === 1 ? parts[0] : Buffer.concat(parts, lineBytes)
      );
    } catch {
      throw new JovieInputError(
        `Batch input line ${lineNumber} is not valid UTF-8.`
      );
    }
    const input = parseBatchLine(text, lineNumber);
    if (input) {
      if (inputs.length === MAX_BATCH_INPUTS)
        throw new JovieInputError(
          `Batch mode accepts at most ${MAX_BATCH_INPUTS} inputs; split the file and run it again.`
        );
      inputs.push(input);
    }
    parts.length = 0;
    lineBytes = 0;
    lineNumber++;
  };

  for await (const chunk of stream) {
    if (typeof chunk !== 'string' && !(chunk instanceof Uint8Array))
      throw new JovieInputError('Batch input must be a text or byte stream.');
    totalBytes +=
      typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.byteLength;
    if (totalBytes > MAX_BATCH_BYTES)
      throw new JovieInputError(
        `Batch mode accepts at most ${MAX_BATCH_BYTES} bytes; split the file and run it again.`
      );
    if (typeof chunk === 'string' && /[\uD800-\uDFFF]/u.test(chunk))
      throw new JovieInputError('Batch input is not valid UTF-8.');
    const bytes =
      typeof chunk === 'string'
        ? Buffer.from(chunk)
        : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    let start = 0;
    while (start < bytes.length) {
      const newline = bytes.indexOf(0x0a, start);
      const end = newline === -1 ? bytes.length : newline;
      lineBytes += end - start;
      if (lineBytes > MAX_BATCH_LINE_BYTES)
        throw new JovieInputError(
          `Batch input line ${lineNumber} exceeds ${MAX_BATCH_LINE_BYTES} bytes.`
        );
      if (end > start) parts.push(bytes.subarray(start, end));
      if (newline !== -1) finishLine();
      start = end + 1;
    }
  }
  if (lineBytes) finishLine();
  return inputs;
}

/** Read `--batch` inputs from stdin, or from a file (`-` means stdin). */
export async function readBatchInputs(
  source: string | undefined,
  stdin: NodeJS.ReadableStream | undefined,
  signal?: AbortSignal
): Promise<string[]> {
  signal?.throwIfAborted();
  if (source === undefined || source === '-') {
    const stream = stdin ?? process.stdin;
    return collectBatchInputs(signal ? addAbortSignal(signal, stream) : stream);
  }
  try {
    const file = await open(source, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      if (!(await file.stat()).isFile()) throw new Error('Not a regular file.');
      signal?.throwIfAborted();
      return await collectBatchInputs(file.createReadStream({ signal }));
    } finally {
      await file.close();
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof JovieInputError) throw error;
    throw new JovieInputError(
      `Cannot read batch input file ${JSON.stringify(source.slice(0, 200))}.`
    );
  }
}
