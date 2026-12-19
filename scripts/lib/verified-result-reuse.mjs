#!/usr/bin/env node
// Verified-result reuse for merge-group unit shards (JOV-17598).
//
// A test file's result is keyed by content: the Turbo package graph (via
// --affected), the exact Vitest arguments and runner facts, the CI wiring that
// invokes it, and the digest of every repository file outside the package that
// it touched (scripts/lib/root-read-trace.mjs). Isolated forks run one file per
// process, so reads are attributed per file; reads made outside a test file
// (the Vitest main process, setup, harness) apply to every file in the shard.
//
// Trusted merge-group runs publish a signed manifest to the Turbo R2 cache under
// the group head SHA. The next group compares its tree with the manifest of its
// base SHA, the tip of main, which a passing group already verified.
//
//   record  merge a shard trace and JUnit report into a manifest, publish it
//   shadow  compare the current tree with the base manifest, write a receipt
//
// Shadow never changes what runs. It reports which files would have been
// reused and flags a soundness violation when one of them actually failed.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCHEMA = 'jovie.verified-result-reuse.v1';
export const DEFAULT_TARGET = '@jovie/web#test:fast';
export const WIRING_FILES = [
  '.github/workflows/ci.yml',
  '.github/actions/setup-node-pnpm/action.yml',
  'scripts/lib/root-read-trace.mjs',
  'scripts/lib/verified-result-reuse.mjs',
];

const sha256 = value => createHash('sha256').update(value).digest('hex');

const emptyScope = () => ({ entries: new Map(), opaque: new Set() });

export function readTraceDir(traceDir) {
  const global = emptyScope();
  const files = new Map();
  const processes = new Set();
  if (!existsSync(traceDir)) return { global, files, processes };
  for (const name of readdirSync(traceDir).sort()) {
    if (!name.endsWith('.jsonl')) continue;
    for (const line of readFileSync(path.join(traceDir, name), 'utf8').split(
      '\n'
    )) {
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        global.opaque.add(`unreadable-trace:${name}`);
        continue;
      }
      if (record.k === 'proc') {
        processes.add(String(record.r));
        continue;
      }
      let scope = global;
      if (typeof record.f === 'string') {
        if (!files.has(record.f)) files.set(record.f, emptyScope());
        scope = files.get(record.f);
      }
      if (record.k === 'opaque') scope.opaque.add(String(record.r));
      else if (
        (record.k === 'path' || record.k === 'list') &&
        typeof record.p === 'string'
      ) {
        scope.entries.set(`${record.k}:${record.p}`, {
          kind: record.k,
          path: record.p,
        });
      }
    }
  }
  return { global, files, processes };
}

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = value =>
  value.replace(/&(amp|lt|gt|quot|apos);/g, (_m, name) => XML_ENTITIES[name]);

// Per-file outcome and duration from Vitest JUnit reports.
export function readJunitFiles(xmlDocuments) {
  const files = {};
  for (const xml of xmlDocuments) {
    for (const match of xml.matchAll(/<testsuite\s([^>]*)>/g)) {
      const attributes = Object.fromEntries(
        [...match[1].matchAll(/(\w+)="([^"]*)"/g)].map(([, key, value]) => [
          key,
          decodeXml(value),
        ])
      );
      if (!attributes.name) continue;
      const failed =
        Number(attributes.failures || 0) + Number(attributes.errors || 0) > 0;
      const previous = files[attributes.name];
      files[attributes.name] = {
        seconds: (previous?.seconds ?? 0) + Number(attributes.time || 0),
        failed: Boolean(previous?.failed) || failed,
      };
    }
  }
  return files;
}

export function readJunitGlob(directory, prefix) {
  if (!existsSync(directory)) return {};
  const documents = readdirSync(directory)
    .filter(name => name.startsWith(prefix) && name.endsWith('.junit.xml'))
    .map(name => readFileSync(path.join(directory, name), 'utf8'));
  return readJunitFiles(documents);
}

