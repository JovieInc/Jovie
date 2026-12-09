#!/usr/bin/env node

import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { runBatchCommand } from './batch-cli.js';
import { usage } from './cli-usage.js';
import {
  displayValue,
  type FetchImplementation,
  JovieInputError,
  JovieRequestError,
  normalizeBaseUrl,
  type ResourceOptions,
  safeDiagnostic,
} from './client.js';
import { closedPipeListener, isClosedPipeError } from './closed-pipe.js';
import { COMMANDS, findCommand } from './commands.js';
import { CliOutcome, LinkRequestError, linkAlias } from './link.js';
import type { MeshDependencies } from './mesh.js';
import { MESH_BOOLEAN_FLAG_NAMES, MESH_FLAG_NAMES } from './mesh-usage.js';
import { applyProxyFromEnv, hasProxyConfiguration } from './proxy-env.js';
import { UsageError } from './usage-error.js';
import { withFix, writeJson } from './writing-contract.js';

export { applyProxyFromEnv };

export const CLI_VERSION_FALLBACK = '0.0.0-private';

export function packageVersionFromText(manifestText: string): string {
  try {
    const parsed: unknown = JSON.parse(manifestText);
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      const version = (parsed as { readonly version?: unknown }).version;
      if (typeof version === 'string' && version.trim()) {
        return version.trim();
      }
    }
  } catch {
    // Source and private worktrees may not have a release version yet.
  }
  return CLI_VERSION_FALLBACK;
}

export function resolveCliVersion(
  manifestPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../package.json'
  )
): string {
  try {
    return packageVersionFromText(readFileSync(manifestPath, 'utf8'));
  } catch {
    return CLI_VERSION_FALLBACK;
  }
}

const CLI_VERSION = resolveCliVersion();

export interface CliOutput {
  write(chunk: string): unknown;
  readonly isTTY?: boolean;
}

export interface CliDependencies {
  readonly fetchImpl?: FetchImplementation;
  readonly stdout?: CliOutput;
  readonly stderr?: CliOutput;
  readonly stdin?: NodeJS.ReadableStream;
  readonly homeDir?: string;
  readonly workerToken?: string;
  readonly mesh?: MeshDependencies;
  readonly signal?: AbortSignal;
  /** Whole-request deadline; tests shorten it to exercise hangs quickly. */
  readonly timeoutMs?: number;
}

type CliValues = {
  readonly baseUrl?: string;
  readonly debug?: boolean;
  readonly flags: Readonly<Record<string, string | undefined>>;
  readonly meshFlags: Readonly<Record<string, string | undefined>>;
  readonly dir?: string;
  readonly fleet?: boolean;
  readonly full?: boolean;
  readonly help?: boolean;
  readonly json?: boolean;
  readonly version?: boolean;
};

/** `JOVIE_TIMEOUT_MS` bounds every request (1s-120s); CI shortens it. */
export function timeoutFromEnv(
  value = process.env.JOVIE_TIMEOUT_MS
): number | undefined {
  if (value === undefined || value === '') return undefined;
  const ms = Number(value);
  if (!Number.isInteger(ms) || ms < 1_000 || ms > 120_000) {
    throw new UsageError(
      'Invalid JOVIE_TIMEOUT_MS',
      'Set it to a whole number from 1000 to 120000'
    );
  }
  return ms;
}

async function withProcessAbortSignal<T>(
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const signals = ['SIGINT', 'SIGTERM'] as const;
  for (const name of signals) process.once(name, abort);
  try {
    return await run(controller.signal);
  } finally {
    for (const name of signals) process.off(name, abort);
  }
}

function writeLine(output: CliOutput, value: string): void {
  output.write(`${value}\n`);
}

function writeText(output: CliOutput, value: string): void {
  output.write(value.endsWith('\n') ? value : `${value}\n`);
}

