// api-budget: github-app-core 120/hr - one batched inventory, live recheck and at most one publication per main push
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { changedFiles } from '../lib/git-base-ref.mjs';
import {
  laneHealth,
  openLaneAdmission,
  readLaneSnapshot,
} from '../lib/lane-admission.mjs';
import { graphqlVia } from '../lib/open-pr-cap.mjs';
import { decode, pending, reserve } from '../lib/pr-deferrals.mjs';
import { classifyPrLane } from '../lib/pr-lanes.mjs';
import { runGithub } from '../lib/pr-publication.mjs';

const graphql = graphqlVia(args => runGithub(process.cwd(), args));

export function branchStatuses(records, request = graphql) {
  const fields = records
    .map(
      (
        { branch },
        i
      ) => `head${i}:ref(qualifiedName:${JSON.stringify(`refs/heads/${branch}`)}){target{oid}}
    prs${i}:pullRequests(first:1,headRefName:${JSON.stringify(branch)}){totalCount}`
    )
    .join('\n');
  const response = request(
    `query RetryBranches{repository(owner:"JovieInc",name:"Jovie"){${fields}}}`,
    {}
  );
  const repo = response.data?.repository;
  if (response.errors?.length || !repo)
    throw new Error('incomplete GitHub response');
  return records.map((r, i) => {
    if (repo[`head${i}`]?.target?.oid !== r.sha)
      return 'changed or missing branch';
    if (repo[`prs${i}`]?.totalCount !== 0)
      return 'existing PR or unreadable history';
    return null;
  });
}

function capacity() {
  const { prs } = readLaneSnapshot(graphql);
  if (!prs) throw new Error('unverified capacity');
  const health = laneHealth(prs);
  return r => {
    const paths = changedFiles(process.cwd(), 'origin/main', r.sha).files.map(
      f => f.filename
    );
    if (!paths.length) return 'empty or unreadable diff';
    const lane = classifyPrLane(paths).lane;
    const decision = openLaneAdmission({ lane }, health);
    return decision.allowed ? null : `full ${lane} lane`;
  };
}

export function retryArgs(r, bodyFile) {
  return [
    'scripts/pr-open.mjs',
    'open',
    '--hosted-draft',
    ...(r.parked ? ['--park'] : []),
    '--no-push',
    '--expected-head',
    r.sha,
    '--linear-key',
    r.key,
    '--title',
    r.title,
    '--body-file',
    bodyFile,
    ...r.labels.flatMap(l => ['--label', l]),
  ];
}

export function publish(r, run = spawnSync) {
  const dir = mkdtempSync(join(tmpdir(), 'deferred-pr-'));
  try {
    const git = (...args) =>
      execFileSync('git', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    const objects = git(
      'rev-parse',
      '--path-format=absolute',
      '--git-path',
      'objects'
    );
    const base = git('rev-parse', 'origin/main');
    const repo = join(dir, 'git');
    git('init', '--bare', repo);
    writeFileSync(join(repo, 'objects/info/alternates'), `${objects}\n`);
    const ref = `refs/heads/${r.branch}`;
    git(
      '--git-dir',
      repo,
      'remote',
      'add',
      'origin',
      'https://github.com/JovieInc/Jovie.git'
    );
    git('--git-dir', repo, 'update-ref', 'refs/remotes/origin/main', base);
    git('--git-dir', repo, 'update-ref', ref, r.sha);
    git('--git-dir', repo, 'symbolic-ref', 'HEAD', ref);
    const file = join(dir, 'body.md');
    writeFileSync(file, r.body, { mode: 0o600 });
    const { LINEAR_API_KEY: _linear, ...publicEnv } = process.env;
    const env = {
      ...publicEnv,
      GIT_DIR: repo,
      GIT_WORK_TREE: process.cwd(),
      AGENT_SESSION_ID: r.session ?? '',
    };
    const result = run(process.execPath, retryArgs(r, file), {
      env,
      timeout: 120000,
      stdio: 'pipe',
    });
    return String(
      result.status === 0
        ? 'draft created'
        : result.status === 75
          ? 'capacity deferred'
          : 'publication refused'
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function retryOne(
  { actor, rows },
  {
    now = Date.now(),
    inspect = branchStatuses,
    room = undefined,
    claim = reserve,
    open = publish,
    log = console.log,
  } = {}
) {
  const candidates = [];
  const seen = new Set();
  for (const row of rows) {
    const r = decode(row, actor, now);
    if (typeof r === 'string') {
      log(`skip: ${r}`);
      continue;
    }
    candidates.push({ r, id: row.id });
  }
  candidates.sort((a, b) => a.r.time - b.r.time || a.id.localeCompare(b.id));
  if (!candidates.length) return;
  const statuses = inspect(candidates.map(c => c.r));
  const available = room ?? capacity();
  for (const [i, { r, id }] of candidates.entries()) {
    if (statuses[i]) {
      log(`${r.key} skip: ${statuses[i]}`);
      continue;
    }
    if (seen.has(r.branch)) {
      log('skip: duplicate branch');
      continue;
    }
    seen.add(r.branch);
    const reason = available(r);
    if (reason) {
      log(`${r.key} skip: ${reason}`);
      continue;
    }
    if (!(await claim(id, r))) {
      log('skip: attempt not recorded');
      return;
    }
    const [last] = inspect([r]);
    if (last) {
      log(`${r.key} skip: ${last}`);
      return;
    }
    log(`${r.key} ${open(r)}`);
    return;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await retryOne(await pending());
  } catch {
    console.warn(
      '::warning::Deferred publication inventory or admission failed; check Linear and GitHub availability.'
    );
  }
}