export function digestEntry(root, { kind, path: relative }) {
  const absolute = path.join(root, relative);
  let stats;
  try {
    stats = statSync(absolute);
  } catch {
    try {
      lstatSync(absolute);
      return 'dangling-link';
    } catch {
      return 'missing';
    }
  }
  if (kind === 'list') {
    if (!stats.isDirectory()) return stats.isFile() ? 'file-not-dir' : 'other';
    const listing = readdirSync(absolute, { withFileTypes: true })
      .map(
        entry =>
          `${entry.name}:${entry.isDirectory() ? 'd' : entry.isFile() ? 'f' : 'o'}`
      )
      .sort()
      .join('\n');
    return `list:${sha256(listing)}`;
  }
  if (stats.isDirectory()) return 'dir';
  if (!stats.isFile()) return 'other';
  return `file:${sha256(readFileSync(absolute))}`;
}

const parseKey = key => {
  const separator = key.indexOf(':');
  return { kind: key.slice(0, separator), path: key.slice(separator + 1) };
};

export function wiringDigest(root, files = WIRING_FILES) {
  return sha256(
    files
      .map(
        file => `${file}\0${digestEntry(root, { kind: 'path', path: file })}`
      )
      .join('\n')
  );
}

export function invocationDigest({
  args,
  node = process.version,
  runnerFacts = '',
}) {
  return sha256(JSON.stringify({ args, node, runnerFacts }));
}

export function buildManifest({
  root,
  trace,
  junit,
  target,
  shard,
  sha,
  runId,
  runAttempt,
  invocation,
  wiring,
}) {
  const digests = {};
  const digestKeys = keys => {
    const sorted = [...keys].sort();
    for (const key of sorted) digests[key] ??= digestEntry(root, parseKey(key));
    return sorted;
  };
  const files = {};
  for (const file of Object.keys(junit).sort()) {
    const scope = trace.files.get(file) ?? emptyScope();
    files[file] = {
      inputs: digestKeys(scope.entries.keys()),
      opaque: [...scope.opaque].sort(),
      seconds: Number(junit[file].seconds.toFixed(3)),
    };
  }
  const untested = [...trace.files.keys()].filter(file => !junit[file]).sort();
  return {
    schema: SCHEMA,
    target,
    shard,
    sha,
    runId: runId ? String(runId) : null,
    runAttempt: runAttempt ? String(runAttempt) : null,
    invocation,
    wiring,
    global: {
      inputs: digestKeys(trace.global.entries.keys()),
      opaque: [
        ...trace.global.opaque,
        ...untested.map(file => `trace-outside-report:${file}`),
      ].sort(),
    },
    files,
    digests,
  };
}

export function manifestHash({ target, shard, sha }) {
  return sha256([SCHEMA, target, shard, sha].join('\0'));
}

export function signManifest(hash, body, key) {
  return createHmac('sha256', key)
    .update(`${hash}\0${sha256(body)}`)
    .digest('base64');
}