/** Stack and cause chain, only behind --debug; secrets are still redacted. */
export function debugDetail(error: unknown): string {
  const lines: string[] = [];
  for (let current = error, depth = 0; current && depth < 5; depth++) {
    lines.push(
      depth === 0 ? '' : 'Caused by:',
      current instanceof Error
        ? (current.stack ?? `${current.name}: ${current.message}`)
        : String(current)
    );
    current = (current as { cause?: unknown }).cause;
  }
  return safeDiagnostic(lines.filter(Boolean).join('\n'));
}

function errorPayload(error: unknown) {
  const message = displayValue(
    error instanceof Error ? error.message : String(error),
    1_000
  );
  if (error instanceof JovieRequestError) {
    return {
      code: error.code,
      message,
      ...(error.apiCode ? { apiCode: error.apiCode } : {}),
      ...(error.retryable === undefined ? {} : { retryable: error.retryable }),
      ...(error.status === undefined ? {} : { status: error.status }),
      ...(error.responseBody
        ? { responseBody: displayValue(error.responseBody, 1_000) }
        : {}),
      ...(error.retryAfterSeconds === undefined
        ? {}
        : { retryAfterSeconds: error.retryAfterSeconds }),
    };
  }

  if (error instanceof JovieInputError || error instanceof UsageError)
    return { code: error.code, message };

  return {
    code: 'CLI_ERROR',
    message: withFix(
      `Command failed: ${displayValue(message, 160)}`,
      'Rerun with `--debug` to see details'
    ),
  };
}

function writeError(
  error: unknown,
  json: boolean,
  stdout: CliOutput,
  stderr: CliOutput
): void {
  const payload = errorPayload(error);
  if (json) writeJson(stdout, { error: payload });
  else writeLine(stderr, displayValue(payload.message, 320));
}

/** Command flags declared in the table (e.g. --title), parsed as strings. */
const COMMAND_FLAG_NAMES = [
  ...new Set(
    COMMANDS.flatMap(command => command.flags ?? [])
      .filter(flag => !flag.boolean)
      .map(flag => flag.name)
  ),
];
/** Value-less command switches (e.g. --batch), parsed as booleans. */
const COMMAND_BOOLEAN_FLAG_NAMES = [
  ...new Set(
    COMMANDS.flatMap(command => command.flags ?? [])
      .filter(flag => flag.boolean)
      .map(flag => flag.name)
  ),
];

function strayFlags(
  flags: Readonly<Record<string, unknown>>,
  allowed: readonly string[]
): boolean {
  return Object.keys(flags).some(name => !allowed.includes(name));
}

function commandFamily(argv: readonly string[]): string | undefined {
  const stringOptions = new Set([
    'base-url',
    'dir',
    ...COMMAND_FLAG_NAMES,
    ...MESH_FLAG_NAMES,
  ]);
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === '--') return argv[index + 1];
    if (!token.startsWith('-') || token === '-') return token;
    if (
      token.startsWith('--') &&
      !token.includes('=') &&
      stringOptions.has(token.slice(2))
    )
      index++;
  }
  return undefined;
}

function machineOutput(argv: readonly string[], stdout?: CliOutput): boolean {
  const doubleDash = argv.indexOf('--');
  const flags = doubleDash < 0 ? argv : argv.slice(0, doubleDash);
  if (flags.includes('--json')) return true;
  const family = commandFamily(argv);
  if (
    flags.includes('--batch') ||
    ((family === 'link' || family === 'music') &&
      flags.some(flag => /^--input(?:=|$)/.test(flag)))
  )
    return true;
  return (
    !flags.includes('--text') &&
    (stdout === process.stdout
      ? stdout.isTTY !== true
      : stdout?.isTTY === false)
  );
}

