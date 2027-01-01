#!/usr/bin/env node
// api-budget: github-app-core 12/hr - open-PR audit lists up to 200 heads for strict A/B gate posture
// Lists open PRs that would fail the strict skill/rule A/B gate today (no CI receipts).

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runGh } from '../../packages/api-client/gh.ts';
import { gateDecision } from './ab-pr-gate.mjs';
import { gitChangedFiles, listScopedChanges } from './ab-scope.mjs';

function readGitAt(ref, path) {
  try {
    return execFileSync('git', ['show', `${ref}:${path}`], {
      encoding: 'utf8',
    });
  } catch {
    return '';
  }
}

function auditPr(number, base, head) {
  const changed = gitChangedFiles(base, head);
  const scoped = listScopedChanges(changed);
  const textByFile = Object.fromEntries(
    scoped.map(path => [
      path,
      { base: readGitAt(base, path), head: readGitAt(head, path) },
    ])
  );
  const decision = gateDecision({
    changed,
    head,
    base,
    body: '',
    textByFile,
    strict: true,
    ciReceiptsByScope: new Map(),
  });
  return { number, head, scoped, decision };
}

async function main() {
  const listed = await runGh(
    [
      'pr',
      'list',
      '--state',
      'open',
      '--json',
      'number,headRefOid,baseRefOid',
      '--limit',
      '200',
    ],
    { priority: 'default' }
  );
  if (listed.code !== 0) {
    throw new Error(listed.stderr || listed.stdout || 'open PR list failed');
  }
  const prs = JSON.parse(listed.stdout);
  const blocked = [];
  execFileSync('git', ['fetch', 'origin', 'main', '--quiet']);
  for (const pr of prs) {
    const head = String(pr.headRefOid ?? '').trim();
    if (!/^[0-9a-f]{40}$/.test(head)) continue;
    execFileSync('git', ['fetch', 'origin', head, '--quiet'], {
      stdio: 'ignore',
    });
    const base = execFileSync('git', ['merge-base', 'origin/main', head], {
      encoding: 'utf8',
    }).trim();
    const row = auditPr(pr.number, base, head);
    if (row.decision.action === 'fail') {
      blocked.push({
        number: row.number,
        head: row.head.slice(0, 7),
        scoped: row.scoped.length,
        reasons: {
          missingCi: row.decision.missingCi,
          invalidCi: row.decision.invalidCi,
          badMarkers: row.decision.badMarkers?.length,
        },
      });
    }
  }
  console.log(JSON.stringify({ audited: prs.length, blocked }, null, 2));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
