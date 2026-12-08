#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load } from 'js-yaml';

export const RATCHET_PATH = 'scripts/lib/secret-scope-guard.ratchet.json';
export const RATCHET_SCHEMA = 'jovie.secret-scope-guard-ratchet/v1';
// Only CI infrastructure. Provider API/data credentials remain debt, including Neon and Vercel.
export const INFRA_SECRETS = Object.freeze({
  GITHUB_TOKEN: 'GitHub job authentication under native job permissions.',
  CI_APP_PRIVATE_KEY: 'Existing CI App identity for queue and automation.',
  JOVIE_BOT_PRIVATE_KEY: 'Existing bot identity for repository automation.',
  JOVIE_BOT_APP_ID: 'Existing bot App identifier paired with its key.',
  SYMPHONY_APP_PRIVATE_KEY:
    'Existing Symphony App identity for CI orchestration.',
  TURBO_TOKEN: 'Existing remote build-cache authentication.',
  TURBO_TEAM: 'Existing remote build-cache namespace.',
  CF_TURBO_CACHE_URL: 'Existing cache endpoint.',
  CF_TURBO_CACHE_RW_TOKEN: 'Existing merge-group build-cache writer.',
  CF_TURBO_CACHE_RO_TOKEN: 'Existing PR build-cache reader.',
  CF_TURBO_SIGNATURE_KEY: 'Existing remote-cache integrity verification.',
  CODECOV_TOKEN: 'Existing coverage artifact upload.',
  LINEAR_API_KEY:
    'Existing issue automation only; restricted to Linear automation jobs below.',
});
// Exact existing automation contexts; mixed test/security jobs stay grandfathered debt.
const LINEAR_AUTOMATION = new Set([
  '.github/workflows/ci.yml#main-queue-provenance',
  '.github/workflows/codeowners-drift.yml#drift',
  '.github/workflows/design-gate.yml#brief',
  '.github/workflows/lane-fix-relay.yml#relay',
  '.github/workflows/linear-sync-on-merge.yml#sync_done',
  '.github/workflows/pr-conflict-handler.yml#report-outcome',
]);
const PR_EVENTS = ['pull_request', 'pull_request_target', 'merge_group'];

function strings(value, seen = new Set(), budget = { remaining: 10000 }) {
  if (--budget.remaining < 0)
    throw new Error('Workflow alias expansion exceeds scan limit');
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object' || seen.has(value)) return [];
  seen.add(value);
  const result = Object.values(value).flatMap(item =>
    strings(item, seen, budget)
  );
  seen.delete(value);
  return result;
}

function* expressions(text) {
  for (
    let start = text.indexOf('${{');
    start >= 0;
    start = text.indexOf('${{', start + 3)
  ) {
    let quote = '';
    for (let index = start + 3; index < text.length - 1; index++) {
      const char = text[index];
      if (quote) {
        if (char === quote && text[index + 1] === quote) index++;
        else if (char === quote) quote = '';
      } else if (char === "'" || char === '"') quote = char;
      else if (text.slice(index, index + 2) === '}}') {
        yield text.slice(start, index + 2);
        start = index;
        break;
      }
    }
  }
}

export function secretRefs(value) {
  const refs = [];
  for (const text of strings(value)) {
    // Scan expressions only: comments, shell prose and literal examples are not credentials.
    for (const expression of expressions(text)) {
      let remaining = expression;
      for (const match of expression.matchAll(
        /\bsecrets(?:\.([A-Za-z_][A-Za-z0-9_]*)|\[\s*['"]([^'"]+)['"]\s*\])/gu
      )) {
        refs.push((match[1] ?? match[2]).toUpperCase());
        remaining = remaining.replace(match[0], '');
      }
      if (/\bsecrets\b/iu.test(remaining)) refs.push('*dynamic*');
    }
  }
  return refs;
}