function parseCliArgs(argv: readonly string[]): {
  readonly values: CliValues;
  readonly positionals: readonly string[];
} {
  const parsed = parseArgs({
    args: [...argv],
    options: {
      'base-url': { type: 'string' },
      debug: { type: 'boolean' },
      dir: { type: 'string' },
      fleet: { type: 'boolean' },
      full: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      json: { type: 'boolean' },
      text: { type: 'boolean' },
      version: { type: 'boolean', short: 'v' },
      ...Object.fromEntries(
        [...MESH_BOOLEAN_FLAG_NAMES, ...COMMAND_BOOLEAN_FLAG_NAMES].map(
          name => [name, { type: 'boolean' as const }]
        )
      ),
      ...Object.fromEntries(
        [...COMMAND_FLAG_NAMES, ...MESH_FLAG_NAMES].map(name => [
          name,
          { type: 'string' as const },
        ])
      ),
    },
    allowPositionals: true,
    strict: true,
  });

  const values = parsed.values as Record<string, unknown> & {
    readonly 'base-url'?: string;
    readonly debug?: boolean;
    readonly dir?: string;
    readonly fleet?: boolean;
    readonly full?: boolean;
    readonly help?: boolean;
    readonly json?: boolean;
    readonly version?: boolean;
  };

  return {
    values: {
      baseUrl: values['base-url'],
      debug: values.debug,
      flags: Object.fromEntries([
        ...COMMAND_FLAG_NAMES.filter(name => values[name] !== undefined).map(
          name => [name, String(values[name])]
        ),
        ...COMMAND_BOOLEAN_FLAG_NAMES.filter(name => values[name] === true).map(
          name => [name, 'true']
        ),
      ]),
      meshFlags: Object.fromEntries([
        ...MESH_FLAG_NAMES.filter(name => values[name] !== undefined).map(
          name => [name, String(values[name])]
        ),
        ...MESH_BOOLEAN_FLAG_NAMES.filter(name => values[name] === true).map(
          name => [name, 'true']
        ),
      ]),
      dir: values.dir,
      fleet: values.fleet,
      full: values.full,
      help: values.help,
      json: values.json,
      version: values.version,
    },
    positionals: linkAlias(parsed.positionals),
  };
}