export function verifySignature(hash, body, key, tag) {
  if (!key || !tag) return false;
  const expected = Buffer.from(signManifest(hash, body, key));
  const actual = Buffer.from(String(tag));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Shard-wide reasons force every file to run; per-file reasons force only that
// file. A file is reusable only when nothing it or the shard read has changed.
export function decideReuse({ base, current, root, selectionMode, headFiles }) {
  const reasons = [];
  const result = {
    verdict: 'must-run',
    reasons,
    changed: [],
    reusable: [],
    mustRun: [],
    fileReasons: {},
  };
  if (!base) {
    reasons.push('no verified base result');
    return result;
  }
  if (base.schema !== SCHEMA) reasons.push(`base schema ${base.schema}`);
  if (selectionMode !== 'affected-and-web') {
    reasons.push(
      `package graph changed (turbo selection: ${selectionMode || 'unknown'})`
    );
  }
  if (base.invocation !== current.invocation)
    reasons.push('vitest invocation or runner changed');
  if (base.wiring !== current.wiring) reasons.push('CI wiring changed');
  if (base.global?.opaque?.length) {
    reasons.push(
      `shard-wide opaque: ${base.global.opaque.slice(0, 5).join(', ')}`
    );
  }
  const changedKeys = new Set();
  for (const [key, digest] of Object.entries(base.digests ?? {})) {
    if (digestEntry(root, parseKey(key)) !== digest) changedKeys.add(key);
  }
  result.changed = [...changedKeys].sort();
  const globalChanged = (base.global?.inputs ?? []).filter(key =>
    changedKeys.has(key)
  );
  if (globalChanged.length)
    reasons.push(`${globalChanged.length} shard-wide input(s) changed`);
  const baseFiles = Object.keys(base.files ?? {}).sort();
  if (
    headFiles &&
    JSON.stringify([...headFiles].sort()) !== JSON.stringify(baseFiles)
  ) {
    reasons.push('shard file membership changed');
  }
  if (reasons.length) {
    result.mustRun = baseFiles;
    return result;
  }
  for (const file of baseFiles) {
    const entry = base.files[file];
    const fileReasons = [];
    if (entry.opaque?.length)
      fileReasons.push(`opaque: ${entry.opaque.join(', ')}`);
    const changed = entry.inputs.filter(key => changedKeys.has(key));
    if (changed.length)
      fileReasons.push(`changed: ${changed.slice(0, 3).join(', ')}`);
    if (fileReasons.length) {
      result.mustRun.push(file);
      result.fileReasons[file] = fileReasons;
    } else {
      result.reusable.push(file);
    }
  }
  result.verdict =
    result.mustRun.length === 0
      ? 'would-reuse'
      : result.reusable.length
        ? 'partial'
        : 'must-run';
  return result;
}

export function renderReceipt({
  shard,
  target,
  baseSha,
  headSha,
  decision,
  base,
  headJunit,
  outcome,
}) {
  const seconds = files =>
    files.reduce(
      (total, file) => total + (base?.files?.[file]?.seconds ?? 0),
      0
    );
  const violations = decision.reusable.filter(
    file => headJunit?.[file]?.failed
  );
  const lines = [
    `### Verified-result reuse (shadow) — ${target} ${shard}`,
    '',
    `- Verdict: \`${decision.verdict}\` — would reuse ${decision.reusable.length} of ${Object.keys(base?.files ?? {}).length} files (~${seconds(decision.reusable).toFixed(1)}s of test time)`,
    `- Base (verified main): \`${baseSha}\` → head \`${headSha}\`; actual shard outcome \`${outcome || 'unknown'}\``,
  ];
  if (violations.length) {
    lines.push(
      `- **Soundness violation:** would-reuse file(s) failed: ${violations.map(file => `\`${file}\``).join(', ')}`
    );
  }
  if (decision.reasons.length)
    lines.push(`- Shard-wide must-run reasons: ${decision.reasons.join('; ')}`);
  const listed = Object.entries(decision.fileReasons).slice(0, 15);
  if (listed.length) {
    lines.push(`- Must-run files (${decision.mustRun.length}):`);
    for (const [file, reasons] of listed)
      lines.push(`  - \`${file}\` — ${reasons.join('; ')}`);
  }
  if (decision.changed.length) {
    lines.push(
      `- Changed traced inputs: ${decision.changed
        .slice(0, 15)
        .map(key => `\`${key}\``)
        .join(', ')}`
    );
  }
  lines.push(
    '',
    'Shadow mode: nothing was skipped. Enforcement follows a clean shadow record.'
  );
  return { markdown: `${lines.join('\n')}\n`, violations };
}

async function cacheRequest(method, hash, { body, tag } = {}) {
  const base = process.env.CF_TURBO_URL;
  const token = process.env.CF_TURBO_TOKEN;
  if (!base || !token)
    throw new Error('Turbo R2 cache credentials unavailable');
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/v8/artifacts/${hash}?slug=jovie`,
        {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(body ? { 'Content-Type': 'application/octet-stream' } : {}),
            ...(tag ? { 'x-artifact-tag': tag } : {}),
          },
          body,
          signal: AbortSignal.timeout(10_000),
        }
      );
      if (response.status === 404) return null;
      if (!response.ok)
        throw new Error(`Turbo R2 cache ${method} returned ${response.status}`);
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < 3)
        await new Promise(done => setTimeout(done, attempt * 500));
    }
  }
  throw lastError;
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) continue;
    const [name, inline] = arg.slice(2).split(/=(.*)/s);
    options[name] = inline ?? argv[++index];
  }
  return options;
}

function currentKey(options, root) {
  return {
    invocation: invocationDigest({
      args: options.args ?? '',
      runnerFacts: options['runner-facts'] ?? '',
    }),
    wiring: wiringDigest(root),
  };
}

function shardJunit(options, root) {
  const slug = String(options.shard).replaceAll('/', '-');
  return readJunitGlob(
    path.join(root, options['junit-dir'] ?? 'apps/web'),
    `test-report.${slug}`
  );
}

