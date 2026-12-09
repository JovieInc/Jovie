#!/usr/bin/env node
/**
 * Vercel Node serverless functions must stay ≤ 250 MiB uncompressed per route
 * (output file tracing / .nft.json). Motivation: api/chat exceeded ~292 MiB in prod.
 *
 *   node apps/web/scripts/serverless-function-size-guard.mjs --next-dir apps/web/.next
 *   node apps/web/scripts/serverless-function-size-guard.mjs --write   (shrink baseline only)
 *   node apps/web/scripts/serverless-function-size-guard.mjs --bootstrap (initial baseline from a build)
 *
 * Grandfathered routes may exceed 250 MiB only while recorded in
 * apps/web/scripts/serverless-function-size-baseline.json; the ratchet is shrink-only.
 * New routes without a baseline must be under the hard cap.
 */

import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tightenBaseline } from '../../../scripts/lib/shrink-only-baseline.mjs';

export const SCHEMA = 'jovie.serverless-function-size-baseline/v1';
export const BASELINE_RELATIVE =
  'apps/web/scripts/serverless-function-size-baseline.json';
export const HARD_LIMIT_BYTES = 250 * 1024 * 1024;

const MiB = 1024 * 1024;
export const formatMiB = bytes => `${(bytes / MiB).toFixed(2)} MiB`;

function walkNftFiles(rootDir) {
  const matches = [];
  if (!existsSync(rootDir)) return matches;
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const entryPath = join(rootDir, entry.name);
    if (entry.isDirectory()) matches.push(...walkNftFiles(entryPath));
    else if (entry.isFile() && entry.name.endsWith('.nft.json')) {
      matches.push(entryPath);
    }
  }
  return matches;
}

/** Repo-relative posix key for a server handler, e.g. app/api/chat/route.js */
export function functionKeyFromNftPath(nftPath, serverRoot) {
  const rel = nftPath.slice(serverRoot.length + 1).replace(/\.nft\.json$/u, '');
  return rel.replaceAll('\\', '/');
}

/**
 * Sum uncompressed bytes for traced files in one NFT manifest (missing files → 0).
 * @param {string} nftPath absolute path to .nft.json
 */
export function measureNftTraceBytes(nftPath) {
  const traceDir = dirname(nftPath);
  const trace = JSON.parse(readFileSync(nftPath, 'utf8'));
  if (!Array.isArray(trace.files)) {
    throw new Error(`Invalid NFT manifest (files array missing): ${nftPath}`);
  }
  const seen = new Set();
  let total = 0;
  for (const relative of trace.files) {
    if (typeof relative !== 'string' || seen.has(relative)) continue;
    seen.add(relative);
    const resolved = resolve(traceDir, relative);
    if (!existsSync(resolved)) continue;
    const stat = statSync(resolved);
    if (stat.isFile()) total += stat.size;
  }
  return total;
}

/**
 * @param {string} nextDir absolute .next directory (expects .next/server)
 * @returns {Record<string, number>} function key → uncompressed bytes
 */
export function measureAllFunctions(nextDir) {
  const serverRoot = join(nextDir, 'server');
  const measured = {};
  for (const nftPath of walkNftFiles(serverRoot)) {
    const key = functionKeyFromNftPath(nftPath, serverRoot);
    measured[key] = measureNftTraceBytes(nftPath);
  }
  return measured;
}

export function loadBaseline(repoRoot) {
  const path = join(repoRoot, BASELINE_RELATIVE);
  if (!existsSync(path)) {
    return { schema: SCHEMA, rule: '', functions: {} };
  }
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  return {
    schema: raw.schema ?? SCHEMA,
    rule: raw.rule ?? '',
    functions: raw.functions ?? {},
  };
}

/**
 * @param {Record<string, number>} measured
 * @param {Record<string, number>} baseline
 */
export function evaluateSizes(measured, baseline) {
  const errors = [];
  const overHardCap = [];
  const shrink = [];

  for (const [key, bytes] of Object.entries(measured).sort()) {
    const allowed = baseline[key];
    if (allowed === undefined) {
      if (bytes > HARD_LIMIT_BYTES) {
        errors.push(
          `${key}: ${formatMiB(bytes)} exceeds Vercel hard cap ${formatMiB(HARD_LIMIT_BYTES)} (no baseline; shrink the trace or bootstrap after intentional review)`
        );
        overHardCap.push(key);
      }
      continue;
    }
    if (bytes > allowed) {
      errors.push(
        `${key}: ${formatMiB(bytes)} > baseline ${formatMiB(allowed)} (+${formatMiB(bytes - allowed)})`
      );
    } else if (bytes < allowed) {
      shrink.push({ path: [key], count: bytes, baseline: allowed });
    }
  }
  return { errors, shrink, overHardCap, growth: [] };
}

export function runGuard({ repoRoot, nextDir, mode = 'check' }) {
  const measured = measureAllFunctions(nextDir);
  const baselineDoc = loadBaseline(repoRoot);
  const baseline = baselineDoc.functions ?? {};

  if (mode === 'bootstrap' || mode === 'write') {
    const tightened =
      mode === 'bootstrap'
        ? measured
        : tightenBaseline(measured, baseline).baseline;
    const payload = {
      schema: SCHEMA,
      rule: 'Shrink-only uncompressed serverless trace bytes per .next/server handler (.nft.json). Routes above 250 MiB stay grandfathered until a paydown PR lowers them; never raise counts.',
      hardLimitBytes: HARD_LIMIT_BYTES,
      functions: tightened,
    };
    writeFileSync(
      join(repoRoot, BASELINE_RELATIVE),
      `${JSON.stringify(payload, null, 2)}\n`
    );
    return {
      code: 0,
      message: `${mode}: wrote ${Object.keys(tightened).length} function entries`,
    };
  }

  const { errors, shrink } = evaluateSizes(measured, baseline);
  for (const row of shrink) {
    const key = row.path.at(-1);
    process.stdout.write(
      `serverless-function-size: hint: ${key} shrank to ${formatMiB(row.count)} (baseline ${formatMiB(row.baseline)}); run --write to lock\n`
    );
  }
  if (errors.length === 0) {
    return {
      code: 0,
      message: `serverless-function-size: PASS (${Object.keys(measured).length} handlers)`,
    };
  }
  return {
    code: 1,
    message: `serverless-function-size: FAIL\n${errors.map(line => `  - ${line}`).join('\n')}`,
  };
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = resolve(scriptDir, '../../..');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = new Set(process.argv.slice(2));
  let nextDir = join(defaultRepoRoot, 'apps/web/.next');
  for (let i = 2; i < process.argv.length; i += 1) {
    if (process.argv[i] === '--next-dir' && process.argv[i + 1]) {
      nextDir = resolve(process.cwd(), process.argv[i + 1]);
      i += 1;
    }
  }
  const mode = args.has('--bootstrap')
    ? 'bootstrap'
    : args.has('--write')
      ? 'write'
      : 'check';
  if (!existsSync(join(nextDir, 'server'))) {
    process.stderr.write(
      `serverless-function-size: missing ${join(nextDir, 'server')}; run next build first\n`
    );
    process.exitCode = 1;
  } else {
    const result = runGuard({ repoRoot: defaultRepoRoot, nextDir, mode });
    process.stdout.write(`${result.message}\n`);
    process.exitCode = result.code;
  }
}
