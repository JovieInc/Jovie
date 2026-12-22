#!/usr/bin/env node
// Verified-result reuse CLI for merge-group unit shards (JOV-17598).
//
//   record  merge a shard trace and JUnit report into a manifest, publish it
//   shadow  compare the current tree with the base manifest, write a receipt
//
// Manifests live in the signed Turbo R2 cache (infra/turbo-cache): only
// trusted main pushes hold the write token and signing key (JOV-17604);
// merge groups and pull requests only read. Shadow never changes
// what runs. It reports which files would have been reused and flags a
// soundness violation when one of them actually failed.
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildManifest,
  DEFAULT_TARGET,
  decideReuse,
  invocationDigest,
  manifestHash,
  readJunitGlob,
  readTraceDir,
  renderReceipt,
  signManifest,
  verifySignature,
  wiringDigest,
} from './lib/verified-result-reuse.mjs';

/**
 * @param {string} method
 * @param {string} hash
 * @param {{ body?: string, tag?: string }} [payload]
 */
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

// Candidate runs (merge groups) hold no signing key (JOV-17604): an HMAC key
// that verifies can also forge. Without a key the base manifest is read
// unverified, trusting the Worker's write role, and the receipt says so. That
// is sound only while reuse stays in shadow; a live skip decision must be made
// by a trusted job that holds the key.
export async function fetchBase(target, shard, sha, request = cacheRequest) {
  const hash = manifestHash({ target, shard, sha });
  const response = await request('GET', hash);
  if (!response) return { base: null, error: null, note: null };
  const body = Buffer.from(await response.arrayBuffer()).toString('utf8');
  const key = process.env.CF_TURBO_SIGNATURE_KEY;
  if (!key) {
    return {
      base: JSON.parse(body),
      error: null,
      note: 'base manifest signature not checked: candidate runs hold no signing key',
    };
  }
  if (
    !verifySignature(hash, body, key, response.headers.get('x-artifact-tag'))
  ) {
    return { base: null, error: 'base manifest signature invalid', note: null };
  }
  return { base: JSON.parse(body), error: null, note: null };
}

async function shadow(options) {
  const root = path.resolve(options.root ?? '.');
  const target = options.target ?? DEFAULT_TARGET;
  const shard = options.shard;
  let base = null;
  let fetchError = null;
  let fetchNote = null;
  try {
    ({
      base,
      error: fetchError,
      note: fetchNote,
    } = await fetchBase(target, shard, options['base-sha']));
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
  const receipt = fetchNote
    ? `${markdown.trimEnd()}\n- Base manifest trust: ${fetchNote}\n`
    : markdown;
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, receipt);
  console.log(receipt);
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
