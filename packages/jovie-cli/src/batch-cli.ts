import type { ResourceOptions } from './client.js';
import type { CommandSpec, FlagSpec } from './commands.js';
import { CliOutcome, createLink } from './link.js';
import { resolveMusic } from './music.js';
import { UsageError } from './usage-error.js';

/** Flags for `--batch`; CLI-only, so MCP tool schemas never advertise them. */
export const BATCH_FLAGS: readonly FlagSpec[] = [
  {
    name: 'batch',
    description:
      'Read one input per line from stdin; print one JSON line per result',
    boolean: true,
    cliOnly: true,
  },
  {
    name: 'input',
    description: 'Read batch inputs from a file instead of stdin (- for stdin)',
    cliOnly: true,
  },
  {
    name: 'concurrency',
    description: 'Max parallel requests in batch mode, 1-8 (default 3)',
    cliOnly: true,
  },
];

export interface BatchCommandInput {
  readonly command: CommandSpec;
  readonly flags: Readonly<Record<string, string | undefined>>;
  /** `--input <file>`; undefined reads stdin (`--batch`). */
  readonly source?: string;
  readonly concurrency?: string;
  readonly options: ResourceOptions;
  readonly stdin?: NodeJS.ReadableStream;
  readonly stdout: { write(chunk: string): unknown };
}

/**
 * `--batch` / `--input`: one request per unique line, one JSON line per input,
 * bounded concurrency and Retry-After pacing (see `batch.ts`).
 */
export async function runBatchCommand(
  input: BatchCommandInput
): Promise<CliOutcome> {
  const batch = await import('./batch.js');
  const { flags, command } = input;
  const signal = input.options.signal;
  const requested =
    input.concurrency === undefined
      ? batch.DEFAULT_BATCH_CONCURRENCY
      : Number(input.concurrency);
  if (
    (input.concurrency !== undefined && /[^0-9]/u.test(input.concurrency)) ||
    !Number.isInteger(requested) ||
    requested < 1 ||
    requested > batch.MAX_BATCH_CONCURRENCY
  )
    throw new UsageError(
      `--concurrency must be a whole number from 1 to ${batch.MAX_BATCH_CONCURRENCY}.`
    );
  const inputs = await batch.readBatchInputs(input.source, input.stdin, signal);
  if (!inputs.length)
    throw new UsageError('Batch mode needs at least one input line.');
  const summary = await batch.runBatch({
    inputs,
    concurrency: requested,
    signal,
    run:
      command.path[0] === 'link'
        ? (line: string) =>
            createLink(line, { kind: flags.kind }, input.options)
        : (line: string) =>
            resolveMusic(
              line,
              {
                kind: flags.kind,
                artist: flags.artist,
                territory: flags.territory,
              },
              input.options
            ),
    onLine: line => input.stdout.write(`${JSON.stringify(line)}\n`),
  });
  return new CliOutcome('', summary.failed === 0 ? 0 : 1);
}