/** Conservative reachability: every job may run unless its workflow is off the PR/MQ graph. */
export function scanWorkflows(workflows, policy) {
  if (!Array.isArray(policy.providers))
    throw new Error('Invalid provider allowlist');
  const parsed = Object.fromEntries(
    Object.entries(workflows).map(([path, text]) => {
      const doc = load(text);
      if (!doc || typeof doc !== 'object' || Array.isArray(doc))
        throw new Error(`Invalid workflow: ${path}`);
      return [
        path,
        /** @type {{name?: string, on?: unknown, jobs?: Record<string, Record<string, unknown>>}} */ (
          doc
        ),
      ];
    })
  );
  const queue = Object.entries(parsed)
    .filter(([, doc]) => {
      const events = doc.on;
      const triggers =
        typeof events === 'string'
          ? [events]
          : Array.isArray(events)
            ? events
            : events && typeof events === 'object'
              ? Object.keys(events)
              : [];
      return triggers.some(event => PR_EVENTS.includes(event));
    })
    .map(([path]) => path);
  const visited = new Set();
  const counts = {};
  while (queue.length) {
    const path = queue.shift();
    if (visited.has(path)) continue;
    visited.add(path);
    const doc = parsed[path];
    if (!doc || typeof doc !== 'object')
      throw new Error(`Missing or invalid reachable workflow: ${path}`);
    // Follow workflow_run too; branch/job conditions are conservatively not evaluated.
    for (const [downstream, candidate] of Object.entries(parsed)) {
      const events = candidate.on;
      if (
        events === 'workflow_run' ||
        (Array.isArray(events) && events.includes('workflow_run'))
      ) {
        queue.push(downstream);
        continue;
      }
      if (!events || typeof events !== 'object') continue;
      const run = Object.entries(events).find(
        ([event]) => event === 'workflow_run'
      )?.[1];
      if (!run || typeof run !== 'object') continue;
      const names = Object.entries(run).find(
        ([key]) => key === 'workflows'
      )?.[1];
      if (
        !Array.isArray(names) ||
        names.some(
          name =>
            typeof name !== 'string' ||
            /[*?\[\]]/u.test(name) ||
            name === doc.name
        )
      )
        queue.push(downstream);
    }
    const global = Object.fromEntries(
      Object.entries(doc).filter(([key]) => key !== 'jobs' && key !== 'on')
    );
    for (const [id, job] of Object.entries(doc.jobs ?? {})) {
      if (!job || typeof job !== 'object')
        throw new Error(`Invalid job: ${path}#${id}`);
      if (
        typeof job.uses === 'string' &&
        job.uses.startsWith('./.github/workflows/')
      )
        queue.push(job.uses.slice(2));
      const refs = [...secretRefs(global), ...secretRefs(job)];
      if (job.secrets === 'inherit') refs.push('*inherit*');
      for (const secret of refs) {
        if (
          Object.hasOwn(INFRA_SECRETS, secret) &&
          (secret !== 'LINEAR_API_KEY' ||
            LINEAR_AUTOMATION.has(`${path}#${id}`))
        )
          continue;
        // PR/MQ have no live tier: live-contract/postdeploy/schedule never grant PR secret access.
        const key = `${path}#${id}#${secret}`;
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }
  }
  return Object.fromEntries(Object.entries(counts).sort());
}

export function violations(counts, entries) {
  return Object.entries(counts).filter(
    ([key, count]) => count > (entries[key] ?? 0)
  );
}
export function tighten(counts, entries) {
  return Object.fromEntries(
    Object.entries(entries).flatMap(([key, allowed]) =>
      counts[key] ? [[key, Math.min(allowed, counts[key])]] : []
    )
  );
}

export function main(argv = process.argv.slice(2), root = process.cwd()) {
  const advisory = argv.includes('--advisory');
  try {
    const files = spawnSync(
      'git',
      [
        'ls-files',
        '--cached',
        '--others',
        '--exclude-standard',
        '-z',
        '.github/workflows',
      ],
      {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 1 << 24,
        env: Object.fromEntries(
          Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
        ),
      }
    );
    if (files.status !== 0) throw new Error('Cannot enumerate workflows');
    const workflows = Object.fromEntries(
      [
        ...new Set(
          files.stdout.split('\0').filter(path => /\.ya?ml$/u.test(path))
        ),
      ].map(path => [path, readFileSync(join(root, path), 'utf8')])
    );
    const policy = JSON.parse(
      readFileSync(join(root, 'config/test-network-allowlist.json'), 'utf8')
    );
    const counts = scanWorkflows(workflows, policy);
    const path = join(root, RATCHET_PATH);
    const save = entries =>
      writeFileSync(
        path,
        `${JSON.stringify({ schema: RATCHET_SCHEMA, entries }, null, 2)}\n`
      );
    if (argv.includes('--bootstrap')) {
      if (existsSync(path))
        throw new Error('Ratchet exists; --bootstrap cannot raise it');
      save(counts);
      return 0;
    }
    const baseline = existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : { entries: {} };
    if (
      (baseline.schema && baseline.schema !== RATCHET_SCHEMA) ||
      !baseline.entries ||
      typeof baseline.entries !== 'object' ||
      Array.isArray(baseline.entries) ||
      Object.values(baseline.entries).some(
        n => !Number.isSafeInteger(n) || n < 1
      )
    )
      throw new Error('Invalid ratchet schema or counts');
    if (argv.includes('--write')) {
      save(tighten(counts, baseline.entries));
      return 0;
    }
    const bad = violations(counts, baseline.entries);
    for (const [key, count] of bad)
      console.error(
        `secret-scope-guard: ${key}: ${count} refs, ${baseline.entries[key] ?? 0} allowed. Remove the secret from PR/MQ; use fixtures or a separately dispatched live-contract job.`
      );
    console.log(
      `secret-scope-guard: ${advisory ? 'advisory' : 'check'}; ${bad.length} new violations; ${Object.keys(counts).length} existing secret scopes`
    );
    return bad.length && !advisory ? 1 : 0;
  } catch (error) {
    console.error(
      `secret-scope-guard: ${advisory ? 'warning: ' : ''}${error.message}`
    );
    return advisory ? 0 : 1;
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = main();
