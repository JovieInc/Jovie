#!/usr/bin/env node
/**
 * Env contract, static half (no secrets, no network).
 *
 * Every env key the Vercel-deployed web app reads (apps/web plus the workspace
 * packages it depends on) must be declared in scripts/env-contract/contract.json with
 * the environments that need it. The store half
 * (scripts/env-contract/store-check.mjs) then holds Vercel to that list on
 * every PR.
 *
 * Keys read before the contract existed sit in the pending-review baseline.
 * That list may only shrink: a new read must be declared, not added there.
 *
 *   node scripts/invariants/env-contract.mjs           check
 *   node scripts/invariants/env-contract.mjs --write   shrink the baseline (never grows it; deletes it once empty)
 *   node scripts/invariants/env-contract.mjs --init    create contract + baseline from today's tree
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CONTRACT_PATH,
  CONTRACT_SCHEMA,
  checkStatic,
  loadJson,
  PENDING_BASELINE_PATH,
  PENDING_SCHEMA,
  scanReads,
} from '../env-contract/lib.mjs';

// Set by the platform or the runner, never by us in a store.
export const PLATFORM_KEYS = Object.freeze([
  'CI',
  'GITHUB_ACTIONS',
  'GITHUB_EVENT_NAME',
  'GITHUB_HEAD_REF',
  'GITHUB_SHA',
  'HOSTNAME',
  'NEXT_PHASE',
  'NEXT_PUBLIC_VERCEL_ENV',
  'NEXT_RUNTIME',
  'NODE_ENV',
  'NODE_OPTIONS',
  'PATH',
  'PORT',
  'VERCEL',
  'VERCEL_AUTOMATION_BYPASS_SECRET',
  'VERCEL_BRANCH_URL',
  'VERCEL_DEPLOYMENT_ID',
  'VERCEL_ENV',
  'VERCEL_GIT_COMMIT_REF',
  'VERCEL_GIT_COMMIT_SHA',
  'VERCEL_GIT_PULL_REQUEST_ID',
  'VERCEL_OIDC_TOKEN',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'VERCEL_REGION',
  'VERCEL_TARGET_ENV',
  'VERCEL_URL',
  'VITEST',
]);

// Requirements already enforced elsewhere, adopted as the contract's start:
// apps/web/scripts/validate-env.ts CRITICAL_VARS and the runtime lists that
// production-release.yml checks before the staging and production deploys.
const BOTH = ['production', 'preview'];
export const BOOTSTRAP_REQUIRED = Object.freeze({
  AUTH_APPLE_CLIENT_ID: BOTH,
  AUTH_APPLE_KEY_ID: BOTH,
  AUTH_APPLE_PRIVATE_KEY: BOTH,
  AUTH_APPLE_TEAM_ID: BOTH,
  AUTH_GOOGLE_CLIENT_ID: BOTH,
  AUTH_GOOGLE_CLIENT_SECRET: BOTH,
  BETTER_AUTH_SECRET: BOTH,
  BETTER_AUTH_URL: BOTH,
  CRON_SECRET: BOTH,
  DATABASE_URL: BOTH,
  NEXT_PUBLIC_APP_URL: ['preview'],
  NEXT_PUBLIC_BETTER_AUTH_URL: BOTH,
  NEXT_PUBLIC_GOOGLE_CLIENT_ID: BOTH,
  NEXT_PUBLIC_PROFILE_HOSTNAME: ['preview'],
  NEXT_PUBLIC_PROFILE_URL: ['preview'],
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: BOTH,
  SESSION_SECRET: BOTH,
  STRIPE_SECRET_KEY: BOTH,
  STRIPE_WEBHOOK_SECRET: BOTH,
  TURNSTILE_SECRET_KEY: BOTH,
});

function writeJson(root, relativePath, value) {
  const full = path.join(root, relativePath);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(value, null, 2)}\n`);
}

function formatEntry(entry) {
  const fields = Object.entries(entry).map(([field, value]) => {
    const rendered = Array.isArray(value)
      ? `[${value.map(item => JSON.stringify(item)).join(', ')}]`
      : JSON.stringify(value);
    return `${JSON.stringify(field)}: ${rendered}`;
  });
  return `{ ${fields.join(', ')} }`;
}

// One line per key keeps contract diffs and merges to the key that changed.
export function formatContract(contract) {
  const lines = Object.entries(contract.keys)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => {
      const line = `    ${JSON.stringify(key)}: ${formatEntry(entry)}`;
      // Biome keeps an object on one line only while it fits in 80 columns.
      if (line.length <= 80) return line;
      const fields = Object.entries(entry).map(
        ([name, value]) =>
          `      ${JSON.stringify(name)}: ${JSON.stringify(value)}`
      );
      return `    ${JSON.stringify(key)}: {\n${fields.join(',\n')}\n    }`;
    });
  const head = JSON.stringify(
    { schema: contract.schema, store: contract.store, note: contract.note },
    null,
    2
  ).slice(0, -2);
  return `${head},\n  "keys": {\n${lines.join(',\n')}\n  },\n  "platform": ${JSON.stringify(contract.platform, null, 2).replaceAll('\n', '\n  ')}\n}\n`;
}

function pendingDocument(keys) {
  return {
    schema: PENDING_SCHEMA,
    note: 'Keys the web app read before scripts/env-contract/contract.json existed. Shrink-only: declare each in the contract (required environments, or optional with a reason) and run node scripts/invariants/env-contract.mjs --write.',
    keys: [...keys].sort(),
  };
}

export function initialContract(reads) {
  const keys = {};
  for (const [key, required] of Object.entries(BOOTSTRAP_REQUIRED))
    keys[key] = { required: [...required] };
  return {
    schema: CONTRACT_SCHEMA,
    store: 'vercel:jovie',
    note: 'Which environments need each env key the web app reads. The env-contract check fails a PR that reads an undeclared key, and fails a PR whose new requirement is not set in Vercel. Names only; never put values here.',
    keys,
    platform: [...PLATFORM_KEYS]
      .filter(key => reads.has(key) || key.startsWith('VERCEL'))
      .sort(),
  };
}

export function run({
  root = process.cwd(),
  argv = process.argv.slice(2),
  log = console.log,
  error = console.error,
} = {}) {
  const reads = scanReads(root);
  if (argv.includes('--init')) {
    const contract = initialContract(reads);
    const declared = new Set([
      ...Object.keys(contract.keys),
      ...contract.platform,
    ]);
    mkdirSync(path.join(root, path.dirname(CONTRACT_PATH)), {
      recursive: true,
    });
    writeFileSync(path.join(root, CONTRACT_PATH), formatContract(contract));
    writeJson(
      root,
      PENDING_BASELINE_PATH,
      pendingDocument([...reads.keys()].filter(key => !declared.has(key)))
    );
    log(`env-contract: wrote ${CONTRACT_PATH} and ${PENDING_BASELINE_PATH}`);
    return 0;
  }

  const contract = loadJson(root, CONTRACT_PATH);
  const pendingBaseline = loadJson(root, PENDING_BASELINE_PATH, { keys: [] });
  if (argv.includes('--write')) {
    const declared = new Set([
      ...Object.keys(contract?.keys ?? {}),
      ...(contract?.platform ?? []),
    ]);
    const kept = (pendingBaseline.keys ?? []).filter(
      key => reads.has(key) && !declared.has(key)
    );
    if (kept.length > 0) {
      writeJson(root, PENDING_BASELINE_PATH, pendingDocument(kept));
    } else if (existsSync(path.join(root, PENDING_BASELINE_PATH))) {
      rmSync(path.join(root, PENDING_BASELINE_PATH));
    }
    log(
      `env-contract: pending-review baseline ${pendingBaseline.keys?.length ?? 0} -> ${kept.length}`
    );
    return 0;
  }

  const result = checkStatic({ contract, pendingBaseline, reads });
  if (result.unread.length > 0) {
    log(
      `env-contract: declared but no longer read (remove when sure): ${result.unread.join(', ')}`
    );
  }
  if (result.unreadPending.length > 0) {
    log(
      `env-contract: pending keys no longer read (run --write): ${result.unreadPending.join(', ')}`
    );
  }
  if (result.errors.length > 0) {
    for (const message of result.errors) error(`env-contract: ${message}`);
    return 1;
  }
  log(
    `env-contract: ok (${reads.size} keys read; ${Object.keys(contract.keys).length} declared, ${pendingBaseline.keys?.length ?? 0} awaiting review)`
  );
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = run();
}
