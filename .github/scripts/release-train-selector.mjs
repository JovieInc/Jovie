// api-budget: github-actions-token 96/hr - three staging observations per hour in the audit window, at most 32 report-priority reads each.
// api-budget: github-app-core 96/hr - corresponding production observations on the existing read-only installation.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { discoverCandidates } from './release-train-evidence.mjs';

const SHA = /^[0-9a-f]{40}$/;
const ID = /^[1-9]\d*$/;

export function selectTrain({ firstParent, fifoSha, candidates, pending }) {
  const rank = new Map(firstParent.map((sha, i) => [sha, i]));
  if (
    rank.size !== firstParent.length ||
    !firstParent.every(sha => SHA.test(sha)) ||
    !rank.has(fifoSha)
  )
    throw new Error('unproven FIFO lineage');
  const selected = candidates
    .filter(c => rank.has(c.sha) && rank.get(c.sha) <= rank.get(fifoSha))
    .sort((a, b) => rank.get(a.sha) - rank.get(b.sha))[0];
  return {
    main: firstParent[0],
    fifoSha,
    selected: selected ?? null,
    wouldSupersede: selected
      ? pending
          .filter(
            r =>
              ['pending', 'queued'].includes(r.status) &&
              r.attempt === 1 &&
              rank.get(r.sha) > rank.get(selected.sha)
          )
          .map(r => r.id)
      : [],
  };
}

function readPending(api, repository, lane, runId) {
  const path = `.github/workflows/${lane}-controller.yml`;
  const title = new RegExp(
    `^${lane === 'production' ? 'Production Controller ' : ''}([a-f0-9]{40}) from CI [1-9]\\d* attempt [1-9]\\d*$`
  );
  const pending = [];
  for (const status of ['queued', 'pending']) {
    const route = `repos/${repository}/actions/workflows/${lane}-controller.yml/runs?branch=main&event=workflow_run&status=${status}&per_page=100`;
    const listing = api(route);
    if (listing.total_count > 300) throw new Error('queue observation limit');
    const runs = [...listing.workflow_runs];
    for (let page = 2; runs.length < listing.total_count && page <= 3; page++)
      runs.push(...api(`${route}&page=${page}`).workflow_runs);
    if (runs.length !== listing.total_count)
      throw new Error('incomplete queue observation');
    for (const run of runs) {
      const sha = title.exec(run.display_title)?.[1];
      if (
        sha &&
        String(run.id) !== runId &&
        ID.test(String(run.id)) &&
        run.repository?.full_name === repository &&
        run.head_repository?.full_name === repository &&
        run.head_branch === 'main' &&
        run.path === path &&
        run.status === status
      )
        pending.push({ sha, id: run.id, attempt: run.run_attempt, status });
    }
  }
  if (new Set(pending.map(r => r.id)).size !== pending.length)
    throw new Error('queue changed during observation');
  return pending;
}

export function observeTrain({
  lane,
  repository,
  fifoSha,
  runId,
  api,
  readArtifact,
  discover = discoverCandidates,
}) {
  if (!['production', 'staging'].includes(lane) || !SHA.test(fifoSha))
    throw new Error('invalid observation');
  const pending = readPending(api, repository, lane, runId);
  const wanted = new Set([fifoSha, ...pending.map(r => r.sha)]);
  const firstParent = [];
  let cursor = 'main';
  for (let page = 0; page < 3 && wanted.size; page++) {
    const rows = api(`repos/${repository}/commits?sha=${cursor}&per_page=100`);
    if (!rows.length) break;
    const parents = new Map(rows.map(r => [r.sha, r.parents[0]?.sha]));
    if (cursor === 'main') cursor = rows[0].sha;
    while (parents.has(cursor)) {
      if (!SHA.test(cursor) || firstParent.includes(cursor))
        throw new Error('malformed main lineage');
      wanted.delete(cursor);
      firstParent.push(cursor);
      cursor = parents.get(cursor);
    }
    if (!cursor) break;
  }
  if (!firstParent.includes(fifoSha))
    throw new Error('FIFO outside observed main');
  const candidates = discover({
    lane,
    repository,
    api,
    readArtifact,
    firstParent: firstParent.slice(0, firstParent.indexOf(fifoSha) + 1),
  });
  return selectTrain({ firstParent, fifoSha, pending, candidates });
}

function run() {
  const {
    FIFO_SHA: fifoSha,
    GITHUB_REPOSITORY: repository,
    GITHUB_RUN_ID: runId,
  } = process.env;
  const lane = process.argv[2];
  const directory = mkdtempSync(join(tmpdir(), 'shadow-train-'));
  const observedAt = Date.now();
  const deadline = observedAt + 20_000;
  let reads = 0;
  const get = route => {
    if (reads >= 32 || Date.now() >= deadline)
      throw new Error('observation budget');
    reads++;
    return execFileSync(
      process.execPath,
      [
        'packages/api-client/cli.ts',
        'gh',
        '--priority',
        'report',
        '--credential',
        lane === 'staging' ? 'actions-github-token' : 'jovie-bot-read',
        '--once',
        '--',
        'api',
        route,
      ],
      {
        timeout: Math.max(1, deadline - Date.now()),
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );
  };
  let receipt;
  try {
    receipt = observeTrain({
      lane,
      repository,
      fifoSha,
      runId,
      api: route => JSON.parse(get(route)),
      readArtifact: (id, member) => {
        if (!ID.test(String(id))) throw new Error('invalid artifact');
        const zip = join(directory, 'receipt.zip');
        writeFileSync(
          zip,
          get(`repos/${repository}/actions/artifacts/${id}/zip`)
        );
        return JSON.parse(
          execFileSync('unzip', ['-p', zip, member], {
            maxBuffer: 1024 * 1024,
            timeout: 1000,
            stdio: ['ignore', 'pipe', 'ignore'],
          })
        );
      },
    });
  } catch {
    receipt = { fifoSha, unknown: true };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  console.log(
    JSON.stringify({
      schema: 'jovie-release-train-shadow/v1',
      lane,
      runId,
      reads,
      observedAt: new Date(observedAt).toISOString(),
      elapsedMs: Date.now() - observedAt,
      ...receipt,
    })
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run();
