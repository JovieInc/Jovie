#!/usr/bin/env node

// Writes trusted A/B receipts for scoped PR files (CI only).
// Included Workers AI capacity only; capacity-skipped is recorded and fails the gate.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  capacitySkippedReceipt,
  evaluateBlindAb,
  fixedTasksDigest,
  loadFixedTasks,
  planAbRuns,
} from './ab-blind.mjs';
import { isScopedRevertOnly } from './ab-receipt.mjs';
import { gitChangedFiles, listScopedChanges } from './ab-scope.mjs';
import { pickModel, runRelay } from './live.mjs';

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
  return { base: readGitAt(base, path), head: readGitAt(head, path) };
}

export async function writeCiReceipts({
  base,
  head,
  outDir,
  tasks = loadFixedTasks(),
  repeats = 1,
}) {
  const changed = gitChangedFiles(base, head);
  const scoped = listScopedChanges(changed);
  const textByFile = Object.fromEntries(
    scoped.map(path => [path, readPair(base, head, path)])
  );
  if (scoped.length === 0) return { action: 'skip', scoped };
  if (isScopedRevertOnly(scoped, textByFile)) {
    return { action: 'revert-skip', scoped };
  }
  planAbRuns({ tasks, repeats });
  mkdirSync(outDir, { recursive: true });
  const tasksHash = fixedTasksDigest();
  const model = pickModel();
  const written = [];
  for (const path of scoped) {
    const { base: textA, head: textB } = textByFile[path];
    let receipt;
    try {
      receipt = {
        ...(await evaluateBlindAb({
          textA,
          textB,
          tasks,
          model,
          run: runRelay,
          repeats,
          scope: path,
        })),
        head,
        tasksHash,
        proof: 'workers-ai-included',
        ci: true,
        ciRunId: process.env.GITHUB_RUN_ID,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/metered|covered inference|capacity/i.test(message)) {
        receipt = {
          ...capacitySkippedReceipt({
            textA,
            textB,
            scope: path,
            reason: message,
          }),
          head,
          tasksHash,
          proof: 'workers-ai-included',
          ci: true,
          ciRunId: process.env.GITHUB_RUN_ID,
        };
      } else {
        throw error;
      }
    }
    const outPath = resolve(outDir, `${path.replaceAll('/', '__')}.json`);
    writeFileSync(outPath, `${JSON.stringify(receipt, null, 2)}\n`);
    written.push({
      path,
      outPath,
      verdict: receipt.verdict,
      status: receipt.status,
    });
  }
  return { action: 'written', scoped, written, tasksHash };
}

async function main(argv) {
  const at = flag => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const base = at('--base') ?? process.env.PR_DIFF_BASE;
  const head = at('--head') ?? process.env.PR_HEAD_SHA;
  const outDir =
    at('--out-dir') ??
    process.env.AB_CI_RECEIPTS_DIR ??
    resolve(process.cwd(), 'ab-ci-receipts');
  if (!base || !head) {
    throw new Error('ab-pr-gate-ci needs --base and --head');
  }
  const result = await writeCiReceipts({ base, head, outDir });
  if (result.action === 'skip') {
    console.log('skill/rule A/B CI: no scoped files');
    return;
  }
  if (result.action === 'revert-skip') {
    console.log(
      'skill/rule A/B CI: revert-only scoped changes; no receipts written'
    );
    return;
  }
  console.log(
    `skill/rule A/B CI: wrote ${result.written.length} receipt(s) to ${outDir}`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main(process.argv.slice(2)).catch(error => {
    console.log(`::error title=skill-rule-ab-ci::${error.message}`);
    process.exitCode = 1;
  });
}
