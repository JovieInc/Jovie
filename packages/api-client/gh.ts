/**
 * `gh` through the ledger, for shell steps and scripts that still shell out:
 * admission by priority, failure classification from gh's text, headers read
 * via `gh api --include`, bounded retries, and exit 75 when deferred.
 */
import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EX_TEMPFAIL } from './client.ts';
import {
  CONTRACT,
  type PriorityName,
  priorityPolicy,
  providerSpec,
} from './contract.ts';
import {
  classifyFailure,
  type Failure,
  type HeaderBag,
  type Observation,
  parseBudget,
} from './headers.ts';
import {
  backoffMs,
  bump,
  credentialState,
  decide,
  observe,
  recordOutcome,
} from './policy.ts';
import { defaultStore, hashCredential, type LedgerStore } from './store.ts';

export interface GhResult {
  readonly code: number;
  /**
   * UTF-8 text for JSON responses. Artifact `/zip` bodies are captured as a
   * latin1 string (lossless byte↔string) so callers that write with
   * `Buffer.from(stdout, 'latin1')` keep a valid archive.
   */
  readonly stdout: string;
  readonly stderr: string;
}

export type GhRunner = (
  args: readonly string[],
  env: NodeJS.ProcessEnv
) => Promise<GhResult>;

/** Artifact zip bodies are binary; gh refuses pipes and UTF-8 decode corrupts them. */
export function ghWantsFileStdout(args: readonly string[]): boolean {
  return args.some(
    arg => typeof arg === 'string' && /\/zip$/.test(arg.split('?')[0] ?? '')
  );
}

/** Decode stdout to bytes — latin1 for `/zip`, UTF-8 otherwise. */
export function ghStdoutBytes(stdout: string, args: readonly string[]): Buffer {
  return Buffer.from(stdout, ghWantsFileStdout(args) ? 'latin1' : 'utf8');
}
export interface RunGhOptions {
  readonly priority?: PriorityName;
  readonly credential?: string;
  readonly store?: LedgerStore;
  readonly env?: NodeJS.ProcessEnv;
  readonly run?: GhRunner;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
  readonly maxAttempts?: number;
  readonly maxWaitMs?: number;
  readonly log?: (line: string) => void;
}

const GH_TRANSIENT =
  /HTTP 50[0234]|timed? ?out|unexpected EOF|connection reset|stream error|couldn't respond|ECONNRESET|ETIMEDOUT|EAI_AGAIN|Bad Gateway|Service Unavailable|invalid character '<'/i;
const WRITE_FLAGS = new Set([
  '-X',
  '--method',
  '-f',
  '-F',
  '--field',
  '--raw-field',
  '--input',
]);
const READ_PORCELAIN = new Set(['list', 'view', 'checks', 'status', 'diff']);

