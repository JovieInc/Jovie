#!/usr/bin/env node
// api-budget: github-user-core 10/hr - manual only, never scheduled: one secret write per GitHub target per run, a run names one to three GitHub targets
/**
 * Write one secret to its native stores (JOV-16777, docs/SECRETS.md).
 *
 * Tim, 2026-12-06: "use cloudflare cli and vercel nad github cli to set.
 * doppler is maxed out." Each platform's own store is the source of truth for
 * what runs there, so a secret is written once into every store that needs it
 * and is never read back.
 *
 *   pbpaste | pnpm secret:set R2_ACCESS_KEY_ID \
 *     --to vercel:production --to vercel:preview \
 *     --to "gh:JovieInc/Jovie@Production – jovie" \
 *     --to cf:jovie-mesh-hub
 *
 *   pnpm secret:set NAME --to vercel:production   # TTY: hidden prompt
 *
 * Targets:
 *   vercel:<environment>               linked Vercel project (or VERCEL_PROJECT_ID)
 *   vercel:<project-id>:<environment>  explicit project; VERCEL_ORG_ID from env
 *   gh:<owner/repo>                    GitHub Actions repository secret
 *   gh:<owner/repo>@<environment>      GitHub Actions environment secret
 *   gh-org:<org>                       GitHub Actions organization secret (private repos)
 *   cf:<worker>[@<wrangler-env>]       Cloudflare Worker secret
 *
 * The value only ever travels on stdin: it is never an argument, never logged,
 * and any CLI output is scrubbed of it before it is shown. Vercel Production and
 * Preview values are stored as write-only Secret; Development as readable Config,
 * because development values are what local and agent dev read.
 *
 * Every target ends in "ok" or a named failure, and the exit code is non-zero if
 * any target failed, with the exact retry line (Tim: nothing fails silently).
 */
import { spawn } from 'node:child_process';
import { runGh } from '../../packages/api-client/gh.ts';

const NAME_RE = /^[A-Z][A-Z0-9_]*$/;
const VERCEL_ENVS = new Set(['production', 'preview', 'development']);

export function parseTarget(spec) {
  const colon = spec.indexOf(':');
  if (colon < 1) throw new Error(`Unknown target "${spec}"`);
  const kind = spec.slice(0, colon);
  const rest = spec.slice(colon + 1);
  if (kind === 'vercel') {
    const parts = rest.split(':');
    const environment = parts.at(-1);
    const project = parts.length === 2 ? parts[0] : undefined;
    if (parts.length > 2 || !environment)
      throw new Error(`Bad Vercel target "${spec}"`);
    if (!VERCEL_ENVS.has(environment))
      throw new Error(
        `Vercel environment must be production, preview or development: "${spec}"`
      );
    return { kind, project, environment, spec };
  }
  if (kind === 'gh') {
    const [repo, environment] = splitAt(rest);
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
      throw new Error(`GitHub target needs owner/repo: "${spec}"`);
    return { kind, repo, environment, spec };
  }
  if (kind === 'gh-org') {
    if (!/^[\w.-]+$/.test(rest))
      throw new Error(`GitHub org target needs an org: "${spec}"`);
    return { kind, org: rest, spec };
  }
  if (kind === 'cf') {
    const [worker, environment] = splitAt(rest);
    if (!/^[\w-]+$/.test(worker))
      throw new Error(`Cloudflare target needs a Worker name: "${spec}"`);
    return { kind, worker, environment, spec };
  }
  throw new Error(`Unknown target "${spec}"`);
}

function splitAt(rest) {
  const at = rest.indexOf('@');
  if (at === -1) return [rest, undefined];
  const environment = rest.slice(at + 1);
  if (!environment) throw new Error(`Empty environment after "@" in "${rest}"`);
  return [rest.slice(0, at), environment];
}

/** The CLI call that writes `name` to `target`, reading the value from stdin. */
export function commandFor(target, name) {
  if (target.kind === 'vercel') {
    const type = target.environment === 'development' ? 'config' : 'secret';
    const env = target.project ? { VERCEL_PROJECT_ID: target.project } : {};
    return {
      cmd: 'vercel',
      args: [
        'env',
        'add',
        name,
        '--environment',
        target.environment,
        '--type',
        type,
        '--force',
        '--yes',
      ],
      env,
    };
  }
  if (target.kind === 'gh') {
    const args = ['secret', 'set', name, '--repo', target.repo];
    if (target.environment) args.push('--env', target.environment);
    return { cmd: 'gh', args, env: {} };
  }
  if (target.kind === 'gh-org') {
    return {
      cmd: 'gh',
      args: [
        'secret',
        'set',
        name,
        '--org',
        target.org,
        '--visibility',
        'private',
      ],
      env: {},
    };
  }
  const args = ['secret', 'put', name, '--name', target.worker];
  if (target.environment) args.push('--env', target.environment);
  return { cmd: 'wrangler', args, env: {} };
}

