#!/usr/bin/env node
// Reported check: skill/rule PRs attach a blind A/B receipt (JOV-18435).
// Default is report-only (exit 0). Set AB_RECEIPT_STRICT=true to enforce.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { digestText } from './ab-blind.mjs';
import {
  formatAbReceiptMarker,
  parseAbReceipts,
  validateAbReceipt,
} from './ab-receipt.mjs';
import { gitChangedFiles, listScopedChanges } from './ab-scope.mjs';

export function gateDecision({
  changed,
  head,
  base,
  body,
  textByFile = {},
  strict = process.env.AB_RECEIPT_STRICT === 'true',
}) {
  const scoped = listScopedChanges(changed);
  if (scoped.length === 0) {
    return { action: 'skip', scoped };
  }
  const receipts = parseAbReceipts(body);
  const missing = [];
  const invalid = [];
  for (const path of scoped) {
    const textA = textByFile?.[path]?.base;
    const textB = textByFile?.[path]?.head;
    const scope = path;
    const match =
      receipts.find(
        row => row.scope === scope && (!head || row.head === head)
      ) ?? receipts.find(row => row.scope === scope);
    if (!match) {
      missing.push(path);
      continue;
    }
    const check = validateAbReceipt(match, { head, textA, textB, scope });
    if (!check.ok) invalid.push({ path, reason: check.reason });
  }
  if (missing.length === 0 && invalid.length === 0) {
    return { action: 'pass', scoped, receipts };
  }
  const reportOnly = !strict;
  return {
    action: reportOnly ? 'report' : 'fail',
    scoped,
    missing,
    invalid,
    marker: formatAbReceiptMarker({
      head,
      scope: scoped.join(','),
      textA: digestText('pending'),
      textB: digestText('pending'),
      verdict: 'pending',
      status: 'pending',
      summary: {},
    }),
  };
}

function readPair(base, head, path) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  let baseText = '';
  try {
    baseText = git('show', `${base}:${path}`);
  } catch {
    baseText = '';
  }
  return {
    base: baseText,
    head: git('show', `${head}:${path}`),
  };
}

function main(argv) {
  const at = flag => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const base = at('--base') ?? process.env.PR_DIFF_BASE;
  const head = at('--head') ?? process.env.PR_HEAD_SHA;
  const bodyPath = at('--body');
  const body = bodyPath
    ? readFileSync(bodyPath, 'utf8')
    : (process.env.PR_BODY ?? '');
  if (!base || !head) {
    throw new Error(
      'ab-pr-gate needs --base and --head (or PR_DIFF_BASE, PR_HEAD_SHA)'
    );
  }
  const changed = gitChangedFiles(base, head);
  const scoped = listScopedChanges(changed);
  const textByFile = Object.fromEntries(
    scoped.map(path => [path, readPair(base, head, path)])
  );
  const decision = gateDecision({ changed, head, base, body, textByFile });
  if (decision.action === 'skip') {
    console.log('skill/rule A/B: no scoped files');
    return;
  }
  if (decision.action === 'pass') {
    console.log(
      `skill/rule A/B: receipt ok for ${decision.scoped.length} scoped file(s)`
    );
    return;
  }
  const lines = [
    `skill/rule A/B receipt required for: ${decision.scoped.join(', ')}`,
    decision.missing?.length ? `missing: ${decision.missing.join(', ')}` : null,
    decision.invalid?.length
      ? `invalid: ${decision.invalid.map(row => `${row.path} (${row.reason})`).join('; ')}`
      : null,
    `Attach ${decision.marker}`,
  ].filter(Boolean);
  const message = lines.join('\n');
  if (decision.action === 'report') {
    console.log(
      `::notice title=skill-rule-ab::${message.replace(/\n/g, ' | ')}`
    );
    return;
  }
  throw new Error(message);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.log(`::error title=skill-rule-ab::${error.message}`);
    process.exitCode = 1;
  }
}
