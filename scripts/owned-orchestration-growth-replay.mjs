#!/usr/bin/env node
/**
 * Replay owned-orchestration-growth-guard against main history and open PRs.
 *   node scripts/owned-orchestration-growth-replay.mjs [--commits 400] [--json]
 *
 * api-budget: github-actions-token 10/hr - optional local replay; one gh pr list per run
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runGh } from '../packages/api-client/gh.ts';
import { loadExceptions } from './lib/owned-orchestration-exceptions.mjs';
import {
  collectNewFiles,
  evaluateViolations,
  readFileAt,
  schedulerIdsFromJson,
} from './owned-orchestration-growth-guard.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function git(...args) {
  const run = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout);
  return run.stdout.trim();
}

function parseArgs(argv) {
  let commits = 400;
  let json = false;
  let out = '';
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--commits') commits = Number(argv[++i]);
    else if (argv[i] === '--json') json = true;
    else if (argv[i] === '--out') out = argv[++i];
  }
  return { commits, json, out };
}

function violationsForCommit(sha, parent, exceptionPaths) {
  const newFiles = collectNewFiles(root, parent, sha);
  const errors = evaluateViolations({
    root,
    newFiles,
    headRef: sha,
    exceptionPaths,
    baseSchedulerIds: schedulerIdsFromJson(
      readFileAt(root, parent, 'canon/schedulers.json')
    ),
    headSchedulerIds: schedulerIdsFromJson(
      readFileAt(root, sha, 'canon/schedulers.json')
    ),
  });
  return { newFiles, errors };
}

async function main() {
  const { commits, json, out } = parseArgs(process.argv);
  git('fetch', '--quiet', 'origin', 'main');
  const tips = git('rev-list', '-n', String(commits), 'origin/main').split(
    '\n'
  );
  const { paths: exceptionPaths, errors: exceptionErrors } =
    loadExceptions(root);
  if (exceptionErrors.length) {
    console.error(exceptionErrors.join('\n'));
    process.exit(1);
  }
  const rows = [];
  for (const sha of tips) {
    const parents = git('rev-list', '-n', '1', '--parents', sha).split(/\s+/);
    if (parents.length < 2) continue;
    const parent = parents[1];
    const subject = git('show', '-s', '--format=%s', sha);
    const { errors } = violationsForCommit(sha, parent, exceptionPaths);
    if (!errors.length) continue;
    for (const error of errors) {
      const file = error.split(':')[0];
      rows.push({
        kind: 'commit',
        sha: sha.slice(0, 12),
        subject,
        file,
        error,
        shouldBlock: null,
      });
    }
  }

  const prList = await runGh(
    [
      'pr',
      'list',
      '--state',
      'open',
      '--json',
      'number,headRefName,title',
      '-L',
      '100',
    ],
    { priority: 'report' }
  );
  if (prList.code === 0) {
    for (const pr of JSON.parse(prList.stdout || '[]')) {
      const resolve = spawnSync(
        'git',
        ['rev-parse', '--verify', `origin/${pr.headRefName}`],
        { cwd: root, encoding: 'utf8' }
      );
      if (resolve.status !== 0) continue;
      const head = resolve.stdout.trim();
      const base = git('merge-base', 'origin/main', head);
      const { errors } = violationsForCommit(head, base, exceptionPaths);
      for (const error of errors) {
        rows.push({
          kind: 'pr',
          pr: pr.number,
          title: pr.title,
          head: head.slice(0, 12),
          file: error.split(':')[0],
          error,
          shouldBlock: null,
        });
      }
    }
  }

  if (json || out) {
    const payload = JSON.stringify(
      { rows, scannedCommits: tips.length },
      null,
      2
    );
    if (out) writeFileSync(out, payload);
    if (json) process.stdout.write(`${payload}\n`);
  } else {
    for (const row of rows) {
      process.stdout.write(
        `${row.kind}\t${row.sha || row.pr}\t${row.file}\t${row.error}\n`
      );
    }
    process.stdout.write(
      `owned-orchestration-growth-replay: ${rows.length} block(s) across ${tips.length} commits\n`
    );
  }
  return rows;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