async function execute(
  positionals: readonly string[],
  values: CliValues,
  dependencies: CliDependencies
): Promise<string | unknown> {
  const baseUrl = normalizeBaseUrl(values.baseUrl);
  const [first] = positionals;

  if (positionals.length === 1 && ['skill', 'init'].includes(first ?? '')) {
    if (
      values.full ||
      Object.keys(values.flags).length ||
      (first === 'skill' && values.dir)
    )
      throw new UsageError('Unsupported option for this command.');
  }
  if (first === 'mesh') {
    // Shared names (--kind) parse into both sets; only foreign ones are stray.
    if (
      values.full ||
      values.dir ||
      strayFlags(values.flags, [...MESH_FLAG_NAMES, ...MESH_BOOLEAN_FLAG_NAMES])
    )
      throw new UsageError('Unsupported option for mesh.');
    const watching = positionals[1] === 'watch';
    const { runMesh } = await import('./mesh.js');
    const mesh = {
      userAgent: `jovie-cli/${CLI_VERSION}`,
      ...dependencies.mesh,
    };
    if (!watching) return runMesh(positionals, values.meshFlags, mesh);
    const watch = (signal: AbortSignal) =>
      runMesh(
        positionals,
        values.json ? { ...values.meshFlags, json: 'true' } : values.meshFlags,
        {
          emit: line => writeLine(dependencies.stdout ?? process.stdout, line),
          ...mesh,
          signal,
        }
      );
    if (mesh.signal) await watch(mesh.signal);
    else await withProcessAbortSignal(watch);
    return undefined;
  }
  if (strayFlags(values.meshFlags, COMMAND_FLAG_NAMES))
    throw new UsageError('Mesh options are only supported by mesh commands.');
  if (positionals.length === 1 && first === 'skill') {
    const { SKILL_MD } = await import('./skill.js');
    return SKILL_MD;
  }
  if (positionals.length === 1 && first === 'init') {
    const [{ installSkill }, os] = await Promise.all([
      import('./init.js'),
      import('node:os'),
    ]);
    const result = installSkill(
      dependencies.homeDir ?? os.homedir(),
      values.dir
    );
    if (!result.installed.length)
      throw new UsageError(
        'No supported agent found',
        'Pass `--dir <path>` to install in a skills directory'
      );
    return result;
  }

  const command = findCommand(positionals);
  if (!command) {
    const family = COMMANDS.filter(
      entry => !entry.internal && entry.path[0] === first
    );
    if (family.length && positionals.length === 1) {
      throw new UsageError(
        `Missing subcommand for ${first}`,
        `Run \`jovie ${family[0].path.join(' ')} --help\` to see its options`
      );
    }
    throw new UsageError(
      `Unknown command: ${displayValue(positionals.join(' '), 80)}`
    );
  }
  const batchRequested =
    command.batch === true &&
    (values.flags.batch === 'true' || values.flags.input !== undefined);
  if (batchRequested && positionals.length !== command.path.length) {
    throw new UsageError(
      'Batch mode does not take a positional input',
      'Pass inputs through stdin or `--input <file>`'
    );
  }
  const expectedLength = command.arg ? 3 : 2;
  if (!batchRequested && command.arg && positionals.length < expectedLength) {
    throw new UsageError(
      `Missing argument <${command.arg.name}>`,
      `Run \`jovie ${command.path.join(' ')} <${command.arg.name}>\` with a value`
    );
  }
  if (!batchRequested && positionals.length !== expectedLength) {
    throw new UsageError(
      `Too many arguments for ${command.path.join(' ')}`,
      'Quote values that contain spaces or remove extra arguments'
    );
  }
  if (values.full && !command.acceptsFull) {
    throw new UsageError(
      '`--full` is not supported here',
      'Run `jovie docs llms --full`'
    );
  }
  const declared = new Set((command.flags ?? []).map(flag => flag.name));
  const stray = Object.keys(values.flags).find(name => !declared.has(name));
  if (stray) {
    throw new UsageError(
      `--${stray} is not supported by ${command.path.join(' ')}`
    );
  }
  if (batchRequested) {
    if (values.flags.batch === 'true' && values.flags.input !== undefined)
      throw new UsageError(
        'Batch input sources conflict',
        'Use `--batch` for stdin or `--input <file>` for a file'
      );
    return runBatchCommand({
      command,
      flags: values.flags,
      source: values.flags.batch === 'true' ? undefined : values.flags.input,
      concurrency: values.flags.concurrency,
      options: resourceOptions(dependencies, baseUrl),
      stdin: dependencies.stdin,
      stdout: dependencies.stdout ?? process.stdout,
    });
  }
  if (values.flags.concurrency !== undefined)
    throw new UsageError(
      '--concurrency is only supported with --batch or --input.'
    );
  return command.run(
    {
      arg: positionals[2],
      full: values.full === true,
      json: values.json === true,
      flags: values.flags,
      meta: { channel: 'cli', version: CLI_VERSION },
    },
    resourceOptions(dependencies, baseUrl)
  );
}

function resourceOptions(
  dependencies: CliDependencies,
  baseUrl: string
): ResourceOptions {
  return {
    baseUrl,
    workerToken: dependencies.workerToken ?? process.env.JOVIE_WORKER_TOKEN,
    fetchImpl: dependencies.fetchImpl,
    signal: dependencies.signal,
    timeoutMs: dependencies.timeoutMs ?? timeoutFromEnv(),
    userAgent: `jovie-cli/${CLI_VERSION}`,
  };
}

