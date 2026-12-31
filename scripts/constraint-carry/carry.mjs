#!/usr/bin/env node
// Write a constraint receipt from ticket text and print the carry-through block.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildReceipt, renderReceipt, writeReceipt } from './lib.mjs';

function parseArgs(argv) {
  const out = { issue: '', body: '', bodyFile: '', format: 'markdown' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--issue') out.issue = argv[++i] ?? '';
    else if (arg === '--body') out.body = argv[++i] ?? '';
    else if (arg === '--body-file') out.bodyFile = argv[++i] ?? '';
    else if (arg === '--format') out.format = argv[++i] ?? 'markdown';
  }
  return out;
}

/**
 * @param {{
 *   root?: string,
 *   issue?: string,
 *   text?: string,
 * }} [options]
 */
export function carry({ root = process.cwd(), issue = '', text = '' } = {}) {
  const receipt = buildReceipt({ issue, text });
  const path = writeReceipt(root, receipt);
  return { receipt, path, markdown: renderReceipt(receipt) };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const args = parseArgs(process.argv.slice(2));
  const text = args.bodyFile ? readFileSync(args.bodyFile, 'utf8') : args.body;
  const result = carry({ issue: args.issue, text });
  if (args.format === 'json') {
    process.stdout.write(`${JSON.stringify(result.receipt, null, 2)}\n`);
  } else {
    process.stdout.write(result.markdown);
  }
  process.stderr.write(`constraint-receipt ${result.path}\n`);
}