/** Replace every occurrence of the value (and each of its lines) in text. */
export function scrub(text, value) {
  let out = String(text ?? '');
  const needles = [value, ...value.split(/\r?\n/)]
    .map(s => s.trim())
    .filter(s => s.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const needle of needles) out = out.split(needle).join('[REDACTED]');
  return out;
}

export function parseArgs(argv) {
  const [name, ...rest] = argv;
  if (!name || !NAME_RE.test(name))
    throw new Error('First argument must be the secret NAME (A-Z, 0-9, _).');
  const targets = [];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--to') {
      const spec = rest[i + 1];
      if (!spec) throw new Error('--to needs a target');
      for (const one of spec.split(',')) targets.push(parseTarget(one.trim()));
      i += 1;
    } else if (arg.startsWith('--to=')) {
      for (const one of arg.slice(5).split(','))
        targets.push(parseTarget(one.trim()));
    } else {
      throw new Error(
        `Unexpected argument "${arg}". Pass the value on stdin, never as an argument.`
      );
    }
  }
  if (targets.length === 0) throw new Error('Name at least one --to target.');
  return { name, targets };
}

/** Spawn one CLI with the value on stdin; resolves { code, stdout, stderr }. */
export function spawnWithStdin(cmd, args, env, value) {
  return new Promise(resolve => {
    const child = spawn(cmd, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => {
      stdout += d;
    });
    child.stderr.on('data', d => {
      stderr += d;
    });
    child.on('error', err =>
      resolve({ code: 127, stdout, stderr: `${stderr}${err.message}` })
    );
    child.on('close', code => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.on('error', () => {});
    child.stdin.end(value);
  });
}

/**
 * GitHub writes go through the shared client (budget, ledger, breaker;
 * .claude/rules/external-apis.md) with a runner that pipes the value on stdin.
 * Vercel and Wrangler are spawned directly with the value on stdin.
 */
async function defaultRun({ cmd, args, env }, value) {
  const merged = { ...process.env, ...env };
  const result =
    cmd === 'gh'
      ? await runGh(args, {
          priority: 'repair',
          env: merged,
          run: (ghArgs, ghEnv) => spawnWithStdin('gh', ghArgs, ghEnv, value),
        })
      : await spawnWithStdin(cmd, args, merged, value);
  return { code: result.code, output: `${result.stdout}${result.stderr}` };
}

/** Write to every target; returns rows of { spec, ok, detail }. */
export async function setSecret({ name, targets, value, run = defaultRun }) {
  if (!value) throw new Error('Empty value on stdin; nothing was written.');
  const rows = [];
  for (const target of targets) {
    const call = commandFor(target, name);
    const { code, output } = await run(call, value);
    const detail = scrub(output, value)
      .trim()
      .split('\n')
      .slice(-3)
      .join(' | ');
    rows.push({ spec: target.spec, ok: code === 0, code, detail });
  }
  return rows;
}

export function report(name, rows) {
  const lines = rows.map(r =>
    r.ok
      ? `ok    ${name} -> ${r.spec}`
      : `FAIL  ${name} -> ${r.spec} (exit ${r.code})${r.detail ? `: ${r.detail}` : ''}`
  );
  const failed = rows.filter(r => !r.ok);
  if (failed.length)
    lines.push(
      `retry: <value source> | pnpm secret:set ${name} ${failed
        .map(r => `--to ${JSON.stringify(r.spec)}`)
        .join(' ')}`
    );
  return lines.join('\n');
}

/** Strip exactly one trailing newline (pbpaste, echo) and nothing else. */
export function normalizeValue(raw) {
  return raw.replace(/\r?\n$/, '');
}

async function readValue() {
  if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return normalizeValue(Buffer.concat(chunks).toString('utf8'));
  }
  process.stderr.write('Value (hidden, Enter to finish): ');
  return new Promise((resolve, reject) => {
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const onData = buf => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          done();
          return resolve(value);
        }
        if (ch === '\u0003') {
          done();
          return reject(new Error('Cancelled; nothing was written.'));
        }
        if (ch === '\u007f') value = value.slice(0, -1);
        else value += ch;
      }
    };
    const done = () => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stderr.write('\n');
    };
    process.stdin.on('data', onData);
  });
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`secret:set: ${err.message}`);
    process.exit(2);
  }
  const value = await readValue();
  const rows = await setSecret({ ...parsed, value });
  const out = report(parsed.name, rows);
  console.log(out);
  process.exit(rows.every(r => r.ok) ? 0 : 1);
}

if (
  process.argv[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href
) {
  main().catch(err => {
    console.error(`secret:set: ${err.message}`);
    process.exit(1);
  });
}
