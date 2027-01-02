#!/usr/bin/env node
/**
 * Always Be Shipping: when a Jovie repo's native merge queue is empty but
 * shipping demand remains, classify the deterministic root cause and fail loud
 * via emitFactoryFailure + a deduped Linear investigation issue.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { emitFactoryFailure } from '../lib/factory-failure-event.mjs';
import { linear } from '../ovie-factory/dispatch.mts';
import { fileOrComment } from '../ovie-factory/linear-incident.mts';
import {
  buildFailureEvent,
  classifyEmptyQueue,
  linearIssueBody,
  SCHEMA,
  SHIPPING_REPOS,
} from './empty-queue-classify.mjs';
import {
  fetchRepoSnapshot,
  loadSnapshotFromFixture,
} from './empty-queue-fetch.mjs';

export {
  buildFailureEvent,
  classifyEmptyQueue,
  linearIssueBody,
  ROOT_CAUSES,
  SCHEMA,
  SHIPPING_REPOS,
  shippingDemand,
} from './empty-queue-classify.mjs';
export {
  fetchRepoSnapshot,
  loadSnapshotFromFixture,
} from './empty-queue-fetch.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

export async function investigateAll(opts = {}) {
  const repos = opts.repos ?? SHIPPING_REPOS;
  const runUrl =
    opts.env?.GITHUB_SERVER_URL &&
    opts.env?.GITHUB_REPOSITORY &&
    opts.env?.GITHUB_RUN_ID
      ? `${opts.env.GITHUB_SERVER_URL}/${opts.env.GITHUB_REPOSITORY}/actions/runs/${opts.env.GITHUB_RUN_ID}`
      : '';
  const reports = [];
  const emitted = [];
  const linearIncidents = [];

  for (const repo of repos) {
    let snapshot;
    if (opts.fixtureDir) {
      const path = join(opts.fixtureDir, `${repo.split('/')[1]}.json`);
      snapshot = loadSnapshotFromFixture(path);
    } else {
      snapshot = await fetchRepoSnapshot(repo, { runGh: opts.runGh });
    }
    const report = classifyEmptyQueue(snapshot);
    if (!report) continue;
    reports.push(report);
    const event = buildFailureEvent(report, { runUrl });
    const emit = opts.emit ?? emitFactoryFailure;
    emitted.push(await emit(event, { env: opts.env ?? process.env }));
    if (opts.fileLinear && opts.env?.LINEAR_API_KEY) {
      const incident = await opts.fileLinear(linear(), {
        title: `Always Be Shipping: empty merge queue on ${repo}`,
        body: linearIssueBody(report, { runUrl }),
        priority: 2,
        idempotencyKey: `always-be-shipping-empty-queue:${repo}:${report.rootCause}`,
      });
      linearIncidents.push(incident);
    }
  }

  return { schema: SCHEMA, reports, emitted, linear: linearIncidents };
}

export async function main(argv = process.argv.slice(2)) {
  const fixtureDir = argv.find(a => a.startsWith('--fixture-dir='))?.slice(14);
  const reposArg = argv.find(a => a.startsWith('--repos='))?.slice(8);
  const repos = reposArg
    ? reposArg.split(',').map(s => s.trim())
    : SHIPPING_REPOS;
  const fileLinear = !argv.includes('--no-linear');
  const result = await investigateAll({
    repos,
    fixtureDir: fixtureDir ? join(REPO_ROOT, fixtureDir) : undefined,
    fileLinear: fileLinear ? fileOrComment : null,
    env: process.env,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.reports.length > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => {
    process.stderr.write(
      `empty-queue-investigator: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  });
}
