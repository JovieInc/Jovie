#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
/**
 * Derive the /start canary passage key for one CI job (JOV-9822).
 *
 *   CRON_SECRET=... node scripts/synthetic-passage-key.mjs
 *
 * The key can only mint passage tokens; it is masked, written to
 * GITHUB_ENV as SYNTHETIC_PASSAGE_KEY (base64url) and never printed.
 */
import { passage } from './lib/synthetic-passage.mjs';

export function derivePassageKeyBase64Url(rootSecret) {
  try {
    return passage.derivePassageKey(rootSecret).toString('base64url');
  } catch (cause) {
    throw new Error('Cannot derive passage key from CRON_SECRET.', { cause });
  }
}

function main() {
  const envFile = process.env.GITHUB_ENV;
  if (!envFile)
    throw new Error('GITHUB_ENV is not set; refusing to print the key.');
  const key = derivePassageKeyBase64Url(process.env.CRON_SECRET ?? '');
  process.stdout.write(`::add-mask::${key}\n`);
  appendFileSync(envFile, `SYNTHETIC_PASSAGE_KEY=${key}\n`);
  process.stdout.write('Derived SYNTHETIC_PASSAGE_KEY for this job.\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  }
}