export async function runCli(
  argv: readonly string[],
  dependencies: CliDependencies = {}
): Promise<number> {
  const stdout = dependencies.stdout ?? process.stdout;
  const stderr = dependencies.stderr ?? process.stderr;
  const requestedJson = machineOutput(argv, dependencies.stdout);
  let internalInvocation = COMMANDS.some(
    command => command.internal && command.path[0] === commandFamily(argv)
  );
  let parsed: ReturnType<typeof parseCliArgs>;

  try {
    parsed = parseCliArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // parseArgs explains positional escaping, which hides the actual problem.
    const usageError = new UsageError(
      message.replace(/^Unknown option '([^']+)'\..*$/s, 'Unknown option $1.')
    );
    writeError(usageError, requestedJson, stdout, stderr);
    return internalInvocation ? 3 : 2;
  }

  const { positionals } = parsed;
  const values = {
    ...parsed.values,
    json: positionals[0] === 'mcp' ? parsed.values.json : requestedJson,
  };
  internalInvocation = COMMANDS.some(
    command => command.internal && command.path[0] === positionals[0]
  );
  if (values.version) {
    if (requestedJson) writeJson(stdout, { version: CLI_VERSION });
    else writeLine(stdout, CLI_VERSION);
    return 0;
  }

  if (
    values.help ||
    positionals.length === 0 ||
    (positionals.length === 1 && positionals[0] === 'help')
  ) {
    const showFleet = Boolean(
      values.fleet ?? dependencies.workerToken ?? process.env.JOVIE_WORKER_TOKEN
    );
    const content = usage(showFleet, process.env, positionals);
    if (requestedJson) writeJson(stdout, { content });
    else writeText(stdout, content);
    return 0;
  }

  if (positionals.length === 1 && positionals[0] === 'mcp') {
    try {
      if (
        values.full ||
        values.json ||
        values.dir ||
        Object.keys(values.flags).length
      )
        throw new UsageError('Unsupported option for mcp.');
      const { serveMcp } = await import('./mcp.js');
      await serveMcp((dependencies.stdin ?? process.stdin) as never, stdout, {
        version: CLI_VERSION,
        workerToken: dependencies.workerToken ?? process.env.JOVIE_WORKER_TOKEN,
        operatorToken: process.env.FLEET_AUDIT_READ_TOKEN || undefined,
        baseUrl: normalizeBaseUrl(values.baseUrl),
        timeoutMs: dependencies.timeoutMs ?? timeoutFromEnv(),
        fetchImpl: dependencies.fetchImpl,
      });
      return 0;
    } catch (error) {
      writeError(error, requestedJson, stdout, stderr);
      return 2;
    }
  }

  try {
    const result = await execute(positionals, values, dependencies);
    if (result instanceof CliOutcome) return result.write(stdout, stderr);
    if (typeof result === 'string') {
      if (values.json) {
        writeJson(stdout, { content: result });
      } else {
        writeText(stdout, result);
      }
    } else if (result !== undefined) {
      if (values.json) writeJson(stdout, result);
      else writeLine(stdout, JSON.stringify(result, null, 2));
    }
    if (
      internalInvocation &&
      result &&
      typeof result === 'object' &&
      'status' in result
    ) {
      const status = (result as { status: string }).status;
      return status === 'completed' || status === 'handoff'
        ? 0
        : status === 'unavailable'
          ? 2
          : status === 'in_progress'
            ? 3
            : 1;
    }
    return 0;
  } catch (error) {
    writeError(error, requestedJson, stdout, stderr);
    if (values.debug) writeLine(stderr, debugDetail(error));
    if (internalInvocation) return 3;
    if (error instanceof LinkRequestError) return error.exitCode;
    return error instanceof UsageError || error instanceof JovieInputError
      ? 2
      : 1;
  }
}

/** Oldest Node major the CLI runs on; enforced before any command executes. */
export const MIN_NODE_MAJOR = 22;

export function unsupportedNodeMessage(
  version = process.versions.node
): string | undefined {
  const major = Number.parseInt(version.split('.')[0] ?? '', 10);
  return major >= MIN_NODE_MAJOR
    ? undefined
    : `Jovie needs Node.js ${MIN_NODE_MAJOR}+ (found v${version}). Install it from https://nodejs.org.`;
}

