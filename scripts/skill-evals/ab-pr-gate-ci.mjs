#!/usr/bin/env node

// Writes trusted A/B receipts for scoped PR files (CI only).
// Included Workers AI capacity only; capacity-skipped is recorded and fails the gate.
// The deterministic relay emulator is test-only and must never mint CI proof.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  abTasksDigest,
  capacitySkippedReceipt,
  evaluateBlindAb,
  loadCiAbTasks,
  loadFixedTasks,
  planAbRuns,
} from './ab-blind.mjs';
import {
  AbCiBudgetError,
  assertAbCiBudget,
  ciAbBudgetDeadlineAt,
} from './ab-ci-budget.mjs';
import { createCoveredAbRun } from './ab-covered-run.mjs';
import { isScopedRevertOnly } from './ab-receipt.mjs';
import { gitChangedFiles, listScopedChanges } from './ab-scope.mjs';
import { pickModel } from './live.mjs';

export const AB_CI_MANIFEST_SCHEMA = 'jovie-ab-ci-manifest/v1';

function gitExecEnv() {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return env;
}

function readGitAt(ref, path, { cwd = process.cwd() } = {}) {
  try {
    return execFileSync('git', ['show', `${ref}:${path}`], {
      cwd,
      encoding: 'utf8',
      env: gitExecEnv(),
    });
  } catch {
    return '';
  }
}

function readPair(base, head, path, { cwd = process.cwd() } = {}) {
  return {
    base: readGitAt(base, path, { cwd }),
    head: readGitAt(head, path, { cwd }),
  };
}

export async function writeCiReceipts({
  base,
  head,
  outDir,
  cwd = process.cwd(),
  tasks = loadCiAbTasks(loadFixedTasks()),
  repeats = 1,
  run = createCoveredAbRun(),
}) {
  const changed = gitChangedFiles(base, head, { cwd, env: gitExecEnv() });
  const scoped = listScopedChanges(changed);
  const textByFile = Object.fromEntries(
    scoped.map(path => [path, readPair(base, head, path, { cwd })])
  );
  if (scoped.length === 0) return { action: 'skip', scoped };
  if (isScopedRevertOnly(scoped, textByFile)) {
    return { action: 'revert-skip', scoped };
  }
  planAbRuns({ tasks, repeats });
  mkdirSync(outDir, { recursive: true });
  const tasksHash = abTasksDigest(tasks);
  const model = pickModel();
  const deadlineAt = ciAbBudgetDeadlineAt();
  const written = [];
  for (const path of scoped) {
    assertAbCiBudget(deadlineAt);
    const { base: textA, head: textB } = textByFile[path];
    let receipt;
    try {
      receipt = {
        ...(await evaluateBlindAb({
          textA,
          textB,
          tasks,
          model,
          run,
          repeats,
          scope: path,
          deadlineAt,
        })),
        head,
        tasksHash,
        proof: 'workers-ai-included',
        ci: true,
        producerRunId: process.env.GITHUB_RUN_ID,
        ciRunId: process.env.GITHUB_RUN_ID,
      };
    } catch (error) {
      if (error instanceof AbCiBudgetError) {
        error.detail = {
          ...error.detail,
          scoped: scoped.length,
          completed: written.length,
        };
        throw error;
      }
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
          producerRunId: process.env.GITHUB_RUN_ID,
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
  const manifest = {
    schema: AB_CI_MANIFEST_SCHEMA,
    producerRunId: process.env.GITHUB_RUN_ID,
    base,
    head,
    tasksHash,
    scoped,
    wroteAt: new Date().toISOString(),
  };
  writeFileSync(
    resolve(outDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  return { action: 'written', scoped, written, tasksHash, manifest };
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
    if (error instanceof AbCiBudgetError) {
      const { budgetMs, completed, scoped: scopeCount } = error.detail ?? {};
      const detail =
        scopeCount != null
          ? ` (${completed ?? 0}/${scopeCount} scoped files)`
          : '';
      console.log(
        `::error title=skill-rule-ab-ci::blind A/B CI budget exceeded${detail}; set AB_CI_BUDGET_MS or reduce scoped files. budgetMs=${budgetMs ?? 'unknown'}`
      );
    } else {
      console.log(`::error title=skill-rule-ab-ci::${error.message}`);
    }
    process.exitCode = 1;
  });
}
