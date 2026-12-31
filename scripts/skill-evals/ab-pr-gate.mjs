#!/usr/bin/env node
// Required check: skill/rule PRs need a CI-backed blind A/B receipt (JOV-18435).
// PR-body markers alone are never sufficient. Mock or missing proof fails closed.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { digestText, fixedTasksDigest } from './ab-blind.mjs';
import {
  formatAbReceiptMarker,
  isScopedRevertOnly,
  loadCiManifest,
  loadCiReceipts,
  parseAbReceipts,
  validateAbReceipt,
  validateTrustedAbReceipt,
} from './ab-receipt.mjs';
import { gitChangedFiles, listScopedChanges } from './ab-scope.mjs';

/** tasksHash on CI receipts (capped task subset), not the full fixed-task digest. */
export function resolveCiTasksHash(ciDir, ciReceiptsByScope) {
  if (ciDir) {
    const fromManifest = loadCiManifest(ciDir)?.tasksHash;
    if (fromManifest) return fromManifest;
  }
  for (const receipt of ciReceiptsByScope.values()) {
    if (receipt.tasksHash) return receipt.tasksHash;
  }
  return fixedTasksDigest();
}

export function isStrictAbGate(env = process.env) {
  if (env.AB_RECEIPT_STRICT === 'false') return false;
  if (env.AB_RECEIPT_STRICT === 'true') return true;
  return env.GITHUB_ACTIONS === 'true';
}

export function gateDecision({
  changed,
  head,
  base,
  body,
  textByFile = {},
  strict = isStrictAbGate(),
  ciReceiptsByScope = new Map(),
  tasksHash = fixedTasksDigest(),
  ciRunId = process.env.GITHUB_RUN_ID,
}) {
  const scoped = listScopedChanges(changed);
  if (scoped.length === 0) {
    return { action: 'skip', scoped };
  }
  if (isScopedRevertOnly(scoped, textByFile, { base, head })) {
    return { action: 'pass', scoped, mode: 'revert-only' };
  }

  const bodyReceipts = parseAbReceipts(body);
  const badMarkers = [];
  for (const receipt of bodyReceipts) {
    const scope = receipt.scope;
    if (!scoped.includes(scope)) continue;
    const { base: textA, head: textB } = textByFile[scope] ?? {};
    const check = strict
      ? validateTrustedAbReceipt(receipt, {
          head,
          textA,
          textB,
          scope,
          tasksHash,
          requireProducerRunId: ciRunId,
          requireCiBacking: true,
        })
      : validateAbReceipt(receipt, { head, textA, textB, scope });
    if (!check.ok) badMarkers.push({ scope, reason: check.reason });
  }

  if (!strict) {
    const receipts = bodyReceipts;
    const missing = [];
    const invalid = [];
    for (const path of scoped) {
      const textA = textByFile?.[path]?.base;
      const textB = textByFile?.[path]?.head;
      const match =
        receipts.find(
          row => row.scope === path && (!head || row.head === head)
        ) ?? receipts.find(row => row.scope === path);
      if (!match) {
        missing.push(path);
        continue;
      }
      const check = validateAbReceipt(match, {
        head,
        textA,
        textB,
        scope: path,
      });
      if (!check.ok) invalid.push({ path, reason: check.reason });
    }
    if (
      missing.length === 0 &&
      invalid.length === 0 &&
      badMarkers.length === 0
    ) {
      return { action: 'pass', scoped, receipts };
    }
    return {
      action: 'report',
      scoped,
      missing,
      invalid,
      badMarkers,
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

  const missingCi = [];
  const invalidCi = [];
  for (const path of scoped) {
    const textA = textByFile?.[path]?.base;
    const textB = textByFile?.[path]?.head;
    const ci = ciReceiptsByScope.get(path);
    if (!ci) {
      missingCi.push(path);
      continue;
    }
    const check = validateTrustedAbReceipt(ci, {
      head,
      textA,
      textB,
      scope: path,
      tasksHash,
      requireProducerRunId: ciRunId,
      requireCiBacking: true,
    });
    if (!check.ok) invalidCi.push({ path, reason: check.reason });
  }

  if (
    missingCi.length === 0 &&
    invalidCi.length === 0 &&
    badMarkers.length === 0
  ) {
    return { action: 'pass', scoped, mode: 'ci-receipt' };
  }

  return {
    action: 'fail',
    scoped,
    missingCi,
    invalidCi,
    badMarkers,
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

function readGitAt(ref, path) {
  try {
    return execFileSync('git', ['show', `${ref}:${path}`], {
      encoding: 'utf8',
    });
  } catch {
    return '';
  }
}

function readPair(base, head, path) {
  return {
    base: readGitAt(base, path),
    head: readGitAt(head, path),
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
  const ciDir = at('--ci-receipts-dir') ?? process.env.AB_CI_RECEIPTS_DIR ?? '';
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
  const ciReceiptsByScope = ciDir ? loadCiReceipts(ciDir) : new Map();
  const tasksHash = resolveCiTasksHash(ciDir, ciReceiptsByScope);
  const decision = gateDecision({
    changed,
    head,
    base,
    body,
    textByFile,
    ciReceiptsByScope,
    tasksHash,
    ciRunId: process.env.GITHUB_RUN_ID,
  });
  if (decision.action === 'skip') {
    console.log('skill/rule A/B: no scoped files');
    return;
  }
  if (decision.action === 'pass') {
    console.log(
      `skill/rule A/B: ok (${decision.mode ?? 'receipt'}) for ${decision.scoped.length} scoped file(s)`
    );
    return;
  }
  const lines = [
    `skill/rule A/B receipt required for: ${decision.scoped.join(', ')}`,
    decision.missing?.length ? `missing: ${decision.missing.join(', ')}` : null,
    decision.missingCi?.length
      ? `missing CI receipt: ${decision.missingCi.join(', ')}`
      : null,
    decision.invalid?.length
      ? `invalid: ${decision.invalid.map(row => `${row.path} (${row.reason})`).join('; ')}`
      : null,
    decision.invalidCi?.length
      ? `invalid CI receipt: ${decision.invalidCi.map(row => `${row.path} (${row.reason})`).join('; ')}`
      : null,
    decision.badMarkers?.length
      ? `invalid PR markers: ${decision.badMarkers.map(row => `${row.scope} (${row.reason})`).join('; ')}`
      : null,
    decision.action === 'report'
      ? `Attach trusted CI receipt; body markers are not proof.`
      : null,
    decision.marker ? `Example pending marker: ${decision.marker}` : null,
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
