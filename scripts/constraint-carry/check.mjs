#!/usr/bin/env node
// Fail when a compacted summary, handoff, or PR body dropped a receipt line.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { missingFrom, readReceipt } from './lib.mjs';

function parseArgs(argv) {
  const out = { issue: '', text: '', textFile: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--issue') out.issue = argv[++i] ?? '';
    else if (arg === '--text') out.text = argv[++i] ?? '';
    else if (arg === '--text-file') out.textFile = argv[++i] ?? '';
  }
  return out;
}

/**
 * @param {{ root?: string, issue?: string, text?: string }} [options]
 */
export function checkCarry({
  root = process.cwd(),
  issue = '',
  text = '',
} = {}) {
  const receipt = readReceipt(root, issue);
  const missing = missingFrom(receipt, text);
  return { ok: missing.length === 0, missing, hash: receipt.hash };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = parseArgs(process.argv.slice(2));
  const text = args.textFile ? readFileSync(args.textFile, 'utf8') : args.text;
  try {
    const result = checkCarry({ issue: args.issue, text });
    if (!result.ok) {
      for (const line of result.missing) {
        console.error(`::error::dropped constraint: ${line}`);
      }
      process.exitCode = 1;
    } else {
      console.log(JSON.stringify({ ok: true, hash: result.hash }));
    }
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