/** Which bucket a gh invocation draws on, and whether it mutates. */
export function ghShape(args: readonly string[]): {
  resource: string;
  write: boolean;
  idempotent: boolean;
  cost?: number;
} {
  const logArgs =
    (args.length === 7 || args.length === 9) &&
    args[2] === '--repo' &&
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(args[3] ?? '')
      ? [...args.slice(0, 2), ...args.slice(4)]
      : args;
  if (
    logArgs[0] === 'run' &&
    logArgs[1] === 'download' &&
    /^[1-9][0-9]*$/.test(logArgs[2] ?? '')
  ) {
    return { resource: 'core', write: false, idempotent: true, cost: 1 };
  }
  if (
    (logArgs.length === 5 ||
      (logArgs.length === 7 &&
        logArgs[4] === '--attempt' &&
        /^[1-9][0-9]*$/.test(logArgs[5] ?? ''))) &&
    logArgs[0] === 'run' &&
    logArgs[1] === 'view' &&
    logArgs[2] === '--job' &&
    /^[1-9][0-9]*$/.test(logArgs[3] ?? '') &&
    ['--log', '--log-failed'].includes(logArgs[logArgs.length - 1] ?? '')
  ) {
    // Per-job logs use REST, returning before the summary's GraphQL PR lookup.
    // gh 2.103 cold cache: job, run/attempt, workflow, ZIP, per-job fallback.
    return { resource: 'core', write: false, idempotent: true, cost: 5 };
  }
  if (args[0] === 'api') {
    const target =
      args.find(
        (a, i) =>
          i > 0 && !a.startsWith('-') && !WRITE_FLAGS.has(args[i - 1] ?? '')
      ) ?? '';
    const methodIndex = args.findIndex(a => a === '-X' || a === '--method');
    const method =
      methodIndex >= 0 ? (args[methodIndex + 1] ?? 'GET').toUpperCase() : null;
    if (target === 'graphql') {
      const mutation = args.some(a => /\bmutation\b/.test(a));
      return { resource: 'graphql', write: mutation, idempotent: !mutation };
    }
    const hasFields = args.some(
      a => WRITE_FLAGS.has(a) && a !== '-X' && a !== '--method'
    );
    const effective = method ?? (hasFields ? 'POST' : 'GET');
    const write = effective !== 'GET' && effective !== 'HEAD';
    return {
      resource: target.replace(/^\//, '').startsWith('search/')
        ? 'search'
        : 'core',
      write,
      idempotent: !write || effective === 'PUT' || effective === 'DELETE',
      // GET /rate_limit is exempt from primary quota, never secondary limits.
      ...(effective === 'GET' &&
      !args.includes('--hostname') &&
      !args.some(arg =>
        /^(?:--(?:hostname|method|field|raw-field|input)=|-X.|-[fF].)/.test(arg)
      ) &&
      [
        'rate_limit',
        '/rate_limit',
        'https://api.github.com/rate_limit',
      ].includes(target)
        ? { cost: 0 }
        : {}),
    };
  }
  const read = args[0] === 'search' || READ_PORCELAIN.has(args[1] ?? '');
  return { resource: 'graphql', write: !read, idempotent: read };
}

/** `gh api -i` output: status line + headers, blank line, body. */
export function splitIncluded(
  stdout: string
): { headers: Record<string, string>; body: string } | null {
  if (!/^HTTP\/[\d.]+ \d{3}/.test(stdout)) return null;
  const end = stdout.search(/\r?\n\r?\n/);
  if (end < 0) return null;
  const headers: Record<string, string> = {};
  for (const line of stdout.slice(0, end).split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(':');
    if (colon > 0)
      headers[line.slice(0, colon).trim().toLowerCase()] = line
        .slice(colon + 1)
        .trim();
  }
  return { headers, body: stdout.slice(end).replace(/^\r?\n\r?\n/, '') };
}

function capturePipe(
  args: readonly string[],
  env: NodeJS.ProcessEnv
): Promise<GhResult> {
  return new Promise(resolve => {
    const child = spawn('gh', [...args], {
      env,
      stdio: ['inherit', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', c => out.push(c));
    child.stderr.on('data', c => err.push(c));
    child.on('error', e =>
      resolve({ code: 127, stdout: '', stderr: String(e) })
    );
    child.on('close', code =>
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      })
    );
  });
}

function captureToFile(
  args: readonly string[],
  env: NodeJS.ProcessEnv
): Promise<GhResult> {
  return new Promise(resolve => {
    const file = join(
      tmpdir(),
      `gh-body-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.bin`
    );
    let fd: number;
    try {
      fd = openSync(file, 'w');
    } catch (error) {
      resolve({ code: 127, stdout: '', stderr: String(error) });
      return;
    }
    let child;
    try {
      child = spawn('gh', [...args], {
        env,
        stdio: ['inherit', fd, 'pipe'],
      });
    } catch (error) {
      closeSync(fd);
      try {
        unlinkSync(file);
      } catch {
        // best-effort cleanup
      }
      resolve({ code: 127, stdout: '', stderr: String(error) });
      return;
    }
    closeSync(fd);
    const stderr = child.stderr;
    if (!stderr) {
      child.kill();
      try {
        unlinkSync(file);
      } catch {
        // best-effort cleanup
      }
      resolve({
        code: 127,
        stdout: '',
        stderr: 'gh stderr pipe missing',
      });
      return;
    }
    const err: Buffer[] = [];
    let settled = false;
    const finish = (code: number, message: string) => {
      if (settled) return;
      settled = true;
      let bytes = Buffer.alloc(0);
      try {
        bytes = readFileSync(file);
      } catch {
        bytes = Buffer.alloc(0);
      }
      try {
        unlinkSync(file);
      } catch {
        // The body was already read, or the file was never created.
      }
      // latin1 is a 1:1 byte map; UTF-8 would corrupt zip local headers.
      resolve({ code, stdout: bytes.toString('latin1'), stderr: message });
    };
    stderr.on('data', c => err.push(c));
    child.on('error', e => finish(127, String(e)));
    child.on('close', code =>
      finish(code ?? 1, Buffer.concat(err).toString('utf8'))
    );
  });
}

const defaultRun: GhRunner = (args, env) =>
  ghWantsFileStdout(args) ? captureToFile(args, env) : capturePipe(args, env);

export function ghCredential(env: NodeJS.ProcessEnv): string {
  if (env.JOVIE_GITHUB_CREDENTIAL) return env.JOVIE_GITHUB_CREDENTIAL;
  const token = env.GH_TOKEN || env.GITHUB_TOKEN;
  return token ? hashCredential('github', token) : 'gh-cli-login';
}

/** Only the exact rate_limit response can describe other resources. */
function quotaObservations(body: string): Observation[] {
  let resources: Record<string, Record<string, number>>;
  try {
    resources = JSON.parse(body)?.resources;
  } catch {
    return [];
  }
  if (!resources || typeof resources !== 'object') return [];
  const observations: Observation[] = [];
  for (const resource of ['core', 'graphql', 'search']) {
    const row = resources[resource];
    if (
      !row ||
      !['limit', 'remaining', 'reset'].every(
        key => Number.isSafeInteger(row[key]) && row[key]! >= 0
      ) ||
      row.remaining! > row.limit!
    )
      continue;
    observations.push({
      resource,
      limit: row.limit!,
      remaining: row.remaining!,
      resetAt: row.reset! * 1000,
    });
  }
  return observations;
}

export async function runGh(
  args: readonly string[],
  options: RunGhOptions = {}
): Promise<GhResult & { deferred: boolean }> {
  const wantsFile = ghWantsFileStdout(args);
  const env: NodeJS.ProcessEnv = {
    ...(options.env ?? process.env),
    NO_COLOR: '1',
  };
  // gh 2.102 treats every GH_FORCE_TTY value as a terminal and refuses
  // application/zip. JSON calls still force tty off so the body stays text.
  if (wantsFile) delete env.GH_FORCE_TTY;
  else env.GH_FORCE_TTY = '0';
  const spec = providerSpec('github');
  const store = options.store ?? defaultStore(env);
  const persistenceFailures = () =>
    (store as LedgerStore & { unpersisted?: number }).unpersisted ?? 0;
  const credential = options.credential ?? ghCredential(env);
  const priority = options.priority ?? 'default';
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const random = options.random ?? Math.random;
  const log =
    options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const maxAttempts = options.maxAttempts ?? CONTRACT.defaults.maxAttempts;
  const deadline =
    now() +
    (options.maxWaitMs ??
      CONTRACT.defaults.maxWaitMs[priorityPolicy(priority).class]);
  const shape = ghShape(args);
  const include =
    args[0] === 'api' &&
    !wantsFile &&
    !args.some(
      a =>
        a === '--paginate' ||
        a === '-i' ||
        a === '--include' ||
        a === '--silent'
    );
  const argv = include ? ['api', '--include', ...args.slice(1)] : [...args];
  const defer = (reason: string, retryAt: number | null) => {
    log(
      `::warning::github-quota-deferred: gh ${args.slice(0, 2).join(' ')} ${reason}${retryAt ? ` until ${new Date(retryAt).toISOString()}` : ''}; not a verdict on this change.`
    );
    return { code: EX_TEMPFAIL, stdout: '', stderr: reason, deferred: true };
  };
  const inLedger = <T>(
    fn: (s: ReturnType<typeof credentialState>, at: number) => T
  ) =>
    store.transact('github', ledger => {
      const at = now();
      return fn(credentialState(ledger, credential, at), at);
    });

  for (let attempt = 0; ; ) {
    const unpersisted = persistenceFailures();
    const decision = await inLedger((s, at) => {
      const d = decide(
        s,
        {
          priority,
          // A free quota observation still passes the same circuit breaker.
          costs: shape.cost === 0 ? {} : { [shape.resource]: shape.cost ?? 1 },
          write: shape.write,
          minWriteIntervalMs: spec.minWriteIntervalMs,
        },
        at
      );
      if (d.action !== 'go')
        bump(s, priority, d.action === 'shed' ? 'shed' : 'waited', at);
      return d;
    });
    if (persistenceFailures() !== unpersisted)
      return defer('ledger-admission-unpersisted', now() + 1000);
    if (decision.action === 'shed')
      return defer(`shed (${decision.reason})`, decision.until);
    if (decision.action === 'wait') {
      const until = decision.until ?? now() + 1000;
      if (until > deadline)
        return defer(`waits past budget (${decision.reason})`, until);
      await sleep(Math.max(0, until - now()));
      continue;
    }
    attempt += 1;
    const result = await (options.run ?? defaultRun)(argv, env);
    const included = include ? splitIncluded(result.stdout) : null;
    const headers: HeaderBag = included?.headers ?? null;
    const status = included
      ? Number(/^HTTP\/[\d.]+ (\d{3})/.exec(result.stdout)?.[1])
      : result.code === 0
        ? 200
        : null;
    const body = included ? included.body : result.stdout;
    const at = now();
    const failure: Failure =
      result.code === 0
        ? { kind: 'none', retryAtMs: null }
        : classifyFailure(spec, {
            status,
            headers,
            // Zip failures are rare; latin1 error text is still readable enough.
            text: `${result.stderr}\n${body}`,
            nowMs: at,
          });
    // Without HTTP evidence, only gh's known transport wording is transient.
    const kind =
      failure.kind === 'transient' &&
      status === null &&
      !GH_TRANSIENT.test(result.stderr)
        ? 'client'
        : failure.kind;
    // A primary-free endpoint cannot spend core quota. If a server throttle
    // carries an empty core header, keep the secondary breaker authoritative
    // and preserve the full provider reset/backoff window for free probes.
    const freeProbeThrottle = shape.cost === 0 && kind === 'primary';
    const settled: Failure = {
      kind: freeProbeThrottle ? 'secondary' : kind,
      retryAtMs: failure.retryAtMs,
    };
    const observations = parseBudget(spec, headers, at, shape.resource);
    if (result.code === 0 && shape.cost === 0) {
      const headerResources = new Set(observations.map(row => row.resource));
      observations.push(
        ...quotaObservations(body).filter(
          row => !headerResources.has(row.resource)
        )
      );
    }
    await inLedger((s, t) => {
      observe(s, observations, t, true);
      return recordOutcome(
        s,
        {
          priority,
          resource: shape.resource,
          failure: settled,
          probe: decision.probe,
        },
        t
      );
    });
    if (settled.kind === 'none' || settled.kind === 'client')
      return { ...result, stdout: body, deferred: false };
    if (settled.kind === 'transient' && !shape.idempotent)
      return { ...result, stdout: body, deferred: false };
    const delay = backoffMs(attempt, settled, now(), random);
    if (attempt >= maxAttempts || now() + delay > deadline) {
      return defer(
        `${settled.kind} after ${attempt} attempt(s)`,
        settled.retryAtMs
      );
    }
    await sleep(delay);
  }
}