async function record(options) {
  const root = path.resolve(options.root ?? '.');
  const trace = readTraceDir(options['trace-dir']);
  if (![...trace.processes].some(name => name.includes('vitest'))) {
    console.log(
      '::warning title=Verified-result reuse::No Vitest process in the trace (cache replay or skipped run); nothing published.'
    );
    return;
  }
  const junit = shardJunit(options, root);
  if (Object.keys(junit).length === 0) {
    console.log(
      '::warning title=Verified-result reuse::No JUnit report for this shard; nothing published.'
    );
    return;
  }
  const target = options.target ?? DEFAULT_TARGET;
  const manifest = buildManifest({
    root,
    trace,
    junit,
    target,
    shard: options.shard,
    sha: options.sha,
    runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    ...currentKey(options, root),
  });
  const body = JSON.stringify(manifest);
  const hash = manifestHash(manifest);
  const signingKey = process.env.CF_TURBO_SIGNATURE_KEY;
  if (!signingKey)
    throw new Error(
      'CF_TURBO_SIGNATURE_KEY unavailable; refusing an unsigned manifest'
    );
  await cacheRequest('PUT', hash, {
    body,
    tag: signManifest(hash, body, signingKey),
  });
  const opaqueFiles = Object.values(manifest.files).filter(
    file => file.opaque.length
  ).length;
  console.log(
    `verified-reuse: published shard=${manifest.shard} sha=${manifest.sha} files=${Object.keys(manifest.files).length} inputs=${Object.keys(manifest.digests).length} opaque_files=${opaqueFiles} shard_opaque=${manifest.global.opaque.length}`
  );
}

async function fetchBase(target, shard, sha) {
  const hash = manifestHash({ target, shard, sha });
  const response = await cacheRequest('GET', hash);
  if (!response) return { base: null, error: null };
  const body = Buffer.from(await response.arrayBuffer()).toString('utf8');
  if (
    !verifySignature(
      hash,
      body,
      process.env.CF_TURBO_SIGNATURE_KEY,
      response.headers.get('x-artifact-tag')
    )
  ) {
    return { base: null, error: 'base manifest signature invalid' };
  }
  return { base: JSON.parse(body), error: null };
}

async function shadow(options) {
  const root = path.resolve(options.root ?? '.');
  const target = options.target ?? DEFAULT_TARGET;
  const shard = options.shard;
  let base = null;
  let fetchError = null;
  try {
    ({ base, error: fetchError } = await fetchBase(
      target,
      shard,
      options['base-sha']
    ));
  } catch (error) {
    fetchError = error instanceof Error ? error.message : String(error);
  }
  const headJunit = shardJunit(options, root);
  const decision = decideReuse({
    base,
    current: currentKey(options, root),
    root,
    selectionMode: options['selection-mode'],
    headFiles: Object.keys(headJunit).length ? Object.keys(headJunit) : null,
  });
  if (fetchError) decision.reasons.unshift(fetchError);
  const { markdown, violations } = renderReceipt({
    shard,
    target,
    baseSha: options['base-sha'],
    headSha: options['head-sha'],
    decision,
    base,
    headJunit,
    outcome: options.outcome,
  });
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);
  console.log(
    `verified-reuse: shadow shard=${shard} verdict=${decision.verdict} reusable=${decision.reusable.length} must_run=${decision.mustRun.length} violations=${violations.length} outcome=${options.outcome || 'unknown'}`
  );
  if (violations.length) {
    console.log(
      `::error title=Verified-result reuse soundness violation::${target} ${shard}: ${violations.join(', ')} would have been reused but failed. Find the input the trace missed before enforcement.`
    );
  }
  if (fetchError)
    console.log(`::warning title=Verified-result reuse::${fetchError}`);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [command, ...rest] = process.argv.slice(2);
  const options = parseArgs(rest);
  const run =
    command === 'record' ? record : command === 'shadow' ? shadow : null;
  if (!run || !options.shard) {
    console.error(
      'usage: verified-result-reuse.mjs <record|shadow> --shard <s> ...'
    );
    process.exitCode = 2;
  } else {
    run(options).catch(error => {
      console.log(
        `::warning title=Verified-result reuse::${error instanceof Error ? error.message : String(error)}`
      );
      process.exitCode = 1;
    });
  }
}