/**
 * True when this module is the process entrypoint. npm's Windows shims and
 * symlinked global bins pass a different spelling of the same file, so compare
 * real paths, case-insensitively on Windows, and never throw from an import.
 */
export function isEntrypoint(
  moduleUrl: string,
  argv1: string | undefined,
  platform: NodeJS.Platform = process.platform,
  realpath: (path: string) => string = realpathSync
): boolean {
  if (!argv1) return false;
  try {
    const self = realpath(fileURLToPath(moduleUrl));
    const entry = realpath(resolve(argv1));
    return platform === 'win32'
      ? self.toLowerCase() === entry.toLowerCase()
      : self === entry;
  } catch {
    return false;
  }
}

/**
 * Exit code + report for a bug that escaped runCli (JOV-13096): a closed pipe
 * is a hung-up consumer, exit with the pending code; anything else is a real
 * bug: one redacted line, exit 1.
 */
export function fatalExitCode(
  argv: readonly string[],
  error: unknown,
  stdout: CliOutput = process.stdout,
  stderr: CliOutput = process.stderr
): number {
  if (isClosedPipeError(error)) return Number(process.exitCode ?? 0);
  reportFatal(argv, error, stdout, stderr);
  return 1;
}

/** Last-resort report for a bug that escaped runCli: one line, exit 1. */
export function reportFatal(
  argv: readonly string[],
  error: unknown,
  stdout: CliOutput = process.stdout,
  stderr: CliOutput = process.stderr
): void {
  const message = `Jovie stopped: ${displayValue(
    error instanceof Error ? error.message : String(error),
    200
  )}. Rerun with \`--debug\` to see details.`;
  try {
    if (machineOutput(argv, stdout))
      writeJson(stdout, { error: { code: 'CLI_ERROR', message } });
    else writeLine(stderr, message);
    if (argv.slice(0, argv.indexOf('--') < 0 ? argv.length : argv.indexOf('--')).includes('--debug'))
      writeLine(stderr, debugDetail(error));
  } catch {
    // Output is gone; the exit code still reports the failure.
  }
}

if (isEntrypoint(import.meta.url, process.argv[1])) {
  const argv = process.argv.slice(2);
  const onClosedPipe = closedPipeListener(code => process.exit(code));
  process.stdout.on('error', onClosedPipe);
  process.stderr.on('error', onClosedPipe);
  const fatal = (error: unknown) => {
    const code = fatalExitCode(argv, error);
    process.exitCode = code;
    // A report gets 50ms to flush; a hung-up consumer exits immediately.
    if (code > 0) setTimeout(() => process.exit(1), 50).unref();
    else process.exit(0);
  };
  process.on('uncaughtException', fatal);
  process.on('unhandledRejection', fatal);
  const unsupported = unsupportedNodeMessage();
  if (unsupported) {
    if (machineOutput(argv, process.stdout))
      writeJson(process.stdout, {
        error: { code: 'CLI_ERROR', message: unsupported },
      });
    else writeLine(process.stderr, unsupported);
    process.exitCode = 1;
  } else {
    try {
      if (hasProxyConfiguration(process.env)) {
        const http = await import('node:http');
        applyProxyFromEnv(http, process.env, process.stderr);
      }
      runCli(argv, { stdout: process.stdout }).then(code => {
        process.exitCode = code;
      }, fatal);
    } catch {
      // Proxy parser errors can include the URL, including its credentials.
      const error = new JovieInputError(
        'Invalid proxy configuration. Check HTTP_PROXY and HTTPS_PROXY.'
      );
      writeError(
        error,
        machineOutput(argv, process.stdout),
        process.stdout,
        process.stderr
      );
      process.exitCode = COMMANDS.some(
        command => command.internal && command.path[0] === commandFamily(argv)
      )
        ? 3
        : 2;
    }
  }
}
